import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";

export interface WorkspaceRequestContext {
  workspaceId: string;
  db: PrismaClient;
}

/** Per-request workspace context used to resolve BYOK credentials at call time. */
export const workspaceContext = new AsyncLocalStorage<WorkspaceRequestContext>();

export function currentWorkspaceContext(): WorkspaceRequestContext | undefined {
  return workspaceContext.getStore();
}
