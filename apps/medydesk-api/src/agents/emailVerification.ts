/**
 * Pre-send email verification and role/free-mail screening.
 *
 * Cold outreach must never send to an address that was merely guessed from a
 * listing. Before a cold/follow-up draft can leave the system we check:
 *  - syntax and common typo domains
 *  - automated / no-reply / disposable senders
 *  - generic role inboxes without website/observation evidence
 *  - free-mail addresses without website/observation evidence
 *  - foreign ccTLD mismatch for Kenya-targeted leads
 *  - DNS MX records (and, when port 25 is available, an SMTP RCPT probe)
 *
 * Replies are exempt from the role/free-mail strictness because the person
 * already wrote from that address.
 */
import { resolveMx } from "node:dns/promises";
import net from "node:net";

export interface EmailVerificationInput {
  email?: string | null;
  business?: string | null;
  website?: string | null;
  area?: string | null;
  country?: string | null;
  source?: string | null;
  verified?: string | null;
}

export interface EmailVerificationResult {
  ok: boolean;
  reason: string;
  email: string;
  domain: string;
  hint?: string;
  checkedAt: string;
  observed: boolean;
  mxChecked?: boolean;
  smtpProbe?: "accepted" | "rejected" | "unknown" | "skipped";
}

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const TYPO_DOMAINS: Record<string, string> = {
  "gail.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "icloud.con": "icloud.com",
};

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.info", "sharklasers.com", "10minutemail.com",
  "tempmail.com", "temp-mail.org", "throwawaymail.com", "yopmail.com", "trashmail.com", "getnada.com",
  "dispostable.com", "maildrop.cc", "fakeinbox.com", "mintemail.com", "spamgourmet.com", "mohmal.com",
]);

const FREE_MAIL_HOSTS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "yahoo.co.ke", "ymail.com", "rocketmail.com",
  "hotmail.com", "hotmail.co.uk", "outlook.com", "outlook.ke", "live.com", "msn.com", "icloud.com",
  "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "mail.com", "zoho.com", "gmx.com",
  "gmx.net", "yandex.com", "yandex.ru", "rediffmail.com",
]);

const AUTOMATED_LOCAL = /^(?:no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse|bounces?|notifications?|alerts?|system|auto-?reply|autoresponder)(?:[+._-].*)?$/i;

const GENERIC_ROLE_LOCALS = new Set([
  "info", "contact", "contacts", "hello", "hi", "admin", "administrator", "sales", "support", "help",
  "bookings", "booking", "reception", "office", "enquiries", "enquiry", "inquiries", "inquiry", "mail",
  "email", "team", "care", "customercare", "orders", "order", "service", "services", "frontdesk",
  "appointments", "appointment", "marketing", "accounts", "billing", "buy", "move", "pharma", "tools",
  "radio", "careers", "jobs", "hr", "procurement", "tenders", "properties", "property", "rentals",
]);

const GLOBAL_CC_TLDS = new Set(["ke", "io", "co", "me", "ai", "tv", "cc"]);

const KENYA_AREA_RE = /\b(kenya|nairobi|mombasa|kisumu|nakuru|eldoret|thika|westlands|kilimani|karen|lavington|parklands|kileleshwa|runda|gigiri|riverside|ngara|ruiru|kiambu|machakos|kajiado|nyali|bamburi)\b/i;

export function isGenericRoleLocal(localPart: string): boolean {
  const base = String(localPart ?? "").toLowerCase().split("+")[0] ?? "";
  return GENERIC_ROLE_LOCALS.has(base);
}

export function emailHintForReason(reason: string): string {
  switch (reason) {
    case "syntax":
      return "Enter a valid email address.";
    case "typo_domain":
      return "This email domain looks like a typo.";
    case "automated_sender":
      return "Automated/no-reply addresses cannot be used for outreach.";
    case "disposable":
      return "Disposable email addresses cannot be used for outreach.";
    case "unverified_role_inbox":
      return "Generic role inbox was not verified on the business website. Use a named contact, or reach this business by phone/WhatsApp.";
    case "unverified_free_mail":
      return "Free-mail address was not observed on the business website. Verify it manually or use a business-domain contact.";
    case "foreign_domain":
      return "Email domain does not match the Kenyan business location.";
    case "no_mx":
      return "This email domain has no mail server (MX record).";
    case "dns_error":
      return "Could not verify this email domain's mail server.";
    case "mailbox_rejected":
      return "The recipient mail server rejected this mailbox.";
    default:
      return "This email address could not be verified.";
  }
}

