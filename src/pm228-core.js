// pm228-core.js — ядро пакета ПМ 2.2.8 (распил pm228.js): белый список импорта настроек…

const SettingsValidate = require('./settings-validate.js');
const Hotkeys = require('./hotkeys.js'); // ПХОТ229: импорт валидируется тем же validateAccelerator
const WidgetLayout = require('./widget-layout.js'); // ПJ-ИМПОРТ230: legacy размер/шрифт сворачиваются в масштаб тем же fold, что миграция

const {
  CONSENT_FIELDS,
  BOOL_FIELDS,
  ENUM_FIELDS,
  DEAD_IMPORT_FIELDS,
  INT_RANGE_FIELDS,
  RANGE_FIELDS,
  TEXT_FIELDS,
  IMPORT_REFRESH_INTERVALS,
} = require('./pm228-fields230.js'); // распил 2.3.4, реэкспорт ниже
// JV23-230: глубокий клон current — мутация результата импорта не правит живые настройки через вложенный alias. Бросающие геттеры и циклы клон не роняют (JV10-230).
function clonePlain(value, seen) {
  if (!value || typeof value !== 'object') return value;
  const map = seen || new Map();
  if (map.has(value)) return map.get(value);
  if (Array.isArray(value)) {
    const arr = [];
    map.set(value, arr);
    for (let i = 0; i < value.length; i++) {
      try {
        arr.push(clonePlain(value[i], map));
      } catch (_e) {
        arr.push(null);
      }
    }
    return arr;
  }
  const out = {};
  map.set(value, out);
  let keys = [];
  try {
    keys = Object.keys(value); // LI08-230: Proxy ownKeys не роняет клон
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  for (const k of keys) {
    try {
      // П25CU-QN08: __proto__/constructor/prototype — данные через defineProperty, прототип результата не подменяется.
      Object.defineProperty(out, k, {
        value: clonePlain(value[k], map),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); // нечитаемое поле current в результат не попадает
    }
  }
  return out;
}
function cleanQuestMapZD(v, prefix, dropped) {
  var outQ = {};
  var keysQ = [];
  try {
    keysQ = Object.keys(v);
  } catch (_e) {
    dropped.push(prefix);
    return outQ;
  }
  for (var kQ of keysQ) {
    var valQ;
    try {
      valQ = v[kQ];
    } catch (_e) {
      dropped.push(prefix + '.' + kQ);
      continue;
    }
    var keyOkQ =
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(kQ) &&
      !/(api|token|secret|pass|auth|credential|private|key)/i.test(kQ);
    var valOkQ =
      valQ === true ||
      valQ === false ||
      valQ === 'earlier' ||
      (typeof valQ === 'string' &&
        /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(
          valQ.trim(),
        ));
    if (keyOkQ && valOkQ) outQ[kQ] = typeof valQ === 'string' ? valQ.trim() : valQ;
    else dropped.push(prefix + '.' + kQ);
  }
  return outQ;
} // DH1419D16-ZDX02 запись квестов: id -> дата/boolean/earlier, чужие и секретные ключи поименно в dropped
function cleanQuestRecordZD(v, prefix, dropped) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    dropped.push(prefix);
    return {};
  }
  var hasRec = ['unlocked', 'observed', 'seeded'].some((k) => {
    try {
      return Object.hasOwn(v, k);
    } catch (_e) {
      return false;
    }
  });
  if (!hasRec) return cleanQuestMapZD(v, prefix, dropped);
  var outR = {};
  for (var kR of Object.keys(v)) {
    var valR;
    try {
      valR = v[kR];
    } catch (_e) {
      dropped.push(prefix + '.' + kR);
      continue;
    }
    if (kR === 'unlocked' && valR && typeof valR === 'object' && !Array.isArray(valR))
      outR.unlocked = cleanQuestMapZD(valR, prefix + '.unlocked', dropped);
    else if (kR === 'observed' && valR && typeof valR === 'object' && !Array.isArray(valR)) {
      var obsR = {};
      for (var kO of Object.keys(valR)) {
        var valO;
        try {
          valO = valR[kO];
        } catch (_e) {
          dropped.push(prefix + '.observed.' + kO);
          continue;
        }
        if (
          /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(kO) &&
          typeof valO === 'number' &&
          Number.isFinite(valO) &&
          valO >= 0 &&
          valO <= 1000000
        )
          obsR[kO] = valO;
        else dropped.push(prefix + '.observed.' + kO);
      }
      outR.observed = obsR;
    } else if (kR === 'seeded' && typeof valR === 'boolean') outR.seeded = valR;
    else dropped.push(prefix + '.' + kR);
  }
  return outR;
} // DH1419D16-ZDX02 запись аккаунта: только unlocked/observed/seeded по форме
function sanitizeImportedSettings(input, current) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = clonePlain(
    // LI08-230: current-массив — не настройки; результат всегда объект.
    current && typeof current === 'object' && !Array.isArray(current) ? current : {},
  );
  const applied = [];
  const skipped = [];
  let soundOffMirrorTK = false; // П29TK29-TK01
  let importedSoundZIY = null; /* DH2124D16-ZIY01 точная форма sound из файла для зеркала пары */
  const safeField = (
    field, // LI11-230: имя поля из файла не echo в skipped как есть: кап 64, управляющие/bidi символы вырезаны (log/UI injection).
  ) =>
    [
      ...String(field).replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
        /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,
        ' ',
      ),
    ]
      .slice(0, 64)
      .join('')
      .trim() || '(поле)';
  const skip = (field, reason) => skipped.push({ field: safeField(field), reason: reason });
  let srcKeys = [];
  try {
    srcKeys = Object.keys(src); // LI08-230: Proxy ownKeys — честный отказ
  } catch (_e) {
    skip('(импорт)', 'поля файла не читаются');
    return { settings: out, applied: applied, skipped: skipped };
  }
  const alienNickZMC = (() => {
    try {
      const sn =
        typeof src.nickname === 'string' && src.nickname.trim()
          ? src.nickname.trim().toLowerCase()
          : null;
      const cn =
        typeof out.nickname === 'string' && out.nickname.trim()
          ? out.nickname.trim().toLowerCase()
          : null;
      return !!(sn && cn && sn !== cn);
    } catch (_e) {
      return false;
    }
  })(); /* DH0204D17-ZMC04 */
  for (const field of srcKeys) {
    let v; // JV10-230: бросающий геттер поля — честный skipped, не падение.
    try {
      v = src[field];
    } catch (_e) {
      skip(field, 'значение не читается');
      continue;
    }
    // DH0204D17-ZMC04 паритет web: ник файла не совпал с текущим…
    if (
      alienNickZMC &&
      ['nickname', 'region', 'searchRegion', 'questsUnlocked', 'questsByAccount'].includes(field)
    ) {
      skip(field, 'поле аккаунта чужого файла настроек не применено');
      continue;
    }
    if (DEAD_IMPORT_FIELDS.includes(field)) {
      skip(field, 'управление удалено — значение не применяется');
    } else if (CONSENT_FIELDS.includes(field)) {
      // ПDH0054D16-SO03 (остаток QF03/RO05): файл никогда не ВКЛЮЧАЕТ consent-переключатель, но выключение (false) применяет: у autoDetectGame/autoSessionOnGameLaunch дефолт true, и без этого перенос настроек молча включал автоопределение обратно. Не-boolean consent-поля (пути/провайдер) файл не трогает.
      if (
        v === false &&
        (typeof out[field] === 'boolean' ||
          [
            'betaChannel',
            'autostart',
            'errorReporting',
            'analyticsOptIn',
            'gpuSafeMode',
            'autoDetectGame',
            'autoSessionOnGameLaunch',
            'ocrResultPopup',
            'replayWatch',
            'discordEnabled',
            'speechEnabled',
            'aiEnabled',
            'widgetClickThrough',
            'ollama',
            'obsOverlayEnabled',
            'widgetContentProtection',
            'onboardingDone',
            'tourDone',
            'crashDumpConsent',
          ].includes(field))
      ) {
        out[field] = false;
        applied.push(field);
      } else if (!(v === false && out[field] !== true))
        skip(field, 'включается только вручную в настройках');
    } else if (BOOL_FIELDS.includes(field)) {
      if (typeof v === 'boolean') {
        out[field] = v;
        applied.push(field);
      } else if (
        // П28NT28-NT01: guard любой формы канона dedupe228 ('y'/'да'/2/ '0x1') переживает импорт каноническим boolean — иначе после перезапуска миграции повторяются и сбрасывают выбор.
        [
          'dedupeMigrated228',
          'widgetAutoPhaseMigrated228',
          'widgetSizeControlsMigratedPv228',
          'widgetOnboardMigrated230',
          'widgetShowTankRepaired226',
          'themeRemapMigrated227',
          'refreshIntervalMigratedTo1s227',
          'closeBehaviorMigratedToExit227',
          'achNamesMigrated222',
          'masteryTailMigrated224',
          'tailMigrated221',
        ].includes(field)
      ) {
        out[field] = !(
          v == null ||
          v === false ||
          v === 0 ||
          v === 0n ||
          (typeof v === 'string' &&
            [
              '',
              'false',
              '0',
              'no',
              'n',
              'off',
              'нет',
              'не',
              'выкл',
              'выключено',
              'disabled',
              'disabled',
            ].includes(v.trim().toLowerCase()))
        );
        applied.push(field);
      } else skip(field, 'нужен boolean');
    } else if (Object.hasOwn(ENUM_FIELDS, field)) {
      // П27FK-WC05 (остаток ПDH0026RH-RH04): регистр и пробелы enum из синка нормализуются до белого списка, как web enumGuard и validateRegion, а не пропускаются поименно.
      const evRaw = typeof v === 'string' ? v.trim().toLowerCase() : v;
      /* biome-ignore format: компактно (длинный список легаси-тем PN05) */ const ev = // П28NZ28-NZ01: BCP47 импорта канонизируется, не skipped.
        field === 'language' && typeof evRaw === 'string'
          ? evRaw.split(/[-_]/)[0] === 'ua'
            ? 'uk'
            : evRaw.split(/[-_]/)[0]
          : field === 'widgetFontFamily' && evRaw === 'inter'
            ? 'default' // П28NV28-NV10 inter = кнопка default
            : field === 'theme' && typeof evRaw === 'string' && ['dark', 'light', 'metal_plate', 'rusty_metal', 'green_metal_rust', 'corrugated_iron', 'rusty_corrugated_iron', 'metal_grate_rusty', 'brown_mud_02', 'burned_ground_01', 'dry_ground_rocks', 'rocky_terrain', 'asphalt_01', 'cracked_concrete', 'snow_02', 'sand_01', 'road_damaged', 'dark_rock'].includes(evRaw)
              ? 'emblem' // П29PN29-PN05 легаси-тема старых файлов — эмблема, как миграция 2.2.7, не skipped
              : evRaw;
      if (typeof ev === 'string' && ENUM_FIELDS[field].includes(ev)) {
        out[field] = ev;
        applied.push(field);
      } else skip(field, 'значение вне списка');
    } else if (Object.hasOwn(RANGE_FIELDS, field)) {
      const r = RANGE_FIELDS[field];
      /* DH0944D16-ZAD06/ZAD07/ZAD08: единая семантика импорта exe/web —
         десятичная строка с запятой/точкой парсится, вне диапазона и
         невалидный тип пропускаются поименно с честной причиной, прежнее
         значение цело; целочисленные поля внутри диапазона округляются
         (кроме точки сетки), speechRate/widgetScale/uiZoom квантуются
         к шагу 0,01. */
      const numZAD =
        typeof v === 'number'
          ? v
          : typeof v === 'string' && /^[+-]?(\d+(?:[.,]\d*)?|[.,]\d+)$/.test(v.trim())
            ? Number(v.trim().replace(',', '.'))
            : NaN;
      if ((field === 'widgetGridCell' || field === 'uiZoom') && v === null) {
        out[field] = null;
        applied.push(field);
      } else if (!Number.isFinite(numZAD)) {
        skip(field, 'нужно число');
      } else if (numZAD < r[0] || numZAD > r[1]) {
        skip(field, 'число вне диапазона ' + r[0] + '–' + r[1]);
      } else if (field === 'widgetGridCell' && !Number.isInteger(numZAD)) {
        skip(field, 'нужно целое число ' + r[0] + '–' + r[1]);
      } else {
        let valZAD = INT_RANGE_FIELDS.has(field) ? Math.round(numZAD) : numZAD;
        if (field === 'speechRate' || field === 'widgetScale' || field === 'uiZoom')
          valZAD = Math.round(valZAD * 100) / 100;
        out[field] = field === 'popupDurationSec' && valZAD > 0 && valZAD < 3 ? 3 : valZAD;
        applied.push(field);
      }
    } else if (Object.hasOwn(TEXT_FIELDS, field)) {
      if (v === '') {
        out[field] = '';
        applied.push(field);
        continue;
      } // DH1114-FL02/HH04-230: пустой текст честно очищает все текстовые поля, как web
      const t = SettingsValidate.validateShortText(v, TEXT_FIELDS[field]);
      if (t != null) {
        out[field] = t;
        applied.push(field);
      } else skip(field, 'нужна строка');
    } else if (field === 'nickname') {
      const nick = SettingsValidate.validateNickname(v);
      if (nick) {
        out.nickname = nick;
        applied.push(field);
      } else skip(field, 'невалидный ник');
    } else if (field === 'region' || field === 'searchRegion') {
      // П25CU-QN04: отдельный регион поиска импортируется тем же валидатором; null честно очищает выбор, мусор — в skipped.
      if (field === 'searchRegion' && v === null) {
        out.searchRegion = null;
        applied.push(field);
      } else {
        const region = SettingsValidate.validateRegion(v);
        if (region) {
          out[field] = region;
          applied.push(field);
        } else skip(field, 'регион вне eu/na/asia');
      }
    } else if (field === 'refreshIntervalMs') {
      var riNum =
        typeof v === 'number'
          ? v
          : typeof v === 'string' && /^[+-]?\d+(?:[.,]\d+)?$/.test(v.trim())
            ? Number(v.trim().replace(',', '.'))
            : NaN; // DH1419D16-ZDX06 десятичная строка интервала — тот же факт, что число (ZAD06)
      if (IMPORT_REFRESH_INTERVALS.includes(riNum)) {
        out.refreshIntervalMs = riNum;
        applied.push(field);
      } else skip(field, 'интервал вне списка');
    } else if (
      field === 'widgetHotkey' ||
      field === 'widgetViewHotkey' ||
      field === 'widgetQuitHotkey'
    ) {
      if (typeof v === 'string' && v.trim() === '') {
        // DH1114-FL02 ПХОТ229: тот же validateAccelerator, что в настройках: валидная Ctrl+Shift+, проходит, Shift+B/Cmd+B/мусор — нет. Пустая = выкл.
        out[field] = ''; // П28KM28-KR07 пробелы = выкл
        applied.push(field);
      } else if (typeof v === 'string' && v.length <= 64) {
        const hv = Hotkeys.validateAccelerator(v);
        if (!hv.ok) skip(field, 'невалидная горячая клавиша: ' + hv.message);
        else {
          const otherFields = ['widgetHotkey', 'widgetViewHotkey', 'widgetQuitHotkey'].filter(
            // ES01/ES02: один accelerator на две глобальные акции — конфликт, вторая привязка не применяется.
            (f) => f !== field,
          );
          const conflict = otherFields.some((f) => {
            const raw = out[f];
            const other = typeof raw === 'string' && raw ? Hotkeys.validateAccelerator(raw) : null;
            // ПDH0759-WD03: AltGr против Ctrl+Alt — та же физическая комбинация, импорт второй привязки честно пропускает.
            return (
              other?.ok &&
              Hotkeys.physicalAcceleratorKey(
                other.accelerator,
                process.platform,
              ) /* Ф31-ZLV06 */ === Hotkeys.physicalAcceleratorKey(hv.accelerator, process.platform)
            );
          });
          if (conflict) {
            skip(field, 'горячая клавиша уже занята другой акцией виджета');
          } else {
            out[field] = hv.accelerator;
            applied.push(field);
          }
        }
      } else skip(field, 'невалидная горячая клавиша');
    } else if (field === 'widgetStats') {
      const known = ['winrate', 'damage', 'battles', 'survival'];
      const snap = {}; // JV08-230: значения снимаются один раз — flip-геттер не подменяет проверенное значение при записи.
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const k of known) {
          try {
            snap[k] = v[k];
          } catch (_e) {
            snap[k] = undefined;
          }
        }
      }
      const impBool = (
        x, // П28OO28DH-OO02: единый словарь string-bool (NU01) и bigint, как загрузка.
      ) =>
        x === true ||
        x === 1 ||
        x === 1n ||
        (typeof x === 'string' &&
          ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
            x.trim().toLowerCase(),
          ))
          ? true
          : x === false ||
              x === 0 ||
              x === 0n ||
              (typeof x === 'string' &&
                [
                  'false',
                  '0',
                  'no',
                  'n',
                  'off',
                  'disabled',
                  'нет',
                  'не',
                  'выкл',
                  'выключено',
                ].includes(x.trim().toLowerCase()))
            ? false
            : null;
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        known.some((k) => impBool(snap[k]) !== null)
      ) {
        const cur = out.widgetStats && typeof out.widgetStats === 'object' ? out.widgetStats : {};
        const curBool = (x, def) => (impBool(x) !== null ? impBool(x) : def);
        const pickB = (k, def) =>
          impBool(snap[k]) !== null ? impBool(snap[k]) : curBool(cur[k], def);
        out.widgetStats = {
          winrate: pickB('winrate', true),
          damage: pickB('damage', true),
          battles: pickB('battles', true),
          survival: pickB('survival', false),
        };
        applied.push(field);
      } else skip(field, 'нужен объект хотя бы с одним известным флагом');
    } else if (field === 'widgetRows') {
      const ROW_IDS = [
        'winrate',
        'damage',
        'battles',
        'survival',
        'streak',
        'sessionBattles',
        'accuracy',
        'frags',
        'lifetime',
        'xp',
        'spotted',
        'battleDamage',
        'battleAssist',
        'battleBlocked',
      ];
      const seenRows = new Set();
      const snapRows = Array.isArray(v) // JV08-230: каждая строка снимается один раз (id/on/sep) и валидируется уже снимок — flip-геттер id не протаскивает 'evil' мимо белого списка при записи.
        ? v.map((x) => {
            if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
            const row = {};
            for (const k of ['id', 'on', 'sep']) {
              try {
                row[k] = x[k];
              } catch (_e) {
                row[k] = undefined;
              }
            }
            return row;
          })
        : null;
      if (v === null) {
        out.widgetRows = null;
        applied.push(field);
      } // П28NT28-NT05 null = дефолтные строки, как null палитры/порогов
      const rowsOk =
        v !== null &&
        Array.isArray(v) &&
        Object.keys(v).length === v.length && // FY04-230: sparse-массив (дыра) — не плотный список строк: every/map дыру пропускают и в store уезжал null-row.
        v.length > 0 &&
        v.length <= ROW_IDS.length &&
        snapRows.every((x) => {
          if (!x) return false;
          if (!ROW_IDS.includes(x.id) || seenRows.has(x.id)) return false;
          if (x.on != null && typeof x.on !== 'boolean') return false;
          if (x.sep != null && typeof x.sep !== 'boolean') return false;
          seenRows.add(x.id);
          return true;
        });
      if (v === null) {
      } else if (rowsOk) {
        // уже применено выше
        out.widgetRows = snapRows.map((x) => ({
          id: x.id,
          on: x.on !== false,
          sep: x.sep === true,
        }));
        applied.push(field);
      } else skip(field, 'строки виджета вне белого списка или с дублями');
    } else if (field === 'widgetCustomPalette') {
      // П28NT28-NT03: валидные #RRGGBB импортируются всегда; текст/ акцент без контраста подгоняются к фону до 4,5:1 (как загрузка/coach), выбор custom не теряется молча.
      const hexOk = (x) =>
        typeof x === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(x.trim()); // П28OO28DH-OO05 #RGB канонизируется ниже
      const hexCanon = (x) =>
        x
          .trim()
          .toLowerCase()
          .replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3');
      const lum = (h) => {
        const f = (c) => {
          const q = c / 255;
          return q <= 0.03928 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4;
        };
        const r = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
        return 0.2126 * f(r[0]) + 0.7152 * f(r[1]) + 0.0722 * f(r[2]);
      };
      const snapPal = SettingsValidate.snapImportFields(v, ['bg', 'text', 'accent']); // П29OQ29-OQ03
      if (v === null) {
        out.widgetCustomPalette = null;
        applied.push(field);
      } else if (snapPal && hexOk(snapPal.bg) && hexOk(snapPal.text) && hexOk(snapPal.accent)) {
        const bg = hexCanon(snapPal.bg);
        const fix = (h) => {
          h = hexCanon(h);
          const cr = (x) => (Math.max(lum(x), lum(bg)) + 0.05) / (Math.min(lum(x), lum(bg)) + 0.05);
          if (cr(h) >= 4.5) return h;
          const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
          for (let k = 0.05; k <= 1.001; k += 0.05)
            for (const tg of [0, 255]) {
              const m =
                '#' +
                c
                  .map((x) =>
                    Math.round(x + (tg - x) * Math.min(1, k))
                      .toString(16)
                      .padStart(2, '0'),
                  )
                  .join('');
              if (cr(m) >= 4.5) return m;
            }
          return lum(bg) > 0.18 ? '#000000' : '#ffffff';
        };
        out.widgetCustomPalette = { bg, text: fix(snapPal.text), accent: fix(snapPal.accent) };
        applied.push(field);
      } else skip(field, 'своя палитра: нужны цвета #RRGGBB');
    } else if (field === 'widgetViewsEnabled') {
      // П27FK-WC06 (остаток ПDH0004RE-RE04/RE05): сложные настройки, которые экспорт кладёт в файл…
      const viewIds = ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'];
      const valBool = (
        x, // П28OO28DH-OO02: единый словарь string-bool (NU01) и bigint.
      ) =>
        x === true ||
        x === 1 ||
        x === 1n ||
        (typeof x === 'string' &&
          ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
            x.trim().toLowerCase(),
          ))
          ? true
          : x === false ||
              x === 0 ||
              x === 0n ||
              (typeof x === 'string' &&
                [
                  'false',
                  '0',
                  'no',
                  'n',
                  'off',
                  'disabled',
                  'нет',
                  'не',
                  'выкл',
                  'выключено',
                ].includes(x.trim().toLowerCase()))
            ? false
            : null;
      const snapViews = SettingsValidate.snapImportFields(v, null); // П29OQ29-OQ04 снимок до валидации
      if (v === null) {
        out.widgetViewsEnabled = null; // П28NT28-NT05 null = все виды по умолчанию
        applied.push(field);
      } else if (
        snapViews &&
        Object.keys(snapViews).every((k) => viewIds.includes(k) && valBool(snapViews[k]) !== null)
      ) {
        const en = {};
        for (const id of viewIds)
          en[id] = Object.hasOwn(snapViews, id) ? valBool(snapViews[id]) : true;
        out.widgetViewsEnabled = en;
        applied.push(field);
      } else skip(field, 'виды виджета вне белого списка');
    } else if (field === 'widgetColorThresholds') {
      const desc = (a) => a[0] > a[1] && a[1] > a[2] && a[2] > a[3];
      const snapThr = SettingsValidate.snapImportFields(v, ['winrate', 'damage']); // П29OQ29-OQ05
      const wr = snapThr ? SettingsValidate.snapImportQuad(snapThr.winrate) : null;
      const dm = snapThr ? SettingsValidate.snapImportQuad(snapThr.damage) : null;
      if (v === null) {
        out.widgetColorThresholds = null;
        applied.push(field);
      } else if (
        Array.isArray(wr) &&
        wr.length === 4 &&
        wr.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100) &&
        desc(wr) &&
        Array.isArray(dm) &&
        dm.length === 4 &&
        dm.every((x) => Number.isInteger(x) && x >= 0 && x <= 30000) &&
        desc(dm)
      ) {
        out.widgetColorThresholds = { winrate: wr.slice(), damage: dm.slice() };
        applied.push(field);
      } else skip(field, 'пороги цветов: нужны убывающие четвёрки winrate 0–100 и damage 0–30000');
    } else if (field === 'questsUnlocked') {
      let size = Infinity;
      try {
        size = JSON.stringify(v).length;
      } catch (_e) {
        size = Infinity;
      }
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        Object.keys(v).length <= 500 &&
        size <= 65536
      ) {
        var droppedQ = [];
        var cleanQ = cleanQuestMapZD(v, field, droppedQ); // DH1419D16-ZDX02 произвольные вложенные поля не применяются
        droppedQ.forEach((dQ) => {
          skip(dQ, 'запись квестов вне формы id -> дата/boolean');
        });
        if (Object.keys(cleanQ).length || !Object.keys(v).length) {
          out.questsUnlocked = cleanQ;
          applied.push(field);
        }
      } else skip(field, 'открытые квесты: нужен объект в пределах капа');
    } else if (field === 'questsByAccount') {
      // П29PC29-PC02: собственная запись карты квестов, которую экспорт сам кладёт в файл…
      let size = Infinity;
      try {
        size = JSON.stringify(v).length;
      } catch (_e) {
        size = Infinity;
      }
      const entries = v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : null;
      if (
        entries &&
        entries.length <= 8 &&
        size <= 65536 &&
        entries.every(
          ([k, val]) =>
            /^\d{1,16}(?::(?:eu|na|asia|com|ru))?$/.test(k) &&
            val &&
            typeof val === 'object' &&
            !Array.isArray(val) &&
            Object.keys(val).length <= 500,
        )
      ) {
        var droppedQA = [];
        var cleanQA = {};
        entries.forEach(([kQA, valQA]) => {
          cleanQA[kQA] = cleanQuestRecordZD(valQA, field + '.' + kQA, droppedQA);
        }); // DH1419D16-ZDX02 секретные/чужие поля записи не применяются
        droppedQA.forEach((dQA) => {
          skip(dQA, 'запись квестов вне формы unlocked/observed/seeded');
        });
        out.questsByAccount = cleanQA;
        applied.push(field);
      } else
        skip(field, 'карта квестов по аккаунтам: нужен объект записей id[:регион] в пределах капа');
    } else if (field === 'sound') {
      // DH1619-KG04 + DH1749D16-ZGC04: web sound маппится в exe soundTheme одной канонической таблицей зеркала (bell→soft, laser→arcade, standard/coin/click→classic); родной soundTheme файла главнее.
      const webSounds = ['off', 'standard', 'coin', 'bell', 'laser', 'click'];
      const sv = typeof v === 'string' ? v.trim().toLowerCase() : v; // П27FK-WC05
      if (sv === 'off') soundOffMirrorTK = true; // П29TK29-TK01 выключение побеждает устаревшее зеркало
      if (typeof sv !== 'string' || !webSounds.includes(sv)) skip(field, 'звук web вне списка');
      else if (
        applied.includes('soundTheme') &&
        {
          off: 'off',
          standard: 'classic',
          coin: 'classic',
          bell: 'soft',
          laser: 'arcade',
          click: 'classic',
        }[sv] !== out.soundTheme &&
        sv !== 'off'
      )
        skip(field, 'уже задан soundTheme из того же файла');
      else {
        /* DH2124D16-ZIY01 согласованная пара собственного экспорта не шумный skipped: точная форма sound сохраняется, тема из неё или уже заданная та же */
        importedSoundZIY = sv;
        out.sound = sv;
        if (!applied.includes('soundTheme')) {
          out.soundTheme = {
            off: 'off',
            standard: 'classic',
            coin: 'classic',
            bell: 'soft',
            laser: 'arcade',
            click: 'classic',
          }[sv]; /* DH1749D16-ZGC04 */
          applied.push('soundTheme');
        }
        if (!applied.includes('sound')) applied.push('sound');
      }
    } else if (field === 'widgetProfiles') {
      // П27FK-WC06: профили возвращаются тем же normalizeProfiles, что загрузка store; битые записи нормализатор отбрасывает, пустой результат при непустом входе — честный skipped.
      if (Array.isArray(v) && v.length <= 50) {
        const profiles = WidgetLayout.normalizeProfiles(clonePlain(v));
        if (profiles.length > 0 || v.length === 0) {
          out.widgetProfiles = profiles;
          applied.push(field);
        } else skip(field, 'профили виджета битые');
      } else skip(field, 'профили виджета: нужен массив в пределах капа');
    } else {
      skip(field, 'поле не в белом списке импорта');
    }
  }
  // ПJ-ИМПОРТ230: импорт согласован с normalize — семантика, а не applied-отчёт при мёртвом значении. B1: widgetBg='transparent' = «фона нет»: dark + opacity 0, иначе normalize молча делал dark при opacity 0.8 и вид менялся. JV09-230: проверяем уже применённое значение, а не перечитываем src — flip-геттер widgetBg не отменяет transparent-семантику.
  if (out.widgetBg === 'transparent' && applied.includes('widgetBg')) {
    out.widgetBg = 'dark';
    out.widgetOpacity = 0;
    const oi = applied.indexOf('widgetOpacity');
    if (oi >= 0) {
      applied.splice(oi, 1);
      skip('widgetOpacity', 'transparent означает фон 0% — непрозрачность задана им');
    }
  }
  const sg = out.widgetSizeControlsMigratedPv228; // B3: размер/шрифт после выполненной миграции размера — мёртвые контролы: сворачиваем в widgetScale тем же fold, что миграция и save-settings, и сбрасываем legacy-значения в medium.
  const sizeGuardDone = !(
    sg == null ||
    sg === false ||
    sg === 0 ||
    sg === 0n ||
    (typeof sg === 'string' &&
      [
        '',
        'false',
        '0',
        'no',
        'n',
        'off',
        'нет',
        'не',
        'выкл',
        'выключено',
        'disabled',
        'disabled',
      ].includes(sg.trim().toLowerCase()))
  ); // П28NT28-NT01
  if (
    // П24BB-MF01: файл с уже мигрированным widgetScale — roundtrip как есть, fold второй раз пересчитал бы масштаб.
    sizeGuardDone &&
    ((!applied.includes('widgetScale') &&
      (applied.includes('widgetSize') || applied.includes('widgetFontSize'))) ||
      (applied.includes('widgetTextScale') && out.widgetTextScale !== 1)) // П28NV28-NV09 размер/шрифт при готовом scale — roundtrip NO02, масштаб цифр сворачивается всегда
  ) {
    out.widgetScale = WidgetLayout.foldSizeControls(
      // П28NO28-NO02: без widgetScale в файле legacy задаёт масштаб от базы 1, иначе повторный импорт сворачивает снова (1.5 → 2).
      applied.includes('widgetScale') && typeof out.widgetScale === 'number' ? out.widgetScale : 1,
      !applied.includes('widgetScale') && applied.includes('widgetSize')
        ? out.widgetSize
        : 'medium',
      !applied.includes('widgetScale') && applied.includes('widgetFontSize')
        ? out.widgetFontSize
        : 'medium',
      applied.includes('widgetTextScale') ? out.widgetTextScale : 1,
    );
    out.widgetSize = 'medium';
    out.widgetFontSize = 'medium';
    out.widgetTextScale = 1; // П28NV28-NV09
    if (!applied.includes('widgetScale')) applied.push('widgetScale');
  }
  if (soundOffMirrorTK && out.soundTheme !== 'off') {
    // П29TK29-TK01: sound:'off' при устаревшем soundTheme:'arcade' звук не воскрешает.
    out.soundTheme = 'off';
    if (!applied.includes('soundTheme')) applied.push('soundTheme');
  }
  /* DH2124D16-ZIY01 пара sound/soundTheme одна правда после импорта: тема из файла зеркалит sound (устаревший sound:'off' тему при перезапуске не гасит), точная согласованная форма файла главнее канонической */
  if (applied.includes('soundTheme') || soundOffMirrorTK) {
    const soundOfThemeZIY = { off: 'off', classic: 'standard', soft: 'bell', arcade: 'laser' };
    const themeOfSoundZIY = {
      off: 'off',
      standard: 'classic',
      coin: 'classic',
      bell: 'soft',
      laser: 'arcade',
      click: 'classic',
    };
    out.sound =
      importedSoundZIY && themeOfSoundZIY[importedSoundZIY] === out.soundTheme
        ? importedSoundZIY
        : soundOfThemeZIY[out.soundTheme] || 'off';
    if (!applied.includes('sound')) applied.push('sound');
  }
  // B5: одна правда попапов — шаблон 'off' выключает тумблер, выключенный тумблер форсит шаблон 'off' (как normalizePopupSettings).
  if (applied.includes('battlePopups') || applied.includes('popupTemplate')) {
    if (out.popupTemplate === 'off') out.battlePopups = false;
    else if (out.battlePopups === false) out.popupTemplate = 'off';
  }
  // HH02/HH03-230: пары animatedBg/bgFxVariant и uiTheme/colorScheme — одна правда в импорте, как загрузка; точное поле (вариант/тема) главнее, applied называет оставшееся.
  const dropApplied = (f, why) => {
    const i = applied.indexOf(f);
    if (i >= 0) {
      applied.splice(i, 1);
      skip(f, why);
    }
  };
  if (applied.includes('bgFxVariant')) {
    const want = out.bgFxVariant !== 'off';
    if (out.animatedBg !== want) dropApplied('animatedBg', 'согласовано с bgFxVariant');
    out.animatedBg = want;
  } else if (applied.includes('animatedBg'))
    out.bgFxVariant = out.animatedBg
      ? out.bgFxVariant && out.bgFxVariant !== 'off'
        ? out.bgFxVariant
        : 'fire'
      : 'off';
  if (applied.includes('uiTheme')) {
    // DH1549-JP04: colorScheme=system сохраняется рядом с любым uiTheme, как собственный интерфейс exe и web-импорт; форсится только light/dark.
    if (out.colorScheme !== 'system') {
      const want = out.uiTheme === 'light' ? 'light' : 'dark';
      if (out.colorScheme !== want) dropApplied('colorScheme', 'согласовано с uiTheme');
      out.colorScheme = want;
    }
    if (out.uiTheme !== 'light' && !applied.includes('prevDarkUiTheme')) {
      out.prevDarkUiTheme = out.uiTheme;
      applied.push('prevDarkUiTheme');
    } /* DH1749D16-ZGC03 импорт темы без prevDark: возврат из светлой — в импортированную тёмную, явный prevDark главнее */
  } else if (applied.includes('colorScheme') && out.colorScheme === 'light') out.uiTheme = 'light';
  else if (applied.includes('colorScheme') && out.colorScheme === 'dark' && out.uiTheme === 'light')
    out.uiTheme =
      out.prevDarkUiTheme && out.prevDarkUiTheme !== 'light' ? out.prevDarkUiTheme : 'premium';
  // DH1549-JP09: импорт не создаёт полностью невидимый виджет.
  if (out.widgetOpacity === 0 && out.widgetStatsOpacity === 0) out.widgetStatsOpacity = 1;
  if (out.widgetPalette === 'custom' && !out.widgetCustomPalette) out.widgetPalette = '';
  // П29TK29-TK06: строки конструктора и legacy-галочки одна правда при импорте: строки из файла выводят widgetStats; только галочки из файла правят строки store.
  if (applied.includes('widgetRows') && Array.isArray(out.widgetRows)) {
    const curStats = out.widgetStats && typeof out.widgetStats === 'object' ? out.widgetStats : {};
    const rowOn = (id, def) => {
      const r = out.widgetRows.find((x) => x && x.id === id);
      return r ? r.on === true : typeof curStats[id] === 'boolean' ? curStats[id] : def;
    };
    out.widgetStats = {
      winrate: rowOn('winrate', true),
      damage: rowOn('damage', true),
      battles: rowOn('battles', true),
      survival: rowOn('survival', false),
    };
    if (!applied.includes('widgetStats')) applied.push('widgetStats');
  } else if (applied.includes('widgetStats') && Array.isArray(out.widgetRows)) {
    out.widgetRows = out.widgetRows.map((r) =>
      r && ['winrate', 'damage', 'battles', 'survival'].includes(r.id)
        ? { ...r, on: out.widgetStats[r.id] === true }
        : r,
    );
  }
  return { settings: out, applied: [...new Set(applied)], skipped: skipped }; // DH1419D16-ZDX05 каждое поле в applied ровно один раз (sound+soundTheme не двоят)
}
// Сессия/цели/вотчлист из файла: только числовые/строковые поля
const {
  sanitizeImportedSession,
  sanitizeImportedDailyGoals,
  honestDelta,
  deltaView,
} = require('./pm228-session230.js');

module.exports = {
  CONSENT_FIELDS: CONSENT_FIELDS,
  sanitizeImportedSettings: sanitizeImportedSettings,
  sanitizeImportedSession: sanitizeImportedSession,
  sanitizeImportedDailyGoals: sanitizeImportedDailyGoals,
  honestDelta: honestDelta,
  deltaView: deltaView,
};
