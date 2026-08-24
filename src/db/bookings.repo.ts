import type { Prisma, PrismaClient, Booking, BookingStatus } from "@prisma/client";
import { prisma } from "./prisma.js";
import { assertValidRange } from "../lib/time.js";
import {
  bookingConflictError,
  invalidStateError,
  isExclusionConstraintViolation,
  notFoundError,
} from "../lib/errors.js";

type Tx = Prisma.TransactionClient | PrismaClient;

/**
 * Serializes all booking writes for a single resource using a Postgres
 * session-level... actually *transaction-level* advisory lock
 * (pg_advisory_xact_lock), keyed by a hash of the resource id.
 *
 * Why this is needed: under the default READ COMMITTED isolation level,
 * two concurrent transactions can both run the "find overlapping bookings"
 * SELECT before either has inserted its row — neither sees the other's
 * booking, both pass the check, and both commit. That's the classic
 * double-booking race. Locking on resourceId forces concurrent requests
 * for the *same* resource to queue up and re-check overlap one at a time,
 * while requests for *different* resources are unaffected.
 *
 * This is defense layer #1. Defense layer #2 is the `EXCLUDE` constraint
 * added in the migration (see prisma/migrations/.../migration.sql), which
 * makes double-booking impossible at the database level even if this lock
 * is ever bypassed.
 */
async function lockResourceForBooking(tx: Tx, resourceId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${resourceId}))`;
}

async function findConflictingBooking(
  tx: Tx,
  params: { resourceId: string; startTime: Date; endTime: Date; excludeBookingId?: string }
): Promise<Booking | null> {
  return tx.booking.findFirst({
    where: {
      resourceId: params.resourceId,
      status: "CONFIRMED" as BookingStatus,
      id: params.excludeBookingId ? { not: params.excludeBookingId } : undefined,
      // Half-open overlap test: existing.start < new.end AND existing.end > new.start
      startTime: { lt: params.endTime },
      endTime: { gt: params.startTime },
    },
  });
}

export interface CreateBookingInput {
  resourceId: string;
  title: string;
  startTime: Date;
  endTime: Date;
}

export async function createBooking(input: CreateBookingInput): Promise<Booking> {
  assertValidRange(input.startTime, input.endTime);

  return prisma.$transaction(
    async (tx) => {
      await lockResourceForBooking(tx, input.resourceId);

      const resource = await tx.resource.findUnique({ where: { id: input.resourceId } });
      if (!resource) throw notFoundError("Resource", input.resourceId);

      const conflict = await findConflictingBooking(tx, input);
      if (conflict) throw bookingConflictError({ conflictingBookingId: conflict.id });

      try {
        return await tx.booking.create({
          data: {
            resourceId: input.resourceId,
            title: input.title,
            startTime: input.startTime,
            endTime: input.endTime,
            status: "CONFIRMED",
          },
        });
      } catch (err) {
        if (isExclusionConstraintViolation(err)) throw bookingConflictError();
        throw err;
      }
    },
    { isolationLevel: "ReadCommitted" }
  );
}

export interface RescheduleBookingInput {
  bookingId: string;
  startTime: Date;
  endTime: Date;
}

export async function rescheduleBooking(input: RescheduleBookingInput): Promise<Booking> {
  assertValidRange(input.startTime, input.endTime);

  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (!existing) throw notFoundError("Booking", input.bookingId);
      if (existing.status === "CANCELLED") {
        throw invalidStateError("Cannot reschedule a cancelled booking");
      }

      await lockResourceForBooking(tx, existing.resourceId);

      // Re-check under the lock in case another tx committed while we waited.
      const stillExists = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (!stillExists || stillExists.status === "CANCELLED") {
        throw invalidStateError("Cannot reschedule a cancelled booking");
      }

      const conflict = await findConflictingBooking(tx, {
        resourceId: existing.resourceId,
        startTime: input.startTime,
        endTime: input.endTime,
        excludeBookingId: existing.id,
      });
      if (conflict) throw bookingConflictError({ conflictingBookingId: conflict.id });

      try {
        return await tx.booking.update({
          where: { id: input.bookingId },
          data: { startTime: input.startTime, endTime: input.endTime },
        });
      } catch (err) {
        if (isExclusionConstraintViolation(err)) throw bookingConflictError();
        throw err;
      }
    },
    { isolationLevel: "ReadCommitted" }
  );
}

export async function cancelBooking(bookingId: string): Promise<Booking> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!existing) throw notFoundError("Booking", bookingId);
    if (existing.status === "CANCELLED") {
      throw invalidStateError("Booking is already cancelled");
    }
    return tx.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED" } });
  });
}

export async function deleteBooking(bookingId: string): Promise<Booking> {
  const existing = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!existing) throw notFoundError("Booking", bookingId);
  return prisma.booking.delete({ where: { id: bookingId } });
}

export async function isResourceAvailable(
  resourceId: string,
  startTime: Date,
  endTime: Date
): Promise<boolean> {
  assertValidRange(startTime, endTime);
  const resource = await prisma.resource.findUnique({ where: { id: resourceId } });
  if (!resource) throw notFoundError("Resource", resourceId);

  const conflict = await findConflictingBooking(prisma, { resourceId, startTime, endTime });
  return conflict === null;
}

export interface ListBookingsFilter {
  resourceId?: string;
  status?: BookingStatus;
  from?: Date;
  to?: Date;
}

export interface ListBookingsPage {
  filter: ListBookingsFilter;
  first: number;
  afterCursor?: string;
}

/** Cursor-based pagination over bookings, ordered by (startTime, id) ascending. */
export async function listBookings(page: ListBookingsPage): Promise<{
  items: Booking[];
  hasNextPage: boolean;
  endCursor: string | null;
}> {
  const { filter, first, afterCursor } = page;
  const take = Math.min(Math.max(first, 1), 100);

  const where: Prisma.BookingWhereInput = {
    resourceId: filter.resourceId,
    status: filter.status,
    ...(filter.from || filter.to
      ? {
          AND: [
            filter.from ? { endTime: { gt: filter.from } } : {},
            filter.to ? { startTime: { lt: filter.to } } : {},
          ],
        }
      : {}),
  };

  const items = await prisma.booking.findMany({
    where,
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    take: take + 1,
    ...(afterCursor
      ? { cursor: { id: decodeCursor(afterCursor) }, skip: 1 }
      : {}),
  });

  const hasNextPage = items.length > take;
  const pageItems = hasNextPage ? items.slice(0, take) : items;
  const last = pageItems[pageItems.length - 1];

  return {
    items: pageItems,
    hasNextPage,
    endCursor: last ? encodeCursor(last.id) : null,
  };
}

export function encodeCursor(bookingId: string): string {
  return Buffer.from(bookingId, "utf-8").toString("base64");
}

export function decodeCursor(cursor: string): string {
  return Buffer.from(cursor, "base64").toString("utf-8");
}
