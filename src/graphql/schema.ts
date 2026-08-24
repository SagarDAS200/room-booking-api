import { makeExecutableSchema } from "@graphql-tools/schema";
import { typeDefs } from "./schema/index.js";
import { resolvers } from "./resolvers/index.js";

export const schema = makeExecutableSchema({ typeDefs, resolvers });
