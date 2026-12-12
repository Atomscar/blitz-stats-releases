// Blitz Stats — отпечаток компьютера (HWID) для привязки лицензии.
// Версия схемы: hwid-v1. Только main-процесс Electron / Node. НЕ вызывать из renderer.
//
// Что собирается (только это, ничего больше):
//   board — серийный номер материнской платы  (systeminformation: baseboard().serial)
//   disk  — серийный номер системного диска   (systeminformation: diskLayout()[*].serialNum)
//   uuid  — SMBIOS UUID                       (systeminformation: system().uuid)
//
// Что НЕ собирается никогда: MAC-адрес, hostname, имя пользователя, MachineGuid
// как самостоятельный компонент (см. ниже), серийники CPU/RAM, IP.
//
// За пределы машины уходит ТОЛЬКО SHA-256-хэш каждого компонента и общий хэш.
// Сырые серийные номера не покидают машину: они хэшируются сразу после чтения,
// в память/лог/ошибки не попадают (см. тесты: test-no-raw-serial-leak).
//
// Порог совпадения: 2 из 3 компонентов. Замена одного компонента (диск, плата
// или UUID после перепрошивки BIOS) НЕ ломает активацию; замена двух —
// требуется перепривязка (сброс через поддержку/портал).
//
// MachineGuid (реестр Windows, node-machine-id): меняется при переустановке
// Windows, поэтому как самостоятельный компонент НЕ годится. Используется
// только как fallback-компонент `fallback`, когда systeminformation отдала
// меньше двух компонентов (например, серийники пустые на дешёвых платах):
// тогда отпечаток помечается weak:true, а совпадение в деградированном режиме
// требует равенства всех доступных компонентов.
//
// Зависимости (НЕ устанавливаются здесь, только подготовка):
//   npm install systeminformation node-machine-id
//   systeminformation — MIT, 0 зависимостей. node-machine-id — MIT.
// В тестах обе зависимости подменяются моками — реальное железо не нужно.

const crypto = require('node:crypto');

const SCHEMA_VERSION = 'hwid-v1';
const MATCH_THRESHOLD = 2;

// Значения-заглушки, которые производители пишут вместо серийника.
// Такой «серийник» — не серийник: компонент считается отсутствующим.
const PLACEHOLDERS = new Set([
  '',
  'none',
  'not applicable',
  'not available',
  'unknown',
  'default string',
  'to be filled by o.e.m.',
  'to be filled by oem',
  'o.e.m.',
  'o.e.m',
  'oem',
  'not specified',
  'system serial number',
  'n/a',
  'na',
  '00000000',
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  '03000200-0400-0500-0006-000700080009', // известный фейковый UUID некоторых BIOS
]);

function normalizeComponent(raw) {
  // ПЛИЦ: только строки; 0/true — мусор, не компонент.
  if (typeof raw !== 'string') return null;
  // Пробелы схлопываем ДО проверки заглушек: 'To  be filled by O.E.M.'
  // с двойным пробелом — та же заглушка миллионов ПК.
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return null;
  if (PLACEHOLDERS.has(collapsed.toLowerCase())) return null;
  const v = collapsed.toUpperCase().replace(/\s+/g, '');
  if (!v || v.length < 4) return null;
  if (PLACEHOLDERS.has(v) || PLACEHOLDERS.has(v.toLowerCase())) return null;
  // Все-нули/все-F/один повторяющийся символ и числовые последовательности
  // ('00000000000000000000', 'FFFFFFFFFFFFFFFF', '123456789') — заглушки.
  if (/^(.)\1+$/.test(v)) return null;
  if (/^\d{6,}$/.test(v)) {
    let asc = true;
    let desc = true;
    for (let i = 1; i < v.length; i += 1) {
      if (+v[i] !== +v[i - 1] + 1) asc = false;
      if (+v[i] !== +v[i - 1] - 1) desc = false;
    }
    if (asc || desc) return null;
  }
  return v;
}

