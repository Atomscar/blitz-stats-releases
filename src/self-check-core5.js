// self-check-core5.js — DOM-пробник раскладки самопроверки
// (распил порция 3 self-check.js 1517 строк ради ratchet ≤600,
// 13 Dec 2026): NAMED_COLORS/parseRgb/luminance/contrastRatio/
// analyzeLayout вынесены дословно из self-check.js, без изменения
// поведения. self-check.js реэкспортирует analyzeLayout/
// contrastRatio прежним API (===).
const { isNum, safeGetSC, scrubTrendMessage } = require('./self-check-core2.js');
const { roundTo } = require('./self-check-core3.js');
// ---------- 4. DOM-пробник раскладки ----------
// KE14-230: все 148 именованных цветов CSS, а не подмножество:
// crimson-on-crimson раньше давал ratio=null и ложный status=ok.
const NAMED_COLORS = { transparent: [0, 0, 0, 0] };
const NAMED_PACKED =
  'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,' +
  'bisque:ffe4c4,black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,' +
  'burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,' +
  'cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,' +
  'darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,' +
  'darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,' +
  'darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,' +
  'darkslategray:2f4f4f,darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,' +
  'deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,' +
  'firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,' +
  'ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,' +
  'grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,' +
  'khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,' +
  'lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,lightgoldenrodyellow:fafad2,' +
  'lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a,' +
  'lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,' +
  'lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,' +
  'magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,' +
  'mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,mediumspringgreen:00fa9a,' +
  'mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,' +
  'mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,' +
  'olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,' +
  'palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,' +
  'peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,' +
  'rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,' +
  'salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,' +
  'skyblue:87ceeb,slateblue:6a5acd,slategray:708090,slategrey:708090,snow:fffafa,' +
  'springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,' +
  'turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,' +
  'yellowgreen:9acd32';
