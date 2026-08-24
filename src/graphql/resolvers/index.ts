import { DateTimeResolver } from "graphql-scalars";
import { Query } from "./query.js";
import { Mutation } from "./mutation.js";
import { ResourceType, BookingType } from "./types.js";

export const resolvers = {
  DateTime: DateTimeResolver,
  Query,
  Mutation,
  Resource: ResourceType,
  Booking: BookingType,
};
