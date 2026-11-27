import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/roles";
import { signSession, verifySession } from "@/lib/auth/session";
import { authenticate } from "@/lib/auth/users";
import { emailConfig } from "@/lib/email/send";
import { parseSpt, toNumber } from "@/lib/ingest/excel";
import { elapsedFraction } from "@/lib/metrics";
import { csvCell, esc } from "@/lib/report/daily";

describe("SPT notation (DECISIONS #5)", () => {
  it.each([
    [12, { n: 12, refusal: false }],
    ["R", { n: 50, refusal: true, raw: "R" }],
    ["50/15cm", { n: 50, refusal: true, raw: "50/15cm" }],
    ["30/10cm", { n: 50, refusal: true, raw: "30/10cm" }],
    [">50", { n: 50, refusal: true, raw: ">50" }],
  ])("%s", (v, want) => expect(parseSpt(v)).toEqual(want));
  it.each([["abc"], [101], [-1], [12.5], [null]])("invalid %s", (v) => expect(parseSpt(v)).toBeNull());
});

describe("numbers / dates", () => {
  it("decimal comma", () => expect(toNumber("12,5")).toBe(12.5));
  it("elapsed fraction (oracle shape)", () => {
    expect(elapsedFraction("2026-11-20", "2026-11-30", "2026-11-27")).toBeCloseTo(0.7);
    expect(elapsedFraction("2026-11-20", "2026-11-30", "2026-11-20")).toBe(0);
    expect(elapsedFraction("2026-11-20", "2026-11-30", "2026-12-30")).toBe(1);
    expect(elapsedFraction("2026-11-20", "2026-11-20", "2026-11-27")).toBeNull();
  });
});

describe("output escaping", () => {
  it("CSV formula injection neutralised", () => {
    for (const v of ["=1+1", "+cmd", "-2", "@SUM(A1)"]) expect(csvCell(v).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("Sét pha")).toBe("Sét pha");
  });
  it("HTML escaped", () => expect(esc('<script>alert("x")</script>')).not.toContain("<script>"));
});

describe("auth", () => {
  it("session sign/verify + tamper", () => {
    const t = signSession({ sub: "a@demo", role: "manager", exp: Math.floor(Date.now() / 1000) + 60, jti: "jti-test-0123456789" }, "s".repeat(32));
    expect(verifySession(t, "s".repeat(32))?.role).toBe("manager");
    expect(verifySession(t, "x".repeat(32))).toBeNull();
    // Tamper a signature char in the middle (the last base64url char can carry only padding bits).
    const i = t.lastIndexOf(".") + 5;
    const tampered = t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
    expect(verifySession(tampered, "s".repeat(32))).toBeNull();
    const expired = signSession({ sub: "a", role: "admin", exp: 1, jti: "jti-test-0123456789" }, "s".repeat(32));
    expect(verifySession(expired, "s".repeat(32))).toBeNull();
    // Pre-jti cookies (cannot be revoked server-side) are rejected => re-login.
    const noJti = signSession({ sub: "a", role: "admin", exp: Math.floor(Date.now() / 1000) + 60 } as never, "s".repeat(32));
    expect(verifySession(noJti, "s".repeat(32))).toBeNull();
  });
  it("authenticate never returns a password hash; wrong password => null", () => {
    expect(authenticate("admin@demo", "wrong-password")).toBeNull();
    expect(authenticate("nobody@demo", "x")).toBeNull();
  });
  it("role matrix (DECISIONS #1)", () => {
    expect(can("viewer", "import")).toBe(false);
    expect(can("manager", "import")).toBe(true);
    expect(can("manager", "resolve_alert")).toBe(true);
    expect(can("manager", "configure")).toBe(false);
    expect(can("admin", "configure")).toBe(true);
    expect(can(undefined, "view")).toBe(false);
  });
});

describe("email config (DECISIONS #9)", () => {
  const env = { ...process.env };
  const set = (o: Record<string, string | undefined>) => {
    process.env = { ...env, ...o };
  };
  it("defaults to dry-run, Hoàng as only recipient, onboarding sender", () => {
    set({ RESEND_API_KEY: undefined, EMAIL_DRY_RUN: undefined, EMAIL_PROVIDER: undefined, REPORT_RECIPIENTS_FALLBACK: undefined, EMAIL_FROM: undefined });
    const c = emailConfig();
    expect(c.mode).toBe("dryrun");
    expect(c.recipients).toEqual(["hoang89210@gmail.com"]);
    expect(c.from).toBe("onboarding@resend.dev");
  });
  it("EMAIL_DRY_RUN=1 or EMAIL_PROVIDER=dryrun forces dry-run even with a key", () => {
    set({ RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "1", EMAIL_PROVIDER: "resend" });
    expect(emailConfig().mode).toBe("dryrun");
    set({ RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: "dryrun" });
    expect(emailConfig().mode).toBe("dryrun");
    set({ RESEND_API_KEY: undefined, EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: "resend" });
    expect(emailConfig().mode).toBe("dryrun");
  });
  it("real send only with key + EMAIL_DRY_RUN=false + provider resend", () => {
    set({ RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: "resend" });
    expect(emailConfig().mode).toBe("resend");
    // QA PR2 #7: provider must be explicit — unset / unknown => dry-run even with key + DRY_RUN=false
    set({ RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: undefined });
    expect(emailConfig().mode).toBe("dryrun");
    set({ RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: "smtp" });
    expect(emailConfig().mode).toBe("dryrun");
    process.env = env;
  });
});
