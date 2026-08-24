import { prisma } from "../src/db/prisma.js";

export async function resetDb(): Promise<void> {
  await prisma.booking.deleteMany();
  await prisma.resource.deleteMany();
}

export async function createTestResource(overrides?: { name?: string; capacity?: number }) {
  return prisma.resource.create({
    data: {
      name: overrides?.name ?? "Test Room",
      capacity: overrides?.capacity ?? 4,
    },
  });
}

/** Convenience for building times relative to a fixed base instant. */
export function hoursFrom(base: Date, n: number): Date {
  return new Date(base.getTime() + n * 60 * 60 * 1000);
}

export const TEST_BASE = new Date("2026-10-01T09:00:00.000Z");
