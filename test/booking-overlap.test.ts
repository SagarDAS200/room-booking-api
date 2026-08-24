import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/db/prisma.js";
import {
  cancelBooking,
  createBooking,
  isResourceAvailable,
  rescheduleBooking,
} from "../src/db/bookings.repo.js";
import { createTestResource, hoursFrom, resetDb, TEST_BASE } from "./helpers.js";

describe("booking overlap rules", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("creates a booking on a free slot", async () => {
    const room = await createTestResource();
    const booking = await createBooking({
      resourceId: room.id,
      title: "Standup",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    expect(booking.status).toBe("CONFIRMED");
  });

  test("rejects a booking that overlaps an existing confirmed booking", async () => {
    const room = await createTestResource();
    await createBooking({
      resourceId: room.id,
      title: "Standup",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 2),
    });

    await expect(
      createBooking({
        resourceId: room.id,
        title: "Overlapping meeting",
        startTime: hoursFrom(TEST_BASE, 1), // starts inside the first booking
        endTime: hoursFrom(TEST_BASE, 3),
      })
    ).rejects.toThrow(/conflicts with an existing confirmed booking/i);
  });

  test("allows back-to-back bookings (end === start)", async () => {
    const room = await createTestResource();
    await createBooking({
      resourceId: room.id,
      title: "First half",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    const second = await createBooking({
      resourceId: room.id,
      title: "Second half",
      startTime: hoursFrom(TEST_BASE, 1), // starts exactly when first ends
      endTime: hoursFrom(TEST_BASE, 2),
    });

    expect(second.status).toBe("CONFIRMED");
  });

  test("a cancelled booking's slot can be reused", async () => {
    const room = await createTestResource();
    const original = await createBooking({
      resourceId: room.id,
      title: "To be cancelled",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    await cancelBooking(original.id);

    const replacement = await createBooking({
      resourceId: room.id,
      title: "Replacement booking",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    expect(replacement.status).toBe("CONFIRMED");
  });

  test("rejects a booking with startTime >= endTime", async () => {
    const room = await createTestResource();
    await expect(
      createBooking({
        resourceId: room.id,
        title: "Invalid",
        startTime: hoursFrom(TEST_BASE, 2),
        endTime: hoursFrom(TEST_BASE, 1),
      })
    ).rejects.toThrow(/startTime must be strictly before endTime/i);
  });

  test("isResourceAvailable reflects confirmed bookings only", async () => {
    const room = await createTestResource();
    const booking = await createBooking({
      resourceId: room.id,
      title: "Blocking meeting",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    expect(
      await isResourceAvailable(room.id, hoursFrom(TEST_BASE, 0), hoursFrom(TEST_BASE, 1))
    ).toBe(false);

    await cancelBooking(booking.id);

    expect(
      await isResourceAvailable(room.id, hoursFrom(TEST_BASE, 0), hoursFrom(TEST_BASE, 1))
    ).toBe(true);
  });
});

describe("rescheduling", () => {
  beforeEach(async () => {
    await resetDb();
  });

  test("moves a booking to a free slot", async () => {
    const room = await createTestResource();
    const booking = await createBooking({
      resourceId: room.id,
      title: "Movable",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    const moved = await rescheduleBooking({
      bookingId: booking.id,
      startTime: hoursFrom(TEST_BASE, 5),
      endTime: hoursFrom(TEST_BASE, 6),
    });

    expect(moved.startTime).toEqual(hoursFrom(TEST_BASE, 5));
  });

  test("excludes the booking itself from its own conflict check (no-op reschedule)", async () => {
    const room = await createTestResource();
    const booking = await createBooking({
      resourceId: room.id,
      title: "Stays put",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    // Rescheduling to the exact same slot must not conflict with itself.
    const result = await rescheduleBooking({
      bookingId: booking.id,
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });

    expect(result.id).toBe(booking.id);
  });

  test("rejects rescheduling into a slot occupied by another confirmed booking", async () => {
    const room = await createTestResource();
    const a = await createBooking({
      resourceId: room.id,
      title: "A",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });
    await createBooking({
      resourceId: room.id,
      title: "B",
      startTime: hoursFrom(TEST_BASE, 3),
      endTime: hoursFrom(TEST_BASE, 4),
    });

    await expect(
      rescheduleBooking({
        bookingId: a.id,
        startTime: hoursFrom(TEST_BASE, 3.5), // overlaps B
        endTime: hoursFrom(TEST_BASE, 4),
      })
    ).rejects.toThrow(/conflicts with an existing confirmed booking/i);
  });

  test("rejects rescheduling a cancelled booking", async () => {
    const room = await createTestResource();
    const booking = await createBooking({
      resourceId: room.id,
      title: "Cancel me",
      startTime: hoursFrom(TEST_BASE, 0),
      endTime: hoursFrom(TEST_BASE, 1),
    });
    await cancelBooking(booking.id);

    await expect(
      rescheduleBooking({
        bookingId: booking.id,
        startTime: hoursFrom(TEST_BASE, 5),
        endTime: hoursFrom(TEST_BASE, 6),
      })
    ).rejects.toThrow(/cancelled booking/i);
  });
});
