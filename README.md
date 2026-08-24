# Room Booking GraphQL API

A backend API for reserving shared resources (meeting rooms, desks, projectors)
built with **Bun + TypeScript (strict)**, **GraphQL Yoga** (schema-first),
**Prisma**, and **PostgreSQL**.

This README doubles as the written walkthrough of the implementation and the
key decisions behind it.

## Getting started

```bash
# 1. Start Postgres
docker compose up -d

# 2. Configure env
cp .env.example .env

# 3. Install deps (Bun) and generate the Prisma client
bun install
bunx prisma generate

# 4. Apply migrations (creates tables + the no-overlap EXCLUDE constraint)
bunx prisma migrate deploy   # or `bunx prisma migrate dev` in development

# 5. (optional) seed sample data
bun run db:seed

# 6. Run the server
bun run dev
# GraphQL endpoint: http://localhost:4000/graphql
```

### Running tests

Tests are DB-backed — they run against a real Postgres instance, not mocks.

```bash
cp .env.example .env.test          # point at a separate test database
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/room_booking_test" \
  bunx prisma migrate deploy
bun test
```

> **Note on how this repo was produced:** this was built in a sandboxed
> environment without internet access to `binaries.prisma.sh` or a running
> Postgres instance, so the Prisma client could not be generated and the
> test suite could not actually be executed there. Everything above —
> schema, resolvers, concurrency logic, and tests — was written and
> reviewed by hand against the Prisma/GraphQL Yoga APIs, but **please run
> `bun install && bunx prisma generate && bun test` locally before
> reviewing** to confirm it's green; flag anything that doesn't compile
> and I'll fix it immediately.

## Architecture

```
prisma/
  schema.prisma              # Resource, Booking models
  migrations/
    ..._init/                # tables, enum, indexes, FK
    ..._add_no_overlap_constraint/   # hand-written EXCLUDE constraint
  seed.ts
src/
  db/
    prisma.ts                # PrismaClient singleton
    resources.repo.ts
    bookings.repo.ts         # <-- core overlap/concurrency logic lives here
  graphql/
    schema/*.graphql         # schema-first SDL, loaded + merged
    resolvers/                # Query, Mutation, and type-level resolvers
    context.ts
    schema.ts                 # makeExecutableSchema
  lib/
    time.ts                  # half-open interval overlap test
    errors.ts                # typed GraphQL errors
  index.ts                    # Bun.serve + GraphQL Yoga
test/
  booking-overlap.test.ts     # overlap, back-to-back, cancel/reuse, reschedule
  booking-concurrency.test.ts # parallel conflicting/non-conflicting requests
  booking-pagination.test.ts  # cursor pagination correctness
```

## Key design decisions

### 1. Half-open intervals, everywhere

Every booking period is `[startTime, endTime)`. Two intervals overlap iff:

```
existing.start < new.end  AND  existing.end > new.start
```

With this test, a booking ending at 10:00 and one starting at 10:00 do
**not** overlap — the instant 10:00 belongs to the second booking. This is
implemented once in `src/lib/time.ts` (conceptually) and mirrored in the
Prisma `findFirst` overlap query in `bookings.repo.ts`, and again in the DB
constraint as `tsrange(startTime, endTime, '[)')`.

### 2. Two independent layers of overlap protection

**Layer 1 — transactional advisory lock (application level).**
`createBooking` and `rescheduleBooking` run inside a Prisma transaction that
first takes `pg_advisory_xact_lock(hashtext(resourceId))`. Under the default
READ COMMITTED isolation level, two concurrent transactions checking for
overlap *before* either has inserted would both see "no conflict" and both
commit — the classic double-booking race. The advisory lock serializes
writes *per resource* (other resources are unaffected), so the second
transaction's overlap check runs only after the first has committed or
rolled back.

**Layer 2 — `EXCLUDE` constraint (database level).**
Prisma's schema language can't express PostgreSQL exclusion constraints, so
`prisma/migrations/..._add_no_overlap_constraint/migration.sql` adds one by
hand:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
  ADD CONSTRAINT "no_overlapping_confirmed_bookings"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tsrange("startTime", "endTime", '[)') WITH &&
  )
  WHERE ("status" = 'CONFIRMED');
