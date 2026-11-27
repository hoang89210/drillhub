/**
 * Local E2E for M1. Needs: supabase local running + dev server + PILOT_XLSX_PATH.
 * No client file is committed; path comes from env.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3100";
const PROJECT = process.env.E2E_PROJECT_ID ?? "11111111-1111-4111-8111-111111111111";
const PASSWORD = process.env.E2E_PASSWORD ?? "E2E-pass-2026";
const pilot = process.env.PILOT_XLSX_PATH;
const results = [];
const check = (id, ok, detail = "") => {
  results.push({ id, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? ` — ${detail}` : ""}`);
};

async function cookieFrom(res) {
  const raw = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
  return raw.filter(Boolean).map((c) => c.split(";")[0]).join("; ");
}

const health = await fetch(`${BASE}/api/health`).catch(() => null);
check("E-00 dev server up", !!health?.ok, String(health?.status ?? "unreachable"));
if (!health?.ok) process.exit(1);

const login = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "admin@demo", password: PASSWORD }),
});
const cookie = await cookieFrom(login);
check("E-01 login admin", login.ok, `status=${login.status}`);
if (!login.ok) process.exit(1);

const dash = await fetch(`${BASE}/dashboard`, { headers: { cookie }, redirect: "manual" });
const dashBody = await dash.text();
check("E-04 dashboard renders", dash.status === 200 && /Dashboard quan trắc/.test(dashBody), `status=${dash.status}`);

if (!pilot) {
  console.log("PILOT_XLSX_PATH not set — skipping import/summary/report E2E");
} else {
  const bytes = await readFile(pilot);
  const form = new FormData();
  form.set("projectId", PROJECT);
  form.set("file", new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }), path.basename(pilot));
  const imp = await fetch(`${BASE}/api/monitor/import`, { method: "POST", headers: { cookie }, body: form });
  const impBody = await imp.json().catch(() => ({}));
  check("E-02 import workbook", imp.ok,
    `status=${imp.status} rows=${impBody.summary?.rowsTotal ?? "?"} derived=${impBody.summary?.derivedRows ?? "?"}`);
  if (!imp.ok) console.log(JSON.stringify(impBody).slice(0, 600));

  const sum = await fetch(`${BASE}/api/monitor/summary?projectId=${PROJECT}`, { headers: { cookie } });
  const sumBody = await sum.json().catch(() => ({}));
  check("E-03 summary points", sum.ok && (sumBody.points?.length ?? 0) > 0,
    `status=${sum.status} points=${sumBody.points?.length ?? 0} alerts=${sumBody.counts?.openAlerts ?? 0}`);

  const report = await fetch(`${BASE}/api/monitor/report?projectId=${PROJECT}&kind=monthly`, { headers: { cookie } });
  const reportBuf = Buffer.from(await report.arrayBuffer());
  check("E-08 report PDF", report.ok && reportBuf.subarray(0, 5).toString() === "%PDF-",
    `status=${report.status} bytes=${reportBuf.byteLength}`);

  const viewerLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "viewer@demo", password: PASSWORD }),
  });
  const viewerCookie = await cookieFrom(viewerLogin);
  const viewerImport = await fetch(`${BASE}/api/monitor/import`, {
    method: "POST", headers: { cookie: viewerCookie }, body: new FormData(),
  });
  check("E-09 viewer cannot import", viewerImport.status === 403, `status=${viewerImport.status}`);

  if ((sumBody.counts?.openAlerts ?? 0) > 0) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: false });
    const alertQ = await pool.query("select id from monitor.alert_event where status <> 'resolved' limit 1");
    await pool.end();
    const id = alertQ.rows[0]?.id;
    if (id) {
      const ack = await fetch(`${BASE}/api/monitor/alerts/${id}`, {
        method: "POST", headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "ack", note: "E2E local" }),
      });
      const ackBody = await ack.json().catch(() => ({}));
      check("E-07 alert ack", ack.ok && ackBody.status === "ack", `status=${ack.status}`);
      const resolve = await fetch(`${BASE}/api/monitor/alerts/${id}`, {
        method: "POST", headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "resolve", note: "E2E local" }),
      });
      check("E-07 alert resolve", resolve.ok, `status=${resolve.status}`);
    } else check("E-07 alert id found", false, "no alert id");
  } else console.log("no open alerts — skipping E-07 ack/resolve");

  // M2 batch 1: many projects + manual entry
  const projects = await fetch(`${BASE}/api/monitor/projects`, { headers: { cookie } });
  const projectBody = await projects.json().catch(() => ({}));
  check("M2-01 project list", projects.ok && (projectBody.projects?.length ?? 0) > 0,
    `status=${projects.status} n=${projectBody.projects?.length ?? 0}`);

  const code = `E2E-NEW-${Date.now()}`;
  const created = await fetch(`${BASE}/api/monitor/projects`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ code, name: "E2E M2 project", clientName: "TVGS", ownerName: "CĐT" }),
  });
  const createdBody = await created.json().catch(() => ({}));
  check("M2-02 project create", created.ok && !!createdBody.id, `status=${created.status}`);

  const entryPage = await fetch(`${BASE}/entry?projectId=${PROJECT}`, { headers: { cookie }, redirect: "manual" });
  check("M2-03 entry page renders", entryPage.status === 200, `status=${entryPage.status}`);

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: false });
  const instQ = await pool.query(
    "select id from monitor.instrument where project_id=$1 and code='M1' limit 1", [PROJECT],
  );
  await pool.end();
  if (instQ.rows[0]?.id) {
    const entry = await fetch(`${BASE}/api/monitor/measurements`, {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        projectId: PROJECT, typeCode: "settlement", cycleNo: 99,
        surveyedAt: "2026-11-27", surveyor: "E2E local",
        readings: [{ instrumentId: instQ.rows[0].id, zM: 9.985 }],
      }),
    });
    const entryBody = await entry.json().catch(() => ({}));
    check("M2-04 manual settlement saved", entry.ok && (entryBody.statements ?? 0) > 0,
      `status=${entry.status} statements=${entryBody.statements ?? "?"}`);
  } else check("M2-04 M1 instrument found", false, "no instrument");

  const bad = await fetch(`${BASE}/api/monitor/import`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}",
  });
  check("E-09 bad import rejected", bad.status === 400 || bad.status === 415, `status=${bad.status}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\nE2E local: ${results.length - failed.length}/${results.length} pass`);
if (failed.length) process.exit(1);
