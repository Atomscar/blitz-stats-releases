'use strict';
// pskill-wave2-230: ПSKILL1/7/8/9/10-230 (волна 2, useful-finds
// №822/828/829/830/831). Локально доказуемое — чистыми функциями и
// файлами; Windows-only (SAC реестр, Sandbox, упакованный exe, Store)
// честно skip/refused, не false-green.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const Sac = require('../sac230.js');
const Buyer = require('./buyer-audit-exe230.cjs');
const Sandbox = require('./sandbox230.cjs');
const Dre = require('./defect-ledger230.cjs');
const Sbom = require('./sbom230.cjs');

// --- ПSKILL1 SAC ---
test('SAC: разбор реестра 0/1/2 и мусор = unknown, не off', () => {
  const line = (v) =>
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy\r\n' +
    '    VerifiedAndReputablePolicyState    REG_DWORD    ' +
    v +
    '\r\n';
  assert.equal(Sac.parseSacRegOutput(line('0x0')), 0);
  assert.equal(Sac.parseSacRegOutput(line('0x1')), 1);
  assert.equal(Sac.parseSacRegOutput(line('0x2')), 2);
  assert.equal(Sac.parseSacRegOutput(line('0x7')), null);
  assert.equal(Sac.parseSacRegOutput(''), null);
  assert.equal(Sac.parseSacRegOutput(null), null);
});

test('SAC: включён = warn + Store-действие, не «отключите защиту»', () => {
  const v = Sac.sacVerdict(1, 'win32');
  assert.equal(v.status, 'warn');
  assert.match(v.detail, /3077\/3089/);
  assert.match(v.action, /Microsoft Store \(MSIX\)/);
  assert.match(v.action, /Не отключайте Smart App Control/);
  assert.equal(Sac.sacVerdict(0, 'win32').status, 'ok');
  assert.equal(Sac.sacVerdict(2, 'win32').status, 'warn');
  assert.equal(Sac.sacVerdict(null, 'win32').status, 'skip');
  assert.equal(Sac.sacVerdict(1, 'linux').status, 'skip');
});

test('SAC: readSacState инъекция, ошибка чтения = skip', async () => {
  const ok = await Sac.readSacState({
    platform: 'win32',
    execFile: (_f, _args, _opts, cb) =>
      cb(null, '    VerifiedAndReputablePolicyState    REG_DWORD    0x1\r\n'),
  });
  assert.equal(ok.state, 'on');
  const bad = await Sac.readSacState({
    platform: 'win32',
    execFile: (_f, _args, _opts, cb) => cb(new Error('нет ключа'), ''),
  });
  assert.equal(bad.status, 'skip');
  assert.equal((await Sac.readSacState({ platform: 'linux' })).status, 'skip');
});

test('SAC: диагностика эмитит smart-app-control, каталог и упаковка на месте', async () => {
  const Diagnostics = require('../diagnostics.js');
  const r = await Diagnostics.runDiagnostics({
    reportingEnabled: false,
    sacState: () => Sac.sacVerdict(1, 'win32'),
  });
  const c = r.checks.find((x) => x.id === 'smart-app-control');
  assert.ok(c, 'проверка SAC есть в диагностике');
  assert.equal(c.status, 'warn');
  assert.match(c.title, /Smart App Control/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('sac230.js'), 'sac230.js в build.files');
  const ordering = fs.readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('sac230.js'), 'sac230.js в asar-ordering');
  const health = require('../health-checks230.js');
  assert.ok(health.CHECK_IDS.includes('smart-app-control'));
});

test('MSIX: шаблон с плейсхолдерами, скрипт без Identity отказывает', () => {
  const manifest = fs.readFileSync(path.join(__dirname, 'msix230', 'AppxManifest.xml'), 'utf8');
  assert.match(manifest, /__STORE_IDENTITY_NAME__/);
  assert.match(manifest, /runFullTrust/);
  assert.match(manifest, /Windows\.FullTrustApplication/);
  const script = fs.readFileSync(path.join(__dirname, 'msix230', 'build-msix.ps1'), 'utf8');
  assert.match(script, /exit 2/);
  assert.match(script, /makeappx/);
  assert.ok(!/signtool/i.test(script), 'платная подпись не подключается');
});

