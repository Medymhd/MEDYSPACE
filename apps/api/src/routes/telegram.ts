import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { env } from "../env.js";
import { buildBrief, writeDailyNote } from "../memory/brief.js";

const HELP = [
  "MEDYSPACE Desk commands",
  "/status - what is waiting right now",
  "/checkin - write today's note",
  "/pending - drafts waiting for approval",
  "/approve <id> - approve a draft by its 8-character id",
  "/posts - recent social posts",
  "/help - this list",
].join("\n");

async function send(chatId: string, text: string): Promise<void> {
  if (!env.telegramToken) return;
  await fetch(`https://api.telegram.org/bot${env.telegramToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  }).catch(() => undefined);
}

function textOf(req: FastifyRequest): { chatId: string; text: string } | null {
  const body = (req.body ?? {}) as Record<string, any>;
  const message = body.message ?? body.edited_message;
  if (!message?.text || !message?.chat?.id) return null;
  return { chatId: String(message.chat.id), text: String(message.text).trim() };
}

export function telegramRoutes(app: FastifyInstance, db: PrismaClient): void {
  /** Telegram authenticates with the secret set at webhook registration. */
  app.post("/v1/telegram/webhook", async (req, reply) => {
    if (!env.telegramToken || !env.telegramSecret) {
      return reply.status(404).send({ ok: false });
    }
    const provided = req.headers["x-telegram-bot-api-secret-token"];
    const secret = Array.isArray(provided) ? provided[0] : provided;
    if (!secret || !constantTimeEqual(secret, env.telegramSecret)) {
      return reply.status(401).send({ ok: false });
    }

    const message = textOf(req);
    if (!message) return reply.send({ ok: true });
    const { chatId, text } = message;

    if (!env.telegramAllowed.includes(chatId)) {
      await send(chatId, "This chat is not on the Desk allowlist.");
      return reply.send({ ok: true });
    }

    const workspaceId = env.telegramWorkspace;
    if (!workspaceId) {
      await send(chatId, "TELEGRAM_WORKSPACE_ID is not set on the API.");
      return reply.send({ ok: true });
    }

    const [command, ...rest] = text.split(/\s+/);
    const argument = rest.join(" ").trim();

    if (command === "/start" || command === "/help") {
      await send(chatId, HELP);
      return reply.send({ ok: true });
    }

    if (command === "/status") {
      const { lines } = await buildBrief(db, workspaceId);
      await send(chatId, lines.join("\n"));
      return reply.send({ ok: true });
    }

    if (command === "/checkin") {
      const { lines } = await buildBrief(db, workspaceId);
      await writeDailyNote(db, workspaceId, lines.join("\n"));
      await send(chatId, `${lines.join("\n")}\n\nSaved to today's note.`);
      return reply.send({ ok: true });
    }

    if (command === "/pending") {
      const rows = await db.deskDraft.findMany({
        where: { workspaceId, status: "pending" },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, subject: true, channel: true },
      });
      if (rows.length === 0) {
        await send(chatId, "No drafts waiting.");
      } else {
        const list = rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} - ${row.subject ?? "(no subject)"} [${row.channel}]`);
        await send(chatId, `${rows.length} pending:\n${list.join("\n")}\n\nApprove with /approve <id>`);
      }
      return reply.send({ ok: true });
    }

    if (command === "/approve") {
      const key = argument.toLowerCase();
      if (!key) {
        await send(chatId, "Usage: /approve <8-character id from /pending>");
        return reply.send({ ok: true });
      }
      const rows = await db.deskDraft.findMany({
        where: { workspaceId, status: "pending" },
        select: { id: true, subject: true },
      });
      const match = rows.find((row) => row.id.toLowerCase().startsWith(key));
      if (!match) {
        await send(chatId, "No pending draft matches that id.");
        return reply.send({ ok: true });
      }
      await db.deskDraft.update({
        where: { id: match.id },
        data: { status: "approved", reviewedAt: new Date(), reviewedBy: "telegram" },
      });
      await send(chatId, `Approved: ${match.subject ?? match.id.slice(0, 8)}.\nNothing sends until a channel is connected.`);
      return reply.send({ ok: true });
    }

    if (command === "/posts") {
      const rows = await db.socialPost.findMany({
        where: { workspaceId },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { status: true, body: true, platforms: true },
      });
      if (rows.length === 0) {
        await send(chatId, "No social posts yet.");
      } else {
        const list = rows.map(
          (row, index) => `${index + 1}. [${row.status}] ${row.platforms.join("/")} - ${row.body.slice(0, 60)}`
        );
        await send(chatId, list.join("\n"));
      }
      return reply.send({ ok: true });
    }

    await send(chatId, `Unknown command.\n\n${HELP}`);
    return reply.send({ ok: true });
  });
}
