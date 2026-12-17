// win-env230.test.cjs — MAXC1/3–11, ПSKILL1, ПEXTAI5 (локальная часть).
// Свежий store не нужен: чистые политики, переключатели не включаем.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../win-env230.js');
const SRC = path.join(__dirname, '..');

test('MAXC1: SAC ≠ SmartScreen, MSIX не обещан, run-anyway только SmartScreen', () => {
  const sac = M.installBlockGuide({ sacState: 1 });
  assert.equal(sac.kind, 'sac');
  assert.equal(sac.canRunAnyway, false);
  assert.match(sac.action, /MSIX\) пока нет — не опубликована/);
  assert.match(sac.action, /24H2 Home\/Pro/);
  assert.doesNotMatch(sac.action, /Ставьте .* из Microsoft Store/);
  const ss = M.installBlockGuide({ sacState: 0, smartScreen: true });
  assert.equal(ss.kind, 'smartscreen');
  assert.equal(ss.canRunAnyway, true);
  assert.equal(M.installBlockGuide({}).canRunAnyway, null);
  // В UI/диагностике нет нечестного «ставьте из Store».
  for (const f of ['renderer/index.html', 'health-checks230.js']) {
    assert.doesNotMatch(
      fs.readFileSync(path.join(SRC, f), 'utf8'),
      /Ставьте Blitz Stats из Microsoft Store/,
    );
  }
});

test('MAXC3: EV мгновенной репутации не даёт, submission ID не выдуман', () => {
  assert.equal(M.REPUTATION_POLICY.evInstantReputation, false);
  assert.equal(M.REPUTATION_POLICY.submissionId, null);
  assert.match(M.REPUTATION_POLICY.note, /Microsoft Security Intelligence/);
  const checklist = fs.readFileSync(path.join(SRC, '..', 'RELEASE-CHECKLIST.md'), 'utf8');
  assert.match(checklist, /MAXC3:.*submission ID/);
});