// --- ПSKILL10 buyer-аудит ---
test('buyer: классификация контролов, мёртвые и опасные честно', () => {
  const s = Buyer.summarizeInventory([
    { tag: 'button', text: 'Статистика', visible: true, clicked: true, effect: 'dom-mutation' },
    { tag: 'button', text: 'Мёртвая', visible: true, clicked: true, effect: '' },
    { tag: 'button', text: 'Сбросить всё', visible: true, clicked: false },
    { tag: 'button', text: 'Скрытая', visible: false, clicked: false },
    { tag: 'input', type: 'text', text: '', visible: true, clicked: false },
    { tag: 'a', text: 'Пустая', visible: true, href: 'javascript:void(0)', clicked: false },
  ]);
  assert.equal(s.by.alive, 1);
  assert.equal(s.by.dead, 2);
  assert.equal(s.by['skipped-danger'], 1);
  assert.equal(s.ok, false);
  const good = Buyer.summarizeInventory([
    { tag: 'button', text: 'Сессия', visible: true, clicked: true, effect: 'navigation' },
  ]);
  assert.equal(good.ok, true);
  assert.equal(Buyer.summarizeInventory([]).ok, false, 'пустой инвентарь не PASS');
});

test('buyer: артефакт сверяется с каналом, без эталона = unknown', () => {
  const ch = Buyer.parseChannelLatest("version: 2.3.0\nsha512: 'abc+/='\n");
  assert.equal(ch.version, '2.3.0');
  assert.equal(ch.sha512, 'abc+/=');
  assert.equal(Buyer.artifactVerdict({ sha256: 'AA', sha512: 'x' }, {}).status, 'unknown');
  assert.equal(
    Buyer.artifactVerdict({ sha256: 'aa', sha512: 'x' }, { sha256: 'AA' }).status,
    'match',
  );
  assert.equal(
    Buyer.artifactVerdict({ sha256: 'aa', sha512: 'x' }, { sha512: 'y' }).status,
    'mismatch',
  );
  const profile = Buyer.freshProfileDir(123);
  assert.deepEqual(profile.entriesBefore, [], 'свежий профиль пуст, дефолты не сидятся');
  fs.rmSync(profile.dir, { recursive: true, force: true });
});

// --- ПSKILL7 Sandbox ---
test('sandbox: Home/неизвестная редакция = честный отказ с условием', () => {
  assert.equal(Sandbox.editionVerdict('Professional', 'win32').ok, true);
  assert.equal(Sandbox.editionVerdict('Enterprise', 'win32').ok, true);
  const home = Sandbox.editionVerdict('Core', 'win32');
  assert.equal(home.ok, false);
  assert.match(home.reason, /Pro\/Enterprise\/Education/);
  assert.equal(Sandbox.editionVerdict(null, 'win32').status, 'unknown');
  assert.equal(Sandbox.editionVerdict('Professional', 'linux').ok, false);
});

test('sandbox: .wsb read-only setup, сеть выкл, evidence writable', () => {
  const wsb = Sandbox.buildWsb({
    setupDir: 'C:\\a & b',
    evidenceDir: 'C:\\ev',
    scriptPath: 'C:\\BlitzSetup\\sandbox-install-test.ps1',
  });
  assert.match(wsb, /<Networking>Disable<\/Networking>/);
  assert.match(wsb, /C:\\a &amp; b/);
  assert.match(wsb, /<ReadOnly>true<\/ReadOnly>/);
  assert.match(wsb, /LogonCommand/);
  assert.throws(() => Sandbox.buildWsb({}));
});

test('sandbox: остатки после uninstall = FAIL, нет этапа = FAIL', () => {
  assert.equal(Sandbox.diffSnapshots(['a'], ['a']).ok, true);
  assert.deepEqual(Sandbox.diffSnapshots(['a'], ['a', 'b']).leftovers, ['b']);
  const good = {
    installed: true,
    firstLaunchOk: true,
    uninstalled: true,
    before: [],
    afterUninstall: [],
  };
  assert.equal(Sandbox.evidenceVerdict(good).ok, true);
  assert.equal(Sandbox.evidenceVerdict({ ...good, afterUninstall: ['C:\\Blitz Stats'] }).ok, false);
  assert.equal(Sandbox.evidenceVerdict({ installed: true }).ok, false);
  assert.match(Sandbox.renderEvidenceMd(good), /PASS/);
  const ps1 = fs.readFileSync(
    path.join(__dirname, 'sandbox230', 'sandbox-install-test.ps1'),
    'utf8',
  );
  assert.match(ps1, /sandbox-evidence\.json/);
  assert.match(ps1, /Uninstall\.exe/);
});

