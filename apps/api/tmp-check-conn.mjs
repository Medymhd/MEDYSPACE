import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
try {
  const n = await db.user.count();
  console.log("connected users=" + n);
} catch (error) {
  console.log("ERR " + String(error.message).split("\n")[0]);
} finally {
  await db.$disconnect();
}