test('MAXC4: двухпроходный DPI-план, DIP не зависит от scaleFactor, ±2', () => {
  const wa = { x: 1920, y: 0, width: 1280, height: 720 }; // второй монитор 150%
  const plan = M.twoPassBoundsPlan({
    bounds: { x: 3000, y: 100, width: 440, height: 200 },
    workArea: wa,
    scaleFactor: 1.5,
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.createHidden, true);
  assert.deepEqual(plan.target, { x: 2760, y: 100, width: 440, height: 200 });
  assert.deepEqual(plan.physical, { width: 660, height: 300 });
  assert.equal(
    M.boundsWithinTolerance({ x: 2762, y: 99, width: 441, height: 200 }, plan.target),
    true,
  );
  assert.equal(
    M.boundsWithinTolerance({ x: 2770, y: 100, width: 440, height: 200 }, plan.target),
    false,
  );
  assert.equal(M.twoPassBoundsPlan({ bounds: null, workArea: wa }).ok, false);
});

test('MAXC5: три пути поимённо, unknown не зелёный, CA-конфликт честный', () => {
  const v = M.proxyPathsVerdict({ renderer: true, main: false });
  assert.equal(v.ok, false);
  assert.deepEqual(v.failed, ['main']);
  assert.deepEqual(v.unknown, ['updater']);
  assert.match(v.detail, /main/);
  assert.match(v.certificateError, /callback\(false\)/);
  assert.match(v.nodeExtraCaCerts, /не гарантируется/);
  assert.equal(M.proxyPathsVerdict({ renderer: true, main: true, updater: true }).ok, true);
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.match(main, /setProxy\(\{ mode: 'system' \}\)/);
  assert.doesNotMatch(main, /certificate-error[\s\S]{0,300}callback\(true\)/);
  // A15: updater — отдельная partition-сессия electron-updater
  // (6.8.11 getNetSession), setProxy обязан стоять и на ней, а проба
  // диагностики — реальный resolveProxy этой сессии, не ok:true.
  assert.match(main, /fromPartition\('electron-updater'\)\.setProxy\(\{ mode: 'system' \}\)/);
  assert.match(main, /fromPartition\('electron-updater'\)\.resolveProxy/);
  assert.doesNotMatch(main, /updater: \{ ok: true \}/);
});

test('MAXC5/A15: заданный прокси fail-closed — прямого fallback в обход нет', async () => {
  const SystemNet = require('../system-net230.js');
  let primaryCalls = 0;
  const fetchJson = SystemNet.createSystemFetchJson({
    primary: async () => {
      primaryCalls += 1;
      return '{"from":"primary-direct"}';
    },
    systemFetch: async () => {
      const e = new Error('proxy tunnel failed: self signed certificate');
      e.code = 'ERR_CERT_AUTHORITY_INVALID';
      throw e;
    },
    resolveProxy: async () => 'PROXY proxy.corp.example:8080',
    userAgent: 'BlitzStats/test',
  });
  await assert.rejects(
    () => fetchJson('https://example.com/x?application_id=SECRET', 5000),
    (e) => !String(e.message).includes('SECRET'),
  );
  assert.equal(primaryCalls, 0, 'MITM/self-signed отказ прокси-пути не лечится прямым соединением');
});

test('MAXC6: манифест NSIS read-back, глубокий профиль и бюджет', () => {
  const nsi = fs.readFileSync(path.join(SRC, '..', 'installer.nsi'), 'utf8');
  const deep = 'C:\\Users\\' + 'a'.repeat(210);
  const r = M.longPathCheck({ manifestText: nsi, profilePath: deep });
  assert.equal(r.nsisLongPathAware, true);
  assert.equal(r.deepProfile, true);
  assert.equal(r.withinBudget, true);
  assert.equal(
    M.longPathCheck({ manifestText: '', profilePath: 'C:\\x' }).nsisLongPathAware,
    false,
  );
});

test('MAXC7: попап основной, toast при DND не доставка', () => {
  assert.equal(M.dndDeliveryVerdict({ popupShown: true, toastShown: false }).delivered, true);
  const no = M.dndDeliveryVerdict({ popupShown: false, toastShown: true });
  assert.equal(no.delivered, false);
  assert.equal(no.toastIsDelivery, false);
  assert.match(no.action, /приоритетные уведомления/);
});

test('MAXC8: OneDrive placeholder и CFA — разные понятные ошибки', () => {
  assert.equal(M.cloudFileErrorVerdict({ placeholder: true }).kind, 'onedrive-placeholder');
  const cfa = M.cloudFileErrorVerdict({ code: 'EPERM', message: 'export Documents' });
  assert.equal(cfa.kind, 'controlled-folder-access');
  assert.match(cfa.action, /разрешить Blitz Stats/);
  assert.equal(M.cloudFileErrorVerdict({}).kind, 'unknown');
});

test('MAXC9: RDP churn — перенос на primary с размером, maximized честно', () => {
  const displays = [{ id: 1, primary: true, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  const r = M.displayChurnPlan({
    bounds: { x: 2500, y: 100, width: 440, height: 200 },
    displays,
    wasMaximized: true,
  });
  assert.equal(r.ok, true);
  assert.equal(r.moved, true);
  assert.deepEqual(r.target, { x: 1480, y: 100, width: 440, height: 200 });
  assert.equal(r.restoreMaximized, false);
  assert.equal(
    M.displayChurnPlan({ bounds: { x: 0, y: 0, width: 10, height: 10 }, displays: [] }).ok,
    false,
  );
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed'])
    assert.match(main, new RegExp(ev));
});

test('MAXC10: Win10 legacy/EOL, Win11 основная, unknown не подтверждён', () => {
  assert.equal(M.osPolicy({ build: 26100 }).supported, true);
  const w10 = M.osPolicy({ build: 19045 });
  assert.equal(w10.supported, 'legacy');
  assert.match(w10.detail, /14 октября 2025/);
  assert.match(w10.trayNote, /не единственный выход/);
  assert.equal(M.osPolicy({}).supported, null);
  const readme = fs.readFileSync(path.join(SRC, '..', 'README.md'), 'utf8');
  assert.match(readme, /Windows 10 22H2/);
});

test('MAXC11: Discord RPC план только при включённом, перебор 0..9', () => {
  assert.equal(M.discordRpcPlan({ enabled: false }).active, false);
  const p = M.discordRpcPlan({ enabled: true });
  assert.equal(p.candidates.length, 10);
  assert.equal(p.candidates[9], 'discord-ipc-9');
  assert.ok(p.rules.some((r) => /clearActivity/.test(r)));
});

test('ПEXTAI5: кольца, канал последним, без аттестации/отката не переключать', () => {
  const r = M.releaseRingsPlan({ done: ['ring0-owner-pc'] });
  assert.equal(r.next, 'staging');
  assert.equal(r.canSwitchChannel, false);
  assert.match(r.rollback, /—/);
  const all = M.releaseRingsPlan({
    done: ['ring0-owner-pc', 'staging', 'percent-100'],
    attestationOk: true,
    rollbackTested: true,
  });
  assert.equal(all.canSwitchChannel, true);
});

test('упаковка: модули в build.files, диагностика реэкспортирует', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('win-env230.js'));
  assert.ok(pkg.build.files.includes('tier-xi230.js'));
  const diag = require('../diagnostics.js');
  assert.equal(diag.WinEnv230, M);
  assert.equal(typeof diag.TierXi230.tierXiRow, 'function');
});