function hashComponent(name, value) {
  // Доменное разделение: хэш платы нельзя переиспользовать как хэш диска.
  return crypto
    .createHash('sha256')
    .update(`${SCHEMA_VERSION}:${name}:${value}`, 'utf8')
    .digest('hex');
}

function combinedHash(componentHashes) {
  const parts = ['board', 'disk', 'uuid', 'fallback']
    .filter((n) => componentHashes[n])
    .map((n) => `${n}=${componentHashes[n]}`);
  return crypto
    .createHash('sha256')
    .update(`${SCHEMA_VERSION}|${parts.join('|')}`, 'utf8')
    .digest('hex');
}

// Выбор диска: первый НЕсъёмный физический диск в детерминированном порядке
// (сортировка по имени устройства), чтобы добавление второго диска/USB-флешки
// не меняло отпечаток. Съёмные диски (USB) игнорируются полностью.
function pickSystemDisk(diskLayout) {
  if (!Array.isArray(diskLayout) || diskLayout.length === 0) return null;
  const fixed = diskLayout
    .filter((d) => d && (d.type === 'HD' || d.type === 'SSD' || d.type === 'NVMe' || !d.type))
    .filter((d) => {
      const iface = String(d.interfaceType || '').toUpperCase();
      // ПЛИЦ: USB и removable игнорируются полностью, без fallback-пула.
      return iface !== 'USB' && d.removable !== true;
    })
    .sort((a, b) =>
      String(a.device || a.name || '').localeCompare(String(b.device || b.name || '')),
    );
  const pool = fixed; // ПЛИЦ: нет фиксированных — нет компонента, флешка не становится HWID
  for (const d of pool) {
    const serial = normalizeComponent(d.serialNum);
    if (serial) return serial;
  }
  return null;
}

/**
 * Собирает отпечаток. Зависимости инжектятся для тестов:
 *   getFingerprint({ si, machineIdSync })
 *   si — объект с методами baseboard(), system(), diskLayout() (systeminformation)
 *   machineIdSync — функция из node-machine-id (fallback)
 * Без аргументов пытается require('systeminformation') / require('node-machine-id');
 * если пакетов нет (этот репозиторий подготовки), возвращает weak-отпечаток
 * с available=0 и source='unavailable' — НЕ падает.
 *
 * Возвращает ТОЛЬКО хэши (сырых серийников в результате нет):
 * {
 *   version: 'hwid-v1', fingerprint: '<sha256 hex>',
 *   components: { board: '<sha256 hex>'|null, disk, uuid, fallback },
 *   available: 0..4, weak: bool, source: 'systeminformation'|'fallback'|'partial'|'unavailable'
 * }
 */
