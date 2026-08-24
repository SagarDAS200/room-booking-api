-- Prisma's schema language has no representation for PostgreSQL EXCLUDE
-- constraints, so this migration is written by hand. It is the ultimate
-- guarantee that two CONFIRMED bookings for the same resource can never
-- overlap — enforced by Postgres itself, independent of any application
-- code path (transactions, advisory locks, etc.).

-- btree_gist lets a GiST index use equality (=) on ordinary types like
-- text, which we need to combine with the range-overlap operator (&&)
-- below.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- tsrange(startTime, endTime, '[)') builds a half-open range matching our
-- application-level convention. The WHERE clause scopes the constraint to
-- CONFIRMED bookings only, so cancelled bookings never block a slot.
ALTER TABLE "Booking"
  ADD CONSTRAINT "no_overlapping_confirmed_bookings"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tsrange("startTime", "endTime", '[)') WITH &&
  )
  WHERE ("status" = 'CONFIRMED');
