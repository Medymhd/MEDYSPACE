/**
 * Closing workflow routes.
 *
 * Standard closing path after scope confirmation:
 *   confirm scope -> draft quotation + service agreement -> issue secure client
 *   portal token -> send quote / contract / asset request via Resend -> client
 *   uploads assets, reviews approved concept preview and e-signs in the portal.
 *
 * Guardrails:
 *  - Quotation/contract emails are blocked until scope is confirmed.
 *  - Opted-out/bounced/complained/unsubscribed leads are never emailed.
 *  - Portal tokens are random 192-bit values; only their SHA-256 hash is stored.
 *  - Tokens expire (default 14 days) and expose only the matching lead's data.
 *  - Payment is a link/instructions field; no card data is ever stored here.
 *  - Contract templates still need review by a Kenyan advocate before broad use.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { env } from "../env.js";
import { resendSender, type EmailSender } from "../integrations/resend.js";
import { prepareUploadImage } from "@app/ai-runtime";
import { loadProfile } from "../agents/profile.js";
import { appendStageHistory } from "../agents/lifecycle.js";
import { appendComplianceFooter, buildFromHeader, recordSendingUse, selectSendingSender } from "../agents/sendingIdentity.js";
import { renderContractHtml, renderQuotationHtml } from "./documents.js";
import { isVideoUpload, prepareUploadVideo } from "../concepts/videoAssets.js";

type Json = Record<string, unknown>;

const PACKAGE_PRICES: Record<string, number> = { landing: 30000, starter: 45000, growth: 75000 };
const CARE_PLANS = new Set(["essential", "landing_lite", "none"]);
const PACKAGE_KEYS = new Set(["landing", "starter", "growth"]);
const CLOSING_STATUSES = new Set(["collecting_assets", "scope_confirmed", "quote_ready", "quote_sent", "contract_ready", "contract_sent", "signed", "won", "lost"]);

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}
function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}
function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const q = queryOf(req);
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}
function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function asRecord(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
function issueToken(): string {
  return randomBytes(24).toString("base64url");
}
function newDocumentNumber(prefix: string): string {
  const year = new Date().getFullYear();
  return `MEDY-${prefix}-${year}-${randomInt(100, 999)}`;
}
function portalBaseUrl(): string {
  return `${env.publicUrl.replace(/\/+$/, "")}/client/portal`;
}
function closingLeadId(req: FastifyRequest): string {
  return String((req.params as { leadId?: string })?.leadId ?? "").trim();
}
function portalTokenFrom(req: FastifyRequest): string {
  return String((req.params as { token?: string })?.token ?? "").trim();
}
function money(value: number): string {
  return Math.round(value).toLocaleString("en-KE");
}

function closingSelect() {
  return {
    id: true, workspaceId: true, leadId: true, status: true, packageKey: true, carePlan: true,
    fee: true, timelineWeeks: true, projectName: true, notes: true, scopeJson: true,
    quoteNumber: true, agreementNumber: true, quoteHtml: true, contractHtml: true, portalTokenHash: true,
    scopeConfirmedAt: true, quoteSentAt: true,
    contractSentAt: true, assetsRequestedAt: true, signedAt: true, signedByName: true,
    signedByEmail: true, signatureJson: true, depositPct: true, paymentInstructions: true,
    paymentLink: true, auditJson: true, portalTokenIssuedAt: true, portalTokenExpiresAt: true,
    createdAt: true, updatedAt: true,
  } as const;
}

function serializeClosing(row: Record<string, unknown>) {
  const now = Date.now();
  const expiresAt = row.portalTokenExpiresAt instanceof Date ? row.portalTokenExpiresAt : null;
  const issuedAt = row.portalTokenIssuedAt instanceof Date ? row.portalTokenIssuedAt : null;
  const tokenActive = Boolean(expiresAt && expiresAt.getTime() > now);
  void issuedAt;
  return {
    id: row.id, leadId: row.leadId, status: row.status, packageKey: row.packageKey, carePlan: row.carePlan,
    fee: row.fee ?? null, timelineWeeks: row.timelineWeeks ?? null, projectName: row.projectName ?? null,
    notes: row.notes ?? null, scopeJson: row.scopeJson ?? {},
    quoteNumber: row.quoteNumber, agreementNumber: row.agreementNumber,
    hasQuote: Boolean(String(row.quoteHtml ?? "").length),
    hasContract: Boolean(String(row.contractHtml ?? "").length),
    portalTokenActive: tokenActive,
    portalTokenIssuedAt: issuedAt ? issuedAt.toISOString() : null,
    portalTokenExpiresAt: expiresAt ? expiresAt.toISOString() : null,
    scopeConfirmedAt: row.scopeConfirmedAt ? new Date(row.scopeConfirmedAt as string | Date).toISOString() : null,
    quoteSentAt: row.quoteSentAt ? new Date(row.quoteSentAt as string | Date).toISOString() : null,
    contractSentAt: row.contractSentAt ? new Date(row.contractSentAt as string | Date).toISOString() : null,
    assetsRequestedAt: row.assetsRequestedAt ? new Date(row.assetsRequestedAt as string | Date).toISOString() : null,
    signedAt: row.signedAt ? new Date(row.signedAt as string | Date).toISOString() : null,
    signedByName: row.signedByName ?? null,
    signedByEmail: row.signedByEmail ?? null,
    signatureJson: row.signatureJson ?? {},
    depositPct: 50,
    paymentInstructions: row.paymentInstructions ?? null,
    paymentLink: row.paymentLink ?? null,
    audit: Array.isArray(row.auditJson) ? row.auditJson : [],
    createdAt: row.createdAt ? new Date(row.createdAt as string | Date).toISOString() : null,
    updatedAt: row.updatedAt ? new Date(row.updatedAt as string | Date).toISOString() : null,
  };
}

function appendAudit(existing: unknown, event: string, actor: string, detail?: unknown): Json[] {
  const list = asArray(existing).filter((v): v is Json => typeof v === "object" && v !== null);
  const next = [...list, { at: new Date().toISOString(), event, actor, ...(detail !== undefined ? { detail } : {}) }];
  return next.slice(-120);
}

async function renderDocs(db: PrismaClient, workspaceId: string, lead: Json, closing: { packageKey: string; carePlan: string; fee: number | null; timelineWeeks: string | null; projectName: string | null; notes: string | null; quoteNumber: string; agreementNumber: string; scopeJson: unknown }) {
  const profile = await loadProfile(db, workspaceId);
  const packageKey = PACKAGE_KEYS.has(closing.packageKey) ? closing.packageKey : "starter";
  const carePlan = CARE_PLANS.has(closing.carePlan) ? closing.carePlan : "essential";
  const basePrice = PACKAGE_PRICES[packageKey] ?? 45000;
  const fee = closing.fee != null && Number.isFinite(closing.fee) ? Math.max(0, Math.round(closing.fee)) : null;
  const addonsAmount = fee != null ? Math.max(0, fee - basePrice) : 0;
  const scope = asRecord(closing.scopeJson);
  const quoteHtml = renderQuotationHtml({
    lead,
    profile,
    packageKey,
    carePlan,
    quoteNumber: closing.quoteNumber,
    projectName: closing.projectName ?? undefined,
    addonsAmount,
    addonsNote: fee != null ? "Adjusted scope fee confirmed for this engagement" : "Extra pages, copywriting, integrations or migration",
    notes: closing.notes ?? (typeof scope.notes === "string" ? scope.notes : undefined),
  });
  const contractHtml = renderContractHtml({
    lead,
    profile,
    packageKey,
    agreementNumber: closing.agreementNumber,
    quotationNumber: closing.quoteNumber,
    fee: fee ?? undefined,
    timelineWeeks: closing.timelineWeeks ?? undefined,
  });
  return { quoteHtml, contractHtml };
}

function leadEmailBlocked(lead: Record<string, unknown>): string | null {
  if (lead.optOut === true) return "lead_opted_out";
  if (lead.demoted === true) return "lead_demoted";
  const status = String(lead.emailStatus ?? "").toLowerCase();
  if (["bounced", "complained", "failed", "suppressed"].includes(status)) return `email_${status}`;
  const email = str(lead.email, 320);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "lead_email_missing";
  return null;
}

async function ensureClosing(db: PrismaClient, workspaceId: string, lead: Json) {
  const leadId = String(lead.id);
  const existing = await db.deskClosing.findUnique({ where: { workspaceId_leadId: { workspaceId, leadId } }, select: closingSelect() });
  if (existing) return existing;
  const quoteNumber = newDocumentNumber("QUO");
  const agreementNumber = newDocumentNumber("AGR");
  const docs = await renderDocs(db, workspaceId, lead, {
    packageKey: "starter", carePlan: "essential", fee: null, timelineWeeks: null, projectName: null, notes: null, quoteNumber, agreementNumber, scopeJson: {},
  });
  return db.deskClosing.create({
    data: {
      workspaceId, leadId, quoteNumber, agreementNumber,
      quoteHtml: docs.quoteHtml, contractHtml: docs.contractHtml,
      auditJson: [{ at: new Date().toISOString(), event: "closing_created", actor: "owner" }] as never,
    },
    select: closingSelect(),
  });
}

async function tokenRow(db: PrismaClient, rawToken: string) {
  if (!rawToken || rawToken.length < 16) return null;
  const row = await db.deskClosing.findFirst({ where: { portalTokenHash: hashToken(rawToken) } });
  if (!row) return null;
  if (row.portalTokenExpiresAt && row.portalTokenExpiresAt.getTime() < Date.now()) return null;
  return row;
}

function publicPortalCss(): string {
  return `:root{--ink:#0c1626;--muted:#5b6778;--line:#dbe2ea;--accent:#0b5fff;--bg:#f4f6f9;--card:#ffffff;--ok:#166b3f;--warn:#8a4b00}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:Inter,Archivo,Arial,sans-serif;line-height:1.5}
main{max-width:920px;margin:0 auto;padding:28px 18px 60px}header{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap;margin-bottom:20px}
h1{font-size:28px;line-height:1.15;margin:4px 0 6px}h2{font-size:18px;margin:0 0 10px}h3{font-size:15px;margin:0 0 8px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px;margin-bottom:16px;box-shadow:0 4px 18px rgba(12,22,38,.04)}
.kicker{font-size:11px;text-transform:uppercase;letter-spacing:.09em;color:var(--muted);font-weight:700}
.small{font-size:13px;color:var(--muted)}.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.pill{display:inline-flex;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;background:#e8f0ff;color:#1848b8}
.pill--ok{background:#e4f6eb;color:var(--ok)}.pill--warn{background:#fff1dd;color:var(--warn)}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;border-radius:9px;padding:10px 14px;font-weight:700;font-size:14px;cursor:pointer;background:var(--accent);color:#fff;text-decoration:none}
button.secondary,.btn.secondary{background:#e9eef5;color:var(--ink)}button:disabled{opacity:.55;cursor:not-allowed}
input[type=text],input[type=email],select,textarea{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;font:inherit;background:#fff}
label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:8px 6px;border-bottom:1px solid var(--line);text-align:left}
iframe{width:100%;height:560px;border:1px solid var(--line);border-radius:10px;background:#fff}
.ok{color:var(--ok);font-weight:700}.err{color:#b42318;font-weight:700}.asset-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px}
.asset{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff}.asset img{width:100%;height:96px;object-fit:cover;display:block}.asset div{padding:6px 8px;font-size:11px;color:var(--muted);word-break:break-all}
footer{margin-top:24px;color:var(--muted);font-size:12px}`;
}

async function renderPortalHtml(db: PrismaClient, token: string, closing: Record<string, unknown>) {
  const workspaceId = String(closing.workspaceId);
  const leadId = String(closing.leadId);
  const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
  const project = await db.conceptProject.findFirst({
    where: { workspaceId, leadId, status: "approved", shareStatus: "approved_to_share" },
    orderBy: { approvedAt: "desc" },
    select: { id: true, title: true, artDirection: true, updatedAt: true },
  });
  const assets = await db.conceptAsset.findMany({
    where: { workspaceId, leadId }, orderBy: { createdAt: "desc" }, take: 24,
    select: { id: true, filename: true, kind: true, width: true, height: true, createdAt: true },
  });
  const business = lead?.business ?? "Client";
  const status = String(closing.status);
  const scopeConfirmed = Boolean(closing.scopeConfirmedAt);
  const hasQuote = String(closing.quoteHtml ?? "").length > 0;
  const hasContract = String(closing.contractHtml ?? "").length > 0;
  const signed = Boolean(closing.signedAt);
  const base = `${portalBaseUrl()}/${encodeURIComponent(token)}`;
  const paymentBits = String(closing.paymentInstructions ?? "").trim();
  const assetHtml = assets.length
    ? assets.map((a) => `<div class="asset">${a.kind === "video" ? `<video src="${base}/assets/${encodeURIComponent(a.id)}/content" muted loop playsinline controls></video>` : `<img src="${base}/assets/${encodeURIComponent(a.id)}/content" alt="${escapeHtml(a.filename)}">`}<div>${escapeHtml(a.kind)} · ${escapeHtml(a.filename)}</div></div>`).join("")
    : `<p class="small">No files uploaded yet.</p>`;

  return `<!doctype html>
<html lang="en-KE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(business)} · MEDYSPACE client portal</title>
<style>${publicPortalCss()}</style></head>
<body><main>
<header>
  <div><span class="kicker">MEDYSPACE · Client portal</span><h1>${escapeHtml(business)}</h1>
  <div class="row"><span class="pill ${signed ? "pill--ok" : scopeConfirmed ? "pill--ok" : "pill--warn"}">${signed ? "Signed" : scopeConfirmed ? "Scope confirmed" : "Collecting details & assets"}</span>
  <span class="small">Link for ${escapeHtml(str(lead?.contactName ?? lead?.email ?? "client"))} only. Do not forward.</span></div></div>
</header>

${project ? `<section class="card"><span class="kicker">Approved concept preview</span><h2>${escapeHtml(project.title)}</h2>
<p class="small">Approved to share with you. This is a concept direction; final scope and details are confirmed in the written quotation and agreement.</p>
<iframe src="${base}/preview" title="Approved concept preview" loading="lazy"></iframe>
<div class="row" style="margin-top:10px"><a class="btn secondary" href="${base}/preview" target="_blank" rel="noopener">Open preview in new tab</a></div></section>` : ""}

<section class="card">
  <span class="kicker">Step 1 · Upload your assets</span>
  <h2>Logo, photos and brand files</h2>
  <p class="small">Upload logos, photos and brand files (JPG, PNG, WebP or AVIF up to 8MB each) or short videos (MP4/WebM, max ~8MB). Images are validated, metadata-stripped and optimised to WebP. Files are used only for your website concept and build.</p>
  <label for="assetFiles">Choose files</label>
  <input id="assetFiles" type="file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm" multiple>
  <div class="row" style="margin-top:10px"><button type="button" id="uploadBtn">Upload files</button><span id="uploadStatus" class="small"></span></div>
  <h3 style="margin-top:18px">Uploaded files</h3>
  <div class="asset-list" id="assetList">${assetHtml}</div>
</section>

<section class="card">
  <span class="kicker">Step 2 · Review & sign</span>
  <h2>Quotation and service agreement</h2>
  <p class="small">Payment terms: <b>50% deposit to start and 50% balance on delivery</b>. Payment is by <b>bank transfer or M-PESA</b> only. Published guide rates are indicative; final fees, scope and payment terms are confirmed in the written quotation and signed agreement.</p>
  <div class="row">
    ${hasQuote ? `<a class="btn secondary" href="${base}/document/quote" target="_blank" rel="noopener">Open quotation (${escapeHtml(closing.quoteNumber)})</a>` : ""}
    ${hasContract ? `<a class="btn secondary" href="${base}/document/contract" target="_blank" rel="noopener">Open service agreement (${escapeHtml(closing.agreementNumber)})</a>` : ""}
  </div>
  ${signed ? `<p class="ok" style="margin-top:14px">Signed by ${escapeHtml(closing.signedByName ?? "")} (${escapeHtml(closing.signedByEmail ?? "")}) on ${escapeHtml(new Date(closing.signedAt as string | Date).toUTCString())}.</p>` : `
  <form id="signForm" style="margin-top:14px">
    <label for="signName">Full legal name</label><input id="signName" type="text" autocomplete="name" required>
    <label for="signEmail">Email</label><input id="signEmail" type="email" autocomplete="email" value="${escapeHtml(lead?.email ?? "")}" required>
    <label for="signKind">What are you signing?</label>
    <select id="signKind"><option value="both">Quotation and service agreement</option><option value="quote">Quotation only</option><option value="contract">Service agreement only</option></select>
    <label class="row" style="margin-top:12px;font-weight:500"><input id="signAgree" type="checkbox" required> <span>I have read the quotation and/or service agreement and agree to sign electronically. I understand a typed name is my electronic signature.</span></label>
    <div class="row" style="margin-top:12px"><button type="submit" id="signBtn" ${scopeConfirmed ? "" : "disabled"}>Sign electronically</button><span id="signStatus" class="small">${scopeConfirmed ? "" : "Signing opens once the scope is confirmed."}</span></div>
  </form>`}
</section>

<section class="card"><span class="kicker">Deposit &amp; payment</span><h2>How to pay</h2>
<p><b>50% deposit to start · 50% balance on delivery.</b> Pay by bank transfer or M-PESA only.</p>
${paymentBits ? `<p style="white-space:pre-wrap">${escapeHtml(paymentBits)}</p>` : `<p class="small">MEDYSPACE will confirm the bank transfer or M-PESA details in writing.</p>`}
<p class="small">NEVER send card numbers, bank passwords or M-PESA PINs by email. Confirm payment details with MEDYSPACE directly if anything looks different.</p></section>

<footer>MEDYSPACE · medyspace.co.ke · This portal link is private and expires. For help, reply to the email you received.</footer>
</main><script>
(function(){
  var token=${JSON.stringify(token)};
  var base=${JSON.stringify(base)};
  function readBase64(file){return new Promise(function(resolve,reject){var r=new FileReader();r.onload=function(){resolve(String(r.result||"").replace(/^data:[^;]+;base64,/i,""));};r.onerror=function(){reject(new Error("read_failed"));};r.readAsDataURL(file);});}
  var uploadBtn=document.getElementById("uploadBtn");
  if(uploadBtn){uploadBtn.addEventListener("click",async function(){
    var input=document.getElementById("assetFiles");var status=document.getElementById("uploadStatus");
    var files=Array.from(input.files||[]);if(!files.length){status.textContent="Choose at least one image.";return;}
    uploadBtn.disabled=true;var ok=0;var lastErr="";
    for(var i=0;i<files.length;i++){var f=files[i];status.textContent="Uploading "+(i+1)+" of "+files.length+"…";
      try{var b64=await readBase64(f);var isVid=/^video\//i.test(f.type)||/\.(mp4|webm)$/i.test(f.name);var kind=isVid?"video":(/logo/i.test(f.name)?"logo":"photo");
        var res=await fetch(base+"/assets",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({filename:f.name,kind:kind,base64:b64})});
        var body=await res.json().catch(function(){return null;});if(res.ok&&body&&body.asset){ok++;var list=document.getElementById("assetList");if(list.querySelector("p"))list.innerHTML="";var d=document.createElement("div");d.className="asset";var media=document.createElement(body.asset.kind==="video"?"video":"img");media.src=base+"/assets/"+encodeURIComponent(body.asset.id)+"/content";if(body.asset.kind==="video"){media.muted=true;media.loop=true;media.playsInline=true;media.controls=true;}else{media.alt=body.asset.filename;}var cap=document.createElement("div");cap.textContent=body.asset.kind+" · "+body.asset.filename;d.appendChild(media);d.appendChild(cap);list.prepend(d);}else{lastErr=(body&&body.error)||("http_"+res.status);}
      }catch(e){lastErr=String(e.message||e);}
    }
    uploadBtn.disabled=false;status.textContent=ok?("Uploaded "+ok+" file"+(ok===1?"":"s")+(lastErr?" · last error: "+lastErr:"")):("Upload failed: "+lastErr);
  });}
  var form=document.getElementById("signForm");
  if(form){form.addEventListener("submit",async function(ev){ev.preventDefault();var btn=document.getElementById("signBtn");var status=document.getElementById("signStatus");
    var payload={name:document.getElementById("signName").value.trim(),email:document.getElementById("signEmail").value.trim(),kind:document.getElementById("signKind").value,agree:document.getElementById("signAgree").checked};
    if(!payload.agree){status.textContent="Please tick the consent checkbox.";return;}
    btn.disabled=true;status.textContent="Signing…";
    try{var res=await fetch(base+"/sign",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});var body=await res.json().catch(function(){return null;});
      if(res.ok&&body&&body.ok){status.textContent="Signed. A confirmation has been recorded; refresh to see the signed status.";form.innerHTML='<p class="ok">Signed by '+payload.name+' on '+new Date(body.signedAt).toUTCString()+'.</p>';}
      else{btn.disabled=false;status.textContent="Could not sign: "+((body&&body.error)||("http_"+res.status));}
    }catch(e){btn.disabled=false;status.textContent="Could not sign: "+String(e.message||e);}
  });}
})();
</script></body></html>`;
}

function composeEmail(kind: string, lead: Json, closing: Record<string, unknown>, portalUrl: string, portalToken: string): { subject: string; text: string } {
  const business = str(lead.business, 160) || "there";
  const contact = str(lead.contactName, 80);
  const greeting = contact ? `Hi ${contact.split(/\s+/)[0]},` : "Hello,";
  const packageKey = String(closing.packageKey ?? "starter");
  const fee = closing.fee != null ? Number(closing.fee) : PACKAGE_PRICES[packageKey] ?? 45000;
  const deposit = Math.round((fee * 50) / 100);
  const quoteNo = String(closing.quoteNumber ?? "");
  const agrNo = String(closing.agreementNumber ?? "");
  const docUrl = (kind: string) => `${portalUrl}/document/${kind}`;
  if (kind === "assets") {
    return {
      subject: `A few assets for ${business}'s website`,
      text: `${greeting}\n\nThank you for confirming the direction. To tailor the website properly, please upload your logo, a few photos/brand files and any short video in the secure client portal:\n\n${portalUrl}\n\nAccepted: JPG, PNG, WebP or AVIF images (up to 8MB each) and short MP4/WebM videos (max ~8MB). If you do not have files ready, reply and we can work with a text/colour direction first.\n\nBest,\nMEDYSPACE`,
    };
  }
  if (kind === "deposit") {
    return {
      subject: `Deposit instructions for ${business} · ${agrNo}`,
      text: `${greeting}\n\nAs we are ready to start, the deposit for ${business} is KES ${money(deposit)} (50% of the KES ${money(fee)} project fee). The remaining 50% (KES ${money(fee - deposit)}) is payable on delivery.\n\nPayment is by bank transfer or M-PESA only. Open your secure portal for the payment instructions:\n${portalUrl}\n\nOnce payment is received we will confirm the kick-off and timeline in writing.\n\nBest,\nMEDYSPACE`,
    };
  }
  if (kind === "contract") {
    return {
      subject: `Service agreement for ${business} · ${agrNo}`,
      text: `${greeting}\n\nThe service agreement for ${business} (${agrNo}) is ready for review and electronic signature in your secure portal:\n\n${docUrl("contract")}\n\nPortal overview (quote, preview and asset upload):\n${portalUrl}\n\nPlease review the scope, fee and payment schedule first. Standard terms are a 50% deposit to start and 50% on delivery, paid by bank transfer or M-PESA. Published guide rates are indicative; the agreed fee and scope in the written agreement apply. If you would like any changes, reply to this email before signing.\n\nBest,\nMEDYSPACE`,
    };
  }
  return {
    subject: `Quotation for ${business} · ${quoteNo}`,
    text: `${greeting}\n\nThank you for confirming the scope for ${business}. Your written quotation (${quoteNo}) is ready in your secure portal:\n\n${docUrl("quote")}\n\nPortal overview (service agreement, approved preview and asset upload):\n${portalUrl}\n\nThe quotation sets out the recommended package, deliverables, timeline and guide fee (KES ${money(fee)}). Amounts remain indicative until the written scope and agreement are accepted. You can review and sign electronically in the portal.\n\nBest,\nMEDYSPACE`,
  };
}

async function sendClosingEmail(opts: {
  db: PrismaClient; sender: EmailSender; workspaceId: string; lead: Json; closing: Record<string, unknown>;
  kind: "assets" | "quote" | "contract" | "deposit"; portalToken: string;
}) {
  const { db, sender, workspaceId, lead, closing, kind, portalToken } = opts;
  const blocked = leadEmailBlocked(lead);
  if (blocked) throw Object.assign(new Error(blocked), { statusCode: 409 });
  if (kind === "quote" || kind === "contract") {
    if (!closing.scopeConfirmedAt) throw Object.assign(new Error("scope_not_confirmed"), { statusCode: 409 });
    if (kind === "contract" && !closing.quoteSentAt) throw Object.assign(new Error("quote_must_be_sent_before_contract"), { statusCode: 409 });
  }
  const portalUrl = `${portalBaseUrl()}/${encodeURIComponent(portalToken)}`;
  const { subject, text } = composeEmail(kind, lead, closing, portalUrl, portalToken);
  const now = new Date();
  const selected = await selectSendingSender(db, workspaceId, now);
  if (selected.capped) throw Object.assign(new Error("mailbox_daily_cap"), { statusCode: 409 });
  const identity = selected.identity;
  const sent = await sender.send({
    to: str(lead.email, 320),
    subject,
    text: appendComplianceFooter(text, identity),
    from: buildFromHeader(identity),
    replyTo: identity.replyTo,
  });
  await recordSendingUse(db, workspaceId, identity.fromEmail, now);
  const leadId = String(lead.id);
  let thread = await db.deskThread.findFirst({ where: { workspaceId, leadId, channel: "email" }, orderBy: { lastActivityAt: "desc" } });
  if (!thread) thread = await db.deskThread.create({ data: { workspaceId, leadId, channel: "email", subject, status: "open" } });
  await db.deskMessage.create({ data: { threadId: thread.id, direction: "outbound", channel: "email", body: text, agentId: "closing", sentAt: now } });
  await db.deskThread.update({ where: { id: thread.id }, data: { lastActivityAt: now, subject: thread.subject ?? subject } });
  await db.deskLead.update({ where: { id: leadId }, data: { lastContactAt: now } });
  const update: Record<string, unknown> = {
    auditJson: appendAudit(closing.auditJson, `email_${kind}_sent`, "owner", { emailId: sent.id, to: str(lead.email, 320) }),
  };
  if (kind === "assets") update.assetsRequestedAt = now;
  if (kind === "quote") { update.quoteSentAt = now; update.status = "quote_sent"; }
  if (kind === "contract") { update.contractSentAt = now; update.status = "contract_sent"; }
  const updated = await db.deskClosing.update({ where: { id: String(closing.id) }, data: update as never, select: closingSelect() });
  return { sent, updated, portalUrl };
}

async function issuePortalToken(db: PrismaClient, closing: Record<string, unknown>, expiryDays = 14) {
  const token = issueToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + Math.max(1, Math.min(90, expiryDays)) * 86_400_000);
  const updated = await db.deskClosing.update({
    where: { id: String(closing.id) },
    data: {
      portalTokenHash: hashToken(token), portalTokenIssuedAt: now, portalTokenExpiresAt: expiresAt,
      auditJson: appendAudit(closing.auditJson, "portal_token_issued", "owner", { expiresAt: expiresAt.toISOString() }) as never,
    },
    select: closingSelect(),
  });
  return { token, updated, expiresAt };
}

function signedDocumentHtml(html: string, closing: Record<string, unknown>): string {
  if (!closing.signedAt || !html) return html;
  if (html.includes("data-signature-certificate")) return html;
  const sig = asRecord(closing.signatureJson);
  const name = str(closing.signedByName ?? sig.name, 160);
  const email = str(closing.signedByEmail ?? sig.email, 320);
  const signedAt = new Date(closing.signedAt as string | Date);
  const hashes = asRecord(sig.documentHashes);
  const block = `<section data-signature-certificate="true" style="max-width:860px;margin:26px auto;padding:26px 30px;border:1px solid #cbd5e1;border-radius:12px;background:#ffffff;color:#0f172a;font-family:Arial,Helvetica,sans-serif;line-height:1.55">
  <div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#475569;font-weight:700">Electronic signature record</div>
  <h2 style="margin:6px 0 12px;font-size:20px">Signed electronically by ${escapeHtml(name)}</h2>
  <table style="width:100%;border-collapse:collapse;font-size:13px">
    <tr><td style="padding:5px 0;color:#475569;width:170px">Signer</td><td style="padding:5px 0"><b>${escapeHtml(name)}</b> &lt;${escapeHtml(email)}&gt;</td></tr>
    <tr><td style="padding:5px 0;color:#475569">Signed at</td><td style="padding:5px 0">${escapeHtml(Number.isFinite(signedAt.getTime()) ? signedAt.toUTCString() : String(closing.signedAt ?? ""))}</td></tr>
    <tr><td style="padding:5px 0;color:#475569">Documents</td><td style="padding:5px 0">Quotation ${escapeHtml(closing.quoteNumber ?? "")} · Agreement ${escapeHtml(closing.agreementNumber ?? "")}</td></tr>
    <tr><td style="padding:5px 0;color:#475569">Method</td><td style="padding:5px 0">Typed electronic signature with explicit consent and audit trail in the MEDYSPACE client portal (not a qualified digital certificate)</td></tr>
    ${hashes.quote ? `<tr><td style="padding:5px 0;color:#475569">Quotation hash</td><td style="padding:5px 0;font-family:monospace;font-size:11px">${escapeHtml(String(hashes.quote).slice(0, 24))}…</td></tr>` : ""}
    ${hashes.contract ? `<tr><td style="padding:5px 0;color:#475569">Agreement hash</td><td style="padding:5px 0;font-family:monospace;font-size:11px">${escapeHtml(String(hashes.contract).slice(0, 24))}…</td></tr>` : ""}
  </table>
</section>`;
  return html.includes("</body>") ? html.replace("</body>", `${block}\n</body>`) : `${html}\n${block}`;
}

function portalDocHeaders(reply: FastifyReply) {
  return reply
    .header("content-type", "text/html; charset=utf-8")
    .header("x-content-type-options", "nosniff")
    .header("referrer-policy", "no-referrer")
    .header("cache-control", "no-store")
    .header("content-security-policy", "default-src 'self' data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline'; img-src data: https:; media-src data: https:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
}

export function closingRoutes(app: FastifyInstance, db: PrismaClient): void {
  const sender = (): EmailSender | null => (env.resendApiKey ? resendSender(env.resendApiKey, env.emailFrom, env.emailReplyTo) : null);

  // -------------------------------------------------------------------------
  // Owner routes (authenticated + workspace guard)
  // -------------------------------------------------------------------------

  app.get("/v1/closing/:leadId", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    const closing = await db.deskClosing.findUnique({ where: { workspaceId_leadId: { workspaceId, leadId } }, select: closingSelect() });
    return reply.send({ closing: closing ? serializeClosing(closing as unknown as Record<string, unknown>) : null, lead: { id: lead.id, business: lead.business, email: lead.email, stage: lead.stage } });
  });

  app.post("/v1/closing/:leadId", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    let closing = (await ensureClosing(db, workspaceId, lead as unknown as Json)) as unknown as Record<string, unknown>;
    const packageKey = PACKAGE_KEYS.has(str(body.packageKey, 20)) ? str(body.packageKey, 20) : String(closing.packageKey);
    const carePlan = CARE_PLANS.has(str(body.carePlan, 20)) ? str(body.carePlan, 20) : String(closing.carePlan);
    const fee = body.fee === null || body.fee === "" ? (body.fee === null ? null : closing.fee) : Number.isFinite(Number(body.fee)) ? Math.max(0, Math.round(Number(body.fee))) : closing.fee;
    const depositPct = 50;
    const next = {
      packageKey, carePlan, fee: fee as number | null,
      timelineWeeks: body.timelineWeeks !== undefined ? str(body.timelineWeeks, 80) || null : (closing.timelineWeeks as string | null),
      projectName: body.projectName !== undefined ? str(body.projectName, 160) || null : (closing.projectName as string | null),
      notes: body.notes !== undefined ? str(body.notes, 1200) || null : (closing.notes as string | null),
      scopeJson: body.scope !== undefined ? asRecord(body.scope) : asRecord(closing.scopeJson),
      quoteNumber: String(closing.quoteNumber), agreementNumber: String(closing.agreementNumber),
      depositPct,
      paymentInstructions: body.paymentInstructions !== undefined ? str(body.paymentInstructions, 2000) || null : (closing.paymentInstructions as string | null),
      paymentLink: null as string | null,
    };
    const docs = await renderDocs(db, workspaceId, lead as unknown as Json, next);
    const updated = await db.deskClosing.update({
      where: { id: String(closing.id) },
      data: {
        packageKey: next.packageKey, carePlan: next.carePlan, fee: next.fee, timelineWeeks: next.timelineWeeks,
        projectName: next.projectName, notes: next.notes, scopeJson: next.scopeJson as never,
        depositPct: next.depositPct, paymentInstructions: next.paymentInstructions, paymentLink: next.paymentLink,
        quoteHtml: docs.quoteHtml, contractHtml: docs.contractHtml,
        auditJson: appendAudit(closing.auditJson, "closing_updated", "owner") as never,
      },
      select: closingSelect(),
    });
    closing = updated as unknown as Record<string, unknown>;
    return reply.send({ closing: serializeClosing(closing) });
  });

  app.post("/v1/closing/:leadId/confirm-scope", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    const closingRow = (await ensureClosing(db, workspaceId, lead as unknown as Json)) as unknown as Record<string, unknown>;
    const packageKey = PACKAGE_KEYS.has(str(body.packageKey, 20)) ? str(body.packageKey, 20) : String(closingRow.packageKey);
    const carePlan = CARE_PLANS.has(str(body.carePlan, 20)) ? str(body.carePlan, 20) : String(closingRow.carePlan);
    const fee = body.fee != null && Number.isFinite(Number(body.fee)) ? Math.max(0, Math.round(Number(body.fee))) : (closingRow.fee as number | null);
    const depositPct = 50;
    const scope = body.scope !== undefined ? asRecord(body.scope) : asRecord(closingRow.scopeJson);
    const now = new Date();
    const next = {
      packageKey, carePlan, fee, depositPct,
      timelineWeeks: body.timelineWeeks != null ? str(body.timelineWeeks, 80) || null : (closingRow.timelineWeeks as string | null),
      projectName: body.projectName != null ? str(body.projectName, 160) || null : (closingRow.projectName as string | null),
      notes: body.notes != null ? str(body.notes, 1200) || null : (closingRow.notes as string | null),
      scopeJson: scope,
      quoteNumber: String(closingRow.quoteNumber), agreementNumber: String(closingRow.agreementNumber),
      paymentInstructions: body.paymentInstructions != null ? str(body.paymentInstructions, 2000) || null : (closingRow.paymentInstructions as string | null),
      paymentLink: null as string | null,
    };
    const docs = await renderDocs(db, workspaceId, lead as unknown as Json, next);
    let updated = (await db.deskClosing.update({
      where: { id: String(closingRow.id) },
      data: {
        ...Object.fromEntries(Object.entries(next).filter(([k]) => k !== "scopeJson")),
        scopeJson: scope as never, scopeConfirmedAt: now, status: "quote_ready",
        quoteHtml: docs.quoteHtml, contractHtml: docs.contractHtml,
        auditJson: appendAudit(closingRow.auditJson, "scope_confirmed", "owner", { packageKey, carePlan, fee }) as never,
      },
      select: closingSelect(),
    })) as unknown as Record<string, unknown>;

    let emailResult: { ok: boolean; error?: string; emailId?: string } | null = null;
    if (body.autoSend === true) {
      const emailSender = sender();
      if (!emailSender) emailResult = { ok: false, error: "email_not_configured" };
      else {
        try {
          const { token, updated: withToken } = await issuePortalToken(db, updated, 14);
          const { sent, updated: afterSend } = await sendClosingEmail({ db, sender: emailSender, workspaceId, lead: lead as unknown as Json, closing: withToken as unknown as Record<string, unknown>, kind: "quote", portalToken: token });
          updated = afterSend as unknown as Record<string, unknown>;
          emailResult = { ok: true, emailId: sent.id };
        } catch (error) {
          emailResult = { ok: false, error: String((error as Error)?.message ?? error).slice(0, 200) };
        }
      }
    }
    return reply.send({ closing: serializeClosing(updated), autoSend: emailResult });
  });

  app.post("/v1/closing/:leadId/portal-token", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    const closing = (await ensureClosing(db, workspaceId, lead as unknown as Json)) as unknown as Record<string, unknown>;
    const { token, updated, expiresAt } = await issuePortalToken(db, closing, Number(body.expiryDays) || 14);
    return reply.send({
      closing: serializeClosing(updated as unknown as Record<string, unknown>),
      portalUrl: `${portalBaseUrl()}/${encodeURIComponent(token)}`,
      expiresAt: expiresAt.toISOString(),
      note: "Portal link embeds a secret token. Share only with the client; a new token invalidates the previous one.",
    });
  });

  app.post("/v1/closing/:leadId/send", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    const kind = str(body.kind, 20).toLowerCase();
    if (!["assets", "quote", "contract", "deposit"].includes(kind)) return reply.status(400).send({ error: "invalid_kind", hint: "assets | quote | contract | deposit" });
    const blocked = leadEmailBlocked(lead as unknown as Record<string, unknown>);
    if (blocked) return reply.status(409).send({ error: blocked });
    let closing = (await ensureClosing(db, workspaceId, lead as unknown as Json)) as unknown as Record<string, unknown>;
    if (kind === "quote" && !closing.scopeConfirmedAt) return reply.status(409).send({ error: "scope_not_confirmed", hint: "Confirm scope before sending the quotation." });
    if (kind === "contract") {
      if (!closing.scopeConfirmedAt) return reply.status(409).send({ error: "scope_not_confirmed" });
      if (!closing.quoteSentAt) return reply.status(409).send({ error: "quote_must_be_sent_before_contract" });
    }
    const emailSender = sender();
    if (!emailSender) return reply.status(503).send({ error: "email_not_configured" });
    try {
      const { token, updated: withToken } = await issuePortalToken(db, closing, 14);
      const { sent, updated } = await sendClosingEmail({
        db, sender: emailSender, workspaceId, lead: lead as unknown as Json,
        closing: withToken as unknown as Record<string, unknown>, kind: kind as "assets" | "quote" | "contract" | "deposit", portalToken: token,
      });
      closing = updated as unknown as Record<string, unknown>;
      return reply.send({
        ok: true, kind, emailId: sent.id,
        closing: serializeClosing(closing),
        portalUrl: `${portalBaseUrl()}/${encodeURIComponent(token)}`,
      });
    } catch (error) {
      const status = Number((error as { statusCode?: number })?.statusCode) || 502;
      return reply.status(status).send({ error: String((error as Error)?.message ?? error).slice(0, 240) });
    }
  });

  app.post("/v1/closing/:leadId/status", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const status = str(body.status, 30);
    if (!CLOSING_STATUSES.has(status)) return reply.status(400).send({ error: "invalid_status" });
    const closing = await db.deskClosing.findUnique({ where: { workspaceId_leadId: { workspaceId, leadId } }, select: closingSelect() });
    if (!closing) return reply.status(404).send({ error: "closing_not_found" });
    const updated = await db.deskClosing.update({
      where: { id: closing.id },
      data: { status, auditJson: appendAudit(closing.auditJson, "status_changed", "owner", { from: closing.status, to: status }) as never },
      select: closingSelect(),
    });
    if (status === "won" || status === "lost") {
      const leadRow = await db.deskLead.findFirst({ where: { id: leadId } }).catch(() => null);
      const nextStage = status === "won" ? "Won" : "Lost";
      await db.deskLead.update({
        where: { id: leadId },
        data: {
          stage: nextStage,
          ...(leadRow && leadRow.stage !== nextStage
            ? { qualificationJson: appendStageHistory(leadRow.qualificationJson, leadRow.stage, nextStage) as never }
            : {}),
        },
      }).catch(() => null);
      // Close the outcome loop: tag the latest concept for this lead with the result.
      const latestConcept = await db.conceptProject.findFirst({ where: { workspaceId, leadId }, orderBy: { createdAt: "desc" }, select: { id: true, feedbackJson: true } }).catch(() => null);
      if (latestConcept) {
        const previous = (latestConcept.feedbackJson && typeof latestConcept.feedbackJson === "object" ? latestConcept.feedbackJson : {}) as Record<string, unknown>;
        await db.conceptProject.update({
          where: { id: latestConcept.id },
          data: { feedbackJson: { ...previous, outcome: status, outcomeAt: new Date().toISOString(), outcomeSource: "closing_workflow" } as never },
        }).catch(() => null);
      }
    }
    return reply.send({ closing: serializeClosing(updated as unknown as Record<string, unknown>) });
  });

  /** Printable quotation/contract for the owner, including signature certificate when signed. */
  app.get("/v1/closing/:leadId/document/:kind", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = closingLeadId(req);
    const kind = String((req.params as { kind?: string })?.kind ?? "").toLowerCase();
    if (!["quote", "contract"].includes(kind)) return reply.status(400).send({ error: "invalid_kind" });
    const closing = await db.deskClosing.findUnique({ where: { workspaceId_leadId: { workspaceId, leadId } } });
    if (!closing) return reply.status(404).send({ error: "closing_not_found" });
    const raw = kind === "quote" ? closing.quoteHtml : closing.contractHtml;
    if (!raw) return reply.status(404).send({ error: "document_not_ready" });
    return portalDocHeaders(reply).send(signedDocumentHtml(raw, closing as unknown as Record<string, unknown>));
  });

  // -------------------------------------------------------------------------
  // Client portal (public, token-scoped; never exposes workspace endpoints)
  // -------------------------------------------------------------------------

  app.get("/client/portal/:token", async (req, reply) => {
    const token = portalTokenFrom(req);
    const closing = await tokenRow(db, token);
    if (!closing) return reply.status(404).type("text/plain").send("This portal link is invalid or has expired.");
    const html = await renderPortalHtml(db, token, closing as unknown as Record<string, unknown>);
    return portalDocHeaders(reply).send(html);
  });

  app.get("/client/portal/:token/preview", async (req, reply) => {
    const token = portalTokenFrom(req);
    const closing = await tokenRow(db, token);
    if (!closing) return reply.status(404).send({ error: "portal_not_found" });
    const project = await db.conceptProject.findFirst({
      where: { workspaceId: closing.workspaceId, leadId: closing.leadId, status: "approved", shareStatus: "approved_to_share" },
      orderBy: { approvedAt: "desc" }, select: { previewHtml: true },
    });
    if (!project) return reply.status(404).send({ error: "no_approved_concept" });
    return reply
      .header("content-type", "text/html; charset=utf-8")
      .header("x-content-type-options", "nosniff")
      .header("referrer-policy", "no-referrer")
      .header("cache-control", "no-store")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline'; img-src data:; media-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
      .send(project.previewHtml);
  });

  app.get("/client/portal/:token/document/:kind", async (req, reply) => {
    const token = portalTokenFrom(req);
    const closing = await tokenRow(db, token);
    if (!closing) return reply.status(404).type("text/plain").send("This portal link is invalid or has expired.");
    const kind = String((req.params as { kind?: string })?.kind ?? "").toLowerCase();
    const raw = kind === "quote" ? closing.quoteHtml : kind === "contract" ? closing.contractHtml : "";
    if (!raw) return reply.status(404).type("text/plain").send("Document not ready yet.");
    const html = signedDocumentHtml(raw, closing as unknown as Record<string, unknown>);
    return portalDocHeaders(reply).send(html);
  });

  app.get("/client/portal/:token/assets/:assetId/content", async (req, reply) => {
    const token = portalTokenFrom(req);
    const closing = await tokenRow(db, token);
    if (!closing) return reply.status(404).send({ error: "portal_not_found" });
    const assetId = String((req.params as { assetId?: string })?.assetId ?? "");
    const row = await db.conceptAsset.findFirst({ where: { id: assetId, workspaceId: closing.workspaceId, leadId: closing.leadId }, select: { data: true, mimeType: true } });
    if (!row) return reply.status(404).send({ error: "asset_not_found" });
    return reply.header("content-type", row.mimeType || "image/webp").header("cache-control", "private, max-age=300").header("x-content-type-options", "nosniff").send(Buffer.from(row.data));
  });

  app.post("/client/portal/:token/assets", { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const token = portalTokenFrom(req);
    const closing = await tokenRow(db, token);
    if (!closing) return reply.status(404).send({ error: "portal_not_found" });
    const body = bodyOf(req);
    const kindRaw = str(body.kind, 20).toLowerCase();
    const kind = ["logo", "photo", "brand", "video"].includes(kindRaw) ? kindRaw : "photo";
    const filename = str(body.filename, 180) || `${kind}.${kind === "video" ? "mp4" : "png"}`;
    const rawBase64 = str(body.base64, 13_000_000).replace(/^data:(?:image|video)\/[a-z0-9.+-]+;base64,/i, "");
    if (!rawBase64) return reply.status(400).send({ error: "base64_required" });
    if (rawBase64.length > 12_000_000) return reply.status(413).send({ error: "asset_too_large", hint: "max ~8MB before base64 encoding" });
    if (kind === "video" || isVideoUpload({ kind, filename, base64: rawBase64 })) {
      let video;
      try {
        video = prepareUploadVideo(rawBase64);
      } catch (error) {
        return reply.status(400).send({ error: "invalid_video", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload an MP4 or WebM video up to 8MB." });
      }
      const validation = { ok: true, source: "client_portal", kind: "video", format: video.format, sizeBytes: video.bytes, warnings: video.warnings };
      const row = await db.conceptAsset.create({
        data: {
          workspaceId: closing.workspaceId, leadId: closing.leadId, kind: "video", filename,
          mimeType: video.mimeType, sizeBytes: video.bytes, data: Buffer.from(video.base64, "base64"), validationJson: validation as never,
        },
        select: { id: true, kind: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true },
      });
      await db.deskClosing.update({
        where: { id: closing.id },
        data: { auditJson: appendAudit(closing.auditJson, "client_video_uploaded", "client_portal", { assetId: row.id, filename, bytes: video.bytes }) as never },
      });
      return reply.status(201).send({ asset: row, warnings: video.warnings });
    }
    let prepared;
    try {
      prepared = await prepareUploadImage(rawBase64, { maxLongEdge: kind === "photo" ? 1400 : 900, quality: 74 });
    } catch (error) {
      return reply.status(400).send({ error: "invalid_image", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload a JPG, PNG, WebP or AVIF raster image." });
    }
    const warnings: string[] = [];
    if (kind === "photo" && prepared.width < 700) warnings.push(`Small image (${prepared.width}px wide) — may look soft on large screens.`);
    if (kind === "logo" && Math.max(prepared.width, prepared.height) < 160) warnings.push("Logo is small; a larger source gives a sharper result.");
    const validation = { ok: true, source: "client_portal", kind, width: prepared.width, height: prepared.height, originalWidth: prepared.originalWidth, originalHeight: prepared.originalHeight, format: prepared.format, warnings };
    const row = await db.conceptAsset.create({
      data: {
        workspaceId: closing.workspaceId, leadId: closing.leadId, kind, filename,
        mimeType: "image/webp", sizeBytes: prepared.bytes, width: prepared.width, height: prepared.height,
        data: Buffer.from(prepared.base64, "base64"), validationJson: validation as never,
      },
      select: { id: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, createdAt: true },
    });
    await db.deskClosing.update({
      where: { id: closing.id },
      data: { auditJson: appendAudit(closing.auditJson, "client_asset_uploaded", "client_portal", { assetId: row.id, filename, kind, bytes: prepared.bytes }) as never },
    });
    return reply.status(201).send({ asset: row, warnings });
  });

  app.post("/client/portal/:token/sign", async (req, reply) => {
    const token = portalTokenFrom(req);
    const closing = await tokenRow(db, token);
    if (!closing) return reply.status(404).send({ error: "portal_not_found" });
    if (!closing.scopeConfirmedAt) return reply.status(409).send({ error: "scope_not_confirmed" });
    const body = bodyOf(req);
    const name = str(body.name, 160);
    const email = str(body.email, 320).toLowerCase();
    const kind = ["quote", "contract", "both"].includes(str(body.kind, 20)) ? str(body.kind, 20) : "both";
    if (body.agree !== true) return reply.status(400).send({ error: "consent_required" });
    if (name.length < 2) return reply.status(400).send({ error: "signer_name_required" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply.status(400).send({ error: "signer_email_invalid" });
    if (kind !== "quote" && !String(closing.contractHtml ?? "").length) return reply.status(409).send({ error: "contract_not_ready" });
    if (kind !== "contract" && !String(closing.quoteHtml ?? "").length) return reply.status(409).send({ error: "quote_not_ready" });
    const now = new Date();
    const signature = {
      name, email, kind, agreed: true, signedAt: now.toISOString(),
      ip: req.ip ?? null, userAgent: str(req.headers["user-agent"], 300) || null,
      quoteNumber: closing.quoteNumber, agreementNumber: closing.agreementNumber,
      documentHashes: {
        quote: closing.quoteHtml ? createHash("sha256").update(closing.quoteHtml).digest("hex") : null,
        contract: closing.contractHtml ? createHash("sha256").update(closing.contractHtml).digest("hex") : null,
      },
    };
    const updated = await db.deskClosing.update({
      where: { id: closing.id },
      data: {
        signedAt: now, signedByName: name, signedByEmail: email, status: "signed",
        signatureJson: signature as never,
        auditJson: appendAudit(closing.auditJson, "client_signed", "client_portal", { name, email, kind }) as never,
      },
      select: { signedAt: true, status: true },
    });
    return reply.send({ ok: true, signedAt: updated.signedAt?.toISOString() ?? now.toISOString(), status: updated.status, signature });
  });
}
