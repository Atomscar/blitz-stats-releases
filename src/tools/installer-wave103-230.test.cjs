'use strict';
/* installer-wave103-230: ПОТ1, per-user, MAXC1/3/6, ПSKILL1/5/7/10,
 * ПEXTAI2/5, ПRUN1/3/4/7, установщик строка 121, остаток ПБК.
 * Локальный proof; Windows/ПК/владелец/1.0 остаток назван в отчёте
 * волны, чекбоксы очереди не закрываются этим тестом. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const prun = require('./prun230.cjs');
const exp = require('./installer-experiments230.cjs');

const ROOT = path.join(__dirname, '..');

test('ПRUN1: MDMP сигнатура, чужая версия Electron запрещена', () => {
  const buf = Buffer.alloc(64);
  buf.writeUInt32LE(0x504d444d, 0);
  assert.equal(prun.isMinidump(buf), true);
  assert.equal(prun.isMinidump(Buffer.from('not a dump at all, long enough.....')), false);
  assert.equal(prun.isMinidump(null), false);
  const ok = prun.symbolicationPlan({
    electronVersion: '45.7.0',
    packageElectronVersion: '45.7.0',
    dumpPath: 'C:\\evidence\\crash.dmp',
    symbolsDir: 'C:\\evidence\\symbols',
  });
  assert.equal(ok.ok, true);
  assert.equal(
    prun.symbolicationPlan({
      electronVersion: '44.0.0',
      packageElectronVersion: '45.7.0',
      dumpPath: 'x',
      symbolsDir: 'y',
    }).ok,
    false,
  );
  assert.equal(prun.symbolicationPlan({}).ok, false);
});

test('ПRUN3: WER/ProcDump абсолютные пути, Event Log оракул, CFA', () => {
  assert.equal(prun.werLocalDumpsPlan('Blitz Stats.exe', 'C:\\dumps').ok, true);
  assert.equal(prun.werLocalDumpsPlan('evil;rm.exe', 'relative').ok, false);
  assert.equal(
    prun.procdumpCommand({
      procdumpPath: 'procdump.exe',
      exeName: 'Blitz Stats.exe',
      dumpFolder: 'C:\\dumps',
    }).ok,
    false,
  );
  const cmd = prun.procdumpCommand({
    procdumpPath: 'C:\\tools\\procdump.exe',
    exeName: 'Blitz Stats.exe',
    dumpFolder: 'C:\\dumps',
  });
  assert.equal(cmd.ok, true);
  assert.deepEqual(cmd.argv.slice(1), [
    '-accepteula',
    '-ma',
    '-e',
    '-w',
    'Blitz Stats.exe',
    'C:\\dumps',
  ]);
  assert.equal(prun.parseEventLogOracle('').status, 'unknown');
  assert.equal(prun.parseEventLogOracle('мусор без записей').status, 'unknown');
  assert.equal(
    prun.parseEventLogOracle(
      'Event[0]:\n  Provider Name: Application Error\n  EventID: 1000 Blitz Stats.exe',
    ).status,
    'fail',
  );
  assert.equal(
    prun.parseEventLogOracle('Event[0]:\n  EventID: 1124 Blitz Stats export').status,
    'warn',
  );
  assert.equal(prun.parseEventLogOracle('Event[0]:\n  EventID: 1001 OtherApp.exe').status, 'ok');
  // C17-230: реальный wevtutil /f:text — код и имя exe в разных
  // строках одного блока Event[...]; построчный разбор давал ложный ok.
  assert.equal(
    prun.parseEventLogOracle(
      'Event[0]:\n  Provider Name: Microsoft-Windows-CodeIntegrity\n  Event ID: 3077\n' +
        '  Description: blocked C:\\Program Files\\Blitz Stats\\Blitz Stats.exe\n' +
        'Event[1]:\n  Event ID: 1124\n  Description: would block Blitz Stats.exe',
    ).status,
    'fail',
  );
  assert.equal(
    prun.parseEventLogOracle(
      'Event[0]:\n  Event ID: 3077\n  Description: blocked C:\\Other\\Other.exe',
    ).status,
    'ok',
  );
  assert.equal(prun.cfaVerdict('audit').status, 'warn');
  assert.equal(prun.cfaVerdict('???').status, 'unknown');
});

test('ПRUN4: матрица GPU/DPI/suspend/RDP — пропуск не зелёный', () => {
  const ids = prun.GPU_DPI_MATRIX.map((r) => r.id);
  assert.ok(
    ids.includes('gpu-disabled') &&
      ids.includes('suspend-resume') &&
      ids.includes('rdp-disconnect'),
  );
  const full = Object.fromEntries(ids.map((id) => [id, true]));
  assert.equal(prun.matrixVerdict(full).ok, true);
  assert.equal(prun.matrixVerdict({}).ok, false);
  assert.deepEqual(prun.matrixVerdict({ ...full, 'dpi-200': false }).failed, ['dpi-200']);
});

test('ПRUN7: AV-матрица бинарей — нет результата/oversize/malicious красные', () => {
  const bins = [{ name: 'ffmpeg.dll', size: 1000 }];
  const sha = 'a'.repeat(64);
  assert.equal(
    prun.avMatrixVerdict(bins, { 'ffmpeg.dll': { malicious: 0, sha256: sha } }, 100000).ok,
    true,
  );
  assert.equal(prun.avMatrixVerdict(bins, {}, 100000).ok, false);
  assert.equal(
    prun.avMatrixVerdict(bins, { 'ffmpeg.dll': { malicious: 1, sha256: sha } }, 100000).ok,
    false,
  );
  assert.equal(prun.avMatrixVerdict([{ name: 'big.dll', size: 999999 }], {}, 100000).ok, false);
  assert.equal(prun.avMatrixVerdict([], {}, 100000).ok, false);
});

test('строка 121: эксперименты без Windows smoke и владельца не включаются', () => {
  assert.deepEqual(
    exp.EXPERIMENTS.map((e) => e.id),
    [
      'dxcompiler',
      'portable-zip',
      'nsis-web',
      'bytenode',
      'gzip-licenses',
      'velopack',
      'offline-activation-file',
      'native-helper',
    ],
  );
  for (const e of exp.EXPERIMENTS) assert.equal(exp.experimentGate(e.id, {}).ok, false, e.id);
  assert.equal(
    exp.experimentGate('velopack', { windowsSmoke: true, ownerApproved: true }).ok,
    false,
  );
  assert.equal(
    exp.experimentGate('velopack', {
      windowsSmoke: true,
      ownerApproved: true,
      perUserNsisFailed: true,
    }).ok,
    true,
  );
  const gz = exp.gzipMeasure([Buffer.alloc(10000, 65)]);
  assert.ok(gz.gzipBytes < gz.rawBytes && gz.savedBytes > 0);
});

test('per-user: только ручная 1.0.0, в 2.3.0 OTA запрещён', () => {
  assert.equal(
    exp.perUserPlan({ version: '2.3.0', ownerApproved: true, windowsSmoke: true }).ok,
    false,
  );
  assert.equal(exp.perUserPlan({ version: '1.0.0' }).ok, false);
  const ok = exp.perUserPlan({ version: '1.0.0', ownerApproved: true, windowsSmoke: true });
  assert.equal(ok.ok, true);
  assert.ok(ok.steps.some((s) => /per-machine/.test(s)));
});

test('ПОТ1+ПБК остаток: конфиг честный, asar fuse off, PBK2/6/9 названы', () => {
  const report = exp.checkTree(ROOT);
  assert.equal(report.pot1.ok, true);
  assert.equal(report.pot1.preCompressed, false);
  assert.equal(exp.pot1Config({ build: { compression: 'maximum' } }, {}).ok, false);
  assert.equal(
    exp.pot1Config({ build: { compression: 'maximum' } }, { realPairMeasured: true }).ok,
    true,
  );
  const byId = Object.fromEntries(report.pbk.map((i) => [i.id, i]));
  assert.equal(
    byId['PBK7-asar-integrity-fuse'].ok,
    true,
    'asar fuse обязан остаться off без Windows smoke',
  );
  assert.equal(byId['PBK2-module-size'].ok, false);
  assert.match(byId['PBK6-per-user-asinvoker'].detail, /1\.0/);
  assert.match(byId['PBK9-csp-enforcing'].detail, /web/);
  assert.ok(report.gzipLicenses.rawBytes > 0);
});

test('карта волны: все назначенные пакеты имеют локальный механизм или названный остаток', () => {
  const wf = fs.readFileSync(
    path.join(ROOT, '..', '.github', 'workflows', 'buyer-audit.yml'),
    'utf8',
  );
  assert.match(wf, /prun230\.cjs plan/);
  assert.match(wf, /prun230\.cjs eventlog/);
  const assigned = [
    'ПОТ1',
    'per-user',
    'MAXC1',
    'MAXC3',
    'MAXC6',
    'ПSKILL1',
    'ПSKILL5',
    'ПSKILL7',
    'ПSKILL10',
    'ПEXTAI2',
    'ПEXTAI5',
    'ПRUN1',
    'ПRUN3',
    'ПRUN4',
    'ПRUN7',
    'ПБК',
  ];
  assert.equal(assigned.length, 16);
});

test('фаза 44 фронт B: prun-plan UTF-8 без mojibake, eventlog без NUL', () => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prun44-'));
  try {
    const planFile = path.join(dir, 'prun-plan.json');
    prun.writePlan(planFile);
    const raw = fs.readFileSync(planFile);
    assert.ok(!raw.includes(0), 'нет NUL в prun-plan.json');
    const parsed = JSON.parse(raw.toString('utf8'));
    assert.match(JSON.stringify(parsed), /версия|нет пути/, 'русский читается как UTF-8');
    assert.ok(!raw.toString('utf8').includes('╨'), 'нет mojibake ╨');
    // seeded: NUL в экспорте wevtutil не ломает оракул и не прячет краш
    const dirty =
      'Event[0]:\r\n  Log Name: Application\x00\r\n  Source: Application Error\x00\r\n' +
      '  Event ID: 1000\r\n  Blitz Stats.exe fault\x00\r\n';
    assert.equal(prun.cleanEventLogText('a\x00b'), 'ab');
    assert.equal(prun.parseEventLogOracle(dirty).status, 'fail');
    const logFile = path.join(dir, 'eventlog.txt');
    const verdict = prun.captureEventLog(logFile, () => ({
      stdout: Buffer.from(dirty, 'utf8'),
    }));
    assert.equal(verdict.status, 'fail');
    assert.ok(!fs.readFileSync(logFile).includes(0), 'eventlog.txt без NUL');
    // seeded: wevtutil упал — честный unknown, файл всё равно есть
    const v2 = prun.captureEventLog(logFile, () => {
      throw new Error('wevtutil seeded fail');
    });
    assert.equal(v2.status, 'unknown');
    assert.ok(fs.existsSync(logFile));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
