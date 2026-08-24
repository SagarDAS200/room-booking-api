import type { BookingStatus } from "@prisma/client";
import { isResourceAvailable, listBookings } from "../../db/bookings.repo.js";
import { listResources } from "../../db/resources.repo.js";
import { prisma } from "../../db/prisma.js";
import { toBookingConnection } from "./connection.js";
import type { GraphQLContext } from "../context.js";

export const Query = {
  resources: async (_parent: unknown, _args: unknown, _ctx: GraphQLContext) => {
    return listResources();
  },

  // Nullable by design: returns null (not an error) when the id doesn't
  // exist, matching standard GraphQL "lookup by id" semantics.
  resource: async (_parent: unknown, args: { id: string }, _ctx: GraphQLContext) => {
    return prisma.resource.findUnique({ where: { id: args.id } });
  },

  bookings: async (
    _parent: unknown,
    args: {
      resourceId?: string;
      status?: BookingStatus;
      from?: Date;
      to?: Date;
      first?: number;
      after?: string;
    },
    _ctx: GraphQLContext
  ) => {
    const page = await listBookings({
      filter: {
        resourceId: args.resourceId,
        status: args.status,
        from: args.from,
        to: args.to,
      },
      first: args.first ?? 20,
      afterCursor: args.after,
    });
    return toBookingConnection(page);
  },

  isResourceAvailable: async (
    _parent: unknown,
    args: { resourceId: string; startTime: Date; endTime: Date },
    _ctx: GraphQLContext
  ) => {
    return isResourceAvailable(args.resourceId, args.startTime, args.endTime);
  },
};