async function getFingerprint(deps = {}) {
  // ПЛИЦ: явно переданный deps (даже null) изолирует тесты от реального железа.
  let si = 'si' in deps ? deps.si : null;
  let machineIdSync = 'machineIdSync' in deps ? deps.machineIdSync : null;
  if (!('si' in deps) && !si) {
    try {
      si = require('systeminformation');
    } catch {
      si = null;
    }
  }
  if (!('machineIdSync' in deps) && !machineIdSync) {
    try {
      machineIdSync = require('node-machine-id').machineIdSync;
    } catch {
      machineIdSync = null;
    }
  }

  const components = { board: null, disk: null, uuid: null, fallback: null };
  let source = 'unavailable';

  if (si) {
    try {
      // ПЛИЦ: синхронный throw/не-promise одного метода не убивает остальные;
      // таймаут 10 с — зависший WMI не держит pending навсегда.
      const call = (fn) => {
        let timer = null;
        return Promise.race([
          Promise.resolve()
            .then(fn)
            .catch(() => null),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), 10000);
          }),
        ]).finally(() => clearTimeout(timer));
      };
      const [baseboard, system, disks] = await Promise.all([
        call(() => si.baseboard()),
        call(() => si.system()),
        call(() => si.diskLayout()),
      ]);
      const board = normalizeComponent(baseboard && baseboard.serial);
      const uuid = normalizeComponent(system && system.uuid);
      const disk = pickSystemDisk(disks);
      if (board) components.board = hashComponent('board', board);
      if (disk) components.disk = hashComponent('disk', disk);
      if (uuid) components.uuid = hashComponent('uuid', uuid);
      source = 'systeminformation';
    } catch {
      // systeminformation упал целиком — идём в fallback, не роняем приложение.
      source = 'unavailable';
    }
  }

  const availableCore = ['board', 'disk', 'uuid'].filter((n) => components[n]).length;

  // Fallback: только если основных компонентов меньше двух.
  if (availableCore < 2 && typeof machineIdSync === 'function') {
    try {
      const raw = machineIdSync();
      const norm = normalizeComponent(raw);
      if (norm) {
        components.fallback = hashComponent('fallback', norm);
        if (source === 'unavailable') source = 'fallback';
        else source = 'partial';
      }
    } catch {
      // fallback тоже недоступен — отпечаток останется weak, приложение живёт.
    }
  }

  const available = Object.values(components).filter(Boolean).length;
  const weak = available < 2;
  return {
    version: SCHEMA_VERSION,
    fingerprint: available === 0 ? '' : combinedHash(components), // ПЛИЦ: нулевой отпечаток — не константа всех ПК
    components,
    available,
    weak,
    source,
  };
}

/**
 * Совпадают ли два отпечатка (текущий ПК vs сохранённый при активации)?
 * Правило: совпавших компонентов >= 2 → тот же ПК.
 * Деградированный режим (на одной из сторон < 2 компонентов): требуется
 * равенство ВСЕХ доступных компонентов и хотя бы один доступный — иначе false.
 * Сравнение — только по хэшам; сырые значения функция никогда не видит.
 * Возвращает { match, matchedCount, reason }.
 */
function matchFingerprints(a, b) {
  const names = ['board', 'disk', 'uuid', 'fallback'];
  const ca = (a && a.components) || {};
  const cb = (b && b.components) || {};
  let matched = 0;
  let comparable = 0;
  for (const n of names) {
    if (ca[n] && cb[n]) {
      comparable += 1;
      if (ca[n] === cb[n]) matched += 1;
    }
  }
  if (comparable === 0)
    return { match: false, matchedCount: 0, reason: 'no-comparable-components' };
  // ПЛИЦ: деградация считается по comparable, не по available с fallback.
  // Нет противоречий (все сравнимые совпали) — тот же ПК, даже если часть
  // компонентов в один из дней WMI не отдал. Есть противоречие — нужно
  // >=2 совпавших (2-of-3); чужой ПК с 1 совпадением и противоречиями не проходит.
  // Мусорные ключи availability не раздувают: считаем только известные имена.
  if (matched >= MATCH_THRESHOLD) {
    return { match: true, matchedCount: matched, reason: 'threshold-met' };
  }
  const ok = matched === comparable && matched >= 1;
  return {
    match: ok,
    matchedCount: matched,
    reason: ok ? 'degraded-full-match' : 'degraded-mismatch',
  };
}

/** Короткий id ПК для логов/поддержки: первые 12 hex общего хэша. Не обратим. */
function shortId(fingerprint) {
  const fp = typeof fingerprint === 'string' ? fingerprint : fingerprint && fingerprint.fingerprint;
  return String(fp || '').slice(0, 12);
}

module.exports = {
  SCHEMA_VERSION,
  MATCH_THRESHOLD,
  getFingerprint,
  matchFingerprints,
  shortId,
  // Экспорт для тестов:
  _normalizeComponent: normalizeComponent,
  _hashComponent: hashComponent,
  _pickSystemDisk: pickSystemDisk,
};
