import { pathToFileURL } from "node:url";
import { env } from "./env.js";
import { prisma } from "./db.js";
import { buildDeskApp } from "./deskApp.js";
import { logger } from "@app/observability";

const log = logger({ svc: "desk-api" });

async function main(): Promise<void> {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    log.info("database connected");
  } catch (e) {
    log.error("database connection failed", { error: String(e) });
  }

  const app = await buildDeskApp();
  const port = env.port;
  const host = "0.0.0.0";
  await app.listen({ port, host });
  log.info(`MedyDesk API listening on http://${host}:${port}`, { port });

  const shutdown = async (signal: string) => {
    log.info(`received ${signal}, shutting down`);
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}

export { buildDeskApp };
