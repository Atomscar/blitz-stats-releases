// sandbox230.cjs — ПSKILL7-230 (2.3.0): Windows Sandbox install-test.
// Чистый профиль: установка + первый запуск + uninstall, остатки после
// uninstall = FAIL, evidence JSON/MD. Редакция Windows владельца
// неизвестна: Sandbox есть только в Pro/Enterprise/Education (и нужен
// включённый компонент + виртуализация), на Home честный отказ с
// условием, а не false-green. sandbox-mcp из useful-finds №828 не
// тащим (новый проект, «проверить перед доверием») — свой .wsb профиль
// и PowerShell внутри песочницы, без внешних зависимостей.
//
// Использование на Windows владельца/CI:
//   node tools/sandbox230.cjs --check        (редакция/готовность)
//   node tools/sandbox230.cjs --write-wsb <каталог с Setup.exe> <out.wsb>
// Затем открыть .wsb: внутри запустится sandbox-install-test.ps1,
// evidence ляжет в замапленный каталог (sandbox-evidence.json/.md).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX_EDITIONS = ['Professional', 'Enterprise', 'Education'];

// Чистый разбор редакции: вход — EditionID из реестра
// (HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\EditionID),
// напр. Core (=Home), Professional, Enterprise, Education.
function editionVerdict(editionId, platform) {
  if (platform && platform !== 'win32') {
    return {
      ok: false,
      status: 'refused',
      reason: 'Windows Sandbox есть только на Windows (сейчас ' + platform + ')',
    };
  }
  if (!editionId) {
    return {
      ok: false,
      status: 'unknown',
      reason:
        'Редакция Windows неизвестна: проверьте EditionID в реестре. ' +
        'Sandbox требует Pro/Enterprise/Education; на Home тест невозможен.',
    };
  }
  const id = String(editionId).trim();
  if (SANDBOX_EDITIONS.some((e) => id.toLowerCase().startsWith(e.toLowerCase()))) {
    return { ok: true, status: 'supported', reason: 'Редакция ' + id + ' поддерживает Sandbox' };
  }
  return {
    ok: false,
    status: 'refused',
    reason:
      'Редакция ' +
      id +
      ' не поддерживает Windows Sandbox (нужна Pro/Enterprise/Education). ' +
      'Install-test делать на Windows CI или ПК с Pro, а не пропускать молча.',
  };
}

// .wsb профиль: каталог с установщиком маппится read-only, evidence —
// отдельный writable каталог, сеть выключена (установка офлайн),
// LogonCommand запускает скрипт внутри песочницы.
function buildWsb(opts) {
  const o = opts || {};
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (!o.setupDir || !o.evidenceDir || !o.scriptPath) {
    throw new Error('нужны setupDir, evidenceDir и scriptPath');
  }
  return [
    '<Configuration>',
    '  <Networking>Disable</Networking>',
    '  <MappedFolders>',
    '    <MappedFolder>',
    '      <HostFolder>' + esc(o.setupDir) + '</HostFolder>',
    '      <SandboxFolder>C:\\BlitzSetup</SandboxFolder>',
    '      <ReadOnly>true</ReadOnly>',
    '    </MappedFolder>',
    '    <MappedFolder>',
    '      <HostFolder>' + esc(o.evidenceDir) + '</HostFolder>',
    '      <SandboxFolder>C:\\BlitzEvidence</SandboxFolder>',
    '      <ReadOnly>false</ReadOnly>',
    '    </MappedFolder>',
    '  </MappedFolders>',
    '  <LogonCommand>',
    '    <Command>powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' +
      esc(o.scriptPath) +
      '"</Command>',
    '  </LogonCommand>',
    '</Configuration>',
    '',
  ].join('\n');
}

// Остатки после uninstall: снимок до установки vs после удаления.
// leftovers = появившееся и не исчезнувшее; исчезнувшее системное —
// не остаток. FAIL при любом остатке из контролируемых мест.
function diffSnapshots(before, afterUninstall) {
  const b = new Set(Array.isArray(before) ? before : []);
  const a = Array.isArray(afterUninstall) ? afterUninstall : [];
  const leftovers = a.filter((x) => !b.has(x)).sort();
  return { leftovers, ok: leftovers.length === 0 };
}

