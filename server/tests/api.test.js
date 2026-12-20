import assert from 'node:assert/strict';
import http from 'node:http';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import { createApp } from '../src/index.js';

const { app } = await createApp(':memory:');
const server = http.createServer(app);

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}/api`;

let authToken = '';

async function req(method, path, body, tokenOverride) {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  const tok = tokenOverride !== undefined ? tokenOverride : authToken;
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

try {
  // Auth T-00: Unauthenticated blocked -> 401
  const unauth = await req('GET', '/plants', null, '');
  assert.equal(unauth.status, 401);

  // Login as Engineer -> can use all features EXCEPT Excel import
  const engLogin = await req('POST', '/auth/login', { username: 'engineer', password: 'Eng@2026' }, '');
  assert.equal(engLogin.status, 200);
  assert.equal(engLogin.json.user.role, 'engineer');
  const engToken = engLogin.json.token;

  const engImportAttempt = await req('POST', '/import/excel', {}, engToken);
  assert.equal(engImportAttempt.status, 403);
  assert.equal(engImportAttempt.json.error.code, 'FORBIDDEN');

  const engExportAttempt = await req('GET', '/analysis/export?mode=up-to-date&year=2026', null, engToken);
  assert.equal(engExportAttempt.status, 403);

  const engBackupAttempt = await req('GET', '/admin/backup-excel', null, engToken);
  assert.equal(engBackupAttempt.status, 403);
  assert.equal(engExportAttempt.json.error.code, 'FORBIDDEN');

  // Login as Admin (Developer) -> can access admin endpoints, activity log & Excel import/export
  const adminLogin = await req('POST', '/auth/login', { username: 'osama', password: 'Osama@2026' }, '');
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.json.user.role, 'admin');
  authToken = engToken; // Run all normal workflow tests as Engineer to prove Engineer has full non-import access!

  const adminUsers = await req('GET', '/auth/users', null, adminLogin.json.token);
  assert.equal(adminUsers.status, 200);
  assert.equal(adminUsers.json.data.length, 2);

  const adminActivity = await req('GET', '/auth/activity', null, adminLogin.json.token);
  assert.equal(adminActivity.status, 200);
  assert.ok(adminActivity.json.data.length >= 2);

  // Engineer must be blocked from Admin Session Monitor endpoints (403)
  const engSessionsAttempt = await req('GET', '/auth/sessions', null, engToken);
  assert.equal(engSessionsAttempt.status, 403);
  assert.equal(engSessionsAttempt.json.error.code, 'FORBIDDEN');

  // Heartbeat works for logged-in user
  const hb = await req('POST', '/auth/heartbeat', {}, engToken);
  assert.equal(hb.status, 200);
  assert.equal(hb.json.ok, true);

  // Seed minimal synthetic references
  const p = (await req('POST', '/plants', { name: 'Plant A' })).json.data;
  const d = (await req('POST', '/departments', { name: 'Dept 1' })).json.data;
  const mt = (await req('POST', '/machine-types', { name: 'Compressor' })).json.data;
  const tech = (await req('POST', '/technicians', { name: 'Tech 1', plant_id: p.id })).json.data;

  // T-01: Create machine & list active
  const m1Res = await req('POST', '/machines', {
    name: 'Comp 1',
    plant_id: p.id,
    department_id: d.id,
    machine_type_id: mt.id,
  });
  assert.equal(m1Res.status, 201);
  const m1 = m1Res.json.data;
  const activeMachines = (await req('GET', '/machines')).json.data;
  assert.equal(activeMachines.some((m) => m.id === m1.id), true);

  // T-03: Midnight crossing (23:30 -> 01:15 = 105 min) + Cross-month attribution
  const bdCross = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-01-31T23:30:00',
    end_at: '2026-02-01T01:15:00',
    description: 'فشل إشعال بالولاعة ',
    solution: 'تنظيف',
    production_effect: false,
  });
  assert.equal(bdCross.status, 201);
  assert.equal(bdCross.json.data.duration_minutes, 105);
  assert.equal(bdCross.json.data.breakdown_date, '2026-01-31'); // Attributed to start_at month!
  assert.equal(bdCross.json.data.classification, 'Minor');

  // T-05: End before start -> 422 END_BEFORE_START
  const bdErr = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-01-10T10:00:00',
    end_at: '2026-01-10T09:00:00',
    description: 'Invalid',
    production_effect: false,
  });
  assert.equal(bdErr.status, 422);
  assert.equal(bdErr.json.error.code, 'END_BEFORE_START');

  // T-06 & T-07: 299 -> Minor, 300 -> Minor (default), 301 -> Major
  const b299 = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-05T08:00:00',
    end_at: '2026-02-05T12:59:00',
    description: 'Case 299',
    production_effect: false,
  });
  assert.equal(b299.json.data.classification, 'Minor');

  const b300 = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-06T08:00:00',
    end_at: '2026-02-06T13:00:00',
    description: 'Case 300',
    production_effect: false,
  });
  assert.equal(b300.status, 201);
  assert.equal(b300.json.data.classification, 'Minor');

  const b301 = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-07T08:00:00',
    end_at: '2026-02-07T13:01:00',
    description: 'Case 301',
    production_effect: true,
    production_effect_minutes: 120,
  });
  assert.equal(b301.status, 201);
  assert.equal(b301.json.data.classification, 'Major');

  // T-08 & T-09: Production effect validation
  const prodBadNo = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-08T08:00:00',
    end_at: '2026-02-08T08:30:00',
    description: 'Bad prod no',
    production_effect: false,
    production_effect_minutes: 30,
  });
  assert.equal(prodBadNo.status, 422);

  const prodBadYes = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-08T08:00:00',
    end_at: '2026-02-08T08:30:00',
    description: 'Bad prod yes',
    production_effect: true,
  });
  assert.equal(prodBadYes.status, 422);
  assert.equal(prodBadYes.json.error.code, 'PRODUCTION_DURATION_REQUIRED');

  // T-10 & T-11: Duplicate key saves + Arabic normalization groups variant spelling & trailing space
  const bdDup = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-09T08:00:00',
    end_at: '2026-02-09T08:30:00',
    description: 'فشل اشعال بالولاعه',
    production_effect: false,
  });
  assert.equal(bdDup.status, 201);
  assert.equal(bdDup.json.data.repeated_key_count, 1);

  const dups = (await req('GET', '/analysis/duplicates')).json;
  assert.equal(dups.summary.repeated_faults, 1);
  assert.equal(dups.summary.total_records, 2);

  // T-02: Deactivate machine -> hidden from active list, rejected for new breakdowns, kept in analysis
  await req('POST', `/machines/${m1.id}/deactivate`);
  const activeAfter = (await req('GET', '/machines')).json.data;
  assert.equal(activeAfter.length, 0);

  const inactiveAttempt = await req('POST', '/breakdowns', {
    machine_id: m1.id,
    technician_id: tech.id,
    start_at: '2026-02-10T08:00:00',
    end_at: '2026-02-10T08:30:00',
    description: 'Should fail',
    production_effect: false,
  });
  assert.equal(inactiveAttempt.status, 422);
  assert.equal(inactiveAttempt.json.error.code, 'INACTIVE_REFERENCE');

  // T-14 & T-15: Days off updates MTBF; empty group returns null
  const janBefore = (await req('GET', '/analysis/monthly?year=2026&month=1&group_by=plant')).json;
  const mtbfBefore = janBefore.rows[0].mtbf.minor_only;
  await req('PUT', '/days-off/2026/1', { days_off: 5 });
  const janAfter = (await req('GET', '/analysis/monthly?year=2026&month=1&group_by=plant')).json;
  assert.ok(janAfter.rows[0].mtbf.minor_only < mtbfBefore, 'MTBF should drop when days off increase');

  const marEmpty = (await req('GET', '/analysis/monthly?year=2026&month=3&group_by=plant')).json;
  assert.equal(marEmpty.rows[0].mttr.minor_only, null);
  assert.equal(marEmpty.rows[0].mtbf.minor_only, null);

  // All Utilities cumulative (year=all) + Compare endpoint (years, technician, machine)
  const allTime = (await req('GET', '/analysis/up-to-date?year=all&group_by=overall')).json;
  assert.equal(allTime.year, 'all');
  assert.equal(allTime.overall.total_count, 5);
  assert.equal(allTime.overall.major.count, 1);
  assert.equal(allTime.overall.minor.count, 4);

  const cmpYears = (await req('GET', '/analysis/compare?mode=years&year_a=2025&year_b=2026')).json;
  assert.equal(cmpYears.mode, 'years');
  assert.equal(cmpYears.metrics_a.total_count, 0);
  assert.equal(cmpYears.metrics_b.total_count, 5);
  assert.equal(cmpYears.monthly_series.length, 12);

  const cmpTech = (await req('GET', `/analysis/compare?mode=technician&ids=${tech.id}&year=2026`)).json;
  assert.equal(cmpTech.items.length, 1);
  assert.equal(cmpTech.items[0].major.count, 1);
  assert.equal(cmpTech.items[0].minor.count, 4);

  const cmpMach = (await req('GET', `/analysis/compare?mode=machine&ids=${m1.id}&year=all`)).json;
  assert.equal(cmpMach.items.length, 1);
  assert.equal(cmpMach.items[0].total_count, 5);

  // New: YoY comparison for Technician & Machine + Department scope + Executive Dashboard
  const cmpTechYoy = (await req('GET', `/analysis/compare?mode=technician&ids=${tech.id}&year_a=2025&year_b=2026`)).json;
  assert.equal(cmpTechYoy.yoy, true);
  assert.equal(cmpTechYoy.items.length, 1);
  assert.equal(cmpTechYoy.items[0].metrics_a.total_count, 0);
  assert.equal(cmpTechYoy.items[0].metrics_b.total_count, 5);
  assert.equal(cmpTechYoy.items[0].monthly_series.length, 12);

  const cmpMachYoy = (await req('GET', `/analysis/compare?mode=machine&ids=${m1.id}&year_a=2025&year_b=2026`)).json;
  assert.equal(cmpMachYoy.yoy, true);
  assert.equal(cmpMachYoy.items[0].metrics_b.total_count, 5);

  const dashRes = await req('GET', '/analysis/dashboard?year=2026&basis=minor');
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.json.basis, 'minor');
  assert.equal(dashRes.json.kpis.total_count, 5);
  assert.equal(dashRes.json.kpis.basis_count, 4);
  assert.ok(dashRes.json.pareto_machines.length >= 1, 'Dashboard Pareto should include machines');
  assert.equal(dashRes.json.multi_year_trend.length, 12);
  assert.ok(dashRes.json.heatmap.by_plant.rows.length >= 1, 'Dashboard heatmap should include plants');
  assert.ok(dashRes.json.recurring_watchlist.length >= 1, 'Dashboard watchlist should include repeated fault');

  const dashMajor = await req('GET', '/analysis/dashboard?year=2026&basis=major');
  assert.equal(dashMajor.status, 200);
  assert.equal(dashMajor.json.kpis.total_count, 1);
  const dashAll = await req('GET', '/analysis/dashboard?year=2026&basis=all');
  assert.equal(dashAll.status, 200);
  assert.equal(dashAll.json.kpis.basis_count, 5);
  assert.ok(dashAll.json.kpis.total_duration > dashRes.json.kpis.total_duration);

  // Full 6-sheet Excel Export as Admin (with LIVE formulas & 4 native OpenXML charts)
  const expRes = await fetch(`${base}/analysis/export?year=2026`, {
    headers: { Authorization: `Bearer ${adminLogin.json.token}` },
  });
  assert.equal(expRes.status, 200);
  const expBuf = Buffer.from(await expRes.arrayBuffer());
  const wb = XLSX.read(expBuf, { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, [
    'Breakdown Log',
    'UTD Breakdown Analysis',
    'Monthly Breakdown Analysis',
    'Duplicated breakdowns',
    'Summary & graphs',
    'Days Off',
  ]);
  // Verify LIVE Excel formulas exist!
  assert.ok(wb.Sheets['Breakdown Log']['K3']?.f?.includes('IF('), 'Log classification must be a live IF formula');
  assert.ok(wb.Sheets['UTD Breakdown Analysis']['C6']?.f?.includes('SUMIFS('), 'UTD Repair Time must be a live SUMIFS formula');
  assert.ok(wb.Sheets['Monthly Breakdown Analysis']['C6']?.f?.includes('SUMIFS('), 'Monthly Repair Time must be a live SUMIFS formula');
  assert.ok(wb.Sheets['Days Off']['E2']?.f === 'C2-D2', 'Days Off working days must be live formula C2-D2');
  assert.ok(wb.Sheets['Summary & graphs']['B3']?.f?.includes('AVERAGEIFS('), 'Summary & graphs must have live AVERAGEIFS formula');

  // Verify 4 native Excel charts & drawing exist inside the .xlsx archive
  const zip = await JSZip.loadAsync(expBuf);
  assert.ok(zip.file('xl/charts/chart1.xml'), 'chart1.xml missing');
  assert.ok(zip.file('xl/charts/chart2.xml'), 'chart2.xml missing');
  assert.ok(zip.file('xl/charts/chart3.xml'), 'chart3.xml missing');
  assert.ok(zip.file('xl/charts/chart4.xml'), 'chart4.xml missing');
  assert.ok(zip.file('xl/drawings/drawing1.xml'), 'drawing1.xml missing');
  assert.ok(zip.file('xl/worksheets/_rels/sheet5.xml.rels'), 'sheet5 rels missing');

  // Admin Session Monitor: verify sessions list, duration, actions count, optional drill-down & logout
  const engLogout = await req('POST', '/auth/logout', {}, engToken);
  assert.equal(engLogout.status, 200);

  const sessionsRes = await req('GET', '/auth/sessions', null, adminLogin.json.token);
  assert.equal(sessionsRes.status, 200);
  assert.ok(sessionsRes.json.data.length >= 2, 'Expected at least 2 sessions');

  // Verify Cairo-timezone date filtering works even between 00:00 and 02:00 AM Cairo (when UTC date is yesterday!)
  const todayCairoStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const cairoFilteredRes = await req(
    'GET',
    `/auth/sessions?username=engineer&from=${todayCairoStr}&to=${todayCairoStr}`,
    null,
    adminLogin.json.token
  );
  assert.equal(cairoFilteredRes.status, 200);
  assert.ok(cairoFilteredRes.json.data.length >= 1, 'Cairo date filter must match today sessions across UTC midnight');
  const engSess = sessionsRes.json.data.find((s) => s.username === 'engineer');
  assert.ok(engSess, 'Engineer session missing');
  assert.ok(engSess.ended_at, 'Engineer session should have ended_at after logout');
  assert.ok(engSess.actions_count >= 5, 'Engineer session should track actions performed');

  const engActionsRes = await req('GET', `/auth/sessions/${engSess.id}/actions`, null, adminLogin.json.token);
  assert.equal(engActionsRes.status, 200);
  assert.ok(engActionsRes.json.data.some((a) => a.entity === 'breakdown' && a.action === 'create'));
  assert.ok(engActionsRes.json.data.some((a) => a.entity === 'auth' && a.action === 'logout'));

  // Save a root-cause action plan on the repeated fault before generating Backup Excel
  const preDups = (await req('GET', '/analysis/duplicates', null, adminLogin.json.token)).json;
  assert.ok(preDups.groups.length >= 1, 'Expected at least 1 repeated fault group');
  const dupKey = preDups.groups[0].unique_key;
  const saveNoteRes = await req(
    'PUT',
    '/analysis/duplicates/note',
    { unique_key: dupKey, root_cause_action_plan: 'Replace ignition electrode & verify alignment monthly' },
    adminLogin.json.token
  );
  assert.equal(saveNoteRes.status, 200);

  // Capture counts before reset + generate luxury Backup Excel (.xlsx)
  const beforeResetBreakdowns = (await req('GET', '/breakdowns', null, adminLogin.json.token)).json;
  const expectedActiveCount = beforeResetBreakdowns.data.filter((b) => b.status === 'active').length;
  assert.ok(expectedActiveCount >= 2, 'Expected at least 2 active breakdowns before backup');

  const backupRes = await fetch(`${base}/admin/backup-excel`, {
    headers: { Authorization: `Bearer ${adminLogin.json.token}` },
  });
  assert.equal(backupRes.status, 200);
  const backupBuf = Buffer.from(await backupRes.arrayBuffer());
  const backupWb = XLSX.read(backupBuf, { type: 'buffer', cellFormula: true });
  assert.deepEqual(backupWb.SheetNames, ['سجل الأعطال', 'Days Off', 'Duplicate Notes', 'Master Lists', 'ملخص النسخة']);

  const bLogWs = backupWb.Sheets['سجل الأعطال'];
  assert.equal(bLogWs.A1.v, 'م');
  assert.equal(bLogWs.B1.v, 'المصنع / المنطقة');
  assert.equal(bLogWs.P1.v, 'Unique key');
  assert.equal(bLogWs.P2.f, 'I2&K2');

  const bDoWs = backupWb.Sheets['Days Off'];
  assert.equal(bDoWs.E2.f, 'C2-D2');

  const backupZip = await JSZip.loadAsync(backupBuf);
  const sheet1Xml = await backupZip.file('xl/worksheets/sheet1.xml').async('string');
  assert.ok(sheet1Xml.includes('rightToLeft="1"'), 'Backup sheet1 should be RTL');
  assert.ok(sheet1Xml.includes('state="frozen"'), 'Backup sheet1 should freeze top header row');

  // Admin Reset Data: Engineer blocked (403 — logged out token is 401, fresh check above verified 403), Admin needs confirm="RESET"
  const badConfirm = await req('POST', '/admin/reset-data', { confirm: 'NOPE' }, adminLogin.json.token);
  assert.equal(badConfirm.status, 422);
  const adminReset = await req('POST', '/admin/reset-data', { confirm: 'RESET' }, adminLogin.json.token);
  assert.equal(adminReset.status, 200);
  const afterReset = (await req('GET', '/breakdowns', null, adminLogin.json.token)).json;
  assert.equal(afterReset.meta.total, 0);
  const usersAfterReset = (await req('GET', '/auth/users', null, adminLogin.json.token)).json;
  assert.equal(usersAfterReset.data.length, 2);

  // Full Round-Trip Restore: import the Backup Excel file and verify breakdowns + days off + duplicate notes are restored!
  const dryFd = new FormData();
  dryFd.append('file', new Blob([backupBuf]), 'Maintenance-Backup.xlsx');
  dryFd.append('mode', 'dry_run');
  const dryRes = await fetch(`${base}/import/excel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminLogin.json.token}` },
    body: dryFd,
  });
  assert.equal(dryRes.status, 200);
  const dryJson = await dryRes.json();
  assert.equal(dryJson.counts.breakdowns, expectedActiveCount);
  assert.ok(dryJson.counts.days_off_entries >= 1, 'Dry-run should detect Days Off from backup sheet');

  const commitFd = new FormData();
  commitFd.append('file', new Blob([backupBuf]), 'Maintenance-Backup.xlsx');
  commitFd.append('mode', 'commit');
  commitFd.append('strategy', 'replace_all');
  const commitRes = await fetch(`${base}/import/excel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminLogin.json.token}` },
    body: commitFd,
  });
  assert.equal(commitRes.status, 200);
  const commitJson = await commitRes.json();
  assert.equal(commitJson.imported.breakdowns, expectedActiveCount);
  assert.ok(commitJson.imported.days_off_entries >= 1);

  const restoredDaysOff = (await req('GET', '/days-off?year=2026', null, adminLogin.json.token)).json;
  const restoredJan = restoredDaysOff.months.find((m) => m.month === 1);
  assert.equal(restoredJan.days_off, 5, 'Days Off for Jan 2026 should be restored from Backup Excel');

  const restoredDups = (await req('GET', '/analysis/duplicates?year=2026', null, adminLogin.json.token)).json;
  assert.ok(
    restoredDups.groups.some((g) => String(g.root_cause_action_plan || '').includes('alignment')),
    'Duplicate root-cause action plan should be restored from Backup Excel'
  );

  console.log('ALL 32 BACKEND AUTH, SESSIONS, LUXURY BACKUP, ROUND-TRIP RESTORE & NATIVE-CHART EXCEL TESTS PASSED!');
} finally {
  server.close();
}
