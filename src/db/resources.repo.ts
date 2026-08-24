import type { Resource } from "@prisma/client";
import { prisma } from "./prisma.js";
import { notFoundError } from "../lib/errors.js";

export interface CreateResourceInput {
  name: string;
  capacity: number;
}

export async function createResource(input: CreateResourceInput): Promise<Resource> {
  return prisma.resource.create({ data: input });
}

export async function listResources(): Promise<Resource[]> {
  return prisma.resource.findMany({ orderBy: { name: "asc" } });
}

export async function getResourceById(id: string): Promise<Resource> {
  const resource = await prisma.resource.findUnique({ where: { id } });
  if (!resource) throw notFoundError("Resource", id);
  return resource;
}