function extractDomain(website?: string | null): string {
  const raw = String(website ?? "").trim().toLowerCase();
  if (!raw) return "";
  try {
    const url = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function websiteMatchesDomain(website: string | null | undefined, domain: string): boolean {
  const site = extractDomain(website);
  if (!site || !domain) return false;
  return site === domain || domain.endsWith(`.${site}`) || site.endsWith(`.${domain}`);
}

function isObservedEvidence(input: EmailVerificationInput): boolean {
  const verified = String(input.verified ?? "").trim().toLowerCase();
  const source = String(input.source ?? "").trim().toLowerCase();
  return (
    ["observed", "site_fetch", "verified", "website", "contact_page", "site_observed", "manual_verified"].includes(verified) ||
    ["site_fetch", "website", "contact_page", "site_observed", "manual_verified"].includes(source)
  );
}

function baseResult(input: EmailVerificationInput): { email: string; local: string; domain: string; observed: boolean } {
  const email = String(input.email ?? "").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  const local = at > 0 ? email.slice(0, at) : "";
  const domain = at > 0 ? email.slice(at + 1) : "";
  return { email, local, domain, observed: isObservedEvidence(input) };
}

function fail(input: EmailVerificationInput, reason: string, extra: Partial<EmailVerificationResult> = {}): EmailVerificationResult {
  const { email, domain, observed } = baseResult(input);
  return {
    ok: false,
    reason,
    email,
    domain,
    hint: emailHintForReason(reason),
    checkedAt: new Date().toISOString(),
    observed,
    ...extra,
  };
}

function pass(input: EmailVerificationInput, extra: Partial<EmailVerificationResult>): EmailVerificationResult {
  const { email, domain, observed } = baseResult(input);
  return {
    ok: true,
    reason: "ok",
    email,
    domain,
    checkedAt: new Date().toISOString(),
    observed,
    ...extra,
  };
}

/**
 * Synchronous screening (no DNS). Used in lead promotion/targeting and tests.
 */
export function screenOutreachEmail(input: EmailVerificationInput): EmailVerificationResult {
  const { email, local, domain, observed } = baseResult(input);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return fail(input, "syntax");
  if (TYPO_DOMAINS[domain]) return fail(input, "typo_domain");
  if (DISPOSABLE_DOMAINS.has(domain)) return fail(input, "disposable");
  if (AUTOMATED_LOCAL.test(local)) return fail(input, "automated_sender");

  const country = String(input.country ?? "").trim().toUpperCase();
  const kenya = country === "KE" || (!country && KENYA_AREA_RE.test(String(input.area ?? "")));
  if (kenya && !observed) {
    const tld = domain.split(".").pop() ?? "";
    if (tld.length === 2 && !GLOBAL_CC_TLDS.has(tld)) return fail(input, "foreign_domain");
  }

  if (FREE_MAIL_HOSTS.has(domain) && !observed) return fail(input, "unverified_free_mail");

  if (isGenericRoleLocal(local) && !observed && !websiteMatchesDomain(input.website, domain)) {
    return fail(input, "unverified_role_inbox");
  }

  return pass(input, { mxChecked: false, smtpProbe: "skipped" });
}

const mxCache = new Map<string, { ok: boolean; hosts: string[]; expiresAt: number; error?: string }>();
const MX_TTL_MS = 6 * 60 * 60 * 1000;

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function lookupMx(domain: string): Promise<{ ok: boolean; hosts: string[]; error?: string }> {
  const cached = mxCache.get(domain);
  if (cached && cached.expiresAt > Date.now()) return cached;
  try {
    const records = await withTimeout(resolveMx(domain), 4500, []);
    const hosts = records
      .filter((r) => r.exchange)
      .sort((a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0))
      .map((r) => String(r.exchange).replace(/\.$/, ""));
    const result = { ok: hosts.length > 0, hosts, expiresAt: Date.now() + MX_TTL_MS, ...(hosts.length ? {} : { error: "no_mx" }) };
    mxCache.set(domain, result);
    return result;
  } catch (error) {
    const code = String((error as { code?: string })?.code ?? "").toUpperCase();
    if (code === "ENOTFOUND" || code === "ENODATA") {
      const result = { ok: false, hosts: [], expiresAt: Date.now() + 10 * 60 * 1000, error: "no_mx" };
      mxCache.set(domain, result);
      return result;
    }
    return { ok: false, hosts: [], error: "dns_error" };
  }
}

function smtpProbe(mxHost: string, email: string): Promise<"accepted" | "rejected" | "unknown"> {
  if (String(process.env.EMAIL_SMTP_VERIFY ?? "true").toLowerCase() === "false") return Promise.resolve("unknown");
  return new Promise((resolve) => {
    let settled = false;
    let stage = 0;
    let buffer = "";
    const socket = net.createConnection({ host: mxHost, port: 25 });
    const finish = (result: "accepted" | "rejected" | "unknown") => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(result);
    };
    const timer = setTimeout(() => finish("unknown"), 3500);
    const onLine = (line: string) => {
      const code = Number(line.slice(0, 3));
      if (!Number.isFinite(code)) return;
      if (stage === 0 && code >= 200 && code < 400) {
        stage = 1;
        socket.write("EHLO verify.medyspace.co.ke\r\n");
      } else if (stage === 1 && code >= 200 && code < 400) {
        stage = 2;
        socket.write("MAIL FROM:<verify@medyspace.co.ke>\r\n");
      } else if (stage === 2 && code >= 200 && code < 400) {
        stage = 3;
        socket.write(`RCPT TO:<${email}>\r\n`);
      } else if (stage === 3) {
        clearTimeout(timer);
        if (code >= 200 && code < 400) finish("accepted");
        else if (code >= 500) finish("rejected");
        else finish("unknown");
      } else if (code >= 500) {
        clearTimeout(timer);
        finish("unknown");
      }
    };
    socket.setTimeout(3200, () => finish("unknown"));
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (/^\d{3} /.test(line)) onLine(line);
      }
    });
    socket.on("error", () => { clearTimeout(timer); finish("unknown"); });
  });
}

