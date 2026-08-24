import type { Booking } from "@prisma/client";
import { encodeCursor } from "../../db/bookings.repo.js";

export function toBookingConnection(page: {
  items: Booking[];
  hasNextPage: boolean;
  endCursor: string | null;
}) {
  return {
    edges: page.items.map((node) => ({ cursor: encodeCursor(node.id), node })),
    pageInfo: {
      hasNextPage: page.hasNextPage,
      endCursor: page.endCursor,
    },
  };
}