// Вердикт evidence из песочницы: все этапы обязаны быть явными true,
// отсутствие этапа = FAIL (не «наверное, сработало»).
function evidenceVerdict(ev) {
  const e = ev && typeof ev === 'object' ? ev : {};
  const problems = [];
  if (e.installed !== true) problems.push('установка не подтверждена');
  if (e.firstLaunchOk !== true) problems.push('первый запуск не подтверждён');
  if (e.uninstalled !== true) problems.push('uninstall не подтверждён');
  const diff = diffSnapshots(e.before, e.afterUninstall);
  if (!diff.ok) problems.push('остатки после uninstall: ' + diff.leftovers.join(', '));
  return { ok: problems.length === 0, problems, leftovers: diff.leftovers };
}

function renderEvidenceMd(ev) {
  const v = evidenceVerdict(ev);
  const e = ev || {};
  return [
    '# Windows Sandbox install-test — evidence',
    '',
    '- Установщик: ' + (e.setupFile || '—') + ' (SHA-256: ' + (e.setupSha256 || '—') + ')',
    '- Установка: ' + (e.installed === true ? 'OK' : 'НЕ подтверждена'),
    '- Первый запуск: ' + (e.firstLaunchOk === true ? 'OK' : 'НЕ подтверждён'),
    '- Uninstall: ' + (e.uninstalled === true ? 'OK' : 'НЕ подтверждён'),
    '- Остатки после uninstall: ' + (v.leftovers.length ? v.leftovers.join(', ') : 'нет'),
    '- Вердикт: ' + (v.ok ? 'PASS' : 'FAIL — ' + v.problems.join('; ')),
    '',
  ].join('\n');
}

function readEditionId() {
  if (process.platform !== 'win32') return null;
  try {
    const { execFileSync } = require('node:child_process');
    const out = execFileSync(
      'reg.exe',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', '/v', 'EditionID'],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    );
    const m = out.match(/EditionID\s+REG_SZ\s+(\S+)/);
    return m ? m[1] : null;
  } catch (_e) {
    return null;
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--check')) {
    const v = editionVerdict(readEditionId(), process.platform);
    console.log(JSON.stringify(Object.assign({ platform: process.platform }, v)));
    if (!v.ok) process.exitCode = 2;
    return;
  }
  const wi = argv.indexOf('--write-wsb');
  if (wi >= 0) {
    const setupDir = argv[wi + 1];
    const outFile = argv[wi + 2];
    if (!setupDir || !outFile) throw new Error('--write-wsb <setupDir> <out.wsb>');
    const v = editionVerdict(readEditionId(), process.platform);
    if (!v.ok) {
      console.error('[SANDBOX] ОТКАЗ: ' + v.reason);
      process.exitCode = 2;
      return;
    }
    const evidenceDir = path.join(path.dirname(path.resolve(outFile)), 'sandbox-evidence');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const scriptPath = 'C:\\BlitzSetup\\sandbox-install-test.ps1';
    fs.writeFileSync(
      outFile,
      buildWsb({ setupDir: path.resolve(setupDir), evidenceDir, scriptPath }),
    );
    console.log('[SANDBOX] .wsb записан: ' + outFile + ' evidence: ' + evidenceDir);
    console.log(
      '[SANDBOX] Положите рядом с Setup.exe файл tools/sandbox230/sandbox-install-test.ps1',
    );
    return;
  }
  const ei = argv.indexOf('--evidence');
  if (ei >= 0 && argv[ei + 1]) {
    const ev = JSON.parse(fs.readFileSync(argv[ei + 1], 'utf8'));
    console.log(renderEvidenceMd(ev));
    if (!evidenceVerdict(ev).ok) process.exitCode = 1;
    return;
  }
  console.log(
    'node tools/sandbox230.cjs --check | --write-wsb <setupDir> <out.wsb> | --evidence <json>',
  );
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('[SANDBOX] FAIL: ' + err.message);
    process.exitCode = 1;
  }
}

module.exports = {
  SANDBOX_EDITIONS,
  editionVerdict,
  buildWsb,
  diffSnapshots,
  evidenceVerdict,
  renderEvidenceMd,
};
