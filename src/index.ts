import { createYoga } from "graphql-yoga";
import { schema } from "./graphql/schema.js";
import { createContext } from "./graphql/context.js";

const yoga = createYoga({
  schema,
  context: createContext,
  graphqlEndpoint: "/graphql",
  landingPage: false,
});

const port = Number(process.env.PORT ?? 4000);

Bun.serve({
  port,
  fetch: yoga.fetch,
});

// eslint-disable-next-line no-console
console.log(`🚀 Room Booking API ready at http://localhost:${port}/graphql`);
