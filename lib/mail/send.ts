// Transactional mail, dependency-free: posts to the Resend REST API with
// plain fetch. Configured via two env vars:
//   RESEND_API_KEY — https://resend.com API key
//   MAIL_FROM      — verified sender, e.g. "MeinHotel <rezervasyon@otel.com>"
// When either is missing every send resolves as { sent:false, skipped:true }
// so callers (e.g. the public booking flow) never fail because mail is off.

export type SendMailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
};

export type SendMailResult = { sent: boolean; skipped?: boolean; error?: string };

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!apiKey || !from) return { sent: false, skipped: true };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { sent: false, error: `Resend ${response.status}: ${body.slice(0, 300)}` };
    }
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "Mail request failed." };
  }
}
