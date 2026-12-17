// main-core230.js — чистые функции/константы main (распил main.js
// порция 1, 2.3.0): дословно, без Electron-состояния.
// biome-ignore-all format: дословный вынос из main.js (formatter там выкл).
const fs = require('node:fs');
const path = require('node:path');
const noteSwallowedError = (e) => { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }; // ПBF16-230
// AC7c: ник в имени файла экспорта — только безопасные символы.
function safeFilePart(v, fallback) {
  // ПBQ-GA08: как wiring-diag sanitizeFilePart — объект без toString не бросает,
  // NFKC (COM\u00b9 -> COM1), суррогат на обрезке не режется, reserved Windows.
  const clean = (x) => {
    const raw = typeof x === 'string' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : '';
    const full = raw.normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-').replace(/(^|[-_])\p{M}+/gu, '$1').replace(/^-+|-+$/g, ''); /* DH1859D16-ZGZ05 комбинирующие знаки письма целы, знак без базы имя не открывает */
    if (full.length <= 64) return full.replace(/[\uD800-\uDBFF]$/, '').replace(/^-+|-+$/g, '');
    // DH2219-PU11: обрезка длинного ника различается хэшем полного ника.
    let h = 0x811c9dc5;
    for (let i = 0; i < full.length; i++) { h ^= full.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return full.slice(0, 55).replace(/[\uD800-\uDBFF]$/, '').replace(/-+$/g, '') + '-' + h.toString(16).padStart(8, '0');
  };
  const out = clean(v) || clean(fallback) || 'file';
  return /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|(?:COM|LPT)[0-9])$/i.test(out.split('.')[0]) ? out + '-file' : out; // П26DJ-RZ04 полный список, как startup-paths230
}
// AC6c: текст в HTML локального callback — только экранированный.
function escapeHtmlText(v) {
  return String(v == null ? '' : v)
    .replace(/(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */, '').replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // П28JF класс
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
}

// 2.2.6 (D-M1, п.16): русское склонение — тот же алгоритм, что
// plural() в renderer/index.html и renderer/toast.html
// (1 победа / 2 победы / 5 побед; 1 новая медаль / 2 новые медали /
// 5 новых медалей).
function plural(n, one, few, many) { if (typeof n !== 'number' || !Number.isFinite(n)) return many; if (!Number.isInteger(n)) return few; const a = Math.abs(n) % 100, b = a % 10; if (a > 10 && a < 20) return many; if (b > 1 && b < 5) return few; if (b === 1) return one; return many; } // П23J-AZ: дробное — few, мусор — many
// П23AB-BR01/BR02: числа и окончания main-процесса (трей, OS-уведомления)
// следуют языку UI, а не всегда ru-RU: en — точка и запятая тысяч,
// uk — запятая и украинская группировка. Язык уже нормализован uiLang().
const normLangZLV0144 = (v) => { const l = typeof v === 'string' ? v.trim().toLowerCase().split(/[-_]/)[0] : ''; return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru'; }; // ПDH0144D17-ZLV02 BCP47/ua/регистр — тот же язык, как normalizeLang
function localeForLang(lang) { const l = normLangZLV0144(lang); return l === 'en' ? 'en-US' : l === 'uk' ? 'uk-UA' : 'ru-RU'; }
function fmtIntLang(lang, v) { if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e12) return '—'; if (v > 0 && v < 0.5) return '<1'; const r = Math.round(v); return (r === 0 ? 0 : r).toLocaleString(localeForLang(lang)); } // П23CK-HK06: «-0» не печатается; ПDH1659D15-NF04: отрицательный/абсурдный счётчик — «—» как fmt рендерера, малое ненулевое среднее — «<1», не ложный ноль
function fmtPctLang(lang, v, digits) { // П23CK-HK06: digits валидируется (битый не бросает RangeError), «-0,00» нет, округление не фабрикует ровно 100/0 при неидеальной статистике
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  // П26DJ-RY15: процент вне -100..100 — «—» (дельта -100..100 допустима);
  // малая отрицательная дельта сохраняет знак симметрично положительной.
  if (v < -100 || v > 100) return '—';
  const d = Number.isInteger(digits) ? Math.max(0, Math.min(6, digits)) : 2;
  const unit = 10 ** -d;
  // П27FA-VQ05: десятичное half-up по строковой форме (знак — по модулю).
  let t = (() => { const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v)); if (!m) return v.toFixed(d); const frac = (m[3] || '') + '0'.repeat(d + 1); let scaled = Number(m[2]) * 10 ** d + Number(frac.slice(0, d) || 0); if (frac[d] >= '5') scaled += 1; const ip = Math.floor(scaled / 10 ** d); return (m[1] && scaled ? '-' : '') + ip + (d ? '.' + String(scaled % 10 ** d).padStart(d, '0') : ''); })();
  if (v !== 0 && Number(t) === 0) t = (v > 0 ? '<' : '>-') + unit.toFixed(d); // ПDH1659D15-NF05: -0,004 — «>-0,01», знак неравенства не наоборот
  else if (Number(t) === 0) t = (0).toFixed(d);
  if (Math.abs(v) < 100 && Math.abs(Number(t)) >= 100) t = (Math.sign(v) * (100 - unit)).toFixed(d);
  return normLangZLV0144(lang) === 'en' ? t : t.replace('.', ',');
}
function battlesWordLang(lang, n) { const l = normLangZLV0144(lang); return l === 'en' ? (n === 1 ? 'battle' : 'battles') : l === 'uk' ? plural(n, 'бій', 'бої', 'боїв') : plural(n, 'бой', 'боя', 'боёв'); }
function winsWordLang(lang, n) { const l = normLangZLV0144(lang); return l === 'en' ? (n === 1 ? 'win' : 'wins') : l === 'uk' ? plural(n, 'перемога', 'перемоги', 'перемог') : plural(n, 'победа', 'победы', 'побед'); }

