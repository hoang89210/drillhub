import "server-only";

export interface EmailMessage {
  to: string[];
  subject: string;
  html: string;
  attachments?: { filename: string; content: string }[]; // content: base64
}

export interface SendOutcome {
  provider: "resend" | "dryrun";
  status: "sent" | "failed" | "dry_run";
  providerMessageId?: string;
  error?: string;
}

export const DEFAULT_FROM = "onboarding@resend.dev";
export const DEFAULT_RECIPIENTS = ["hoang89210@gmail.com"];

export function emailConfig() {
  const provider = (process.env.EMAIL_PROVIDER || "").toLowerCase();
  const hasKey = !!process.env.RESEND_API_KEY;
  const recipients = (process.env.REPORT_RECIPIENTS_FALLBACK || "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
  // DECISIONS #9: real sends only after the owner approves -> dry-run unless EMAIL_PROVIDER is
  // explicitly "resend" AND EMAIL_DRY_RUN is explicitly false AND a Resend key exists (QA PR2 #7:
  // matches docs/ENV.md; unset/unknown provider => dry-run).
  const dryRunFlag = !["0", "false", "no", "off"].includes((process.env.EMAIL_DRY_RUN ?? "true").trim().toLowerCase());
  return {
    mode: (provider === "resend" && !dryRunFlag && hasKey ? "resend" : "dryrun") as "dryrun" | "resend",
    dryRunFlag,
    from: process.env.EMAIL_FROM || DEFAULT_FROM,
    recipients: recipients.length ? recipients : DEFAULT_RECIPIENTS,
    hasKey,
    provider: provider || (hasKey ? "resend" : "dryrun"),
  };
}

/**
 * Send via Resend's HTTP API, or "dry-run" (log only; the rendered HTML + payload are stored
 * with the report record and viewable at /reports) — see emailConfig() for when.
 * The API key is never logged or returned.
 */
export async function sendEmail(msg: EmailMessage): Promise<SendOutcome> {
  const cfg = emailConfig();
  if (cfg.mode === "dryrun") {
    console.info(`[email:dry_run] to=${msg.to.join(",")} subject="${msg.subject}" bytes=${msg.html.length}`);
    return { provider: "dryrun", status: "dry_run" };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: cfg.from, to: msg.to, subject: msg.subject, html: msg.html, attachments: msg.attachments }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) {
      const error = `Resend ${res.status}: ${body.message ?? body.name ?? "lỗi không rõ"}`.slice(0, 300);
      console.error(`[email:failed] to=${msg.to.join(",")} ${error}`);
      return { provider: "resend", status: "failed", error };
    }
    return { provider: "resend", status: "sent", providerMessageId: body.id };
  } catch (e) {
    const error = e instanceof Error ? e.name : "network error";
    console.error(`[email:failed] to=${msg.to.join(",")} ${error}`);
    return { provider: "resend", status: "failed", error: `Không gửi được email (${error}).` };
  }
}
