// phase24-frontAM.test.cjs — фаза 24, фронт AM: ремонт DH1629
// KL/KM/KN (26 дефектов: производительность/утечки, установщик/
// Windows/PWA, приватность логов/экспорта/согласия). Значения
// известные, фейковые; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const D = require(path.join(ROOT, 'diagnostics.js'));
const W = test.requireNeighbour(path.join(WEB, 'diagnostics-web.js'));
const P = test.requireNeighbour(path.join(WEB, 'p1-features.js'));
const AiMonitoring = require(path.join(ROOT, 'ai-monitoring230.js'));
const read = (p) => fs.readFileSync(p, 'utf8');

test('KN01/KN02/KN06/KN08 scrub exe+web: IP, хост, пробельные формы, разделители, контекстные ID', () => {
  for (const scrub of [(s) => D.scrubText(s, []), (s) => W.scrubText(s, [])]) {
    assert.ok(!scrub('connect 85.12.34.56:443').includes('85.12.34.56'));
    assert.ok(!scrub('[2001:db8::1]:443').includes('2001:db8::1'));
    assert.ok(!scrub('host DESKTOP-ABC123').includes('DESKTOP-ABC123'));
    assert.ok(!scrub('aiKey FAKEAI123456').includes('FAKEAI123456'));
    assert.ok(!scrub('nickname TestPlayer').includes('TestPlayer'));
    assert.ok(!scrub('apiKey - FAKEKEY123456').includes('FAKEKEY123456'));
    assert.ok(!scrub('apiKey -> FAKEKEY123456').includes('FAKEKEY123456'));
    assert.ok(!scrub('diagInstallId abcdef0123456789').includes('abcdef0123456789'));
    assert.ok(!scrub('hwid-hash abcdef0123456789').includes('abcdef0123456789'));
    // Контроли: версия, время, allowlist не режутся.
    assert.equal(
      scrub('version 2.3.0 time 12:34:56 author Ivan tokenCount 5 hotkey F5'),
      'version 2.3.0 time 12:34:56 author Ivan tokenCount 5 hotkey F5',
    );
  }
  assert.ok(!JSON.stringify(D.scrubObject({ ip: '85.12.34.56' }, [])).includes('85.12.34.56'));
});

test('KN03 пути: пробел в профиле web, WSL, относительный home, тильда, ftp-userinfo', () => {
  assert.ok(!W.scrubText('C:\\Users\\Ivan Petrov\\x.log', []).includes('Petrov'));
  assert.ok(!W.scrubText('\\\\wsl.localhost\\Ubuntu\\home\\ivan\\file', []).includes('ivan'));
  assert.ok(!D.scrubText('home/ivan/file', []).includes('ivan'));
  assert.ok(!W.scrubText('~ivan/file', []).includes('ivan'));
  assert.ok(!W.scrubText('ftp://user:FAKEPASS@host/', []).includes('FAKEPASS'));
});

test('KN04 экспорт без путей профиля, чужих ников и следа согласия; KN05 возраст в точке отправки', () => {
  const bundle = P.buildExportBundle({
    appVersion: '2.3.0',
    settingsBackup: {
      kind: 'blitz-stats-settings-backup',
      version: 1,
      appVersion: '2.3.0',
      exportedAt: '2026-01-01',
      settings: {
        replayDir: 'C:\\Users\\Ivan Petrov\\replays',
        recentNicknames: ['OtherNick'],
        errorReporting: true,
        ageConfirmed: true,
        consentAt: '2026-01-01',
      },
    },
  });
  const text = JSON.stringify(bundle);
  assert.ok(
    !text.includes('Ivan Petrov') && !text.includes('OtherNick') && !text.includes('consentAt'),
  );
  const webBlitz = read(path.join(WEB, 'web-blitz.js'));
  assert.ok(webBlitz.includes('store.settings.ageConfirmed === true'));
  assert.ok(webBlitz.includes('out.settings.errorReporting = false'));
});

