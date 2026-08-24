import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/db/prisma.js";
import { createBooking } from "../src/db/bookings.repo.js";
import { createTestResource, hoursFrom, resetDb, TEST_BASE } from "./helpers.js";

describe("concurrency safety", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test(
    "only one of N concurrent overlapping createBooking calls succeeds",
    async () => {
      const room = await createTestResource();
      const N = 20;

      const attempts = Array.from({ length: N }, (_, i) =>
        createBooking({
          resourceId: room.id,
          title: `Concurrent attempt #${i}`,
          // All N requests target the *same* slot, guaranteeing overlap.
          startTime: hoursFrom(TEST_BASE, 0),
          endTime: hoursFrom(TEST_BASE, 1),
        })
      );

      const results = await Promise.allSettled(attempts);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(N - 1);

      // Double-check against the database directly: exactly one CONFIRMED
      // booking exists for this resource, regardless of what the app layer
      // reported.
      const confirmedCount = await prisma.booking.count({
        where: { resourceId: room.id, status: "CONFIRMED" },
      });
      expect(confirmedCount).toBe(1);
    },
    15_000
  );

  test(
    "concurrent bookings for adjacent (non-overlapping) slots all succeed",
    async () => {
      const room = await createTestResource();
      const N = 10;

      // Each attempt targets a distinct, back-to-back hour slot — none of
      // these should conflict with each other.
      const attempts = Array.from({ length: N }, (_, i) =>
        createBooking({
          resourceId: room.id,
          title: `Slot #${i}`,
          startTime: hoursFrom(TEST_BASE, i),
          endTime: hoursFrom(TEST_BASE, i + 1),
        })
      );

      const results = await Promise.allSettled(attempts);
      const fulfilled = results.filter((r) => r.status === "fulfilled");

      expect(fulfilled).toHaveLength(N);

      const confirmedCount = await prisma.booking.count({
        where: { resourceId: room.id, status: "CONFIRMED" },
      });
      expect(confirmedCount).toBe(N);
    },
    15_000
  );
});
