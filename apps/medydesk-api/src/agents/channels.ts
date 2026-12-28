/**
 * Manual-assist multi-channel helpers.
 *
 * Email has a real Resend adapter and may auto-send under autopilot policy.
 * WhatsApp and LinkedIn are deliberately manual-assist: MedyDesk drafts the
 * grounded message, opens the right app/search with the text ready, and the
 * owner presses send themselves before marking the draft sent. No third-party
 * account credentials or automation are implied or required.
 */
export const MANUAL_CHANNELS = new Set(["whatsapp", "linkedin", "phone"]);

export function isManualChannel(channel: unknown): boolean {
  return MANUAL_CHANNELS.has(String(channel ?? "").toLowerCase());
}

/** Normalise Kenyan/local phone numbers into international digits for wa.me links. */
export function normaliseWhatsAppPhone(raw: string): string {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("254")) return digits.slice(0, 15);
  if (digits.startsWith("0") && digits.length >= 10) return `254${digits.slice(1)}`.slice(0, 15);
  if (digits.length === 9) return `254${digits}`.slice(0, 15);
  return digits.slice(0, 15);
}

export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const number = normaliseWhatsAppPhone(String(phone ?? ""));
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(String(text ?? "").slice(0, 1500))}`;
}

export function linkedinSearchLink(business: string, contactName?: string | null): string {
  const query = [contactName, business].filter(Boolean).join(" ").trim();
  return `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(query.slice(0, 180))}`;
}

export function linkedinTargetLink(lead: { business?: string | null; contactName?: string | null; qualificationJson?: unknown }): string {
  const qualification = typeof lead.qualificationJson === "object" && lead.qualificationJson !== null
    ? (lead.qualificationJson as Record<string, unknown>)
    : {};
  const rawUrl = typeof qualification.linkedinUrl === "string" ? qualification.linkedinUrl.trim() : "";
  if (/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(rawUrl)) return rawUrl;
  return linkedinSearchLink(String(lead.business ?? ""), lead.contactName ?? null);
}

export function channelActionLink(input: {
  channel: string;
  phone?: string | null;
  business?: string | null;
  contactName?: string | null;
  qualificationJson?: unknown;
  body: string;
}): string | null {
  const channel = String(input.channel ?? "").toLowerCase();
  if (channel === "whatsapp") return whatsappLink(input.phone, input.body);
  if (channel === "phone") {
    const digits = String(input.phone ?? "").replace(/[^\d+]/g, "");
    return digits ? `tel:${digits}` : null;
  }
  if (channel === "linkedin") {
    return linkedinTargetLink({
      business: input.business ?? null,
      contactName: input.contactName ?? null,
      qualificationJson: input.qualificationJson,
    });
  }
  return null;
}
