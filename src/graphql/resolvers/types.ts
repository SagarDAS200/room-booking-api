import type { Booking, BookingStatus, Resource } from "@prisma/client";
import { listBookings } from "../../db/bookings.repo.js";
import { prisma } from "../../db/prisma.js";
import { toBookingConnection } from "./connection.js";
import type { GraphQLContext } from "../context.js";

export const ResourceType = {
  bookings: async (
    parent: Resource,
    args: { status?: BookingStatus; first?: number; after?: string },
    _ctx: GraphQLContext
  ) => {
    const page = await listBookings({
      filter: { resourceId: parent.id, status: args.status },
      first: args.first ?? 20,
      afterCursor: args.after,
    });
    return toBookingConnection(page);
  },
};

export const BookingType = {
  resource: async (parent: Booking, _args: unknown, _ctx: GraphQLContext) => {
    return prisma.resource.findUniqueOrThrow({ where: { id: parent.resourceId } });
  },
};