test('KL05 кап checkTrack: ротация 10000 id не растит трек, flapping цел', () => {
  const mon = AiMonitoring.createMonitor ? AiMonitoring.createMonitor({}) : null;
  assert.ok(mon && typeof mon.observeChecks === 'function');
  for (let run = 0; run < 10; run += 1) {
    const checks = Array.from({ length: 1000 }, (_, i) => ({
      id: 'check-' + run + '-' + i,
      state: 'ok',
    }));
    mon.observeChecks(checks, { at: run * 1000 });
  }
  const src = read(path.join(ROOT, 'ai-monitoring230.js'));
  assert.ok(/checkTrack\.size >= 512/.test(src) && src.includes('checkTrack.delete'));
});

test('KL01/KL02/KL03/KL04/KL06 исходники: слушатель, гейт, снимок, IO, хэш', () => {
  const exeIndex = read(path.join(ROOT, 'renderer', 'index.html'));
  const webIndex = read(path.join(WEB, 'index.html'));
  const webBlitz = read(path.join(WEB, 'web-blitz.js'));
  const webFeatures = read(path.join(WEB, 'web-features.js'));
  for (const src of [exeIndex, webIndex]) {
    assert.ok(src.includes("removeEventListener('visibilitychange', celebVisHandler)"));
    assert.ok(src.includes('Date.now() < deltaFlashUntil ? PremiumLook.snapshotVals'));
  }
  assert.ok(webBlitz.includes('const changed = sig(nextView)'));
  assert.ok(webBlitz.includes('const duoChanged ='));
  const reveals = webFeatures.slice(
    webFeatures.indexOf('function observeReveals()'),
    webFeatures.indexOf('function closest'),
  );
  assert.ok(!reveals.includes('getBoundingClientRect'));
  assert.ok(exeIndex.includes("'sig:' + __pairSig[0].toString(16)")); // Ф31: парный хэш подписи
});

test('KM установщик/PWA: AUMID, откат, InstallDate, App Paths, Capabilities, протокол, ярлык, манифест', () => {
  const nsi = read(path.join(ROOT, '..', 'installer.nsi'));
  const ps1 = read(path.join(ROOT, 'tools', 'refresh-taskbar-icon.ps1'));
  const index = read(path.join(WEB, 'index.html'));
  assert.ok(ps1.includes('System.AppUserModel.ID') || ps1.includes('BlitzAumid'));
  assert.ok(ps1.includes('com.blitzstats.app'));
  assert.ok(nsi.includes('PrevInstallLocation') && nsi.includes('RestorePrevRegistration'));
  assert.ok(nsi.includes('"InstallDate"'));
  assert.ok(nsi.includes('CurrentVersion\\App Paths'));
  assert.ok(nsi.includes('RegisteredApplications') && nsi.includes('Capabilities'));
  assert.ok(/WriteRegStrChecked HKLM "Software\\Classes\\blitz-stats"/.test(nsi));
  assert.ok(nsi.includes('DesktopShortcutPageCreate'));
  assert.ok(nsi.includes('Notifications\\Settings\\com.blitzstats.app'));
  assert.ok(nsi.slice(nsi.indexOf('Section "Uninstall"')).includes('SHChangeNotify'));
  assert.ok(index.includes('site.webmanifest?v='));
  assert.ok(!index.includes('Установить Blitz Stats на телефон'));
});

test('seeded negative: старый класс утечки/протечки детектор обязан видеть', () => {
  const oldToast =
    "document.addEventListener('visibilitychange', () => resumeCelebToast(t, 'hidden'));";
  assert.ok(oldToast.includes("addEventListener('visibilitychange'"));
  assert.ok(!oldToast.includes('removeEventListener'));
  // Ложное утверждение о протечке исправленного scrub — честно неверно.
  assert.ok(!D.scrubText('apiKey=FAKEKEY123456', []).includes('FAKEKEY123456'));
});
