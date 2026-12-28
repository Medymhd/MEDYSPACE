import { logger } from "@app/observability";

const log = logger({ svc: "medydesk-api" });

function requireEnv(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) {
    log.error(`missing required env ${name}`, { env: name });
    throw new Error(`missing required env: ${name}`);
  }
  return v;
}

export const env = {
  port: Number(process.env.PORT ?? 8787),
  nodeEnv: process.env.NODE_ENV ?? "development",
  databaseUrl: requireEnv("DATABASE_URL", "postgresql://App:App@localhost:5432/App"),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  jwtSecret: requireEnv("JWT_SECRET", "App-dev-secret-do-not-use-in-prod"),
  secretMasterKey: requireEnv(
    "SECRET_MASTER_KEY",
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  ),
  /** Public origin clients dial for websocket endpoints (wss behind TLS in prod). */
  publicUrl: process.env.PUBLIC_URL ?? "http://localhost:8787",
  /** HMAC secret for short-lived STT relay session tokens. */
  relayHmacSecret: requireEnv("RELAY_HMAC_SECRET", "App-dev-relay-secret-do-not-use-in-prod"),
  /** Dev-only email bootstrap. Must stay off in production. */
  devAuth: process.env.DEV_AUTH === "true",
  /** Comma-separated browser origins allowed to call the API. */
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3020,http://localhost:5174,https://medyspace.co.ke,https://www.medyspace.co.ke,https://desk.medyspace.co.ke")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  /** Emails allowed to claim the first password through the bootstrap endpoint. */
  allowedEmails: (process.env.DESK_ALLOWED_EMAILS ?? "medyspaces@gmail.com,hemedymhd@gmail.com")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
  /** One-time secret required by POST /v1/auth/bootstrap. */
  bootstrapToken: process.env.BOOTSTRAP_TOKEN ?? "",
  /** Resend key. When absent, the Desk reports email as not connected. */
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "MEDYSPACE <hello@medyspace.co.ke>",
  emailReplyTo: process.env.EMAIL_REPLY_TO?.trim() || "hello@medyspace.co.ke",
  /** Resend webhook signing secret (whsec_...). Empty keeps the events endpoint dormant. */
  resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET ?? "",
  /** Shared secret for the scheduler's publish-due call. */
  cronSecret: process.env.CRON_SECRET ?? "",
  /** Secret the marketing site sends when capturing an enquiry. */
  intakeSecret: process.env.INTAKE_SECRET ?? "",
  intakeWorkspace: process.env.INTAKE_WORKSPACE_ID ?? "",
  /** Telegram control bot. Empty token disables the webhook. */
  telegramToken: process.env.TELEGRAM_BOT_TOKEN ?? "",
  telegramSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? "",
  telegramAllowed: (process.env.TELEGRAM_ALLOWED_CHATS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  telegramWorkspace: process.env.TELEGRAM_WORKSPACE_ID ?? "",
  /** Free-tier LLM keys for drafting. Groq first, Gemini as fallback. */
  groqApiKey: process.env.GROQ_API_KEY ?? "",
  groqModel: process.env.GROQ_MODEL ?? "qwen/qwen3.8-27b",
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.8-flash",
  openrouterApiKey: process.env.OPENROUTER_API_KEY ?? "",
  openrouterModel: process.env.OPENROUTER_MODEL ?? "google/gemma-4-31b-it:free",
  /** Meta (Facebook Page + Instagram Business) OAuth app. Empty disables OAuth connect. */
  metaAppId: process.env.META_APP_ID ?? "",
  metaAppSecret: process.env.META_APP_SECRET ?? "",
  metaRedirectUri: process.env.META_REDIRECT_URI ?? "",
  /** TikTok Login Kit + Content Posting app. Empty disables OAuth connect. */
  tiktokClientKey: process.env.TIKTOK_CLIENT_KEY ?? "",
  tiktokClientSecret: process.env.TIKTOK_CLIENT_SECRET ?? "",
  tiktokRedirectUri: process.env.TIKTOK_REDIRECT_URI ?? "",
  /** Where OAuth callbacks send the browser back to (defaults to the Desk PWA). */
  socialOAuthReturnUrl: process.env.SOCIAL_OAUTH_RETURN_URL ?? "",
  /** Meta webhook verification token for comments/DMs ingestion. */
  metaWebhookVerifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN ?? "",
  /** Optional shared secret for TikTok webhook ingestion. */
  tiktokWebhookSecret: process.env.TIKTOK_WEBHOOK_SECRET ?? "",
  /** Optional Google OAuth app for Business Profile + Search Console visibility. */
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  googleRedirectUri: process.env.GOOGLE_REDIRECT_URI ?? "",
} as const;

if (env.nodeEnv === "production") {
  const weak: string[] = [];
  if (env.jwtSecret === "App-dev-secret-do-not-use-in-prod" || env.jwtSecret.length < 32) weak.push("JWT_SECRET");
  if (env.relayHmacSecret === "App-dev-relay-secret-do-not-use-in-prod" || env.relayHmacSecret.length < 32)
    weak.push("RELAY_HMAC_SECRET");
  if (env.secretMasterKey === "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
    weak.push("SECRET_MASTER_KEY");
  if (weak.length > 0) {
    throw new Error(`refusing to start in production with default secrets: ${weak.join(", ")}`);
  }
}