export async function verifyOutreachEmail(
  input: EmailVerificationInput,
  opts: { skipNetwork?: boolean } = {},
): Promise<EmailVerificationResult> {
  const screened = screenOutreachEmail(input);
  if (!screened.ok) return screened;
  if (opts.skipNetwork) return pass(input, { mxChecked: false, smtpProbe: "skipped" });

  const mx = await lookupMx(screened.domain);
  if (!mx.ok) return fail(input, mx.error === "no_mx" ? "no_mx" : "dns_error", { mxChecked: true });

  const host = mx.hosts[0];
  let probe: "accepted" | "rejected" | "unknown" = "unknown";
  if (host) probe = await smtpProbe(host, screened.email);
  if (probe === "rejected") return fail(input, "mailbox_rejected", { mxChecked: true, smtpProbe: probe });
  return pass(input, { mxChecked: true, smtpProbe: probe });
}

export function clearEmailVerificationCaches(): void {
  mxCache.clear();
}

export interface LeadVerificationSource {
  email?: string | null;
  business?: string | null;
  website?: string | null;
  area?: string | null;
  source?: string | null;
  qualificationJson?: unknown;
}

/** Derive verification input from the lead + its stored recon metadata. */
export function emailVerificationInputForLead(lead: LeadVerificationSource): EmailVerificationInput {
  const qualification = typeof lead.qualificationJson === "object" && lead.qualificationJson !== null && !Array.isArray(lead.qualificationJson)
    ? (lead.qualificationJson as Record<string, unknown>)
    : {};
  const recon = typeof qualification.recon === "object" && qualification.recon !== null && !Array.isArray(qualification.recon)
    ? (qualification.recon as Record<string, unknown>)
    : {};
  const source = typeof recon.emailSource === "string" && recon.emailSource.trim()
    ? recon.emailSource.trim()
    : typeof recon.contactSource === "string" && recon.contactSource.trim()
      ? recon.contactSource.trim()
      : (String(lead.source ?? "") === "Email inbound" ? "inbound" : "");
  const verified = typeof recon.emailVerified === "string" && recon.emailVerified.trim()
    ? recon.emailVerified.trim()
    : typeof recon.contactVerified === "string" && recon.contactVerified.trim()
      ? recon.contactVerified.trim()
      : "";
  return {
    email: lead.email ?? null,
    business: lead.business ?? null,
    website: lead.website ?? null,
    area: lead.area ?? null,
    country: typeof recon.country === "string" ? recon.country : "",
    source,
    verified,
  };
}