for (const pair of NAMED_PACKED.split(',')) {
  const [name, hex] = pair.split(':');
  NAMED_COLORS[name] = [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}
function parseRgb(text) {
  // ПBM32: hex/hsl/именованные цвета — тоже цвета, контраст по ним
  // считается, а не даёт ложный ok.
  const raw = String(text || '')
    .trim()
    .toLowerCase();
  const hex = raw.match(/^#([0-9a-f]{3,8})$/);
  if (hex && [3, 4, 6, 8].includes(hex[1].length)) {
    const h =
      hex[1].length <= 4
        ? hex[1]
            .split('')
            .map((c) => c + c)
            .join('')
        : hex[1];
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }
  if (Object.hasOwn(NAMED_COLORS, raw)) {
    // FD14: 'constructor'/'__proto__' — не цвет
    const c = NAMED_COLORS[raw];
    return { r: c[0], g: c[1], b: c[2], a: c.length > 3 ? c[3] : 1 };
  }
  const hsl = raw.match(/^hsla?\(([^)]+)\)$/);
  if (hsl) {
    const t = hsl[1]
      .replace('/', ' ')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (t.length >= 3 && t.length <= 4) {
      // KV08-230: лишний токен hsl — не цвет
      // ПDK6-230 (DK25): единицы угла CSS — deg/grad/rad/turn;
      // hsl(0.5turn …) — это 180°, а не 0.5°. Чужая единица — не цвет.
      const hue = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|grad|rad|turn)?$/.exec(t[0]);
      const hueDeg = !hue
        ? NaN
        : Number(hue[1]) *
          (hue[2] === 'turn'
            ? 360
            : hue[2] === 'grad'
              ? 0.9
              : hue[2] === 'rad'
                ? 180 / Math.PI
                : 1);
      const hDeg = ((hueDeg % 360) + 360) % 360;
      // FD15: проценты строгие — '100abc%' не цвет (parseFloat молчал).
      const pctTok = (tok) => {
        const mm = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)%$/.exec(tok || '');
        return mm ? Number(mm[1]) / 100 : NaN;
      };
      const sat = pctTok(t[1]);
      const lig = pctTok(t[2]);
      const alpha =
        t.length > 3
          ? t[3].endsWith('%')
            ? pctTok(t[3])
            : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(t[3])
              ? Number(t[3])
              : NaN
          : 1; // EQ25: alpha в %
      if (
        [hDeg, sat, lig, alpha].every(Number.isFinite) &&
        sat >= 0 &&
        sat <= 1 &&
        lig >= 0 &&
        lig <= 1 &&
        alpha >= 0 &&
        alpha <= 1
      ) {
        const c = (1 - Math.abs(2 * lig - 1)) * sat;
        const x = c * (1 - Math.abs(((hDeg / 60) % 2) - 1));
        const m = lig - c / 2;
        const seg = Math.floor(hDeg / 60) % 6;
        const rgb = [
          [c, x, 0],
          [x, c, 0],
          [0, c, x],
          [0, x, c],
          [x, 0, c],
          [c, 0, x],
        ][seg];
        return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255, a: alpha };
      }
    }
    return null;
  }
  // 2.2.9 (ПСЕЛФ): процентные каналы rgb(100%,0%,0%) = rgb(255,0,0), а
  // значения вне диапазона (999, -5) — не цвет, а мусор: null, не кламп
  // в выдуманный контраст. Поддерживается и синтаксис через пробелы.
  const m = raw.match(/^rgba?\(([^)]+)\)$/); // FD15: якоря — 'xx rgb() yy' не цвет
  if (!m) return null;
  const tokens = m[1]
    .replace('/', ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (tokens.length < 3 || tokens.length > 4) return null;
  const channel = (tok) => {
    if (tok.endsWith('%')) {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%$/.test(tok)) return null;
      const v = Number.parseFloat(tok);
      return Number.isFinite(v) && v >= 0 && v <= 100 ? (v * 255) / 100 : null;
    }
    // KV08-230: канал — только десятичная запись (0x10 не цвет CSS).
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(tok)) return null;
    const v = Number(tok);
    return Number.isFinite(v) && v >= 0 && v <= 255 ? v : null;
  };
  const rgb = tokens.slice(0, 3).map(channel);
  if (rgb.some((v) => v == null)) return null;
  let a = 1;
  if (tokens.length > 3) {
    const tok = tokens[3];
    a = tok.endsWith('%')
      ? /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%$/.test(tok)
        ? Number.parseFloat(tok) / 100
        : NaN
      : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(tok)
        ? Number(tok)
        : NaN;
    if (!Number.isFinite(a) || a < 0 || a > 1) return null;
  }
  return { r: rgb[0], g: rgb[1], b: rgb[2], a };
}
function luminance(rgb) {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}
function contrastRatio(fgText, bgText) {
  const fg = parseRgb(fgText);
  const bg = parseRgb(bgText);
  if (!fg || !bg) return null;
  // ПСЕЛФ2-230: alpha учитывается композитингом: rgba(0,0,0,0.1) на
  // белом — светло-серый, а не чёрный 21:1. Фон с alpha — поверх белого.
  const bgEff = {
    r: bg.r * bg.a + 255 * (1 - bg.a),
    g: bg.g * bg.a + 255 * (1 - bg.a),
    b: bg.b * bg.a + 255 * (1 - bg.a),
  };
  const fgEff = {
    r: fg.r * fg.a + bgEff.r * (1 - fg.a),
    g: fg.g * fg.a + bgEff.g * (1 - fg.a),
    b: fg.b * fg.a + bgEff.b * (1 - fg.a),
  };
  const l1 = luminance(fgEff);
  const l2 = luminance(bgEff);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
// KE16-230: Symbol/объект с бросающим toString в label — не throw.
function safeLabel(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  try {
    return String(v);
  } catch {
    return '';
  }
}
// KV07-230: CSS-enum нормализуется регистром/пробелами, а не
// отключает проверку ('STATIC'/'HIDDEN' — те же значения).
function cssEnum(v) {
  return safeLabel(v).trim().toLowerCase();
}
// KV06-230: scope/label/detail в issues — scrub + кап, секрет и
// 100k-строка в отчёт не едут.
function cleanIssueText(v) {
  return scrubTrendMessage(safeLabel(v).slice(0, 512)).slice(0, 256);
}
function analyzeLayout(probes) {
  const issues = [];
  const counts = { overlaps: 0, clipped: 0, clippedSevere: 0, smallTargets: 0, lowContrast: 0 };
  // KE15-230: капы не молчат и не стоят до фильтра: пустые пробы и
  // битые элементы кап не съедают, валидное за капом — truncated+warn,
  // а не ложный ok.
  let truncated = false;
  let pairBudget = 2000000; // KV05-230: бюджет пар на весь пробник
  let probesDone = 0;
  const EL_FIELDS = (
    'x y width height position parentKey label tag scrollWidth clientWidth hasText ' +
    'overflowX whiteSpace textOverflow scrollHeight clientHeight overflowY ' +
    'interactive disabled color background fontSize fontWeight'
  ).split(' ');
  // ПLN8-230: индексный скан вместо for-of — бросающий
  // Symbol.iterator/length Proxy не вылетает из analyzeLayout.
  const probeList = Array.isArray(probes) ? probes : [];
  let probeLen = 0;
  try {
    probeLen = probeList.length;
  } catch {
    probeLen = 0;
    truncated = true;
  }
  if (!Number.isSafeInteger(probeLen) || probeLen < 0) probeLen = 0;
  for (let probeIdx = 0; probeIdx < probeLen; probeIdx += 1) {
    let probe;
    try {
      probe = probeList[probeIdx];
    } catch {
      truncated = true;
      continue;
    }
    // GV18: бросающие getter'ы probe/element — поле отсутствует.
    const rawElements = safeGetSC(probe, 'elements');
    let rawElLen = 0;
    if (Array.isArray(rawElements)) {
      try {
        rawElLen = rawElements.length;
      } catch {
        rawElLen = 0;
        truncated = true;
      }
      if (!Number.isSafeInteger(rawElLen) || rawElLen < 0) rawElLen = 0;
    }
    if (!probe || !Array.isArray(rawElements) || !rawElLen) continue;
    if (probesDone >= 100) {
      truncated = true;
      continue;
    }
    probesDone += 1;
    const scope = cleanIssueText(safeGetSC(probe, 'scope')) || 'main';
    const elements = [];
    for (let elIdx = 0; elIdx < rawElLen; elIdx += 1) {
      let e;
      try {
        e = rawElements[elIdx];
      } catch {
        truncated = true;
        continue;
      }
      if (!e || typeof e !== 'object') continue;
      // Геометрия — до полного снимка полей: мусор не стоит 25 getter'ов.
      const gx = safeGetSC(e, 'x');
      const gy = safeGetSC(e, 'y');
      const gw = safeGetSC(e, 'width');
      const gh = safeGetSC(e, 'height');
      if (!isNum(gx) || !isNum(gy) || !isNum(gw) || !isNum(gh) || gw <= 0 || gh <= 0) continue;
      if (elements.length >= 5000) {
        truncated = true;
        continue;
      }
      const out = { x: gx, y: gy, width: gw, height: gh };
      for (const k of EL_FIELDS) {
        if (!(k in out)) out[k] = safeGetSC(e, k);
        // KV06-230: длинные строки полей режутся при приёме, а не
        // таскаются по всем парам overlap.
        if (typeof out[k] === 'string' && out[k].length > 512) out[k] = out[k].slice(0, 512);
      }
      elements.push(out);
    }
    const pushIssue = (kind, label, detail) => {
      if (issues.length < 40)
        issues.push({ scope, kind, label: cleanIssueText(label), detail: cleanIssueText(detail) });
    };
    // Наложения: только соседи одного родителя в обычном потоке.
    // Абсолютные плашки/бейджи поверх карточек — дизайн, не баг.
    const byParent = new Map();
    for (const el of elements) {
      if (!['static', 'relative', 'sticky', ''].includes(cssEnum(el.position))) continue;
      // KE18-230: parentKey-объекты различаются по идентичности, а не
      // по '[object Object]' — чужие родители не дают ложный overlap.
      // ПLN7-230: ключ Map — само значение: 1≠'1', true≠'true',
      // undefined≠'', объекты — по идентичности (KE18).
      const key = el.parentKey;
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(el);
    }
    // KV05-230: идентичные прямоугольники группируются (комбинаторика
    // вместо квадрата пар: 3000 одинаковых sibling'ов — одна группа),
    // а бюджет пар различных rect честно ставит truncated вместо
    // квадратичного зависания.
    for (const siblings of byParent.values()) {
      const groups = new Map();
      for (const el of siblings) {
        const gk = el.x + '|' + el.y + '|' + el.width + '|' + el.height;
        const g = groups.get(gk);
        if (g) g.count += 1;
        else groups.set(gk, { el, count: 1 });
      }
      const reps = [...groups.values()];
      for (const g of reps) {
        if (g.count < 2) continue;
        const a = g.el;
        if (a.width <= 2 || a.height <= 2) continue;
        if (a.width * a.height < Math.max(16, a.width * a.height * 0.1)) continue;
        counts.overlaps += (g.count * (g.count - 1)) / 2;
        pushIssue(
          'overlap',
          safeLabel(a.label) + ' × ' + safeLabel(a.label),
          'наложение ' + Math.round(a.width) + '×' + Math.round(a.height) + ' px',
        );
      }
      reps.sort((p, q) => p.el.x - q.el.x || p.el.y - q.el.y);
      let budgetHit = false;
      for (let i = 0; i < reps.length && !budgetHit; i += 1) {
        for (let j = i + 1; j < reps.length; j += 1) {
          const a = reps[i].el;
          const b = reps[j].el;
          if (b.x >= a.x + a.width - 2) break;
          if (pairBudget-- <= 0) {
            truncated = true;
            budgetHit = true;
            break;
          }
          const overlapW = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const overlapH = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          if (overlapW <= 2 || overlapH <= 2) continue;
          const area = overlapW * overlapH;
          const smaller = Math.min(a.width * a.height, b.width * b.height);
          if (area < Math.max(16, smaller * 0.1)) continue;
          counts.overlaps += reps[i].count * reps[j].count;
          pushIssue(
            'overlap',
            safeLabel(a.label) + ' × ' + safeLabel(b.label),
            'наложение ' + Math.round(overlapW) + '×' + Math.round(overlapH) + ' px',
          );
        }
      }
    }
    for (const el of elements) {
      const label = safeLabel(el.label) || safeLabel(el.tag) || 'element';
      if (
        isNum(el.scrollWidth) &&
        isNum(el.clientWidth) &&
        el.clientWidth > 0 &&
        el.scrollWidth > el.clientWidth + 2 &&
        el.hasText === true &&
        !['input', 'textarea', 'select'].includes(cssEnum(el.tag))
      ) {
        // KE17-230: overflowX auto/scroll — прокрутка, не обрезка,
        // даже при nowrap: текст достижим, а не спрятан.
        const overflowX = cssEnum(el.overflowX);
        const clippedByCss =
          !['auto', 'scroll'].includes(overflowX) &&
          (['hidden', 'clip'].includes(overflowX) || cssEnum(el.whiteSpace) === 'nowrap');
        if (clippedByCss) {
          counts.clipped += 1;
          const severe =
            cssEnum(el.textOverflow) !== 'ellipsis' ||
            /(^|[.#\s])(val|w-val|btn|button|lab|w-item)/i.test(label);
          if (severe) counts.clippedSevere += 1;
          pushIssue(
            'clipped',
            label,
            'текст обрезан: ' +
              Math.round(el.scrollWidth) +
              ' > ' +
              Math.round(el.clientWidth) +
              ' px',
          );
        }
      }
      // 2.2.9 (ПСЕЛФ): вертикальная обрезка — тот же дефект, что
      // горизонтальная. Скроллящийся контейнер (overflowY auto/scroll)
      // не обрезка, а дизайн; hidden/clip при scrollHeight>clientHeight
      // прячет текст молча.
      if (
        isNum(el.scrollHeight) &&
        isNum(el.clientHeight) &&
        el.clientHeight > 0 &&
        el.scrollHeight > el.clientHeight + 2 &&
        el.hasText === true &&
        !['input', 'textarea', 'select'].includes(cssEnum(el.tag)) &&
        ['hidden', 'clip'].includes(cssEnum(el.overflowY))
      ) {
        counts.clipped += 1;
        if (/(^|[.#\s])(val|w-val|btn|button|lab|w-item)/i.test(label)) {
          counts.clippedSevere += 1;
        }
        pushIssue(
          'clipped',
          label,
          'текст обрезан по вертикали: ' +
            Math.round(el.scrollHeight) +
            ' > ' +
            Math.round(el.clientHeight) +
            ' px',
        );
      }
      if (el.interactive === true && el.disabled !== true && (el.width < 24 || el.height < 24)) {
        counts.smallTargets += 1;
        pushIssue(
          'small-target',
          label,
          'цель клика ' + Math.round(el.width) + '×' + Math.round(el.height) + ' px (<24×24)',
        );
      }
      if (el.hasText === true && el.color && el.background) {
        // EQ26: прозрачный/полупрозрачный фон — контраст зависит от
        // родителя; композитинг на белый врёт «ok» на тёмной карточке.
        const bgParsed = parseRgb(el.background);
        if (bgParsed && bgParsed.a < 0.85) {
          counts.lowContrast += 1;
          pushIssue('low-contrast', label, 'контраст не проверить: прозрачный фон текста');
        }
        const ratio = bgParsed && bgParsed.a < 0.85 ? null : contrastRatio(el.color, el.background);
        // KE14-230: непроверяемый цвет — не ложный ok.
        if ((!bgParsed || !parseRgb(el.color)) && !(bgParsed && bgParsed.a < 0.85)) {
          counts.lowContrast += 1;
          pushIssue('low-contrast', label, 'контраст не проверить: неизвестный цвет текста/фона');
        }
        // KV07-230: fontSize/fontWeight строками не понижают порог
        // контраста — только настоящие числа.
        const fontSize = isNum(el.fontSize) ? el.fontSize : 0;
        const fontWeight = isNum(el.fontWeight) ? el.fontWeight : 0;
        const largeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
        const need = largeText ? 3 : 4.5;
        if (ratio != null && ratio < need) {
          counts.lowContrast += 1;
          pushIssue(
            'low-contrast',
            label,
            'контраст ' + roundTo(ratio, 2) + ':1 (< ' + need + ':1)',
          );
        }
      }
    }
  }
  // 2.2.9 (ПСЕЛФ): статус считается по счётчикам, а не по обрезанному
  // списку issues: overlap за капом в 40 раньше прятался в 'warn'
  // (ложный почти-зелёный при реальном наложении).
  // GH06-230: ноль проверенных проб — не ok: пробник не дал данных.
  const status =
    counts.overlaps > 0 || counts.clippedSevere > 0
      ? 'fail'
      : probesDone === 0 ||
          truncated ||
          counts.overlaps + counts.clipped + counts.smallTargets + counts.lowContrast > 0
        ? 'warn'
        : 'ok';
  const out = { status, counts, issues };
  if (truncated) {
    out.truncated = true;
    if (issues.length < 40) {
      issues.push({
        scope: 'main',
        kind: 'truncated',
        label: 'layout',
        detail: 'пробник обрезан капом: проверено не всё',
      });
    }
  }
  return out;
}
module.exports = {
  analyzeLayout,
  contrastRatio,
};