// ---------- Medal icons (2.2.1, 1:1 с сайта web 2.1.9.4) ----------
// Запасные иконки наград — настоящие картинки медалей из файлов игры.
// Цепочка показа: картинка WG из энциклопедии (normalizeAchImage переписывает
// её в локальный путь) -> локальная запасная (ACH_IMG_FALLBACK ниже) ->
// локальный SVG-силуэт медали. Сети здесь нет вообще (11 дек 2026,
// «всё наше, без внешних ссылок»). «Совместной победы» (jointVictory),
// «Мстителя» (avenger) и «Стычек» (medalSkirmish) нет ни в wg/, ни в
// wikia/ — для них собственные иконки Blitz Stats (achievements/own/).
function localAchPath(kind, file) {
  try {
    const p = path.join(__dirname, 'assets', 'offline', 'achievements', kind, file);
    return fs.existsSync(p) ? '../assets/offline/achievements/' + kind + '/' + file : null;
  } catch (_e) { return null; }
}
// 2.2.6: запасные иконки — ТОЛЬКО локальные файлы комплекта
// (assets/offline/achievements/: wikia/<id>.webp, wg/<имя>.png), без сети
// («всё наше», 11 дек 2026). Цепочка: картинка WG (локальный путь) ->
// запасная -> SVG-силуэт (achImgErr). «Мастер» — wikia/markOfMastery.webp
// (не Ace_Tanker.png — другая награда); jointVictory/avenger — own/.
const { ACH_IMG_FALLBACK, ACH_NAME_RU, ACH_DESC_RU, achNameRu, achDescRu } = require('./medals-catalog230.js'); // П23BX-GQ04 // единый источник каталога медалей (134), реэкспорт ниже тот же объект
const FULL_W = 1120, FULL_H = 780;
// Widget 2.1.7: a narrow horizontal strip (like a system-monitor bar),
// not a tall card. Width fits 3 stats + controls; height is set by content.
// 2.1.8: three sizes (compact/medium/wide) + background opacity, both
// remembered in settings and applied live to the widget window.
const WIDGET_H = 48;
const WIDGET_SIZES = { compact: 360, medium: 440, wide: 560 };
// ---------- widget-v2: pure helpers (no Electron deps, unit-tested) ----------
// p.8: scale 0.9..2.0 (UX 13 Dec) (step 0.05 in the UI). p.9: ordered widget rows.
// p.11: tilt-free hides winrate + streak. p.15: 9-cell snap grid.
// p.19: session streak from the last battles (W/L order, newest last).
const WIDGET_SCALE_MIN = 0.9, WIDGET_SCALE_MAX = 2.0; // UX владельца 13 Dec: ниже 90% цифры/кнопки нечитаемы (widget-ux230.js)
function clampWidgetScale(v) {
  // ПВИД2-229: null/''/bool — не 0 (Number(null)=0 сжимал виджет до 0.5).
  const n = typeof v === 'number' ? v : typeof v === 'bigint' ? (v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : NaN) : typeof v === 'string' && /^[+-]?(\d+(?:[.,]\d*)?|[.,]\d+)$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN; // П25CW-QR03 + ПDH1649D16-ZFK03 запятая тем же каноном, hex-строка не масштаб
  if (!isFinite(n)) return 1;
  return Math.min(WIDGET_SCALE_MAX, Math.max(WIDGET_SCALE_MIN, Math.round(n * 100) / 100 /* П25CL-PN01 шаг ползунка 1% */));
}
function scaledWidgetSize(baseW, baseH, scale) {
  const s = clampWidgetScale(scale);
  const dim = (v, min) => { const n = geoNum(v); return Number.isFinite(n) && n > 0 ? Math.min(200000, Math.max(min, Math.round(n * s))) : min; }; /* DH1924D16-ZHI05 мусорный базовый размер — минимум, астрономический — кап 200000 как остальная геометрия */
  return { w: dim(baseW, 432), h: dim(baseH, 48) }; // мин. окно 432 DIP
}
const WIDGET_ROW_DEFS = [
  { id: 'winrate', label: 'Винрейт', icon: '🎯' },
  { id: 'damage', label: 'Ср. урон', icon: '💥' },
  { id: 'battles', label: 'Бои', icon: '⚔️' },
  { id: 'survival', label: 'Выжив.', icon: '🛡️' },
  { id: 'streak', label: 'Серия', icon: '🔥' },
  { id: 'sessionBattles', label: 'Бои сессии', icon: '⏱️' },
  // 2.2.7 (12 Dec, запрос пользователя): новые выбираемые метрики.
  // Все по умолчанию ВЫКЛЮЧЕНЫ — свежий store по-прежнему 3 колонки.
  { id: 'accuracy', label: 'Точность', icon: '🏹' },
  { id: 'frags', label: 'Фраги', icon: '💀' },
  { id: 'lifetime', label: 'Время жизни', icon: '⏳' },
  { id: 'xp', label: 'Опыт', icon: '⭐' },
  { id: 'spotted', label: 'Засвет', icon: '👁️' }, { id: 'battleDamage', label: 'Урон боя', icon: '💥' }, { id: 'battleAssist', label: 'Ассист боя', icon: '🤝' }, { id: 'battleBlocked', label: 'Блок боя', icon: '🛡️' }
];
const WIDGET_ROW_IDS = WIDGET_ROW_DEFS.map((d) => d.id);
// П25CF-OW02: defaultWidgetRows — единый источник в main-store230.js (импорт ниже).
const widgetBoolByValue = (v, def) => v === true || v === 1 || v === 1n || (typeof v === 'string' && ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(v.trim().toLowerCase())) ? true : v === false || v === 0 || v === 0n || (typeof v === 'string' && ['false', '0', 'no', 'n', 'off', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(v.trim().toLowerCase())) ? false : def; /* DH2239D16-ZJW02 единый словарь продукта (KP08) для on/sep и tiltFree */
function normalizeWidgetRows(rows) {
  const boolByValue = widgetBoolByValue;
  const list = Array.isArray(rows) ? rows : [];
  const byId = new Map();
  const out = [];
  const sgRow = (o, k) => { try { return o == null ? undefined : o[k]; } catch { return undefined; } };
  for (let ri = 0; ri < list.length && ri < 1000; ri++) { /* DH2239D16-ZJW01 канон id и safeGet как раскладка ZGU03, скан ограничен как LG09 */
    const r = sgRow(list, String(ri));
    if (!r || typeof r !== 'object') continue;
    const rid = sgRow(r, 'id'); const ron = sgRow(r, 'on'); const rsep = sgRow(r, 'sep');
    const cid = typeof rid === 'string' ? WIDGET_ROW_IDS.find((x) => x.toLowerCase() === rid.trim().toLowerCase()) : null;
    if (!cid) continue;
    const prev = byId.get(cid);
    if (prev) { prev.on = boolByValue(ron, prev.on); prev.sep = boolByValue(rsep, prev.sep); continue; }
    const row = { id: cid, on: boolByValue(ron, true), sep: boolByValue(rsep, false) };
    byId.set(cid, row);
    out.push(row);
  }
  for (const d of defaultWidgetRows()) if (!byId.has(d.id)) out.push(d);
  return out;
}
function visibleWidgetRows(rows, tiltFree) {
  const list = normalizeWidgetRows(rows);
  const tiltOn = widgetBoolByValue(tiltFree, false); /* DH2239D16-ZJW02 'false'/'0' — tilt-free выключен */
  return list.filter((r) => r.on && !(tiltOn && (r.id === 'winrate' || r.id === 'streak')));
}
// ПDH1649D15-NC01: геометрия числовыми строками синка — те же числа; бросающий геттер — NaN, не throw.
const geoNum = (v) => (typeof v === 'number' ? v : typeof v === 'bigint' ? (v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : NaN) : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN); /* DH1924D16-ZHI01/ZHI02 запятая и bigint тем же каноном, что widget-ux */
const geoGet = (o, k) => { try { return geoNum(o == null ? undefined : o[k]); } catch { return NaN; } };
const geoWaRaw = (wa) => { const w0 = geoGet(wa, 'width'); const h0 = geoGet(wa, 'height'); return { x: geoGet(wa, 'x'), y: geoGet(wa, 'y'), width: Number.isFinite(w0) ? w0 : geoGet(wa, 'w'), height: Number.isFinite(h0) ? h0 : geoGet(wa, 'h') }; }; /* DH2239D16-ZJW04 словарь w/width и h/height как ZJE02 */
const geoWa = (wa) => { const a = geoWaRaw(wa); return [a.x, a.y, a.width, a.height].every(Number.isFinite) && Math.abs(a.x) <= 200000 && Math.abs(a.y) <= 200000 && a.width > 0 && a.width <= 200000 && a.height > 0 && a.height <= 200000 ? a : null; }; /* DH2239D16-ZJW03 смещение workArea капится как размер NC06 */
const geoWaBogusOffset = (wa) => { const a = geoWaRaw(wa); return [a.x, a.y, a.width, a.height].every(Number.isFinite) && a.width > 0 && a.width <= 200000 && a.height > 0 && a.height <= 200000 && (Math.abs(a.x) > 200000 || Math.abs(a.y) > 200000); };
const geoBoundPos = (p) => ({ x: Math.max(-200000, Math.min(200000, Math.round(p.x))) || 0, y: Math.max(-200000, Math.min(200000, Math.round(p.y))) || 0 });
// 9-cell grid: 0..8 = TL,TC,TR, ML,MC,MR, BL,BC,BR inside a workArea.
function widgetGridPos(waRaw, wRaw, hRaw, cell) {
  const wa = geoWa(waRaw) || { x: 0, y: 0, width: 1920, height: 1040 };
  // П28NU28-NU04: неположительный/астрономический размер — честный
  // фолбэк, иначе правая/нижняя ячейка уводила плашку за workArea.
  const wN = geoNum(wRaw); const hN = geoNum(hRaw);
  const w = Number.isFinite(wN) && wN > 0 && wN <= 200000 ? wN : 480;
  const h = Number.isFinite(hN) && hN > 0 && hN <= 200000 ? hN : 256;
  const c = Math.max(0, Math.min(8, (Number.isFinite(geoNum(cell)) ? geoNum(cell) : 0) | 0));
  const col = c % 3, row = Math.floor(c / 3), m = 12;
  let x = col === 0 ? wa.x + m : col === 1 ? wa.x + Math.round((wa.width - w) / 2) : wa.x + wa.width - w - m;
  let y = row === 0 ? wa.y + m : row === 1 ? wa.y + Math.round((wa.height - h) / 2) : wa.y + wa.height - h - m;
  // Окно шире/выше workArea: позиция не уходит в минус за экран —
  // левый/верхний край остаётся достижимым.
  x = Math.max(wa.x, Math.min(wa.x + Math.max(0, wa.width - w), x));
  y = Math.max(wa.y, Math.min(wa.y + Math.max(0, wa.height - h), y));
  return geoBoundPos({ x, y }); /* DH1924D16-ZHI04 целые DIP; DH2239D16-ZJW03 результат в капе 200000 */
}
function nearestGridCell(wa, w, h, xRaw, yRaw, thresholdRaw) {
  const x = geoNum(xRaw); const y = geoNum(yRaw); const threshold = geoNum(thresholdRaw);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(threshold)) return -1;
  let best = -1, bestD = Infinity;
  for (let c = 0; c < 9; c++) {
    const p = widgetGridPos(wa, w, h, c);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return bestD <= threshold ? best : -1;
}
function clampWidgetPos(pRaw, wRaw, hRaw, displays) {
  // П28JG-ZQ01/02 класс: неконечные/астрономические входы и битая
  // workArea не дают «видимой» позиции вакуумно. NC01: строки-числа — числа.
  const p = { x: geoGet(pRaw, 'x'), y: geoGet(pRaw, 'y') }; const w = geoNum(wRaw); const h = geoNum(hRaw);
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || !Array.isArray(displays)) return null;
  for (const d of displays) {
    let wa = null; try { wa = geoWa(d && d.workArea); } catch { wa = null; }
    if (!wa) continue;
    if (p.x >= wa.x - w + 40 && p.x <= wa.x + wa.width - 40 && p.y >= wa.y - h + 20 && p.y <= wa.y + wa.height - 20) {
      return geoBoundPos({ x: Math.max(wa.x, Math.min(wa.x + wa.width - w, p.x)), y: Math.max(wa.y, Math.min(wa.y + wa.height - h, p.y)) });
    }
  }
  if (displays.some((d) => { try { return geoWaBogusOffset(d && d.workArea); } catch { return false; } })) {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }; /* DH2239D16-ZJW03 астрономическая workArea — не экран, спасение в дефолтную область как сетка, не позиция 1e9 */
    return geoBoundPos({ x: Math.max(wa.x, Math.min(wa.x + Math.max(0, wa.width - w), p.x)), y: Math.max(wa.y, Math.min(wa.y + Math.max(0, wa.height - h), p.y)) });
  }
  return null;
}
// 2.2.7 (пакет 1, позиция): позиция целиком внутри workArea БЛИЖАЙШЕГО
// дисплея (по расстоянию от центра окна до центра workArea). В отличие
// от clampWidgetPos выше не возвращает null для далёкой позиции:
// монитор отключили — виджет обязан вернуться в видимую область, а не
// остаться за краем экрана. Чистая функция, юнит-тестируется.
function clampWidgetPosNearest(pRaw, wRaw, hRaw, displays) {
  const p = { x: geoGet(pRaw, 'x'), y: geoGet(pRaw, 'y') }; const w = geoNum(wRaw); const h = geoNum(hRaw); // NC01
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || !Array.isArray(displays) || !displays.length) return null;
  // П23S-BC07: окно целиком видимо в ОБЪЕДИНЕНИИ workArea (перекрывает
  // границу двух мониторов) — не утягивать в один дисплей: display-
  // событие соседнего монитора не должно прыгать видимым окном.
  // Покрытие проверяем точно: режем прямоугольник краями всех workArea,
  // центр каждой ячейки обязан лежать хоть в одной workArea.
  let areas = displays.map((d) => { try { return geoWa(d && d.workArea); } catch { return null; } }).filter(Boolean);
  if (!areas.length && displays.some((d) => { try { return geoWaBogusOffset(d && d.workArea); } catch { return false; } })) areas = [{ x: 0, y: 0, width: 1920, height: 1040 }]; /* DH2239D16-ZJW03 */
  // П28JG-ZQ01: при p.x+w===p.x (шаг double шире окна) ячейки
  // схлопываются и covered вакуумно true — покрытие не проверяем,
  // идём в кламп к ближайшему живому дисплею.
  if (areas.length && p.x + w > p.x && p.y + h > p.y) {
    const xs = [p.x, p.x + w], ys = [p.y, p.y + h];
    for (const wa of areas) {
      xs.push(Math.max(p.x, Math.min(p.x + w, wa.x)), Math.max(p.x, Math.min(p.x + w, wa.x + wa.width)));
      ys.push(Math.max(p.y, Math.min(p.y + h, wa.y)), Math.max(p.y, Math.min(p.y + h, wa.y + wa.height)));
    }
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    let covered = true, checkedCells = 0;
    for (let i = 0; i + 1 < xs.length && covered; i++) {
      if (xs[i + 1] - xs[i] < 0.001) continue;
      for (let j = 0; j + 1 < ys.length; j++) {
        if (ys[j + 1] - ys[j] < 0.001) continue;
        checkedCells += 1; const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
        if (!areas.some((wa) => cx >= wa.x && cx <= wa.x + wa.width && cy >= wa.y && cy <= wa.y + wa.height)) { covered = false; break; }
      }
    }
    if (covered && checkedCells > 0) return geoBoundPos(p); /* DH2239D16-ZJW03 */
  }
  let best = null, bestD = Infinity;
  for (const wa of areas) { // П28JG-ZQ02: ближайший — только живой дисплей
    const dist = Math.hypot((p.x + w / 2) - (wa.x + wa.width / 2), (p.y + h / 2) - (wa.y + wa.height / 2));
    if (dist < bestD) { bestD = dist; best = wa; }
  }
  if (!best) return null;
  return geoBoundPos({
    x: Math.max(best.x, Math.min(best.x + Math.max(0, best.width - w), p.x)),
    y: Math.max(best.y, Math.min(best.y + Math.max(0, best.height - h), p.y)),
  }); /* DH2239D16-ZJW03 */
}
// Сохранённая позиция целевого монитора: целиком видимая в объединении
// workArea и пересекающаяся с целевым монитором позиция на стыке не
// телепортируется в один дисплей; чужая/невидимая клампится в целевой.
function clampWidgetPosForDisplay(pRaw, wRaw, hRaw, displays, target) {
  if (!target) return clampWidgetPosNearest(pRaw, wRaw, hRaw, displays);
  const union = clampWidgetPosNearest(pRaw, wRaw, hRaw, displays);
  const p = { x: geoGet(pRaw, 'x'), y: geoGet(pRaw, 'y') };
  const w = geoNum(wRaw); const h = geoNum(hRaw);
  let wa = null;
  try { wa = geoWa(target && target.workArea); } catch { wa = null; }
  if (union && wa && Number.isFinite(p.x) && Number.isFinite(p.y) && union.x === Math.round(p.x) && union.y === Math.round(p.y)
    && p.x + w > wa.x && p.x < wa.x + wa.width && p.y + h > wa.y && p.y < wa.y + wa.height) return union;
  return clampWidgetPosNearest(pRaw, wRaw, hRaw, [target]);
}
// 2.2.7 (пакет 1, краш-восстановление): лимит перезапусков окна виджета —
// не больше 3 за 5 минут, задержки 1/3/9 с (backoff). После лимита —
// честный отказ (запись в диагностику делает вызывающий), а не цикл.
// Чистая функция: attempts — массив epoch-ms прошлых перезапусков.
// ПБК3/6-230: системные exe — только абсолютным путём System32 (голое имя
// ищется по PATH/CWD: подмена рядом с exe). DAY_MS — длительность 24 ч,
// НЕ календарные сутки: границы дня и сдвиги дат — gameDayStr/gameDayShift
// через локальный календарь (setDate), иначе DST-сутки 23/25 ч ломают даты.
const SYSTEM32_DIR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const POWERSHELL_EXE = path.join(SYSTEM32_DIR, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const DAY_MS = 24 * 60 * 60 * 1000;
const WIDGET_RESTART_LIMIT = 3;
const WIDGET_RESTART_WINDOW_MS = 5 * 60 * 1000;
const WIDGET_RESTART_DELAYS_MS = [1000, 3000, 9000];
function widgetRestartDecision(attempts, now) {
  // П27FA-VR05: будущие метки (откат часов) не свежие попытки, как stability.
  const recent = (Array.isArray(attempts) ? attempts : []).filter((t) => typeof t === 'number' && t <= now && now - t < WIDGET_RESTART_WINDOW_MS);
  if (recent.length >= WIDGET_RESTART_LIMIT) return { allow: false, delayMs: 0, recent: recent.length };
  return { allow: true, delayMs: WIDGET_RESTART_DELAYS_MS[Math.min(recent.length, WIDGET_RESTART_DELAYS_MS.length - 1)], recent: recent.length };
}
// Streak: consecutive equal results at the end of the battle list.
// battles: [{win:boolean}] oldest..newest. -> {kind:'W'|'L'|null, n:0}
function sessionStreak(battles) {
  // DH1554-JR04: ничья — своя серия 'D', неизвестный исход серию рвёт,
  // а не считается поражением (как wg-accuracy streakKind).
  // DH1649-KX05: один словарь исхода с session-core230 outcomeOf:
  // регистронезависимые win/victory, loss/defeat, draw; противоречие
  // result и win — неизвестный исход (серию рвёт), ничья с win:false
  // остаётся ничьей.
  const kindOf = (b) => {
    if (!b || typeof b !== 'object') return null;
    const res = typeof b.result === 'string' ? b.result.trim().toLowerCase() : '';
    const byResult = ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(res) /* DH0026D17-ZKY02 словарь исхода ядра */ ? 'W' : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(res) /* DH0026D17-ZKY02 */ ? 'L' : ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(res) ? 'D' : null; /* DH0026D17-ZKY02 */
    const byFlag = b.win === true ? 'W' : b.win === false ? 'L' : null;
    if (byResult === 'D' && b.win === false) return 'D';
    if (byResult && byFlag && byResult !== byFlag) return null;
    return byResult || byFlag;
  };
  if (!Array.isArray(battles) || !battles.length) return { kind: null, n: 0 };
  // Тот же канон серии, что у wg-accuracy sessionStreak: дубли одного
  // боя по id/at — один бой, будущее серию не образует, хронология по
  // at. Записи без id и at (голый {win}) не дедупятся и не сортируются.
  const atMsOf = (b) => {
    const v = b && b.at;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v < 100000000000 ? v * 1000 : v);
    if (typeof v === 'string' && v.trim()) {
      const n0 = /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : Date.parse(v.trim());
      if (Number.isFinite(n0) && n0 > 0) return Math.round(n0 < 100000000000 ? n0 * 1000 : n0);
    }
    return null;
  };
  const seenMc = new Set();
  const list = battles
    .map((b, idx) => ({ b, idx, atMs: atMsOf(b) }))
    .filter((x) => x.atMs == null || x.atMs <= Date.now() + 5 * 60 * 1000)
    .filter((x) => {
      const rawId = x.b && (x.b.arenaId != null ? x.b.arenaId : x.b.id);
      const key =
        (typeof rawId === 'string' && rawId.trim()) || (typeof rawId === 'number' && rawId > 0)
          ? 'id:' + String(rawId).trim().replace(/^0+(?=\d)/, '')
          : x.atMs != null
            ? 'at:' + x.atMs + '|' + kindOf(x.b)
            : null;
      if (!key) return true;
      if (seenMc.has(key)) return false;
      seenMc.add(key);
      return true;
    })
    .sort((a, b) => (a.atMs == null ? -Infinity : a.atMs) - (b.atMs == null ? -Infinity : b.atMs) || a.idx - b.idx)
    .map((x) => x.b);
  if (!list.length) return { kind: null, n: 0 };
  const last = kindOf(list[list.length - 1]);
  if (!last) return { kind: null, n: 0 };
  let n = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    if (kindOf(list[i]) !== last) break;
    n++;
  }
  return { kind: last, n };
}
// ---------- 2.2.4: игровой день (05:00 местного времени) ----------
// Wargaming Blitz: игровой день начинается в 05:00 местного времени.
// «Сегодня», база дня, снимки и сессия раньше считались по UTC
// (toISOString().slice(0, 10)): с 00:00 до 05:00 «сегодня» уже
// переключалось, а бои до 05:00 попадали в «завтра». Единая функция
// gameDayStr() — везде вместо UTC-даты; gameDayShift() — сдвиг дня.
const GAME_DAY_HOUR = 5;
function gameDayStr(ms) {
  /* П26EH-UR06: только конечное число миллисекунд или отсутствие;
     булево/строка и год вне 0000–9999 — честная пустота. */
  if (ms != null && (typeof ms !== 'number' || !Number.isFinite(ms))) return '';
  const d = new Date(ms == null ? Date.now() : ms);
  if (!Number.isFinite(d.getTime())) return '';
  d.setHours(d.getHours() - GAME_DAY_HOUR);
  if (!Number.isFinite(d.getTime()) || d.getFullYear() < 0 || d.getFullYear() > 9999) return '';
  // ПЧАС2-230: год всегда 4 цифры — иначе лексикографические
  // сравнения дат ('999-06-15' > '2026-...') сыплются.
  return String(d.getFullYear()).padStart(4, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function gameDayShift(dateStr, days) {
  // ПЧАС2-230: валидация входа — '2026-02-31' не превращается молча
  // в март, год 0099 не становится 1999 (конструктор Date 0–99),
  // days=NaN не даёт 'NaN-NaN-NaN'.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return '';
  const d = new Date(0);
  d.setHours(12, 0, 0, 0);
  d.setFullYear(+m[1], +m[2] - 1, +m[3]);
  if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return '';
  // П28LY28-MB06: дробный/строковый/мусорный сдвиг — честная пустота,
  // как битая дата, а не trunc до +1 дня и не ноль молча.
  if (!Number.isSafeInteger(days)) return '';
  const shift = days;
  d.setDate(d.getDate() + shift);
  // П23CK-HK07: результат вне представимого диапазона дат — честная
  // пустота, не «0NaN-NaN-NaN» и не год из пяти цифр.
  if (!Number.isFinite(d.getTime()) || d.getFullYear() < 0 || d.getFullYear() > 9999) return '';
  return String(d.getFullYear()).padStart(4, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const { isStoreLike, assignStoreSafe, STORE_SCHEMA_VERSION, migrateStore, defaultWidgetRows } = require('./main-store230.js');
// Wargaming API error -> clear Russian explanation. d.error is
// {field, message, code, value}; known codes are mapped, unknown ones are
// shown verbatim so the user (or support) sees the real reason.
//
// CAREFUL (fixed in 2.1.7): Wargaming reuses code 407 for SEVERAL different
// errors — INVALID_APPLICATION_ID *and* REQUEST_LIMIT_EXCEEDED (and
// ACCOUNT_ID_LIST_LIMIT_EXCEEDED) all come back as code 407. The code
// alone NEVER proves a bad key; only the message (or field) does. The old
// code checked `code === '407'` first, so every rate-limit error was
// reported as "key invalid" — while the main stats (account/info,
// requested a moment earlier with the SAME key) loaded fine. The old
// limit branch below it was dead code: execution never reached it.
// Rule: message first (limit, then invalid key), code only as a fallback
// for messages we do not recognise — and those are shown verbatim,
// never relabelled as a key problem.
function wgApiErrorMessage(d, what) {
  // ПDX29-wgapi: error бывает строкой, message — в нижнем регистре.
  const rawErr = d && d.error;
  const e = rawErr && typeof rawErr === 'object' ? rawErr : {};
  const code = Number.isInteger(e.code) ? String(e.code) : typeof e.code === 'string' && /^\+?\d+$/.test(e.code.trim()) ? e.code.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') : ''; /* DH1519D16-ZEQ08 код только целый/цифровая строка, массив не коэрсится в 407 */
  const msgRaw = typeof rawErr === 'string' ? rawErr : typeof e.message === 'string' ? e.message : ''; /* DH1519D16-ZEQ08 message только строка */
  const msg = msgRaw.trim().toUpperCase(); // П25DG-RP02 пробелы вокруг кода — тот же код
  const field = typeof e.field === 'string' ? e.field.trim().toLowerCase() : ''; /* DH1519D16-ZEQ08 field только строка */
  if (/^REQUEST_LIMIT_EXCEEDED(_[A-Z0-9]+)*$/.test(msg)) return 'Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова.'; // П29RR29-RR02 + ПDH0306D16-UB05 комментарий вне пользовательской строки
  if (msg === 'APPLICATION_ID_NOT_SPECIFIED') return 'Ключ Wargaming API не задан — проверьте ключ — поле ключа на экране входа (в «Варианте 2») и в настройках; сам ключ — в кабинете разработчика Wargaming.';
  if (msg === 'INVALID_ACCESS_TOKEN' || /ACCESS_TOKEN/.test(msg)) return 'Токен входа Wargaming недействителен — проверьте ключ и войдите заново в настройках.';
  if (msg === 'ACCOUNT_ID_LIST_LIMIT_EXCEEDED') return 'Слишком длинный список аккаунтов в запросе — список нужно сократить.';
  if (msg === 'INVALID_APPLICATION_ID' || (code === '407' && field === 'application_id')) return 'Ключ Wargaming API неверный или отозван — проверьте ключ — поле ключа на экране входа (в «Варианте 2») и в настройках; сам ключ — в кабинете разработчика Wargaming.';
  if (msg === 'INVALID_SEARCH' || msg === 'SEARCH_NOT_SPECIFIED' || msg === 'INVALID_SEARCH_STRING') return 'Недопустимый запрос поиска: в нике и теге клана допустимы латиница, цифры и подчёркивание.'; // DH0804-BI12
  // П23BO-FX03: 402 трактуется по message/field — «аккаунт не найден»
  // только для account_id, не для клана/лимита.
  if (msg === 'INVALID_ACCOUNT_ID' || (code === '402' && field === 'account_id')) return 'Аккаунт не найден в Wargaming API — выберите аккаунт заново через поиск по нику.';
  if (msg === 'INVALID_CLAN_ID' || (code === '402' && field === 'clan_id')) return 'Клан не найден в Wargaming API — выберите клан заново через поиск по названию или тегу.';
  if (msg === 'INVALID_LIMIT' || (code === '402' && field === 'limit')) return 'Wargaming API отклонило запрос: недопустимый размер выдачи — попробуйте ещё раз.';
  if (msg === 'METHOD_NOT_FOUND' || code === '404') return 'API не поддержало запрос (' + (what || 'статистика') + ') — обновите приложение до последней версии.';
  if (msg === 'INVALID_FIELDS' || msg === 'INVALID_FIELD') return 'Wargaming API отклонило запрос: неверные поля (' + (/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(field) ? field : what || 'статистика') + ') — обновите приложение до последней версии.';
  // ПDX30-wgapi: 504 SOURCE_NOT_AVAILABLE — русское действие, не токен.
  if (msg === 'SOURCE_NOT_AVAILABLE' || code === '504') return 'Источник данных Wargaming временно недоступен — попробуйте ещё раз через несколько минут.';
  // ПDH0846-CN-Д1: сырой error.message/code в текст не подставляем.
  const safeMsg = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(msgRaw) ? msgRaw : '';
  const safeCode = /^\d{1,6}$/.test(code) ? code : '';
  if (safeMsg) return 'Ошибка Wargaming API: ' + safeMsg + (safeCode ? ' (код ' + safeCode + ')' : '');
  if (msgRaw) return 'Ошибка Wargaming API' + (safeCode ? ' (код ' + safeCode + ')' : '') + ' — попробуйте ещё раз.';
  return 'API не вернуло данные (' + (what || 'статистика') + ').';
}
// Last WG API failure, kept in state so the UI (and one user screenshot)
// shows the TRUE cause instead of a generic phrase. {at, method, code,
// message, retryable}. Set by recordApiError; cleared on the next success.
// 2.2.4: вид ошибки — «нет сети» / «API лежит» / «ключ неверный» /
// «лимит» — определяется по сути, а не одной фразой. kind попадает в
// store.lastApiError и показывается в UI вместе с баннером
// «Показаны данные от HH:MM».
function wgApiBodyError(d, what) { const rawErr = d && d.error; const e = rawErr && typeof rawErr === 'object' ? rawErr : {}; const err = new Error(wgApiErrorMessage(d, what)); const token = (typeof rawErr === 'string' ? rawErr : typeof e.message === 'string' ? e.message : '').trim().toUpperCase(); /* DH1519D16-ZEQ08 */ if (/^[A-Z][A-Z0-9_]{2,63}$/.test(token)) err.wgErrorMessage = token; const codeNum = Number.isInteger(e.code) ? e.code : typeof e.code === 'string' && /^\+?\d+$/.test(e.code.trim()) ? Number(e.code.trim()) : NaN; if (Number.isInteger(codeNum) && codeNum >= 100 && codeNum <= 599) err.wgErrorCode = codeNum; if (typeof e.field === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(e.field.trim())) err.wgErrorField = e.field.trim(); /* DH1334D16-ZDK02 код WG тела — не HTTP-статус */ const raSec = typeof e.retry_after === 'number' ? e.retry_after : typeof e.retry_after === 'string' && /^\d+(\.\d+)?$/.test(e.retry_after.trim()) ? Number(e.retry_after.trim()) : NaN; if (Number.isFinite(raSec) && raSec >= 0) err.retryAfterMs = Math.min(raSec * 1000, 300000); err.wgBodyError = true; return err; } // ПDH1149D16-ZCF01 типизированная ошибка телом: токен/код/retry_after доходят до классификатора и паузы
function classifyApiError(err, data) {
  const rawErr = data && data.error;
  const e = rawErr && typeof rawErr === 'object' ? rawErr : {};
  const errWgRaw = err && typeof err.wgErrorMessage === 'string' ? err.wgErrorMessage.trim().toUpperCase() : '';
  const errWg = /^[A-Z][A-Z0-9_]{2,63}$/.test(errWgRaw) ? errWgRaw : ''; // П25DG-RP02
  const msg = (typeof rawErr === 'string' ? rawErr : typeof e.message === 'string' && e.message ? e.message : errWg).trim().toUpperCase(); /* DH1519D16-ZEQ08 */
  if (String((err && err.code) || '') === 'ABORT_ERR' || ((err && err.name === 'AbortError') && !/timeout|timed out/i.test(String((err && err.message) || '')))) return 'aborted'; /* DH1519D16-ZEQ07 AbortError по имени — отмена независимо от текста браузера; внутренний таймаут назван timeout в сообщении */
  const code = Number.isInteger(e.code) ? String(e.code) : typeof e.code === 'string' && /^\+?\d+$/.test(e.code.trim()) ? e.code.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') : Number.isInteger(err && err.wgErrorCode) ? String(err.wgErrorCode) : typeof (err && err.wgErrorCode) === 'string' && /^\+?\d+$/.test(err.wgErrorCode.trim()) ? err.wgErrorCode.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') : ''; /* DH1519D16-ZEQ08 код тела только целый/цифровая строка */
  if (/^REQUEST_LIMIT_EXCEEDED(_[A-Z0-9]+)*$/.test(msg)) return 'rate-limit'; // П29RR29-RR02
  if (msg === 'INVALID_APPLICATION_ID' || msg === 'APPLICATION_ID_NOT_SPECIFIED' || msg === 'INVALID_ACCESS_TOKEN' || /ACCESS_TOKEN/.test(msg) || (code === '407' && (typeof e.field === 'string' ? e.field : typeof (err && err.wgErrorField) === 'string' ? err.wgErrorField : '').trim().toLowerCase() === 'application_id') /* DH1519D16-ZEQ08 */ /* DH1334D16-ZDK02 */ /* П28NM28-NM07 */) return 'bad-key'; // П28LP28-LP02 битый ключ раньше кода 504, как classifyError/wgApiErrorMessage
  const phraseZCF = String((err && err.message) || ''); // ПDH1149D16-ZCF01 русская фраза wgApiErrorMessage вид не теряет
  if (/^Wargaming API временно ограничило запросы/.test(phraseZCF)) return 'rate-limit'; // ПDH1149D16-ZCF01
  if (/^Ключ Wargaming API неверный или отозван/.test(phraseZCF)) return 'bad-key'; // ПDH1149D16-ZCF01
  if (msg === 'SOURCE_NOT_AVAILABLE' || code === '504') return 'api-down'; // П27HP-ZE03/ZE10 код тела раньше статуса
  // 2.2.6 (D-M1-fix, п.102): HTTP-статус — явно, а не catch-all.
  // fetchJson кладёт статус в err.statusCode и в текст 'HTTP NNN'.
  // Раньше 429 шёл в api-down, а 404/401 и любая неизвестная ошибка —
  // в no-network («Нет сети» при JSON-парсе или 404).
  const m = String((err && err.message) || '');
  // П25DG-RP02: статус — только целое 100–599 одинаково во всех классификаторах; дробный statusCode статусом не является.
  const httpStatus = (err && err.wgBodyError) ? 0 : (err && ((Number.isInteger(err.statusCode) /* DH1334D16-ZDK02 тело WG не HTTP */ && err.statusCode >= 100 && err.statusCode <= 599) || (typeof err.statusCode === 'string' && /^\d{3}$/.test(err.statusCode.trim()) && Number(err.statusCode.trim()) >= 100 && Number(err.statusCode.trim()) <= 599))) ? Number(String(err.statusCode).trim()) : (function () { const mm = /HTTP (\d{3})(?!\d|\.\d)/i.exec(m); const v = mm ? parseInt(mm[1], 10) : 0; return v >= 100 && v <= 599 ? v : 0; })(); // П28MD28-MG03 строковый/текстовый статус вне 100-599 и дробный — не HTTP
  if (err instanceof SyntaxError || /не JSON|непонятный ответ|Unexpected token|is not valid JSON/i.test(m)) return 'api-error'; // парс — не сеть
  if (httpStatus === 429) return 'rate-limit';
  if (httpStatus === 408) return 'timeout'; // П26EJ-UV05: 408 — таймаут в обоих классификаторах
  if (httpStatus === 401 || httpStatus === 403) return 'bad-key';
  if (httpStatus >= 500) return 'api-down';
  if (httpStatus >= 400) return 'api-error'; // 404 и прочие 4xx — ошибка API, не «нет сети»
  // DH1449-IT03: Chromium-коды системного стека и err.code — та же сеть,
  // что ENOTFOUND primary; битое gzip-тело — не «Ошибка Wargaming API».
  const errCode = String((err && err.code) || '');
  if (/bad compressed body/i.test(m)) return 'api-error';
  if (String((err && err.code) || '') === 'ABORT_ERR' || ((err && err.name === 'AbortError') && !/timeout|timed out/i.test(m))) return 'aborted'; /* DH1519D16-ZEQ07 */
  if ((err && err.name === 'TimeoutError') || /ETIMEDOUT|ERR_TIMED_OUT|timeout|timed out/i.test(m) || /^(ETIMEDOUT|ERR_TIMED_OUT)$/.test(String((err && err.code) || ''))) return 'timeout'; // П27HP-ZE03 + П28MD28-MG02 AbortError/код — таймаут, паритет classifyError/web
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|ERR_NETWORK|ENETUNREACH|EHOSTUNREACH/i.test(m)) return 'no-network';
  if (/^(ERR_CERT|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_PROXY|ERR_TUNNEL|ERR_SSL|ERR_BAD_SSL|ERR_CONNECTION|ERR_ADDRESS|ERR_TIMED_OUT|ERR_ABORTED)/.test(errCode)) return 'no-network';
  if (/^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|ENETUNREACH|EHOSTUNREACH)$/.test(errCode)) return 'no-network'; // П26EJ-UV04: код Node только в err.code
  if (/net::ERR_(CERT|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|PROXY|TUNNEL|SSL|BAD_SSL|CONNECTION|ADDRESS|TIMED_OUT|ABORTED)/i.test(m)) return 'no-network';
  if (data && data.status && data.status !== 'ok') return 'api-error';
  if (err) return 'api-error'; // неизвестная ошибка — НЕ «нет сети», а ошибка API
  return 'api-error';
}
const API_ERROR_KIND_TEXT = { 'no-network': 'Нет сети — проверьте интернет', 'api-down': 'Сервер Wargaming временно недоступен — попробуйте позже', 'bad-key': 'Ключ Wargaming API неверный или отозван — проверьте ключ — поле ключа на экране входа (в «Варианте 2») и в настройках; сам ключ — в кабинете разработчика Wargaming', 'rate-limit': 'Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова' /* П28NM28-NM09 поиск сам не повторяется */, timeout: 'Wargaming API не ответил вовремя — проверьте интернет и попробуйте ещё раз', 'api-error': 'Ошибка Wargaming API', aborted: 'Запрос отменён' }; // ПDH0126D16-TC01
// Перевод старого kind из store.lastApiError в новый словарь
// classifyError (для S.lastError в getState).
function mapApiErrorKindToNew(kind) {
  if (kind === 'no-network') return 'network';
  if (kind === 'bad-key') return 'auth';
  if (kind === 'rate-limit') return 'rate-limit';
  if (kind === 'timeout') return 'timeout'; // П26EJ-UV05
  if (kind === 'api-down') return 'server'; // П28MD28-MG01 словарь видов один
  if (kind === 'api-error') return 'api-error'; // П28MD28-MG01 детерминированная ошибка не повторяемый server
  return 'api-error'; // DH0109D17-ZLO08 мусорный вид — не выдуманный повторяемый server
}
// Новый kind из записи store.lastApiError: свежие записи несут
// newKind/messageRu из recordApiError; старые (с прошлых версий,
// без newKind) — через mapApiErrorKindToNew.
function apiErrorNewKind(rec) {
  if (!rec) return null;
  if (rec.newKind) {
    // DH0109D17-ZLO08: известный словарь видов; мусор/старая форма — честно.
    const known = ['network', 'timeout', 'auth', 'rate-limit', 'server', 'maintenance', 'parse', 'not-found', 'api-error', 'aborted'];
    if (known.includes(rec.newKind)) return rec.newKind;
    return mapApiErrorKindToNew(rec.newKind);
  }
  return mapApiErrorKindToNew(rec.kind);
}
// 2.2.4: повторы с экспоненциальной задержкой — 1 с, 4 с, 16 с
// (попытки 1/2/3). После третьей неудачи повторы останавливаются до
// следующего ручного/автообновления: бесконечный цикл повторов при
// мёртвой сети только долбит API. Счётчик — в store.refreshRetryAttempt,
// время следующей попытки — в store.refreshRetryAt (UI показывает
// «Повторная попытка в HH:MM:SS · попытка N/3»). Повтор идёт с
// force=true, иначе троттлинг refreshStats (по умолчанию 60 с)
// душил бы retry через 1 с — так было и со старым retry через 15 с.
const STATS_RETRY_DELAYS_MS = [1000, 4000, 16000];
const WG_RATE_LIMIT_DELAYS_MS = [2000, 8000, 30000]; // п.281: только для лимита WG
// 2.2.6 (D-M1, R-WG-02): джиттер ±30% — повторы не бьют в WG синхронно
// (толпа клиентов после сбоя иначе ложится на API одной волной).
function jitteredDelay(ms) { const baseZJI = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.min(ms, 300000) : 1000; return Math.max(100, Math.round(baseZJI * (0.7 + Math.random() * 0.6))); } /* DH2159D16-ZJI01 NaN/Infinity/мусор — конечный бэкофф, не переполнение setTimeout в 1 мс */
// П23U-BG03: replaySeenSig защищён — прунится по папкам LRU в a12-main, не целиком.
// DH0514-AV3: неизвестное огромное поле верхнего уровня — в карантин
// по имени; защищённые/известные секции не трогаем никогда.
const STORE_PROTECTED_KEYS = new Set(['settings', 'license', 'wgAuth', 'snapshots', 'tankSnapshots', 'masterySnapshots', 'snapshotsByAccount', 'battleHistory', 'replayArchive', 'replayFeed', 'replayQuarantine', 'topTanks', 'session', 'sessionBattles', 'sessionArchive', 'seasonArchive', 'account', 'career', 'achievements', 'achMeta', 'achSections', 'goals', 'watchlist', 'celebrated', 'masteryByTank', 'dailyGoals', 'dailyBase', 'tracking', 'recentNicks', 'preliminaryBattles', 'expectedSamples', 'encycloInfo', 'averagesCache', 'averagesMeta', 'clanStats', 'medalsFull', 'aiCoach', 'wgFieldWatch', 'replayStreamSources', 'replaySeenSig', 'crashDumpsSentAt', 'careerFloorByAccount', 'unknownFieldsQuarantined', 'storeLoadWarnings']); /* DH0026D17-ZLA01 */
function pruneUnknownStoreFields(store) {
  if (!store || typeof store !== 'object') return [];
  const dropped = [];
  const CAPS = { settings: 524288, session: 524288, account: 262144, career: 1048576, dailyBase: 65536, dailyGoals: 16384, wgAuth: 131072, license: 131072, tracking: 2097152, goals: 262144, celebrated: 131072, masteryByTank: 524288, achMeta: 2097152, achievements: 1048576, achSections: 131072, encycloInfo: 65536, clanStats: 524288, medalsFull: 1048576, aiCoach: 262144, averagesMeta: 65536, averagesCache: 2097152, watchlist: 65536, recentNicks: 65536, sessionBattles: 524288, topTanks: 1048576, wgFieldWatch: 524288, replayStreamSources: 524288, crashDumpsSentAt: 65536, snapshots: 1048576, battleHistory: 2097152, replayFeed: 1048576, sessionArchive: 1048576, seasonArchive: 1048576, replayArchive: 1048576, replayQuarantine: 524288, tankSnapshots: 2097152, masterySnapshots: 1048576, snapshotsByAccount: 2097152, serverSnapshots: 2097152, preliminaryBattles: 524288, expectedSamples: 524288, careerFloorByAccount: 524288 }; /* DH0026D17-ZLA01 */ // П23BU-GL06 + П28MN28-MN04
  for (const k of Object.keys(store)) {
    const cap = CAPS[k] || (STORE_PROTECTED_KEYS.has(k) ? Infinity : 1024 * 1024); if (cap === Infinity) continue;
    let size = 0;
    try { size = Buffer.byteLength(JSON.stringify(store[k]) || ''); } catch (e) { noteSwallowedError(e); continue; }
    if (size > cap && Array.isArray(store[k])) {
      // П28MN28-MN04: массивная секция урезается до капа (хронология — новейший хвост, рейтинг — голова), а не удаляется целиком при сохранении.
      const headFirst = ['topTanks', 'goals', 'watchlist'].includes(k); const kept = []; let keptSize = 2;
      for (let j = 0; j < store[k].length; j++) { const i = headFirst ? j : store[k].length - 1 - j; let es = 0; try { es = Buffer.byteLength(JSON.stringify(store[k][i]) || 'null') + 1; } catch (e) { noteSwallowedError(e); es = Infinity; } if (keptSize + es > cap) continue; keptSize += es; kept.push(store[k][i]); } // гигантская запись пропускается, мелкие за ней целы
      if (!headFirst) kept.reverse(); store[k] = kept; continue;
    }
    if (size > cap && store[k] && typeof store[k] === 'object' && !Array.isArray(store[k])) {
      // Секция-объект сверх капа урезается по тяжёлым полям, как при
      // загрузке: идентичность (ник/ключ) не карантинится с соседями,
      // карта мелких записей урезается по записям, текущий аккаунт первым.
      const val = store[k];
      const fieldSize = (f) => { try { return Buffer.byteLength(JSON.stringify(f)) + 1 + Buffer.byteLength(JSON.stringify(val[f]) || ''); } catch (e) { noteSwallowedError(e); return Infinity; } };
      const sectionSize = () => { let total = 2; const fs2 = Object.keys(val); for (const f of fs2) { const b = fieldSize(f); if (b === Infinity) return Infinity; total += b; } return fs2.length > 1 ? total + fs2.length - 1 : total; };
      for (const f of Object.keys(val)) {
        const fb = fieldSize(f);
        if (fb <= 65536) continue;
        const fv = val[f];
        const entries = fv && typeof fv === 'object' && !Array.isArray(fv) ? Object.entries(fv) : null;
        const smallEntries = entries && entries.length > 1 && entries.every(([ek, ev]) => { try { return Buffer.byteLength(JSON.stringify(ev) || '') <= 16384; } catch (e) { noteSwallowedError(e); return false; } });
        if (!smallEntries) continue;
        const budget = Math.max(0, cap - (sectionSize() - fb));
        const curAcc = store.account && typeof store.account === 'object' ? store.account : null;
        const curKey = curAcc && curAcc.account_id != null ? String(curAcc.account_id).trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') + ':' + String(curAcc.region || 'eu').trim().toLowerCase().replace(/^com$/, 'na') : null;
        const ordered = entries.slice().reverse();
        if (curKey) { const ci = ordered.findIndex(([ek]) => ek.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '').replace(/:com$/i, ':na') === curKey); if (ci > 0) ordered.unshift(ordered.splice(ci, 1)[0]); } /* DH1354D16-ZDQ06 */
        const kept = {}; let keptBytes = Buffer.byteLength(JSON.stringify(f)) + 1 + 2; let keptCount = 0;
        for (const [ek, ev] of ordered) {
          if (ek === '__proto__' || ek === 'constructor' || ek === 'prototype') continue;
          let eb; try { eb = Buffer.byteLength(JSON.stringify(ek)) + 1 + Buffer.byteLength(JSON.stringify(ev) || 'null') + 1; } catch (e) { noteSwallowedError(e); continue; }
          if (keptBytes + eb > budget) continue;
          kept[ek] = ev; keptBytes += eb; keptCount += 1;
        }
        if (keptCount) val[f] = kept;
      }
      size = sectionSize();
      if (size > cap) {
        const keep = new Set(['nickname', 'apiKey', 'region', 'language', 'account_id', 'accountId', 'key', 'keyEnc', 'keyId', 'theme']);
        const heavy = Object.keys(val).filter((f) => !keep.has(f)).map((f) => [f, fieldSize(f)]).sort((a, b) => b[1] - a[1]);
        for (const [f] of heavy) {
          if (size <= cap) break;
          delete val[f];
          if (!dropped.includes(k + '.' + f)) dropped.push(k + '.' + f);
          size = sectionSize();
        }
      }
      if (size <= cap) continue;
    }
    if (size > cap) {
      if (!Array.isArray(store.unknownFieldsQuarantined)) store.unknownFieldsQuarantined = [];
      const qk = String(k).length > 128 ? String(k).slice(0, 125) + '...' : String(k);
      if (!store.unknownFieldsQuarantined.includes(qk)) store.unknownFieldsQuarantined.push(qk);
      delete store[k];
      dropped.push(qk);
    }
  }
  // Позиции виджета по мониторам — кап 16 новейших, как при загрузке и
  // в рантайме: синк/RDP-история не растёт без границы.
  if (store.widgetPosByDisplay && typeof store.widgetPosByDisplay === 'object' && !Array.isArray(store.widgetPosByDisplay)) {
    const posEntries = Object.entries(store.widgetPosByDisplay);
    if (posEntries.length > 16) {
      const atOf = (e) => (e[1] && typeof e[1] === 'object' && Number.isFinite(e[1].at) ? e[1].at : 0);
      posEntries.sort((a, b) => atOf(b) - atOf(a));
      store.widgetPosByDisplay = Object.fromEntries(posEntries.slice(0, 16));
      dropped.push('widgetPosByDisplay-trimmed');
    }
  }
  // Суммарный бюджет store 8 МБ принуждается и при записи: сначала
  // самые тяжёлые неизвестные поля, затем тяжёлые подполя известных
  // секций; идентичность и настройки не трогаются.
  const TOTAL_BUDGET = 8 * 1024 * 1024;
  const protectedKeys = new Set(['settings', 'account', 'wgAuth', 'license', 'schemaVersion', 'storeRev', 'unknownFieldsQuarantined', 'storeLoadWarnings']);
  const shortKey = (k) => (String(k).length > 128 ? String(k).slice(0, 125) + '...' : String(k));
  const fieldBytesOf = (k) => { try { return Buffer.byteLength(JSON.stringify(k)) + 1 + Buffer.byteLength(JSON.stringify(store[k]) || 'null'); } catch (e) { noteSwallowedError(e); return Infinity; } };
  let totalBytes = 2;
  const sizes = new Map();
  for (const k of Object.keys(store)) { const b = fieldBytesOf(k); sizes.set(k, b); totalBytes += b + 1; }
  if (totalBytes > TOTAL_BUDGET) {
    const unknownHeavy = Object.keys(store).filter((k) => !protectedKeys.has(k) && !CAPS[k] && !STORE_PROTECTED_KEYS.has(k)).sort((a, b) => sizes.get(b) - sizes.get(a));
    for (const k of unknownHeavy) {
      if (totalBytes <= TOTAL_BUDGET) break;
      totalBytes -= sizes.get(k) + 1;
      if (!Array.isArray(store.unknownFieldsQuarantined)) store.unknownFieldsQuarantined = [];
      const qk = shortKey(k);
      if (!store.unknownFieldsQuarantined.includes(qk)) store.unknownFieldsQuarantined.push(qk);
      delete store[k];
      dropped.push(qk);
    }
  }
  // DH0054D17-ZLL06 sweep: тот же бюджет при записи без квадратичной
  // сериализации — размеры подполей один раз, сортировка по числам.
  const subBytesZLL = new Map();
  const subSizeZLL = (k, f) => {
    let m = subBytesZLL.get(k);
    if (!m) { m = new Map(); subBytesZLL.set(k, m); }
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы проверяются намеренно
    if (!m.has(f)) { const fv = store[k][f]; try { m.set(f, Buffer.byteLength(f) + 3 + (typeof fv === 'string' && !/["\\\u0000-\u001f]/.test(fv) ? Buffer.byteLength(fv) + 2 : fv == null || typeof fv === 'number' || typeof fv === 'boolean' ? String(fv).length : Buffer.byteLength(JSON.stringify(fv) || 'null'))); } catch (e) { noteSwallowedError(e); m.set(f, Infinity); } }
    return m.get(f);
  };
  let guard = 0;
  while (totalBytes > TOTAL_BUDGET && guard++ < 10000) {
    const candidates = Object.keys(store).filter((k) => !protectedKeys.has(k)).sort((a, b) => sizes.get(b) - sizes.get(a));
    if (!candidates.length) break;
    const k = candidates[0];
    const val = store[k];
    if (Array.isArray(val) && val.length) {
      const removed = val.splice(0, Math.max(1, Math.ceil(val.length / 2)));
      let removedBytes = 0;
      for (const el of removed) { try { removedBytes += Buffer.byteLength(JSON.stringify(el) || 'null') + 1; } catch (e) { noteSwallowedError(e); removedBytes = Infinity; break; } }
      if (removedBytes === Infinity) { const before = sizes.get(k); sizes.set(k, fieldBytesOf(k)); totalBytes -= before - sizes.get(k); }
      else { sizes.set(k, Math.max(0, sizes.get(k) - removedBytes)); totalBytes -= removedBytes; }
      dropped.push(shortKey(k) + '-trimmed');
    } else if (val && typeof val === 'object' && Object.keys(val).length) {
      const sub = Object.keys(val).sort((a, b) => subSizeZLL(k, b) - subSizeZLL(k, a))[0];
      const b = subSizeZLL(k, sub);
      delete val[sub];
      subBytesZLL.get(k).delete(sub);
      if (b === Infinity) { const before = sizes.get(k); sizes.set(k, fieldBytesOf(k)); totalBytes -= before - sizes.get(k); }
      else { sizes.set(k, sizes.get(k) - b - (Object.keys(val).length ? 1 : 0)); totalBytes -= b + 1; }
      dropped.push(shortKey(k) + '-trimmed');
    } else {
      totalBytes -= sizes.get(k) + 1;
      delete store[k];
      sizes.delete(k);
      dropped.push(shortKey(k));
    }
  }
  return dropped;
}
// biome-ignore format: экспорт уплотнён (лимит ≤600).
module.exports = { safeFilePart, escapeHtmlText, plural, localeForLang, fmtIntLang, fmtPctLang, battlesWordLang, winsWordLang, localAchPath, ACH_IMG_FALLBACK, ACH_NAME_RU, ACH_DESC_RU, achNameRu, achDescRu, FULL_W, FULL_H, WIDGET_H, WIDGET_SIZES, WIDGET_SCALE_MIN, WIDGET_SCALE_MAX, clampWidgetScale, scaledWidgetSize, WIDGET_ROW_DEFS, WIDGET_ROW_IDS, defaultWidgetRows, normalizeWidgetRows, visibleWidgetRows, widgetGridPos, nearestGridCell, clampWidgetPos, clampWidgetPosNearest, clampWidgetPosForDisplay, SYSTEM32_DIR, POWERSHELL_EXE, DAY_MS, WIDGET_RESTART_LIMIT, WIDGET_RESTART_WINDOW_MS, WIDGET_RESTART_DELAYS_MS, widgetRestartDecision, sessionStreak, GAME_DAY_HOUR, gameDayStr, gameDayShift, isStoreLike, assignStoreSafe, pruneUnknownStoreFields, STORE_SCHEMA_VERSION, migrateStore, wgApiErrorMessage, wgApiBodyError, classifyApiError, API_ERROR_KIND_TEXT, mapApiErrorKindToNew, apiErrorNewKind, STATS_RETRY_DELAYS_MS, WG_RATE_LIMIT_DELAYS_MS, jitteredDelay };
