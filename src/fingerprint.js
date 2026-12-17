// Blitz Stats — отпечаток компьютера (HWID) для привязки лицензии. Версия схемы: hwid-v1. Только main-процесс Electron / Node. НЕ вызывать из renderer.  Что собирается (только это, ничего больше): board — серийный номер материнской платы  (systeminformation: baseboard().serial)
//   disk  — наименьший серийник фиксированных дисков (diskLayout()[*].serialNum); diskAlt — хэши всех фиксированных дисков при >1 (match по пересечению) uuid  — SMBIOS UUID                       (systeminformation: system().uuid)
// Что НЕ собирается никогда: MAC-адрес, hostname, имя пользователя, MachineGuid как самостоятельный компонент (см. ниже), серийники CPU/RAM, IP.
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

// Значения-заглушки, которые производители пишут вместо серийника. Такой «серийник» — не серийник: компонент считается отсутствующим.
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
  'invalid',
  'null',
  'неизвестно',
  'system product name',
  'system manufacturer',
  'default',
  'n/a',
  'na',
  '00000000',
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  '03000200-0400-0500-0006-000700080009', // известный фейковый UUID некоторых BIOS
]);

const PLACEHOLDER_PREFIXES230 = {
  bare: [
    'UNKNOWN',
    'NONE',
    'NA',
    'NOTAVAILABLE',
    'NOTAPPLICABLE',
    'NOTSPECIFIED',
    'DEFAULT',
    'TOBEFILLEDBYOEM',
    'OEM',
    'SYSTEMSERIALNUMBER',
    'SYSTEMPRODUCTNAME',
    'SYSTEMMANUFACTURER',
    'INVALID',
    'NULL',
    'SERIAL',
  ],
  vm: [
    'TEST',
    'SAMPLE',
    'DEMO',
    'EXAMPLE',
    'PLACEHOLDER',
    'DEADBEEF',
    'BADDCAFE',
    'CAFEBABE',
    'FEEDFACE',
    'VMWARE',
    'QEMU',
    'VBOX',
    'VIRTUALBOX',
    'HYPERV',
    'XEN',
    'PARALLELS',
    'BOCHS',
    'VIRTIO',
  ],
  keyboard: ['SERIAL', 'QWERTY', 'ASDFGH', 'ZXCVBN', 'KEYBOARD', 'PASSWORD'],
  ru: ['НЕИЗВЕСТНО', 'НЕИЗВЕСТЕН', 'ОТСУТСТВУЕТ'],
}; /* ПDH2346D16-ZKR01 единый источник форм заглушек normalize и хэш-канона */
const BARE_PLACEHOLDER_RE230 = new RegExp(
  '^(' + PLACEHOLDER_PREFIXES230.bare.join('|') + ')[A-Z0-9]*$',
); /* DH0106D17-ZLN58 */
const RU_PLACEHOLDER_RE230 = new RegExp(
  '^(' + PLACEHOLDER_PREFIXES230.ru.join('|') + ')[0-9]*$',
  'u',
);
const VM_PLACEHOLDER_RE230 = new RegExp(
  '^(' + PLACEHOLDER_PREFIXES230.vm.join('|') + ')(?:[A-Z]{1,2}|\d{1,6})?$',
); /* DH0106D17-ZLN59 TEST12345678 — серийник, не заглушка */
const KEYBOARD_PLACEHOLDER_RE230 = new RegExp(
  '^(' + PLACEHOLDER_PREFIXES230.keyboard.join('|') + ')[A-Z]*\d*$',
);
function normalizeComponent(raw) {
  // ПЛИЦ: только строки; 0/true — мусор, не компонент.
  if (typeof raw !== 'string') return null;
  if (raw.length > 256)
    return null; /* ПDH2346D16-ZKR04 кап длины до сканов: мегабайтный серийник не блокирует main квадратичным поиском паттерна */
  // Пробелы схлопываем ДО проверки заглушек: 'To  be filled by O.E.M.' с двойным пробелом — та же заглушка миллионов ПК. EU04-230: NFKC — fullwidth serial to ten sam komponent co ASCII.
  const collapsed = raw.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!collapsed) return null;
  if (PLACEHOLDERS.has(collapsed.toLowerCase())) return null;
  const v = collapsed.toUpperCase().replace(/\s+/g, '');
  if (!v || v.length < 4) return null;
  if (PLACEHOLDERS.has(v) || PLACEHOLDERS.has(v.toLowerCase())) return null;
  // ПAN1-230: заглушки прячутся за разделителями и хвостами: '0000-0000-…', 'FFFF-…-FFF1', 'N.A.', 'None.', 'Unknown1', 'TO-BE-FILLED-BY-OEM' — проверяем форму без пунктуации.
  // CS39-230: кириллические серийники не схлопываются до одних цифр.
  const bare = v.replace(/[^\p{L}\p{N}]/gu, '');
  if (bare.length < 4) return null;
  if (
    // IV09-230 + П25CL-PO04: заглушка с хвостом любого порядка букв/цифр.
    BARE_PLACEHOLDER_RE230.test(bare) /* ПDH2346D16-ZKR01 */
  )
    return null;
  if (RU_PLACEHOLDER_RE230.test(bare)) return null; /* ПDH2346D16-ZKR01 */ // DH0814D16-ZD02 русская заглушка BIOS
  // IV09: повторяющийся паттерн ABCABCABC.
  for (let pat = 2; pat <= bare.length / 2; pat++) {
    if (bare.length % pat === 0 && bare === bare.slice(0, pat).repeat(bare.length / pat))
      return null;
  }
  // EU02-230: placeholdery VM/klonow TEST/SAMPLE/DEADBEEF + sekwencja hex.
  if (VM_PLACEHOLDER_RE230.test(bare) /* ПDH2346D16-ZKR01 серийники ВМ — не уникальное железо */)
    return null;
  // GC06-230: SERIAL123456/QWERTY123456/XXXX1234 — заглушки, не серийники.
  if (KEYBOARD_PLACEHOLDER_RE230.test(bare)) return null; /* ПDH2346D16-ZKR01 */ // IV09 QWERTYUI
  if (/^([A-Z])\1{3,}\d{1,6}$/.test(bare) && bare.length <= 12) return null;
  if (/^[0-9A-F]{8,}$/.test(bare)) {
    let asc = true;
    let desc = true;
    for (let i = 1; i < bare.length; i += 1) {
      const prev = parseInt(bare[i - 1], 16);
      const cur = parseInt(bare[i], 16);
      if (cur !== (prev + 1) % 16) asc = false;
      if (cur !== (prev + 15) % 16) desc = false;
    }
    if (asc || desc) return null;
  }
  // Все-нули/все-F/один повторяющийся символ и числовые последовательности
  // ('00000000000000000000', 'FFFFFFFFFFFFFFFF', '123456789') — заглушки.
  if (/^(.)\1+$/.test(bare)) return null;
  /* DH2206D16-ZJL07 блочные заглушки: все серии одного символа длиной
     >=3 и серий <=4 ('11112222', 'FFFFFFFF00000000'), пары-лесенка
     ('112233445566') — общий компонент многих машин, не серийник. */
  {
    const runs = bare.match(/(.)\1*/g) || [];
    if (bare.length >= 8 && runs.length <= 4 && runs.every((r) => r.length >= 3)) return null;
    if (
      bare.length >= 8 &&
      bare.length % 2 === 0 &&
      /^[0-9A-F]+$/.test(bare) &&
      Array.from({ length: bare.length / 2 }, (_v, i) => bare.slice(i * 2, i * 2 + 2)).every(
        (pair, i, pairs) =>
          pair[0] === pair[1] &&
          (i === 0 ||
            (parseInt(pair[0], 16) - parseInt(pairs[i - 1][0], 16) + 16) % 16 === 1 ||
            (parseInt(pairs[i - 1][0], 16) - parseInt(pair[0], 16) + 16) % 16 === 1),
      )
    )
      return null;
  }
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
  // ПBR1-230: каноническая форма без разделителей/скобок: 'ABC-1234XY'
  // и 'ABC1234XY', UUID в {} и без — один компонент после перепрошивки.
  // DH0106D17-ZLN59: ведущие нули числового серийника склеиваются.
  return /^\d+$/.test(bare) ? bare.replace(/^0+(?=\d)/, '') : bare;
}

