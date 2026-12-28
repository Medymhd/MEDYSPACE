/**
 * Resend email adapter.
 *
 * Plain text only. One recipient per call, so a mistake cannot become a
 * mass-send. The provider key never leaves the API process.
 */
export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

export interface EmailSender {
  send(input: OutboundEmail): Promise<{ id: string }>;
}

export function resendSender(apiKey: string, from: string, defaultReplyTo?: string): EmailSender {
  return {
    async send(input) {
      const replyTo = input.replyTo ?? defaultReplyTo;
      const headers: Record<string, string> = {
        ...(replyTo ? { "List-Unsubscribe": `<mailto:${replyTo}?subject=unsubscribe>` } : {}),
        ...(input.headers ?? {}),
      };
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: input.from ?? from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(replyTo ? { reply_to: replyTo } : {}),
          ...(Object.keys(headers).length ? { headers } : {}),
        }),
      });

      const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
      if (!res.ok) {
        throw new Error(body?.message ?? `resend_${res.status}`);
      }
      return { id: body?.id ?? "" };
    },
  };
}
