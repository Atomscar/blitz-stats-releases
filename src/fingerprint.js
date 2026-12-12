// Blitz Stats — отпечаток компьютера (HWID) для привязки лицензии.
// Версия схемы: hwid-v1. Только main-процесс Electron / Node. НЕ вызывать из renderer.
//
// Что собирается (только это, ничего больше):
//   board — серийный номер материнской платы  (systeminformation: baseboard().serial)
//   disk  — наименьший серийник фиксированных дисков (diskLayout()[*].serialNum);
//           diskAlt — хэши всех фиксированных дисков при >1 (match по пересечению)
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
  // ПAN1-230: заглушки прячутся за разделителями и хвостами:
  // '0000-0000-…', 'FFFF-…-FFF1', 'N.A.', 'None.', 'Unknown1',
  // 'TO-BE-FILLED-BY-OEM' — проверяем форму без пунктуации.
  const bare = v.replace(/[^A-Z0-9]/g, '');
  if (bare.length < 4) return null;
  if (
    /^(UNKNOWN|NONE|NA|NOTAVAILABLE|NOTAPPLICABLE|NOTSPECIFIED|DEFAULTSTRING|TOBEFILLEDBYOEM|OEM|SYSTEMSERIALNUMBER)\d*$/.test(
      bare,
    )
  )
    return null;
  // Все-нули/все-F/один повторяющийся символ и числовые последовательности
  // ('00000000000000000000', 'FFFFFFFFFFFFFFFF', '123456789') — заглушки.
  if (/^(.)\1+$/.test(bare)) return null;
  // ПХВИД230 placeholder-класс: 00000001, FFFFFFF1, AAAAAB и т.п. —
  // почти один повторяющийся символ с хвостом, не серийник.
  if (/^(.)\1{3,}.?$/.test(bare)) return null;
  if (/^0+[0-9A-F]$/.test(bare)) return null;
  if (/^\d{4,}$/.test(bare)) {
    let asc = true;
    let desc = true;
    for (let i = 1; i < bare.length; i += 1) {
      // Циклическая последовательность: '1234567890' — та же заглушка.
      if (+bare[i] !== (+bare[i - 1] + 1) % 10) asc = false;
      if (+bare[i] !== (+bare[i - 1] + 9) % 10) desc = false;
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

// Выбор диска: НЕсъёмные физические диски, съёмные (USB) игнорируются
// полностью. Какой из фиксированных дисков «системный», diskLayout не
// говорит (нет признака загрузки), поэтому компонент — стабильный
// якорь железа, а не претензия на системный диск.
// ПРЕЗ-230: primary — НАИМЕНЬШИЙ серийник среди фиксированных дисков,
// без приоритета типа и без номера устройства: добавление диска с
// большим серийником (любого типа, с любым PHYSICALDRIVE) primary не
// меняет. Прежний выбор (приоритет типа + наибольший серийник)
// перехватывался именно таким добавлением. Добавление диска с меньшим
// серийником primary всё же сменит — это закрывает diskAlt ниже:
// хэши ВСЕХ фиксированных дисков, match засчитывает пересечение
// множеств (см. matchFingerprints). Заодно diskAlt — совместимость
// со старыми отпечатками: сохранённый primary по старому правилу
// (max-serial) входит в текущий diskAlt, пока сам диск на месте.
const DISK_ALT_CAP = 8;
function fixedDiskSerials(diskLayout) {
  if (!Array.isArray(diskLayout) || diskLayout.length === 0) return [];
  // ПAN1-230: тип диска регистронезависим ('nvme'), SATA/ATA — тоже
  // фиксированный диск, а не «неизвестный тип» мимо выбора.
  const typeOf = (d) => String((d && d.type) || '').toUpperCase();
  const serials = new Set();
  for (const d of diskLayout) {
    if (!d || !(['HD', 'SSD', 'NVME', 'SATA', 'ATA'].includes(typeOf(d)) || !d.type)) continue;
    const iface = String(d.interfaceType || '').toUpperCase();
    // ПЛИЦ: USB и removable игнорируются полностью, без fallback-пула.
    if (iface === 'USB' || d.removable === true) continue;
    const serial = normalizeComponent(d.serialNum);
    if (serial) serials.add(serial);
  }
  return [...serials].sort();
}
function pickSystemDisk(diskLayout) {
  const serials = fixedDiskSerials(diskLayout);
  return serials.length ? serials[0] : null;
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
async function getFingerprint(depsArg) {
  // ПAN1-230: getFingerprint(null) — weak-отпечаток, а не TypeError:
  // явный null/мусор изолирует от реального железа, как {} с пустыми deps.
  const deps =
    depsArg === undefined
      ? {}
      : depsArg && typeof depsArg === 'object'
        ? depsArg
        : { si: null, machineIdSync: null };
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
      const diskSerials = fixedDiskSerials(disks);
      if (board) components.board = hashComponent('board', board);
      if (diskSerials.length) {
        components.disk = hashComponent('disk', diskSerials[0]);
        // ПРЕЗ-230: хэши всех фиксированных дисков (только при >1:
        // у однодисковых ПК форма компонентов прежняя). Сервер лишнее
        // поле игнорирует (cleanComponents), локальный match — нет.
        if (diskSerials.length > 1) {
          components.diskAlt = diskSerials
            .slice(0, DISK_ALT_CAP)
            .map((s) => hashComponent('disk', s));
        }
      }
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

  // diskAlt — не отдельный компонент, в available/weak не считается.
  const available = ['board', 'disk', 'uuid', 'fallback'].filter((n) => components[n]).length;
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

// ПРЕЗ-230: множество хэшей диска одной стороны: primary + diskAlt.
function diskHashSet(c) {
  const set = new Set();
  if (c && typeof c.disk === 'string' && c.disk) set.add(c.disk.toLowerCase());
  if (c && Array.isArray(c.diskAlt)) {
    for (const h of c.diskAlt.slice(0, DISK_ALT_CAP)) {
      if (typeof h === 'string' && h) set.add(h.toLowerCase());
    }
  }
  return set;
}
function diskSetsIntersect(ca, cb) {
  const a = diskHashSet(ca);
  const b = diskHashSet(cb);
  if (!a.size || !b.size) return null; // несравнимо
  for (const h of a) if (b.has(h)) return true;
  return false;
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
  const ca = (a && a.components) || {};
  const cb = (b && b.components) || {};
  // ПХВИД230: fallback (MachineGuid) НЕ голосует как ядро. Порог 2-of-3
  // считается только по board/disk/uuid: board+fallback при чужих
  // disk+uuid — другой ПК, а не совпадение.
  let matched = 0;
  let comparable = 0;
  // ПAN1-230: хэши сравниваем без регистра — 'AA…' и 'aa…' один компонент.
  const eq = (x, y) => String(x).toLowerCase() === String(y).toLowerCase();
  for (const n of ['board', 'uuid']) {
    if (ca[n] && cb[n]) {
      comparable += 1;
      if (eq(ca[n], cb[n])) matched += 1;
    }
  }
  // ПРЕЗ-230: диск — пересечение множеств {primary} ∪ diskAlt с обеих
  // сторон. Добавление/удаление НЕсистемного диска и смена правила
  // выбора primary (старый max-serial в сохранённой привязке) не
  // ломают компонент, пока хоть один прежний диск на месте. Голос
  // по-прежнему один из трёх: нужен ещё board или uuid.
  const diskMatch = diskSetsIntersect(ca, cb);
  if (diskMatch !== null) {
    comparable += 1;
    if (diskMatch) matched += 1;
  }
  if (comparable === 0) {
    // Ядра нет ни с одной стороны: fallback-совпадение — деградированный
    // сигнал (weak), противоречие fallback — mismatch.
    if (ca.fallback && cb.fallback) {
      const ok = eq(ca.fallback, cb.fallback);
      return {
        match: ok,
        matchedCount: ok ? 1 : 0,
        reason: ok ? 'degraded-full-match' : 'degraded-mismatch',
      };
    }
    return { match: false, matchedCount: 0, reason: 'no-comparable-components' };
  }
  if (matched >= MATCH_THRESHOLD) {
    return { match: true, matchedCount: matched, reason: 'threshold-met' };
  }
  // ПAN1-230: 1 совпавший из 3 известных — не полный match: скрытые
  // компоненты могли быть чужими. Деградированный match — только когда
  // ОБЕ стороны знают <2 ядерных компонентов и противоречий нет.
  const coreOf = (c) =>
    ['board', 'uuid'].filter((n) => c[n]).length +
    (c.disk || (Array.isArray(c.diskAlt) && c.diskAlt.length) ? 1 : 0);
  const ok =
    matched === comparable &&
    matched >= 1 &&
    coreOf(ca) < MATCH_THRESHOLD &&
    coreOf(cb) < MATCH_THRESHOLD;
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

// ---------- 2.3.0 (П11, п.140): weighted drift с историей ----------
// Советующая (advisory) оценка дрейфа железа поверх matchFingerprints:
// решение о том же ПК по-прежнему принимает 2-of-3, drift ничего не
// разрешает и не запрещает сам — он объясняет и предупреждает.
// Веса: плата стабильнее диска, UUID меняется при перепрошивке BIOS,
// fallback (MachineGuid) — самый слабый сигнал.
const DRIFT_WEIGHTS = Object.freeze({ board: 0.4, disk: 0.35, uuid: 0.25, fallback: 0.1 });
const DRIFT_NAMES = Object.freeze(['board', 'disk', 'uuid', 'fallback']);
const DRIFT_HISTORY_CAP = 24;
const DRIFT_DAY_MS = 24 * 60 * 60 * 1000;

function componentsOf(fp) {
  return fp && typeof fp === 'object' && fp.components && typeof fp.components === 'object'
    ? fp.components
    : {};
}

// История отпечатков [{at, components}]: одинаковый подряд не
// дублируется, кап по длине, сырых серийников здесь нет — только хэши.
function appendFingerprintHistory(history, fingerprint, atMs) {
  // ПХВИД230: в истории только SHA-256 хэши (64 hex), сырые серийники
  // отбрасываются; записи из будущего не принимаются.
  // ПAN1-230: хэши в истории нормализуем в нижний регистр — смена
  // регистра не «смена железа» и не новая запись истории.
  const hashOrNull = (v) =>
    typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : null;
  const nowMs = Date.now();
  const list = (Array.isArray(history) ? history : [])
    .filter(
      (e) =>
        e &&
        typeof e === 'object' &&
        Number.isFinite(e.at) &&
        e.at > 0 &&
        e.at <= nowMs + 5 * 60 * 1000,
    )
    .map((e) => {
      const c = {};
      for (const n of DRIFT_NAMES) c[n] = hashOrNull((e.components || {})[n]);
      return { at: e.at, components: c };
    });
  const comps = {};
  for (const n of DRIFT_NAMES) comps[n] = hashOrNull(componentsOf(fingerprint)[n]);
  const at = Number.isFinite(atMs) ? atMs : nowMs;
  // ПAN1-230: время <=0 (epoch/отрицательное) — битая запись, не история.
  if (at <= 0 || at > nowMs + 5 * 60 * 1000) return list.slice(-DRIFT_HISTORY_CAP);
  const last = list[list.length - 1];
  const same =
    last &&
    DRIFT_NAMES.every(
      (n) => (last.components || {})[n] === comps[n] || (!last.components?.[n] && !comps[n]),
    );
  if (same) return list.slice(-DRIFT_HISTORY_CAP);
  return list.concat([{ at: at, components: comps }]).slice(-DRIFT_HISTORY_CAP);
}

// Скорость изменений по истории: события смены компонента (оба
// значения известны и различны) за окно; норма — на 30 дней.
function driftVelocity(history, nowMs, windowDays) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const win = (Number(windowDays) > 0 ? Number(windowDays) : 90) * DRIFT_DAY_MS;
  const list = (Array.isArray(history) ? history : [])
    .filter((e) => e && Number.isFinite(e.at) && now - e.at <= win && e.at <= now)
    .slice()
    .sort((a, b) => a.at - b.at);
  let events = 0;
  const perComponent = { board: 0, disk: 0, uuid: 0, fallback: 0 };
  for (let i = 1; i < list.length; i++) {
    for (const n of DRIFT_NAMES) {
      const a = (list[i - 1].components || {})[n];
      const b = (list[i].components || {})[n];
      if (a && b && String(a).toLowerCase() !== String(b).toLowerCase()) {
        events += 1;
        perComponent[n] += 1;
      }
    }
  }
  const spanDays =
    list.length > 1 ? Math.max(1, (list[list.length - 1].at - list[0].at) / DRIFT_DAY_MS) : null;
  return {
    events: events,
    perComponent: perComponent,
    windowDays: win / DRIFT_DAY_MS,
    // Нет истории — скорость неизвестна (null), а не ноль.
    changesPer30Days: spanDays == null ? null : +((events / spanDays) * 30).toFixed(3),
    rapid: spanDays != null && events >= 3 && (events / spanDays) * 30 >= 3,
  };
}

// baseline/current — объекты отпечатка; history — прошлые снимки
// (включая, возможно, baseline). score 0..1: доля веса совпавших
// сравнимых компонентов; drift = 1 - score.
function weightedDrift(baseline, current, history, nowMs) {
  const a = componentsOf(baseline);
  const b = componentsOf(current);
  let matchedWeight = 0;
  let comparableWeight = 0;
  const changed = [];
  const missing = [];
  for (const n of DRIFT_NAMES) {
    if (n === 'disk') {
      // ПРЕЗ-230: диск сравнивается пересечением множеств (diskAlt):
      // добавление диска — не дрейф железа.
      const diskMatch = diskSetsIntersect(a, b);
      if (diskMatch !== null) {
        comparableWeight += DRIFT_WEIGHTS.disk;
        if (diskMatch) matchedWeight += DRIFT_WEIGHTS.disk;
        else changed.push('disk');
      } else if (diskHashSet(a).size || diskHashSet(b).size) missing.push('disk');
      continue;
    }
    if (a[n] && b[n]) {
      comparableWeight += DRIFT_WEIGHTS[n];
      if (String(a[n]).toLowerCase() === String(b[n]).toLowerCase())
        matchedWeight += DRIFT_WEIGHTS[n];
      else changed.push(n);
    } else if (a[n] || b[n]) missing.push(n);
  }
  const score = comparableWeight > 0 ? matchedWeight / comparableWeight : null;
  const velocity = driftVelocity(history, nowMs);
  const match = matchFingerprints(baseline, current);
  let level = 'unknown';
  if (score != null) {
    // ПХВИД230: без сравнимого ядра (только fallback) или с пропавшим
    // ядром — не stable, как бы ни совпадал слабый сигнал.
    const coreComparable =
      ['board', 'uuid'].some((n) => a[n] && b[n]) || diskSetsIntersect(a, b) !== null;
    const coreMissing = missing.some((n) => n !== 'fallback');
    level =
      score >= 0.999 && !velocity.rapid && coreComparable && !coreMissing
        ? 'stable'
        : score >= 0.6 && !velocity.rapid
          ? 'watch'
          : 'rebind-likely';
    if (!coreComparable && level === 'stable') level = 'watch';
  }
  return {
    score: score == null ? null : +score.toFixed(6),
    drift: score == null ? null : +(1 - score).toFixed(6),
    changed: changed,
    missing: missing,
    comparableWeight: +comparableWeight.toFixed(6),
    velocity: velocity,
    level: level,
    // Итоговое «тот же ПК» — только правило 2-of-3, не drift.
    match: match.match,
    matchReason: match.reason,
    advisory: true,
  };
}

module.exports = {
  SCHEMA_VERSION,
  MATCH_THRESHOLD,
  getFingerprint,
  matchFingerprints,
  DRIFT_WEIGHTS,
  weightedDrift,
  driftVelocity,
  appendFingerprintHistory,
  shortId,
  // Экспорт для тестов:
  _normalizeComponent: normalizeComponent,
  _hashComponent: hashComponent,
  _pickSystemDisk: pickSystemDisk,
  _fixedDiskSerials: fixedDiskSerials,
  _combinedHash: combinedHash,
};
