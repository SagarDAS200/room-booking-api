import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/db/prisma.js";
import { listBookings } from "../src/db/bookings.repo.js";
import { createTestResource, hoursFrom, resetDb, TEST_BASE } from "./helpers.js";

describe("cursor pagination", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("pages through bookings in startTime order without gaps or duplicates", async () => {
    const room = await createTestResource();
    const TOTAL = 25;

    for (let i = 0; i < TOTAL; i++) {
      await prisma.booking.create({
        data: {
          resourceId: room.id,
          title: `Booking ${i}`,
          startTime: hoursFrom(TEST_BASE, i),
          endTime: hoursFrom(TEST_BASE, i + 1),
          status: "CONFIRMED",
        },
      });
    }

    const seenIds: string[] = [];
    let cursor: string | undefined;
    let pageCount = 0;

    while (true) {
      const page = await listBookings({
        filter: { resourceId: room.id },
        first: 7,
        afterCursor: cursor,
      });
      pageCount++;
      seenIds.push(...page.items.map((b) => b.id));

      if (!page.hasNextPage) break;
      cursor = page.endCursor!;

      if (pageCount > TOTAL) throw new Error("pagination did not terminate");
    }

    expect(seenIds).toHaveLength(TOTAL);
    expect(new Set(seenIds).size).toBe(TOTAL); // no duplicates
    expect(pageCount).toBe(Math.ceil(TOTAL / 7));

    // Confirm ordering: fetch all directly and compare id sequence.
    const all = await prisma.booking.findMany({
      where: { resourceId: room.id },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    });
    expect(seenIds).toEqual(all.map((b) => b.id));
  });

  test("filters by status", async () => {
    const room = await createTestResource();
    await prisma.booking.createMany({
      data: [
        {
          resourceId: room.id,
          title: "Confirmed",
          startTime: hoursFrom(TEST_BASE, 0),
          endTime: hoursFrom(TEST_BASE, 1),
          status: "CONFIRMED",
        },
        {
          resourceId: room.id,
          title: "Cancelled",
          startTime: hoursFrom(TEST_BASE, 1),
          endTime: hoursFrom(TEST_BASE, 2),
          status: "CANCELLED",
        },
      ],
    });

    const confirmedOnly = await listBookings({
      filter: { resourceId: room.id, status: "CONFIRMED" },
      first: 10,
    });

    expect(confirmedOnly.items).toHaveLength(1);
    expect(confirmedOnly.items[0]?.title).toBe("Confirmed");
  });
});
