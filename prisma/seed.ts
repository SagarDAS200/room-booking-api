import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.booking.deleteMany();
  await prisma.resource.deleteMany();

  const [roomA, roomB, projector] = await Promise.all([
    prisma.resource.create({ data: { name: "Conference Room A", capacity: 10 } }),
    prisma.resource.create({ data: { name: "Conference Room B", capacity: 6 } }),
    prisma.resource.create({ data: { name: "Portable Projector", capacity: 1 } }),
  ]);

  const base = new Date("2026-09-01T09:00:00.000Z");
  const hours = (n: number) => new Date(base.getTime() + n * 60 * 60 * 1000);

  await prisma.booking.createMany({
    data: [
      {
        resourceId: roomA.id,
        title: "Sprint Planning",
        startTime: hours(0),
        endTime: hours(1),
        status: "CONFIRMED",
      },
      {
        resourceId: roomA.id,
        title: "Design Review",
        startTime: hours(1),
        endTime: hours(2),
        status: "CONFIRMED",
      },
      {
        resourceId: roomB.id,
        title: "1:1 (cancelled)",
        startTime: hours(2),
        endTime: hours(3),
        status: "CANCELLED",
      },
    ],
  });

  console.log("Seeded:", { roomA: roomA.id, roomB: roomB.id, projector: projector.id });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
