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

  // ---- M2 batch 2 ----
  const fieldPage = await fetch(`${BASE}/entry/field?projectId=${PROJECT}`, { headers: { cookie }, redirect: "manual" });
  check("M2-10 field page renders", fieldPage.status === 200, `status=${fieldPage.status}`);

  const pool2 = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: false });
  const incInst = await pool2.query(
    "select id from monitor.instrument where project_id=$1 and type_code='inclinometer' order by code limit 1", [PROJECT],
  );
  const crackInst = await pool2.query(
    "select id from monitor.instrument where project_id=$1 and type_code in ('crack_gauge','slab_crack') order by code limit 1", [PROJECT],
  );
  const ctrl = await pool2.query(
    "select code from monitor.control_point where project_id=$1 order by code limit 1", [PROJECT],
  );

  if (incInst.rows[0]?.id) {
    const noScale = await fetch(`${BASE}/api/monitor/incl-profiles`, {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        projectId: PROJECT, instrumentId: incInst.rows[0].id, cycleNo: 101, surveyedAt: "2026-11-27",
        rows: [{ depthM: -0.5, aPlus: 10, aMinus: 2, bPlus: 1, bMinus: 0 },
          { depthM: -1.0, aPlus: 20, aMinus: 4, bPlus: 2, bMinus: 0 }],
      }),
    });
    const noScaleBody = await noScale.json().catch(() => ({}));
    check("M2-11 INC profile without scale (raw only)", noScale.ok && (noScaleBody.derivedRows ?? -1) === 0,
      `status=${noScale.status} derived=${noScaleBody.derivedRows}`);

    const withScale = await fetch(`${BASE}/api/monitor/incl-profiles`, {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        projectId: PROJECT, instrumentId: incInst.rows[0].id, cycleNo: 102, surveyedAt: "2026-11-28",
        scalePerUnit: 0.5,
        rows: [{ depthM: -0.5, aPlus: 10, aMinus: 2 }, { depthM: -1.0, aPlus: 40, aMinus: 0 }],
      }),
    });
    const withScaleBody = await withScale.json().catch(() => ({}));
    check("M2-12 INC profile with scale derives extremes", withScale.ok && (withScaleBody.derivedRows ?? 0) > 0,
      `status=${withScale.status} derived=${withScaleBody.derivedRows}`);
  } else {
    check("M2-11 INC instrument present", false, "no inclinometer after import");
  }

  if (crackInst.rows[0]?.id) {
    // 1x1 PNG
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const fd = new FormData();
    fd.set("projectId", PROJECT);
    fd.set("instrumentId", crackInst.rows[0].id);
    fd.set("kind", "crack");
    fd.set("note", "E2E synthetic photo");
    fd.set("file", new Blob([png], { type: "image/png" }), "e2e-crack.png");
    const photo = await fetch(`${BASE}/api/monitor/attachments`, { method: "POST", headers: { cookie }, body: fd });
    const photoBody = await photo.json().catch(() => ({}));
    check("M2-13 crack photo upload", photo.ok && !!photoBody.id, `status=${photo.status}`);
    const list = await fetch(`${BASE}/api/monitor/attachments?instrumentId=${crackInst.rows[0].id}`, { headers: { cookie } });
    const listBody = await list.json().catch(() => ({}));
    check("M2-14 attachment list", list.ok && (listBody.attachments?.length ?? 0) >= 1,
      `status=${list.status} n=${listBody.attachments?.length ?? 0}`);
  } else check("M2-13 crack instrument present", false, "no crack instrument");

  const equip = await fetch(`${BASE}/api/monitor/equipment`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      projectId: PROJECT, kind: "total_station", name: "E2E TS", serial: "SN-1", calibratedUntil: "2027-01-01",
    }),
  });
  check("M2-15 equipment create", equip.ok, `status=${equip.status}`);
  const equipList = await fetch(`${BASE}/api/monitor/equipment?projectId=${PROJECT}`, { headers: { cookie } });
  const equipBody = await equipList.json().catch(() => ({}));
  check("M2-16 equipment list", equipList.ok && (equipBody.equipment?.length ?? 0) >= 1,
    `status=${equipList.status} n=${equipBody.equipment?.length ?? 0}`);

  const leveling = await fetch(`${BASE}/api/monitor/leveling`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      projectId: PROJECT, cycleNo: 50, surveyedAt: "2026-11-27",
      observations: [{ from: "MC1", to: "M1", dhM: 0.012, stations: 2, adjustedDhM: 0.011 }],
      controlPoints: ctrl.rows[0]?.code
        ? [{ code: ctrl.rows[0].code, zAdjustedM: 6.4, deviationMm: 0.3, stable: true }]
        : [],
    }),
  });
  const levelingBody = await leveling.json().catch(() => ({}));
  check("M2-17 leveling HHMAPS", leveling.ok && (levelingBody.observations ?? 0) >= 1,
    `status=${leveling.status} obs=${levelingBody.observations}`);

  // CSV total station for one known settlement point
  const m1 = await pool2.query(
    "select code from monitor.instrument where project_id=$1 and type_code='settlement' order by code limit 1", [PROJECT],
  );
  if (m1.rows[0]?.code) {
    const csv = `${m1.rows[0].code},,,9.987,E2E csv\n`;
    const fd = new FormData();
    fd.set("projectId", PROJECT);
    fd.set("typeCode", "settlement");
    fd.set("cycleNo", "88");
    fd.set("surveyedAt", "2026-11-26");
    fd.set("file", new Blob([csv], { type: "text/csv" }), "e2e-settlement.csv");
    const csvRes = await fetch(`${BASE}/api/monitor/files`, { method: "POST", headers: { cookie }, body: fd });
    const csvBody = await csvRes.json().catch(() => ({}));
    check("M2-18 CSV total-station import", csvRes.ok && (csvBody.rows ?? 0) >= 1,
      `status=${csvRes.status} rows=${csvBody.rows}`);
  } else check("M2-18 settlement instrument", false, "missing");

  await pool2.end();

  // ---- M3 batch 1: real users + project scope + portal ----
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const portalPage = await fetch(`${BASE}/portal`, { headers: { cookie }, redirect: "manual" });
  check("M3-01 portal page renders", portalPage.status === 200, `status=${portalPage.status}`);
  const accessPage = await fetch(`${BASE}/access`, { headers: { cookie }, redirect: "manual" });
  check("M3-02 access page renders", accessPage.status === 200, `status=${accessPage.status}`);

  const userEmail = `tvgs.e2e.${Date.now()}@example.com`;
  const userPass = "E2E-pass-2026";
  const createUser = await fetch(`${BASE}/api/monitor/users`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ email: userEmail, password: userPass, displayName: "TVGS E2E", role: "viewer" }),
  });
  const createUserBody = await createUser.json().catch(() => ({}));
  check("M3-03 create real user", createUser.ok && createUserBody.email === userEmail,
    `status=${createUser.status} email=${createUserBody.email}`);

  const grant = await fetch(`${BASE}/api/monitor/members`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ projectId: PROJECT, email: userEmail, role: "pm_supervision" }),
  });
  check("M3-04 grant project member", grant.ok, `status=${grant.status}`);

  const members = await fetch(`${BASE}/api/monitor/members?projectId=${PROJECT}`, { headers: { cookie } });
  const membersBody = await members.json().catch(() => ({}));
  check("M3-05 list members", members.ok && (membersBody.members ?? []).some((m) => m.user_email === userEmail),
    `status=${members.status} n=${membersBody.members?.length ?? 0}`);

  const realLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: userEmail, password: userPass }),
  });
  const realCookie = await cookieFrom(realLogin);
  check("M3-06 login real app_user", realLogin.ok, `status=${realLogin.status}`);

  const portal = await fetch(`${BASE}/api/monitor/portal`, { headers: { cookie: realCookie } });
  const portalBody = await portal.json().catch(() => ({}));
  const portalIds = (portalBody.projects ?? []).map((p) => p.id);
  check("M3-07 portal only assigned project", portal.ok && portalIds.includes(PROJECT) && !portalIds.includes(OTHER),
    `status=${portal.status} ids=${portalIds.join(",")}`);

  const okSummary = await fetch(`${BASE}/api/monitor/summary?projectId=${PROJECT}`, { headers: { cookie: realCookie } });
  check("M3-08 summary allowed project", okSummary.ok, `status=${okSummary.status}`);
  const badSummary = await fetch(`${BASE}/api/monitor/summary?projectId=${OTHER}`, { headers: { cookie: realCookie } });
  check("M3-09 summary forbidden other project", badSummary.status === 403, `status=${badSummary.status}`);
  const badReport = await fetch(`${BASE}/api/monitor/report?projectId=${OTHER}`, { headers: { cookie: realCookie } });
  check("M3-10 report forbidden other project", badReport.status === 403, `status=${badReport.status}`);

  // viewer cannot create users
  const viewerCreate = await fetch(`${BASE}/api/monitor/users`, {
    method: "POST", headers: { cookie: realCookie, "content-type": "application/json" },
    body: JSON.stringify({ email: "x@y.z", password: "12345678", role: "viewer" }),
  });
  check("M3-11 viewer cannot create users", viewerCreate.status === 403, `status=${viewerCreate.status}`);

  // ---- M3 batch 2: issue report + dry-run send ----
  const reportsPage = await fetch(`${BASE}/reports?projectId=${PROJECT}`, { headers: { cookie }, redirect: "manual" });
  check("M3-20 reports page renders", reportsPage.status === 200, `status=${reportsPage.status}`);

  const issue = await fetch(`${BASE}/api/monitor/reports`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ projectId: PROJECT, kind: "monthly" }),
  });
  const issueBody = await issue.json().catch(() => ({}));
  check("M3-21 issue report", issue.ok && !!issueBody.id && issueBody.mode === "dryrun",
    `status=${issue.status} id=${issueBody.id} mode=${issueBody.mode}`);

  const issue2 = await fetch(`${BASE}/api/monitor/reports`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ projectId: PROJECT, kind: "monthly" }),
  });
  const issue2Body = await issue2.json().catch(() => ({}));
  check("M3-22 re-issue supersedes previous", issue2.ok && issue2Body.id && issue2Body.id !== issueBody.id,
    `status=${issue2.status} id=${issue2Body.id}`);

  const listReports = await fetch(`${BASE}/api/monitor/reports?projectId=${PROJECT}`, { headers: { cookie } });
  const listReportsBody = await listReports.json().catch(() => ({}));
  const issuedOnly = (listReportsBody.reports ?? []).filter((r) => r.status === "issued");
  check("M3-23 list issued reports", listReports.ok && issuedOnly.length >= 1,
    `status=${listReports.status} issued=${issuedOnly.length}`);

  const reportId = issue2Body.id ?? issuedOnly[0]?.id;
  if (reportId) {
    const dl = await fetch(`${BASE}/api/monitor/reports/${reportId}`, { headers: { cookie } });
    const dlBuf = Buffer.from(await dl.arrayBuffer());
    check("M3-24 download issued PDF", dl.ok && dlBuf.subarray(0, 5).toString() === "%PDF-",
      `status=${dl.status} bytes=${dlBuf.byteLength}`);

    const dlForbidden = await fetch(`${BASE}/api/monitor/reports/${reportId}`, { headers: { cookie: realCookie } });
    // viewer has access to PROJECT so download OK; check OTHER project issue 403 instead via send
    check("M3-25 viewer can download assigned report", dlForbidden.ok || dlForbidden.status === 200,
      `status=${dlForbidden.status}`);

    const send = await fetch(`${BASE}/api/monitor/reports/${reportId}/send`, {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ projectId: PROJECT, recipients: ["tvgs.extra@example.com"] }),
    });
    const sendBody = await send.json().catch(() => ({}));
    check("M3-26 send dry-run", send.ok && sendBody.mode === "dryrun" && (sendBody.sent ?? 0) >= 1,
      `status=${send.status} mode=${sendBody.mode} sent=${sendBody.sent} failed=${sendBody.failed}`);

    const viewerSend = await fetch(`${BASE}/api/monitor/reports/${reportId}/send`, {
      method: "POST", headers: { cookie: realCookie, "content-type": "application/json" },
      body: JSON.stringify({ projectId: PROJECT }),
    });
    check("M3-27 viewer cannot send report", viewerSend.status === 403, `status=${viewerSend.status}`);
  } else {
    check("M3-24 report id present", false, "no issued report id");
  }

  // ---- M3 bugfix batches A/B/C ----
  const worker = await fetch(`${BASE}/maplibre-gl-worker.mjs`, { method: "HEAD" });
  check("M3-30 maplibre worker public", worker.status === 200, `status=${worker.status}`);

  const filtered = await fetch(`${BASE}/api/monitor/summary?projectId=${PROJECT}&toDate=2026-07-31`, { headers: { cookie } });
  const filteredBody = await filtered.json().catch(() => ({}));
  check("M3-31 summary cycle filter", filtered.ok && (filteredBody.counts?.total ?? 0) > 0,
    `status=${filtered.status} points=${filteredBody.counts?.total}`);

  const ExcelJS = (await import("exceljs")).default;
  const pool3 = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: false });
  const point = await pool3.query("select code from monitor.instrument where project_id=$1 and type_code=$2 order by code limit 1", [PROJECT, "settlement"]);
  await pool3.end();
  if (point.rows[0]?.code) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("nhap");
    ws.addRow(["Mã điểm", "Cao độ H (m)", "Ghi chú"]);
    ws.addRow([point.rows[0].code, 9.987, "E2E synthetic"]);
    const xbuf = await wb.xlsx.writeBuffer();
    const fd = new FormData();
    fd.set("file", new Blob([xbuf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "e2e-nhap.xlsx");
    fd.set("projectId", PROJECT);
    fd.set("typeCode", "settlement");
    fd.set("cycleNo", "99");
    fd.set("surveyedAt", "2026-11-28");
    fd.set("dryRun", "true");
    const xl = await fetch(`${BASE}/api/monitor/measurements/excel`, { method: "POST", headers: { cookie }, body: fd });
    const xlBody = await xl.json().catch(() => ({}));
    check("M3-32 Excel preview maps readings", xl.ok && (xlBody.matched ?? 0) >= 1,
      `status=${xl.status} matched=${xlBody.matched} unknown=${(xlBody.unknown ?? []).length}`);
  } else check("M3-32 settlement point", false, "missing");

  const fontPdf = await fetch(`${BASE}/api/monitor/report?projectId=${PROJECT}&kind=monthly`, { headers: { cookie } });
  const fontBuf = Buffer.from(await fontPdf.arrayBuffer());
  check("M3-33 PDF embeds Vietnamese font", fontPdf.ok && fontBuf.toString("latin1").includes("Geist"),
    `status=${fontPdf.status} bytes=${fontBuf.byteLength}`);

  // ---- Inclinometer dashboard ----
  const incPage = await fetch(`${BASE}/inclinometer?projectId=${PROJECT}`, { headers: { cookie }, redirect: "manual" });
  check("M3-34 inclinometer page renders", incPage.status === 200, `status=${incPage.status}`);
  const incNoParam = await fetch(`${BASE}/inclinometer`, { headers: { cookie }, redirect: "manual" });
  check("M3-36 inclinometer page defaults a project", incNoParam.status === 200, `status=${incNoParam.status}`);
  const incApi = await fetch(`${BASE}/api/monitor/incl-profiles?projectId=${PROJECT}`, { headers: { cookie } });
  const incBody = await incApi.json().catch(() => ({}));
  check("M3-35 inclinometer profile API", incApi.ok && (incBody.instruments?.length ?? 0) >= 1 && (incBody.readings?.length ?? 0) >= 1,
    `status=${incApi.status} instruments=${incBody.instruments?.length} readings=${incBody.readings?.length} cycles=${incBody.cycles?.length}`);

  const bad = await fetch(`${BASE}/api/monitor/import`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}",
  });
  check("E-09 bad import rejected", bad.status === 400 || bad.status === 415, `status=${bad.status}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\nE2E local: ${results.length - failed.length}/${results.length} pass`);
if (failed.length) process.exit(1);