const PLACEHOLDER_BARE230 = [
  'INVALID',
  'NULL',
  'НЕИЗВЕСТНО',
  'SYSTEMPRODUCTNAME',
  'SYSTEMMANUFACTURER',
  'SYSTEMSERIALNUMBER',
  'UNKNOWN',
  'NONE',
  'NA',
  'NOTAVAILABLE',
  'NOTAPPLICABLE',
  'NOTSPECIFIED',
  'DEFAULT',
  'DEFAULTSTRING',
  'TOBEFILLEDBYOEM',
  'OEM',
  'SERIAL',
];
const placeholderHashCache230 = new Map();
let placeholderCandidatesCache230 = null;
function placeholderCandidates230() {
  if (placeholderCandidatesCache230) return placeholderCandidatesCache230;
  const out = new Set(PLACEHOLDER_BARE230);
  // DH0106D17-ZLN21: канон покрывает UNKNOWN500/TESTAB/блочные формы,
  // а не только хвосты до 499.
  const barePrefixes = [...PLACEHOLDER_BARE230, ...PLACEHOLDER_PREFIXES230.ru];
  for (const p of barePrefixes) {
    for (let i = 0; i <= 999; i += 1) out.add(p + i);
    for (let c = 65; c <= 90; c += 1) out.add(p + String.fromCharCode(c));
  }
  const vmPrefixes = [...PLACEHOLDER_PREFIXES230.vm, ...PLACEHOLDER_PREFIXES230.keyboard];
  for (const p of vmPrefixes) {
    out.add(p);
    for (let i = 0; i <= 199; i += 1) out.add(p + i);
    for (const t of ['123', '1234', '12345', '123456', '2024', '2025', '2026', '999', '9999'])
      out.add(p + t);
    for (let a = 65; a <= 90; a += 1) {
      out.add(p + String.fromCharCode(a));
      for (let b = 65; b <= 90; b += 1)
        out.add(p + String.fromCharCode(a) + String.fromCharCode(b));
    }
  }
  for (const ch of '0123456789ABCDEF')
    for (const len of [4, 8, 12, 16, 20, 24, 32]) out.add(ch.repeat(len));
  // Блочные заглушки 111122223333: равные серии последовательных символов.
  for (const alphabet of ['0123456789', '0123456789ABCDEF']) {
    for (let start = 0; start < alphabet.length; start += 1) {
      for (const step of [1, -1]) {
        for (let run = 3; run <= 6; run += 1) {
          for (let runs = 2; runs <= 5; runs += 1) {
            let v = '';
            let ok = true;
            for (let r = 0; r < runs; r += 1) {
              const idx = start + step * r;
              if (idx < 0 || idx >= alphabet.length) {
                ok = false;
                break;
              }
              v += alphabet[idx].repeat(run);
            }
            if (ok) out.add(v);
          }
        }
      }
    }
  }
  out.add('00000000000000000000000000000000');
  out.add('FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF');
  out.add('03000200040005000006000700080009');
  out.add('12345678');
  out.add('123456789');
  out.add('1234567890');
  out.add('0987654321');
  out.add('ABCDEFGH');
  out.add('ABCABCABCABC');
  out.add('11112222');
  out.add('112233445566');
  placeholderCandidatesCache230 = [
    ...out,
  ]; /* DH0106D17-ZLN58 формы построены как заглушки, фильтр normalize не нужен */
  return placeholderCandidatesCache230;
} /* ПDH2346D16-ZKR01 + DH0106D17-ZLN21 */
function isPlaceholderHash230(name, hash) {
  if (typeof hash !== 'string') return false;
  let set = placeholderHashCache230.get(name);
  if (!set) {
    set = new Set(placeholderCandidates230().map((v) => hashComponent(name, v)));
    placeholderHashCache230.set(name, set);
  }
  return set.has(hash.toLowerCase());
}
// DH0106D17-ZLN58: канон греется по одному имени за тик после загрузки,
// первый синхронный вызов в main обычно уже по готовому кэшу.
if (typeof setImmediate === 'function') {
  const warmNames230 = ['board', 'disk', 'uuid', 'fallback'];
  const warmNext230 = () => {
    const n = warmNames230.shift();
    if (!n) return;
    try {
      isPlaceholderHash230(n, '0'.repeat(64));
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* прогрев best-effort */
    }
    if (warmNames230.length) setImmediate(warmNext230);
  };
  setImmediate(warmNext230);
}
// DH1804D16-ZGE01: число настоящих ядерных компонентов одним каноном для
// всех потребителей (лицензия, триал, бюджет, токены): хэш заглушки не
// ядро, один хэш в двух слотах — одно ядро, диск (primary+diskAlt)
// добавляет ядро только хэшем, ещё не посчитанным в board/uuid.
function realCoreCount230(c) {
  if (!c || typeof c !== 'object') return 0;
  const core = new Set();
  for (const n of ['board', 'uuid']) {
    const v = safeFpField(c, n);
    if (typeof v === 'string' && HASH_RE.test(v) && !isPlaceholderHash230(n, v))
      core.add(v.toLowerCase());
  }
  const disks = diskHashSet(c);
  return core.size + ([...disks].some((h) => !core.has(h)) ? 1 : 0);
}
function hashComponent(name, value) {
  // Доменное разделение: хэш платы нельзя переиспользовать как хэш диска.
  // DH0106D17-ZLN58: one-shot crypto.hash — канон заглушек не блокирует
  // main сотнями мс на первом вызове.
  const data = `${SCHEMA_VERSION}:${name}:${value}`;
  if (typeof crypto.hash === 'function') return crypto.hash('sha256', data, 'hex');
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

// JY06-230: бросающий геттер поля — отсутствующее значение, не throw.
function safeFpField(o, k) {
  try {
    return o && typeof o === 'object' ? o[k] : undefined;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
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

// Выбор диска: НЕсъёмные физические диски, съёмные (USB) игнорируются полностью. Какой из фиксированных дисков «системный», diskLayout не говорит (нет признака загрузки), поэтому
// компонент — стабильный якорь железа, а не претензия на системный диск. ПAN3-230: primary — первый фиксированный диск в порядке перечисления ОС, без приоритета типа/серийника:
// добавление ещё одного диска (любого типа и серийника) primary не меняет, пока порядок перечисления прежних дисков стабилен. Если порядок сменится — это закрывает diskAlt ниже: хэши
// ВСЕХ фиксированных дисков, match засчитывает пересечение множеств (см. matchFingerprints). Заодно diskAlt — совместимость со старыми отпечатками: сохранённый primary по старому
// правилу (max-serial) входит в текущий diskAlt, пока сам диск на месте.
const DISK_ALT_CAP = 8;
function fixedDiskSerialsOrdered(diskLayout) {
  if (!Array.isArray(diskLayout) || diskLayout.length === 0) return [];
  // ПAN1-230: тип диска регистронезависим ('nvme'), SATA/ATA — тоже
  // фиксированный диск, а не «неизвестный тип» мимо выбора.
  const typeOf = (d) =>
    String((d && d.type) || '')
      .trim()
      .toUpperCase(); // ПBR1-230: ' SSD '
  const serials = new Set();
  // JY08-230: индексный обход: бросающий геттер элемента не теряет
  // остальные диски (for-of бросал вне внутреннего try).
  let diskLen = 0;
  try {
    diskLen = Math.min(diskLayout.length >>> 0, 1024);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  for (let di = 0; di < diskLen; di++) {
    let d;
    try {
      d = diskLayout[di];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      continue;
    }
    try {
      // IV08: один битый диск не убивает остальные
      // EU03-230: SCSI/eMMC/SAS to dyski stale.
      if (
        !d ||
        !(
          ['HD', 'SSD', 'NVME', 'SATA', 'ATA', 'SCSI', 'EMMC', 'SAS'].includes(typeOf(d)) || !d.type
        )
      )
        continue;
      const iface = String(d.interfaceType || '')
        .trim()
        .toUpperCase()
        .replace(/[\s_-]+/g, ''); // GC05-230: 'IEEE 1394' == IEEE1394
      // ПЛИЦ: USB и removable игнорируются полностью, без fallback-пула.
      // ПBR1-230: 'USB '/'USB3' и removable строкой из синка — тоже съёмный.
      const removable =
        d.removable === true ||
        d.removable === 1 ||
        (typeof d.removable === 'string' &&
          ['true', '1', 'yes'].includes(d.removable.trim().toLowerCase()));
      // CS40-230: Thunderbolt — внешний диск, не фиксированный.
      // EU03-230: FireWire/IEEE1394 — dysk zewnetrzny jak USB/Thunderbolt.
      // DH0106D17-ZLN54: allowlist интерфейсов — UAS/PCIe-корпус/пустой
      // interfaceType не засчитываются фиксированным диском.
      const ifaceAllowed =
        ['SATA', 'ATA', 'SAS', 'SCSI', 'EMMC', 'IDE', 'NVME'].includes(iface) ||
        (iface === 'PCIE' && typeOf(d) === 'NVME') ||
        (iface === 'SDIO' && typeOf(d) === 'EMMC');
      if (!ifaceAllowed || removable) continue;
      const serial = normalizeComponent(d.serialNum);
      if (serial) serials.add(serial);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }
  return [...serials];
}
function fixedDiskSerials(diskLayout) {
  return fixedDiskSerialsOrdered(diskLayout).sort();
}
function pickSystemDisk(diskLayout) {
  // DH0106D17-ZLN24: primary каноничен (наименьший серийник) — порядок
  // перечисления ОС не меняет отпечаток; diskAlt закрывает замену диска.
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
  // IV08-230: бросающий getter deps — weak, не throw.
  const depGet = (k) => {
    try {
      return k in deps ? deps[k] : null;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return null;
    }
  };
  let si = depGet('si');
  let machineIdSync = depGet('machineIdSync');
  if (depsArg === undefined && !si) {
    // ПBR1-230: явный deps изолирует
    try {
      si = require('systeminformation');
    } catch {
      si = null;
    }
  }
  if (depsArg === undefined && !machineIdSync) {
    try {
      machineIdSync = require('node-machine-id').machineIdSync;
    } catch {
      machineIdSync = null;
    }
  }

  const components = { board: null, disk: null, uuid: null, fallback: null };
  let source = 'unavailable';
  let diskCount230 = 0; /* DH0106D17-ZLN59 */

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
      // GC07-230: бросающий getter одного компонента не теряет остальные.
      const safeField = (obj, key) => {
        try {
          return obj ? obj[key] : null;
        } catch (e) {
          void e;
          return null;
        }
      };
      const board = normalizeComponent(safeField(baseboard, 'serial'));
      const uuid = normalizeComponent(safeField(system, 'uuid'));
      let diskSerials = [];
      let diskSerialsOrdered = [];
      try {
        diskSerials = fixedDiskSerials(disks);
        diskCount230 = diskSerials.length;
        diskSerialsOrdered = fixedDiskSerialsOrdered(disks);
      } catch (e) {
        void e;
        diskSerials = [];
        diskSerialsOrdered = [];
      }
      if (board) components.board = hashComponent('board', board);
      if (diskSerials.length) {
        // П25BZ-OE07: primary — первый фиксированный диск порядка ОС
        // (pickSystemDisk), не наименьший серийник: добавление диска с
        // меньшим серийником основной компонент не меняет.
        components.disk = hashComponent('disk', diskSerials[0]); /* DH0106D17-ZLN24 */
        // ПРЕЗ-230: хэши всех фиксированных дисков (только при >1:
        // у однодисковых ПК форма компонентов прежняя). Сервер лишнее
        // поле игнорирует (cleanComponents), локальный match — нет.
        if (diskSerials.length > 1) {
          // ПBR1-230: при >8 дисках в cap обязаны войти primary (min) и
          // legacy primary (max-serial старого правила), иначе живой
          // диск не пересекается с сохранённой привязкой.
          // П25BZ-OE07: в cap обязаны войти primary порядка ОС и оба
          // legacy-якоря (min/max серийника), иначе живой диск не пересекается.
          const picked = [];
          for (const s of [
            diskSerialsOrdered[0],
            diskSerials[0],
            diskSerials[diskSerials.length - 1],
            ...diskSerials,
          ]) {
            if (s && !picked.includes(s) && picked.length < DISK_ALT_CAP) picked.push(s);
          }
          components.diskAlt = picked.map((s) => hashComponent('disk', s));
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
      // DH0106D17-ZLN59: асинхронный machineId — с таймаутом 3 с;
      // синхронный вызов прервать нельзя, он только измеряется.
      let raw = machineIdSync();
      if (raw && typeof raw.then === 'function') {
        raw = await Promise.race([
          raw,
          new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
      }
      const norm = normalizeComponent(raw);
      if (norm) {
        components.fallback = hashComponent('fallback', norm);
        if (source === 'unavailable') source = 'fallback';
        else source = 'partial';
      }
    } catch (e) {
      // fallback тоже недоступен — отпечаток останется weak, приложение живёт.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }

  // diskAlt — не отдельный компонент, в available/weak не считается.
  const available = ['board', 'disk', 'uuid', 'fallback'].filter((n) => components[n]).length;
  // JY10-230: si ответил пустотой — источник недоступен, не «systeminformation».
  if (available === 0) source = 'unavailable';
  // DQ-F11-230: fallback не поднимает отпечаток из weak: 1 ядро +
  // fallback — weak (контракт шапки), активация по нему запрещена,
  // иначе здоровый 3-ядерный отпечаток потом не пройдёт match.
  const weak = availableCore < 2;
  return {
    version: SCHEMA_VERSION,
    fingerprint: available === 0 ? '' : combinedHash(components), // ПЛИЦ: нулевой отпечаток — не константа всех ПК
    components,
    available,
    weak,
    source,
    // DH0106D17-ZLN59: дисков сверх капа diskAlt — видимый факт.
    diskCount: diskCount230,
    diskAltTruncated: diskCount230 > DISK_ALT_CAP,
  };
}

// ПРЕЗ-230: множество хэшей диска одной стороны: primary + diskAlt.
const HASH_RE = /^[0-9a-f]{64}$/i; // ПBR1-230: компонент — только SHA-256 hex
function diskHashSet(c) {
  const set = new Set();
  const disk = safeFpField(c, 'disk'); // JY06-230
  if (typeof disk === 'string' && HASH_RE.test(disk) && !isPlaceholderHash230('disk', disk))
    set.add(disk.toLowerCase()); // DH0814D16-ZD02
  const alt = safeFpField(c, 'diskAlt');
  if (Array.isArray(alt)) {
    // ПBR1-230: cap ПОСЛЕ фильтра мусора и дедупа, не до.
    let altLen = 0;
    try {
      altLen = Math.min(alt.length >>> 0, 1024);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (let i = 0; i < altLen; i++) {
      let h;
      try {
        h = alt[i];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      if (typeof h === 'string' && HASH_RE.test(h) && !isPlaceholderHash230('disk', h))
        set.add(h.toLowerCase());
      if (set.size >= DISK_ALT_CAP + 1) break;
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
  // JY06-230: снимок полей через safe-геттеры: бросающий components/
  // board/diskAlt — отсутствующий компонент, не throw наружу.
  const snap = (fp) => {
    const c = safeFpField(fp, 'components');
    const o = c && typeof c === 'object' ? c : {};
    return {
      board: safeFpField(o, 'board'),
      disk: safeFpField(o, 'disk'),
      uuid: safeFpField(o, 'uuid'),
      fallback: safeFpField(o, 'fallback'),
      diskAlt: safeFpField(o, 'diskAlt'),
    };
  };
  const ca = snap(a);
  const cb = snap(b);
  // DH0106D17-ZLN59: чужая версия схемы не голосует как hwid-v1.
  const verA = safeFpField(a, 'version');
  const verB = safeFpField(b, 'version');
  if (
    (verA != null && verA !== SCHEMA_VERSION) ||
    (verB != null && verB !== SCHEMA_VERSION) ||
    (verA != null && verB != null && verA !== verB)
  )
    return { match: false, matchedCount: 0, reason: 'version-mismatch' };
  // ПХВИД230: fallback (MachineGuid) НЕ голосует как ядро. Порог 2-of-3
  // считается только по board/disk/uuid: board+fallback при чужих
  // disk+uuid — другой ПК, а не совпадение.
  let matched = 0;
  let comparable = 0;
  // П23BN-FT03: один хэш в двух слотах (board=uuid) голосует один раз:
  // при доменном разделении hashComponent это порча записи, не два компонента.
  const matchedHashes = new Set();
  let mismatched = 0; // П23BN-FT03: сравнимые слоты с противоречием
  const countMatch = (hash) => {
    const h = String(hash).toLowerCase();
    if (!matchedHashes.has(h)) {
      matchedHashes.add(h);
      matched += 1;
    }
  };
  // ПAN1-230: хэши сравниваем без регистра — 'AA…' и 'aa…' один компонент.
  const eq = (x, y) => String(x).toLowerCase() === String(y).toLowerCase();
  for (const n of ['board', 'uuid']) {
    // ПBR1-230: не-строки/не-хэши не голосуют ({} vs '[object Object]').
    if (
      typeof ca[n] === 'string' &&
      HASH_RE.test(ca[n]) &&
      typeof cb[n] === 'string' &&
      HASH_RE.test(cb[n]) &&
      !isPlaceholderHash230(n, ca[n]) && // DH0814D16-ZD02 хэш заглушки из старой записи не голосует
      !isPlaceholderHash230(n, cb[n])
    ) {
      comparable += 1;
      if (eq(ca[n], cb[n]))
        countMatch(ca[n]); // П23BN-FT03
      else mismatched += 1;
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
    if (diskMatch) {
      // П23BN-FT03: диск голосует только ещё не посчитанным хэшем
      const diskB = diskHashSet(cb);
      const fresh = [...diskHashSet(ca)].find((h) => diskB.has(h) && !matchedHashes.has(h));
      if (fresh) countMatch(fresh);
    } else mismatched += 1;
  }
  if (comparable === 0) {
    // EU01-230: rozlaczne rdzenie (board vs disk) przy tym samym
    // fallback to inny sprzet, nie degraded-match: fallback nie glosuje,
    // gdy choc jedna strona zna komponent rdzenia.
    const coreKnown = (c) =>
      ['board', 'uuid'].some(
        (n) => typeof c[n] === 'string' && HASH_RE.test(c[n]) && !isPlaceholderHash230(n, c[n]),
      ) || diskHashSet(c).size > 0;
    if (coreKnown(ca) || coreKnown(cb)) {
      return { match: false, matchedCount: 0, reason: 'disjoint-core-components' };
    }
    // Ядра нет ни с одной стороны: fallback-совпадение — деградированный
    // сигнал (weak), противоречие fallback — mismatch.
    if (
      typeof ca.fallback === 'string' &&
      HASH_RE.test(ca.fallback) &&
      typeof cb.fallback === 'string' &&
      HASH_RE.test(cb.fallback) &&
      !isPlaceholderHash230('fallback', ca.fallback) /* DH0106D17-ZLN22 */ &&
      !isPlaceholderHash230('fallback', cb.fallback)
    ) {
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
  // П23BN-FT03: ядро считается по уникальным хэшам, не по слотам.
  // П28MH28 (MH04): диск добавляет ядро, только если хэш ещё не в board/uuid.
  const coreOf = (c) => {
    const core = new Set(
      ['board', 'uuid']
        .filter(
          (n) => typeof c[n] === 'string' && HASH_RE.test(c[n]) && !isPlaceholderHash230(n, c[n]), // DH1404D16-ZDV06 заглушка не ядро и в подсчёте
        )
        .map((n) => c[n].toLowerCase()),
    );
    return core.size + ([...diskHashSet(c)].some((h) => !core.has(h)) ? 1 : 0);
  };
  const ok =
    // П23BN-FT03: деградированный match — уникальный хэш совпал, противоречий нет.
    matched >= 1 &&
    mismatched === 0 &&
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
  const fp =
    typeof fingerprint === 'string' ? fingerprint : safeFpField(fingerprint, 'fingerprint'); // DH1404D16-ZDV11 бросающий getter — пустой id, не throw
  // ПBR1-230: не-хэш (сырой серийник по ошибке) в лог не эхоится.
  return typeof fp === 'string' && HASH_RE.test(fp) ? fp.slice(0, 12).toLowerCase() : '';
}

// Weighted drift с историей — fingerprint-drift.js (ratchet ≤600).
const { DRIFT_WEIGHTS, weightedDrift, driftVelocity, appendFingerprintHistory } =
  require('./fingerprint-drift.js').createFingerprintDrift({
    DISK_ALT_CAP,
    HASH_RE,
    matchFingerprints,
    diskSetsIntersect,
    diskHashSet,
    isPlaceholderHash: isPlaceholderHash230 /* ПDH2346D16-ZKR01 */,
  });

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
  isPlaceholderHash: isPlaceholderHash230 /* DH1804D16-ZGE01 канон заглушек потребителям */,
  realCoreCount: realCoreCount230 /* DH1804D16-ZGE01 настоящие ядра одним счётом */,
  // Экспорт для тестов:
  _normalizeComponent: normalizeComponent,
  _hashComponent: hashComponent,
  _pickSystemDisk: pickSystemDisk,
  _fixedDiskSerials: fixedDiskSerials,
  _combinedHash: combinedHash,
};
