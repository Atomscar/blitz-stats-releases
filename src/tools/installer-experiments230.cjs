'use strict';
/*
 * installer-experiments230.cjs — строка 121 очереди + per-user +
 * остаток ПБК + ПОТ1-конфиг (волна установщика 103, 13 Dec 2026).
 * Честный гейт: эксперименты установщика и per-user NSIS — этап 1.0 /
 * решение владельца; в 2.3.0 ничего из этого не включается молча.
 * asar-integrity fuse остаётся ВЫКЛЮЧЕН до Windows smoke с подменой
 * asar (см. tools/set-fuses.js) — этот гейт падает, если его включили.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const EXPERIMENTS = [
  {
    id: 'dxcompiler',
    what: 'dxcompiler вместо/рядом с d3dcompiler_47.dll',
    stage: '1.0-experiment',
  },
  { id: 'portable-zip', what: 'portable zip рядом с portable NSIS', stage: '1.0-experiment' },
  { id: 'nsis-web', what: 'nsis-web установщик', stage: '1.0-experiment' },
  { id: 'bytenode', what: 'bytenode компиляция main', stage: '1.0-experiment' },
  { id: 'gzip-licenses', what: 'gzip лицензий в установщике', stage: 'measure-only' },
  { id: 'velopack', what: 'Velopack вместо NSIS', stage: 'conditional' },
  { id: 'offline-activation-file', what: 'офлайн-активация файлом', stage: '1.0-experiment' },
  { id: 'native-helper', what: 'нативный helper restart/EcoQoS/Job', stage: '1.0-experiment' },
];

// Включение эксперимента требует: Windows smoke evidence + решение
// владельца; Velopack дополнительно — доказанный провал per-user NSIS.
// Без этого гейт красный: эксперимент не попадает в 2.3.0 случайно.
function experimentGate(id, evidence) {
  const exp = EXPERIMENTS.find((e) => e.id === id);
  if (!exp) return { ok: false, problems: ['неизвестный эксперимент: ' + String(id)] };
  const ev = evidence && typeof evidence === 'object' ? evidence : {};
  const problems = [];
  if (ev.windowsSmoke !== true) problems.push(id + ': нет Windows smoke evidence');
  if (ev.ownerApproved !== true) problems.push(id + ': нет решения владельца');
  if (id === 'velopack' && ev.perUserNsisFailed !== true) {
    problems.push('velopack: только если per-user NSIS не зайдёт — провал не доказан');
  }
  return { ok: problems.length === 0, stage: exp.stage, problems };
}

// Per-user NSIS без UAC — момент ручной установки 1.0, не 2.3.0 OTA:
// переключение per-machine -> per-user через OTA оставило бы старую
// копию в Program Files и дубли ярлыков/ARP. План называет шаги 1.0.
function perUserPlan(opts) {
  const o = opts || {};
  const problems = [];
  if (o.version !== '1.0.0')
    problems.push(
      'per-user переключение только в ручной установке 1.0.0, не в ' + String(o.version || '?'),
    );
  if (o.ownerApproved !== true) problems.push('нет решения владельца на per-user');
  if (o.windowsSmoke !== true)
    problems.push('нет Windows smoke per-user установки/обновления/удаления');
  return {
    ok: problems.length === 0,
    problems,
    current: 'per-machine: RequestExecutionLevel admin, Program Files, HKLM ARP',
    steps: [
      'Детект старой per-machine установки (HKLM ARP + Program Files) в установщике 1.0.',
      'Предложить удалить старую копию с правами admin один раз, данные пользователя не трогать.',
      'Новая установка: %LOCALAPPDATA%, HKCU ARP, ярлыки текущего пользователя, без UAC.',
      'OTA дальше обновляет per-user копию без UAC; откат на per-machine не обещать.',
      'Smoke: чистая установка, апгрейд с per-machine, OTA, uninstall без остатков.',
    ],
  };
}

// Остаток ПБК после proofred 13 Dec: PBK2 размер main.js, PBK6
// per-user/asInvoker, PBK7 asar fuse, PBK9 web CSP (чужой домен —
// здесь только назван, не чинится установщиком).
function pbkRemainder(opts) {
  const o = opts || {};
  const items = [];
  const limit = Number.isSafeInteger(o.mainLimit) ? o.mainLimit : 600;
  items.push({
    id: 'PBK2-module-size',
    ok: Number.isSafeInteger(o.mainLines) && o.mainLines <= limit,
    detail:
      'main.js ' +
      String(o.mainLines) +
      ' строк при лимите модуля ' +
      limit +
      ' — распил порциями, будущее',
  });
  const nsi = String(o.installerText || '');
  items.push({
    id: 'PBK6-per-user-asinvoker',
    ok: false,
    detail: /RequestExecutionLevel admin/.test(nsi)
      ? 'установщик admin/per-machine; per-user + asInvoker — этап 1.0/решение владельца'
      : 'RequestExecutionLevel admin не найден — проверить installer.nsi вручную',
  });
  items.push({
    id: 'PBK7-asar-integrity-fuse',
    ok: o.asarFuse === false,
    detail:
      o.asarFuse === false
        ? 'asar-integrity fuse сознательно off; включение только с OTA/repair-совместимостью и Windows smoke подмены asar'
        : 'asar-integrity fuse включён без доказанного Windows smoke — стоп',
  });
  items.push({
    id: 'PBK9-csp-enforcing',
    ok: false,
    detail:
      'web CSP report-only+unsafe-inline — домен web, вынос inline/hash-nonce отдельным пакетом',
  });
  return items;
}

// ПОТ1: конфиг сжатия. maximum+preCompressed меняет размер и время
// дельты; включать без замера на реальной паре релизов нельзя.
function pot1Config(pkg, evidence) {
  const build = (pkg && pkg.build) || {};
  const ev = evidence && typeof evidence === 'object' ? evidence : {};
  const compression = build.compression || 'normal (по умолчанию electron-builder)';
  const preCompressed = build.preCompressed === true;
  const problems = [];
  if ((build.compression === 'maximum' || preCompressed) && ev.realPairMeasured !== true) {
    problems.push('compression maximum/preCompressed без замера на реальной паре релизов');
  }
  return {
    ok: problems.length === 0,
    compression,
    preCompressed,
    problems,
    remainder:
      'Замер store-asar дельты и compression maximum на реальной паре (сборка/ПК) — tools/ota-size-measure.cjs',
  };
}

// gzip лицензий: реальный замер на локальных файлах, не оценка.
function gzipMeasure(buffers) {
  const list = Array.isArray(buffers) ? buffers : [];
  let raw = 0;
  let gz = 0;
  for (const b of list) {
    const buf = Buffer.isBuffer(b) ? b : Buffer.from(String(b || ''), 'utf8');
    raw += buf.length;
    gz += zlib.gzipSync(buf, { level: 9 }).length;
  }
  return {
    files: list.length,
    rawBytes: raw,
    gzipBytes: gz,
    savedBytes: raw - gz,
    savedPercent: raw ? Math.round(((raw - gz) / raw) * 10000) / 100 : 0,
  };
}

function checkTree(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const installerText = fs.readFileSync(path.join(root, '..', 'installer.nsi'), 'utf8');
  const mainLines = fs.readFileSync(path.join(root, 'main.js'), 'utf8').split('\n').length;
  const setFuses = require('./set-fuses.js');
  const { FuseV1Options } = require('@electron/fuses');
  const asarFuse = setFuses.FUSES[FuseV1Options.EnableEmbeddedAsarIntegrityValidation];
  const licenseFiles = ['LICENSE', path.join('..', 'LICENSE-nsis.txt')]
    .map((p) => path.join(root, p))
    .filter((p) => fs.existsSync(p));
  return {
    version: pkg.version,
    pot1: pot1Config(pkg, {}),
    experiments: EXPERIMENTS.map((e) => ({ id: e.id, gate: experimentGate(e.id, {}) })),
    perUser: perUserPlan({ version: pkg.version }),
    pbk: pbkRemainder({ mainLines, installerText, asarFuse }),
    gzipLicenses: gzipMeasure(licenseFiles.map((p) => fs.readFileSync(p))),
  };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const report = checkTree(root);
  console.log(JSON.stringify(report, null, 2));
  // Красный только при нарушении гейтов 2.3.0: asar fuse включён или
  // compression maximum без замера. Остатки 1.0/Windows названы, не прячутся.
  const pbk7 = report.pbk.find((i) => i.id === 'PBK7-asar-integrity-fuse');
  process.exit(report.pot1.ok && pbk7 && pbk7.ok ? 0 : 1);
}

module.exports = {
  EXPERIMENTS,
  experimentGate,
  perUserPlan,
  pbkRemainder,
  pot1Config,
  gzipMeasure,
  checkTree,
};
