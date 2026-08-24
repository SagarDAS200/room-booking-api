import { loadFilesSync } from "@graphql-tools/load-files";
import { mergeTypeDefs } from "@graphql-tools/merge";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const typedefsArray = loadFilesSync(path.join(__dirname, "*.graphql"));

export const typeDefs = mergeTypeDefs(typedefsArray);
