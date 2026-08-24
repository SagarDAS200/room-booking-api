import {
  cancelBooking,
  createBooking,
  deleteBooking,
  rescheduleBooking,
} from "../../db/bookings.repo.js";
import { createResource } from "../../db/resources.repo.js";
import type { GraphQLContext } from "../context.js";

export const Mutation = {
  createResource: async (
    _parent: unknown,
    args: { input: { name: string; capacity: number } },
    _ctx: GraphQLContext
  ) => {
    return createResource(args.input);
  },

  createBooking: async (
    _parent: unknown,
    args: { input: { resourceId: string; title: string; startTime: Date; endTime: Date } },
    _ctx: GraphQLContext
  ) => {
    return createBooking(args.input);
  },

  rescheduleBooking: async (
    _parent: unknown,
    args: { input: { bookingId: string; startTime: Date; endTime: Date } },
    _ctx: GraphQLContext
  ) => {
    return rescheduleBooking(args.input);
  },

  cancelBooking: async (_parent: unknown, args: { id: string }, _ctx: GraphQLContext) => {
    return cancelBooking(args.id);
  },

  deleteBooking: async (_parent: unknown, args: { id: string }, _ctx: GraphQLContext) => {
    return deleteBooking(args.id);
  },
};
