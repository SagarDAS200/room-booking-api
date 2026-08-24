import { GraphQLError } from "graphql";

export function notFoundError(entity: string, id: string): GraphQLError {
  return new GraphQLError(`${entity} with id "${id}" was not found`, {
    extensions: { code: "NOT_FOUND", entity, id },
  });
}

export function bookingConflictError(details?: {
  conflictingBookingId?: string;
}): GraphQLError {
  return new GraphQLError(
    "Requested time slot conflicts with an existing confirmed booking",
    {
      extensions: { code: "BOOKING_CONFLICT", ...details },
    }
  );
}

export function invalidRangeError(message: string): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: "INVALID_TIME_RANGE" },
  });
}

export function invalidStateError(message: string): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: "INVALID_STATE" },
  });
}

/**
 * Postgres raises SQLSTATE 23P01 (exclusion_violation) when the
 * `no_overlapping_confirmed_bookings` EXCLUDE constraint rejects an
 * insert/update. This is our last line of defense against double-booking
 * if it ever slips past the application-level check (e.g. a bug, or a
 * write that bypasses the transactional lock).
 */
export function isExclusionConstraintViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const message =
    "message" in err && typeof (err as { message: unknown }).message === "string"
      ? (err as { message: string }).message
      : "";
  // 23P01 is Postgres's SQLSTATE for exclusion_violation. We also match on
  // the constraint name as a fallback in case the driver reformats the error.
  return (
    message.includes("23P01") ||
    message.includes("no_overlapping_confirmed_bookings")
  );
}
