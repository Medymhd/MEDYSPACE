import { PrismaClient } from "@prisma/client";

const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

const SHARED = "73c77385-cd6d-48d2-bd37-ccccbc51aa8a";
const EMPTY = "f985b27a-9750-4462-8d71-6b2e99e0db89";
const EMAIL = "hemedymhd@gmail.com";

const user = await db.user.findUnique({ where: { email: EMAIL } });
if (!user) throw new Error(`no user ${EMAIL}`);

await db.workspaceMember.deleteMany({ where: { workspaceId: EMPTY } });
await db.workspace.deleteMany({ where: { id: EMPTY } });

const existing = await db.workspaceMember.findUnique({
  where: { workspaceId_userId: { workspaceId: SHARED, userId: user.id } },
});
if (!existing) {
  await db.workspaceMember.create({
    data: { workspaceId: SHARED, userId: user.id, role: "owner" },
  });
}

const members = await db.workspaceMember.findMany({ where: { workspaceId: SHARED } });
console.log(
  JSON.stringify({
    sharedWorkspace: SHARED,
    removed: EMPTY,
    members: members.length,
  })
);
await db.$disconnect();
