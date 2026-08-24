/**
 * All booking periods are treated as half-open intervals: [startTime, endTime).
 *
 * Two half-open intervals [s1, e1) and [s2, e2) overlap iff:
 *    s1 < e2  AND  s2 < e1
 *
 * This is the standard interval-overlap test and it naturally allows
 * back-to-back bookings: if booking A ends at 10:00 and booking B starts
 * at 10:00, then A.end (10:00) is NOT > B.start (10:00), so they do not
 * overlap. The 10:00 instant belongs to B, not A.
 */
export function intervalsOverlap(
  s1: Date,
  e1: Date,
  s2: Date,
  e2: Date
): boolean {
  return s1.getTime() < e2.getTime() && s2.getTime() < e1.getTime();
}

export class InvalidTimeRangeError extends Error {
  constructor(message = "startTime must be strictly before endTime") {
    super(message);
    this.name = "InvalidTimeRangeError";
  }
}

/** Throws if the range is not a valid, non-empty half-open interval. */
export function assertValidRange(startTime: Date, endTime: Date): void {
  if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
    throw new InvalidTimeRangeError("startTime/endTime must be valid dates");
  }
  if (startTime.getTime() >= endTime.getTime()) {
    throw new InvalidTimeRangeError();
  }
}