```

This makes double-booking *impossible* regardless of application bugs,
missing locks, or future code paths that write to the table directly. The
repo catches the resulting `23P01 exclusion_violation` and turns it into
the same `BOOKING_CONFLICT` GraphQL error as the application-level check.

I considered relying on just one of these. App-level locking alone is fast
and gives friendly errors but is only as strong as its weakest code path.
The DB constraint alone is airtight but its raw Postgres error is unfriendly
to surface directly. Using both gives correctness *and* good error UX.

### 3. Cursor pagination

`bookings(first, after)` and `Resource.bookings(first, after)` order by
`(startTime ASC, id ASC)` — `id` breaks ties between bookings with an
identical `startTime` so the ordering (and therefore pagination) is
deterministic. The cursor is the base64-encoded booking `id`; Prisma's
native `cursor`/`skip: 1`/`take` pagination handles the rest. Indexes on
`(resourceId, startTime)` and `(resourceId, status, startTime)` back both
the pagination query and the availability/overlap checks.

### 4. Cancellation semantics

Cancelling sets `status = CANCELLED` (soft delete) rather than removing the
row, so history is preserved and the slot immediately becomes bookable
again — the overlap query and the EXCLUDE constraint both only consider
`status = CONFIRMED`. `deleteBooking` is a separate, harder operation for
actually removing a record.

### 5. Rescheduling

`rescheduleBooking` re-runs the exact same overlap check as `createBooking`,
excluding the booking's own id (`id: { not: bookingId }`), under the same
advisory lock. Rescheduling a cancelled booking is rejected — you can't move
something that isn't holding a slot.

## Example operations

```graphql
mutation {
  createResource(input: { name: "Conference Room A", capacity: 10 }) {
    id
    name
  }
}

mutation {
  createBooking(input: {
    resourceId: "..."
    title: "Sprint Planning"
    startTime: "2026-09-01T09:00:00Z"
    endTime: "2026-09-01T10:00:00Z"
  }) {
    id
    status
  }
}

query {
  isResourceAvailable(
    resourceId: "..."
    startTime: "2026-09-01T09:30:00Z"
    endTime: "2026-09-01T10:30:00Z"
  )
}

query {
  bookings(resourceId: "...", status: CONFIRMED, first: 10) {
    edges { node { id title startTime endTime } cursor }
    pageInfo { hasNextPage endCursor }
  }
}
```

## Testing strategy

All tests run against a real Postgres database (no mocking of Prisma) so
that the DB constraint, indexes, and actual transaction behavior are
exercised, not just the TypeScript logic:

- **Overlap correctness** — overlapping rejected, back-to-back allowed,
  cancelled slots reusable, invalid ranges rejected.
- **Reschedule** — moves to a free slot, excludes itself from its own
  conflict check, rejects conflicts with other bookings, rejects on
  cancelled bookings.
- **Concurrency** — fires 20 simultaneous `createBooking` calls at the exact
  same slot via `Promise.allSettled` and asserts exactly one succeeds (both
  via the resolved promises and an independent `count()` against the DB);
  a second test fires concurrent *non-overlapping* requests and asserts all
  succeed, to confirm the lock isn't over-serializing unrelated bookings.
- **Pagination** — pages through 25 bookings at page size 7, checks no
  duplicates/gaps, and that the concatenated order matches a direct
  `ORDER BY (startTime, id)` query.

## What I'd add with more time

- Rate limiting / auth (out of scope per the brief, but any real deployment
  needs it — currently there's no user/auth model at all).
- `availableSlots(resourceId, from, to, duration)` query to suggest open
  slots rather than only yes/no availability.
- Structured error codes surfaced more richly in the GraphQL response
  (currently `extensions.code`, but no error union types in the schema).
- Integration tests hitting the actual GraphQL layer (via Yoga's fetch) in
  addition to the repository-level tests here, which test the business
  logic directly.