// --- ПSKILL8 DRE/PCE ---
function ledgerFixture() {
  const defects = [];
  for (let i = 0; i < 96; i++) {
    defects.push({ id: 'pre-' + i, version: '2.3.0', phase: 'pre', foundAt: '2026-12-01' });
  }
  defects.push(
    {
      id: 'esc-1',
      version: '2.3.0',
      phase: 'escaped',
      foundAt: '2026-12-20',
      cause: 'нет теста',
      gate: 'buyer-аудит',
    },
    {
      id: 'esc-2',
      version: '2.3.0',
      phase: 'escaped',
      foundAt: '2027-02-01',
      cause: 'SAC',
      gate: 'sandbox',
    },
  );
  return { schema: 1, releases: [{ version: '2.3.0', releasedAt: '2026-12-13' }], defects };
}

test('DRE: окно 30/90, escape после окна не входит в 30', () => {
  const led = ledgerFixture();
  const m30 = Dre.windowMetric(led, '2.3.0', 30, Date.parse('2027-03-01'));
  assert.equal(m30.escaped, 1);
  assert.equal(m30.total, 97);
  assert.ok(m30.escapeRate < 0.05);
  assert.equal(m30.windowClosed, true);
  const m90 = Dre.windowMetric(led, '2.3.0', 90, Date.parse('2027-03-01'));
  assert.equal(m90.escaped, 2);
  assert.throws(() => Dre.windowMetric(led, '2.3.0', 7, Date.now()));
});

test('DRE: гейт только закрытое окно и escape строго ниже 5%', () => {
  const led = ledgerFixture();
  assert.equal(
    Dre.gateVerdict(led, '2.3.0', 30, Date.parse('2026-12-20')).ok,
    false,
    'окно открыто',
  );
  assert.equal(Dre.gateVerdict(led, '2.3.0', 30, Date.parse('2027-03-01')).ok, true);
  const bad = ledgerFixture();
  bad.defects = bad.defects
    .slice(0, 10)
    .concat([{ id: 'e1', version: '2.3.0', phase: 'escaped', foundAt: '2026-12-20' }]);
  const v = Dre.gateVerdict(bad, '2.3.0', 30, Date.parse('2027-03-01'));
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => /без причины/.test(p)));
  assert.ok(v.problems.some((p) => /escape rate/.test(p)));
  assert.equal(Dre.gateVerdict(Dre.emptyLedger(), '2.3.0', 30, Date.now()).ok, false);
  assert.equal(Dre.escapedList(led, '2.3.0').length, 2);
  const onDisk = Dre.loadLedger(path.join(__dirname, 'defect-ledger.json'));
  assert.deepEqual(Dre.validateLedger(onDisk), []);
});

// --- ПSKILL9 SBOM/аттестации ---
test('SBOM: генерация из lock, verify, привязка к subject', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbom230-'));
  const subject = path.join(tmp, 'BlitzStats-Setup-2.3.0.exe');
  fs.writeFileSync(subject, 'fake-installer-bytes');
  const sha = Sbom.sha256File(subject);
  const sbom = Sbom.buildSbom(lock, { subjectSha256: sha, subjectName: path.basename(subject) });
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.ok(sbom.components.length > 50, 'компонентов из lock: ' + sbom.components.length);
  const v = Sbom.verifySbom(sbom, {
    subjectSha256: sha,
    mustInclude: ['electron-updater', 'tesseract.js'],
  });
  assert.equal(v.ok, true, v.problems.join('; '));
  assert.equal(Sbom.verifySbom(sbom, { subjectSha256: 'deadbeef' }).ok, false);
  assert.equal(Sbom.verifySbom({ bomFormat: 'CycloneDX', components: [] }).ok, false);
  assert.equal(Sbom.verifySbom(null).ok, false);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('аттестации: workflow verify до канала, SBOM-attest на месте', () => {
  const wf = fs.readFileSync(
    path.join(root, '..', '.github', 'workflows', 'av-release-gate.yml'),
    'utf8',
  );
  assert.match(wf, /attest-build-provenance/);
  assert.match(wf, /attest-sbom/);
  assert.match(wf, /gh attestation verify/);
  assert.match(wf, /cyclonedx\.org\/bom/);
  assert.match(wf, /sbom230\.cjs verify/);
});
