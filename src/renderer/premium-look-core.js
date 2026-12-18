// premium-look-core.js — 2.3.0, распил premium-look.js (707 строка
// до распила) ради ratchet ≤600: разделы 25–27 дословно — палитра
// Okabe–Ito и шкалы для дальтоников, вендоренные SVG Lucide 1.89.0
// (ISC, атрибуция — шапка premium-look.js и THIRD-PARTY-NOTICES.md)
// и семантические звуки. UMD как родитель: в браузере грузится ПЕРЕД
// premium-look.js (window.PremiumLookCore), в Node родитель требует
// его сам. Публичный API PremiumLook и порядок ключей прежние,
// реэкспорт ===; разделы 28a–28d остались в premium-look.js.
((global) => {
  // ---- 25. Палитра Okabe–Ito (Okabe & Ito 2008) ----
  // Канонические hex — точные, сверены с публикацией:
  var zipObj = (keys, vals) => {
    var out = {};
    keys.split(' ').forEach((k, idx) => {
      out[k] = vals[idx];
    });
    return Object.freeze(out);
  };
  var OKABE = zipObj('orange sky bluishGreen yellow blue vermillion reddishPurple black', [
    '#E69F00',
    '#56B4E9',
    '#009E73',
    '#F0E442',
    '#0072B2',
    '#D55E00',
    '#CC79A7',
    '#000000',
  ]);
  var CB = Object.freeze({
    dark: zipObj('win loss lossGraphic mid high neutral', [
      '#56B4E9',
      '#EE6C4D',
      '#D55E00',
      '#E69F00',
      '#CC79A7',
      '#e8edf3',
    ]),
    light: zipObj('win loss lossGraphic mid high neutral', [
      '#0072B2',
      '#A31621',
      '#D55E00',
      '#B45309',
      '#7c3aed',
      '#1a2430',
    ]),
  });
  function isLightScheme(scheme) {
    // ПMA2-230: одна нормализация схемы для cbColors/cbBand/cbScale/cbWinrate.
    return typeof scheme === 'string' && scheme.trim().toLowerCase() === 'light';
  }
  function cbColors(scheme) {
    // KY19-230: схема нормализуется ('LIGHT' — светлая).
    return isLightScheme(scheme) ? CB.light : CB.dark;
  }
  function colorblindOn(settings) {
    // ПАW6-230: строка 'false' из хранилища — выключено, не true.
    if (!settings) return false;
    var v;
    try {
      v = settings.colorblind; // HN24-230: бросающий getter — выключено
    } catch (_e) {
      void _e;
      return false;
    }
    if (typeof v === 'string') v = v.trim().toLowerCase();
    return (
      v === true ||
      v === 1 ||
      v === 1n ||
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].indexOf(v) !== -1
    ); // DH1419D16-ZDY03 единый словарь string-bool продукта (wsBool), не только true/1
  }

  // AW-L9-230: #RRGGBBAA/#rgba поддерживаются — luminance это яркость
  // RGB-каналов; полностью прозрачный цвет (альфа 00) видимого цвета не
  // имеет — null (DHW08). HN22-230: контраст с частичной альфой без фона
  // неизвестен (#00000080 на белом не 21:1), поэтому contrast() зовёт
  // luminance в строгом режиме и получает null, а не ложный WCAG.
  function luminance(hex, strictAlpha) {
    // LO09-230: только строка и только ведущий '#': 'fff#fff' и
    // объект с toString — null, не яркость белого.
    if (typeof hex !== 'string' || hex.trim().charAt(0) !== '#') return null; // DH1419D16-ZDY01 hex без ведущего # — не цвет, как обещает LO09-230
    var h = hex.trim().slice(1);
    // ПРЕНД-C8: короткий #rgb расширяется; невалидный hex — null, не NaN.
    if (/^[0-9a-fA-F]{4}$/.test(h)) {
      if (h[3] === '0' || (strictAlpha && h[3].toLowerCase() !== 'f')) return null;
      h = h.slice(0, 3);
    }
    if (/^[0-9a-fA-F]{8}$/.test(h)) {
      const alpha = h.slice(6).toLowerCase();
      if (alpha === '00' || (strictAlpha && alpha !== 'ff')) return null;
      h = h.slice(0, 6);
    }
    if (/^[0-9a-fA-F]{3}$/.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    var f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    var rgb = [0, 2, 4].map((i) => f(parseInt(h.slice(i, i + 2), 16) / 255));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }
  function contrast(a, b) {
    var la = luminance(a, true),
      lb = luminance(b, true);
    if (la == null || lb == null) return null;
    var hi = Math.max(la, lb),
      lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  // 5-полосная шкала для дальтоников: [порог, цвет-тёмная-схема, цвет-светлая].
  // Полосы различаются И цветом, И светлотой, И тоном (голубой/оранжевый/
  // фиолетовый/нейтральный/вермильон) — не только «красный против зелёного».
  // bands — по убыванию порогов; ниже последнего порога — low.
  // JC5-230: именованные цвета — только настоящий CSS-список, не любое
  // слово ('notacolor' не цвет); функциональные — с проверкой диапазонов.
  var CSS_NAMED = (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet ' +
    'brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
    'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen ' +
    'darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey ' +
    'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
    'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew ' +
    'hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue ' +
    'lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon ' +
    'lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime ' +
    'limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple ' +
    'mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue ' +
    'mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue ' +
    'purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell ' +
    'sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
    'tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' ');
  function safeCssColor(col, fallback) {
    // HN06-230: цвет вызывающего — только безопасный CSS-токен, иначе
    // attribute breakout в style="color:..." потребителя.
    if (typeof col !== 'string') return fallback;
    var s = col.trim();
    var low = s.toLowerCase();
    // DH-K11: полностью прозрачный цвет — не видимый, нужен fallback.
    if (
      /^#([0-9a-f]{4}|[0-9a-f]{8})$/.test(low) &&
      (low.length === 5 ? low[4] === '0' : parseInt(low.slice(7), 16) < 13)
    )
      return fallback; // П29RD29-RD02 альфа <5% невидима
    if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(low)) return s;
    if (CSS_NAMED.indexOf(low) !== -1) return s;
    if (/^var\(--/.test(low)) return fallback; // DH1419D16-ZDY02 значение var() helper не видит: альфа/контраст не проверить — нейтральный fallback, как var(--x, transparent)
    var m = /^(rgb|rgba|hsl|hsla)\(([^()]*)\)$/.exec(low);
    if (!m) return fallback;
    var args = m[2]
      .replace('/', ' , ')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (args.length < 3 || args.length > 4) return fallback;
    var pct = (v, hi) => {
      var mm = /^(\d+(?:\.\d+)?)(%)?$/.exec(v);
      return !!mm && Number(mm[1]) <= (mm[2] ? 100 : hi);
    };
    var alpha = (v) => {
      var mm = /^(\d+(?:\.\d+)?|\.\d+)(%)?$/.exec(v);
      return !!mm && Number(mm[1]) <= (mm[2] ? 100 : 1);
    };
    var ok;
    if (m[1].indexOf('rgb') === 0) ok = args.slice(0, 3).every((v) => pct(v, 255));
    else
      ok =
        /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(deg|grad|rad|turn)?$/.test(args[0]) && // DH1419D16-ZDY05 тон CSS Color 4 цикличен: знак, >360 и единицы turn/rad/grad валидны
        args
          .slice(1, 3)
          .every(
            (v) =>
              /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%$/.test(v) &&
              Number(v.slice(0, -1)) <= 100 &&
              Number(v.slice(0, -1)) >= 0,
          );
    if (ok && args.length === 4)
      ok =
        alpha(args[3]) &&
        (args[3].endsWith('%') ? parseFloat(args[3]) >= 5 : parseFloat(args[3]) >= 0.05); // П29RD29-RD02 альфа <5% невидима
    return ok ? s : fallback;
  }
  function cbBand(v, bands, low, scheme) {
    var c = cbColors(scheme);
    // ПBU-230: только конечное число — Infinity/строка/boolean нейтральны.
    if (typeof v !== 'number' || !Number.isFinite(v)) return c.neutral;
    // ПАW6-230: bands/low могут быть null/битыми — нейтральный цвет, не бросок.
    var list = Array.isArray(bands) ? bands : [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!Array.isArray(b) || typeof b[0] !== 'number' || !Number.isFinite(b[0])) continue;
      if (v >= b[0]) {
        var col = isLightScheme(scheme) ? b[2] : b[1];
        return safeCssColor(col, c.neutral);
      }
    }
    var lowCol = Array.isArray(low) ? (isLightScheme(scheme) ? low[1] : low[0]) : null;
    return safeCssColor(lowCol, c.neutral);
  }
  // Шкала винрейта/метрик в режиме для дальтоников.
  // high, win, mid, neutral (4-й порог — своя шкала у каждой метрики), loss.
  var CB_BANDS = [
    [70, '#CC79A7', '#7c3aed'],
    [60, '#56B4E9', '#0072B2'],
    [50, '#E69F00', '#B45309'],
  ];
  var CB_LOW = ['#EE6C4D', '#A31621']; // LM-230: = CB loss (CVD ΔE-гейт полос)
  function cbScale(v, thresholds, scheme) {
    // thresholds: [tHigh, tWin, tMid, tNeutral] — пороги конкретной метрики.
    // ПРЕНД-C8: без валидных порогов — шкала винрейта по умолчанию, не краш.
    if (
      !Array.isArray(thresholds) ||
      thresholds.length < 4 ||
      thresholds.slice(0, 4).some((t) => typeof t !== 'number' || !Number.isFinite(t))
    )
      thresholds = [70, 60, 50, 40];
    // ПАW6-230: пороги нормализуются по убыванию — [40,50,60,70] та же шкала.
    thresholds = thresholds
      .slice(0, 4)
      .slice()
      .sort((a, b) => b - a);
    // GE17-230 + DH1114-FK07: вырожденные пороги не откатываются на
    // шкалу винрейта (урон 1500 красился верхней полосой). Равный
    // сосед чинится серединой между соседями той же метрики; все
    // четыре равны — шкала не определена, нейтральный цвет.
    if (thresholds[0] === thresholds[3]) return cbColors(scheme).neutral;
    for (var ti = 0; ti < 4; ti++) {
      var tj = ti;
      while (tj + 1 < 4 && thresholds[tj + 1] === thresholds[ti]) tj++;
      if (tj === ti) continue;
      var anchorL = ti > 0 ? ti - 1 : ti;
      var anchorR = tj < 3 ? tj + 1 : null;
      for (var tk = ti; tk <= tj; tk++) {
        if (anchorR != null)
          thresholds[tk] =
            thresholds[anchorL] +
            ((thresholds[anchorR] - thresholds[anchorL]) * (tk - anchorL)) / (anchorR - anchorL);
        else if (tk > ti)
          thresholds[tk] = thresholds[ti] - (thresholds[anchorL] - thresholds[ti]) * (tk - ti);
      }
      ti = tj;
    }
    var c = cbColors(scheme);
    var bands = CB_BANDS.map((band, i) => [thresholds[i], band[1], band[2]]);
    bands.push([thresholds[3], c.neutral, c.neutral]);
    return cbBand(v, bands, CB_LOW, scheme);
  }
  function cbWinrate(w, scheme) {
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0 || w > 100)
      return cbColors(scheme).neutral;
    return cbScale(w, [70, 60, 50, 40], scheme);
  }

  // ---- 26. Lucide 1.89.0 — вендоренные SVG (inner content) ----
  // Источник: npm-пакет lucide-static@1.89.0, файлы package/icons/*.svg.
  // Каждый значок — 24×24, stroke 2px, currentColor. Вставляются как
  // inline-SVG через lucide(name, size); внешних запросов нет, в Electron
  // работает офлайн. Свои SVG НЕ заменяются: флаги наций, значки классов
  // танков (геометрия как в игре) и знаки классности (картинки из игры).
  var LUCIDE = {
    activity:
      '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.43a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.43A2 2 0 0 1 4.49 12H2"/>', // П25CT-QK05 Lucide activity, тот же набор/лицензия
    check: '<path d="M20 6 9 17l-5-5"/>',
    'circle-help':
      '<circle cx="12" cy="12" r="10"/><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5"/><path d="M12 17h.01"/>',
    clipboard:
      '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    'cloud-rain':
      '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/>',
    command: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
    download:
      '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
    ellipsis:
      '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    flame:
      '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
    'gamepad-2':
      '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258q-.01-.075-.017-.151A4 4 0 0 0 17.32 5"/>',
    home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'key-round':
      '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
    'layout-grid':
      '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    medal:
      '<path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.8A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.14a2 2 0 0 1 .14 2.2L16.79 15"/><path d="M11 12 5.12 2.2"/><path d="m13 12 5.88-9.8"/><path d="M8 7h8"/><circle cx="12" cy="17" r="5"/><path d="M12 18v-2h-.5"/>',
    moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
    newspaper:
      '<path d="M15 18h-5"/><path d="M18 14h-8"/><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2"/><rect width="8" height="4" x="10" y="6" rx="1"/>',
    palette:
      '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>',
    'refresh-cw':
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    settings:
      '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
    snowflake:
      '<path d="m10 20-1.25-2.5L6 18"/><path d="M10 4 8.75 6.5 6 6"/><path d="m14 20 1.25-2.5L18 18"/><path d="m14 4 1.25 2.5L18 6"/><path d="m17 21-3-6h-4"/><path d="m17 3-3 6 1.5 3"/><path d="M2 12h6.5L10 9"/><path d="m20 10-1.5 2 1.5 2"/><path d="M22 12h-6.5L14 15"/><path d="m4 10 1.5 2L4 14"/><path d="m7 21 3-6-1.5-3"/><path d="m7 3 3 6h4"/>',
    sparkles:
      '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    swords:
      '<path d="m13 19 6-6"/><path d="M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5"/><path d="m14.828 6.172 2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586"/><path d="m16 16 4 4"/><path d="m19 21 2-2"/><path d="m5 14 4 4"/><path d="m5 21-2-2"/><path d="M7.5 16.5 4 20"/>',
    trophy:
      '<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2"/><path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2"/><path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3"/><path d="M4 22h16"/><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/><path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3"/>',
    'volume-2':
      '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
    'volume-x':
      '<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"/><path d="m16.5 14.5 5-5"/><path d="m16.5 9.5 5 5"/>',
    wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  };

  Object.freeze(LUCIDE); // ER09: внешняя мутация не подменяет SVG
  // Иконки Feather (MIT) среди вендоренных — по списку в LICENSE Lucide:
  var FEATHER_DERIVED = 'check clipboard command download moon search x'.split(' ');
  Object.freeze(FEATHER_DERIVED); // GE18-230: как LUCIDE/CB/COMMANDS (ER09)
  function lucide(name, size) {
    // ПРЕНД-C8: только собственные иконки ('constructor' — не иконка),
    // размер — только число (attribute breakout невозможен).
    if (!Object.hasOwn(LUCIDE, name)) return '';
    var inner = LUCIDE[name];
    var num = Number(size);
    // ER10: Infinity — кап 64, а не дефолт 16.
    var s =
      num === Infinity
        ? 64
        : Number.isFinite(num) && num > 0
          ? Math.min(64, Math.max(8, Math.round(num)))
          : 16;
    return (
      '<svg class="lucide-icon" width="' +
      s +
      '" height="' +
      s +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"' +
      ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      inner +
      '</svg>'
    );
  }

  // ---- 27. Семантические звуки (слой поверх текущего синтеза) ----
  // uisfx НЕ внедрён (см. README, п. 27): текущий синтез Web Audio уже
  // без файлов, 0 байт на диске, темы есть, звук по умолчанию выключен.
  // Вместо замены — семантические имена cue, чтобы вызовы говорили
  // «что случилось», а не «какой файл играть». Маппинг — на СУЩЕСТВУЮЩИЕ
  // паттерны: сайт — playSoundVariant(variant, kind), .exe —
  // playSound(kind) по темам classic/soft/arcade.
  // 'click' намеренно БЕЗ звука: клики и наведения в интерфейсе молчат
  // (hover-звук запрещён, см. README). 'click' существует только как имя
  // в словаре, чтобы будущий код не изобретал звук клика сам.
  var SEMANTIC_CUES = {};
  'success:update error:loss achievement:record win:win loss:loss record:record battle:battle update:update click:'
    .split(' ')
    .forEach((pair) => {
      var parts = pair.split(':');
      SEMANTIC_CUES[parts[0]] = Object.freeze({ web: parts[1] || null, exe: parts[1] || null });
    });
  Object.freeze(SEMANTIC_CUES); // ER09
  function cueKind(cue, platform) {
    var c = Object.hasOwn(SEMANTIC_CUES, cue) ? SEMANTIC_CUES[cue] : null;
    if (!c) return null;
    // ПBU-230: неизвестная платформа — null, а не молча web.
    if (platform === 'exe') return c.exe;
    if (platform === 'web') return c.web;
    return null;
  }

  var api = {
    OKABE: OKABE,
    CB: CB,
    cbColors: cbColors,
    colorblindOn: colorblindOn,
    luminance: luminance,
    contrast: contrast,
    cbBand: cbBand,
    cbScale: cbScale,
    cbWinrate: cbWinrate,
    LUCIDE: LUCIDE,
    // GE18-230: наружу — копия; push снаружи не мутирует исходный список.
    get FEATHER_DERIVED() {
      return FEATHER_DERIVED.slice();
    },
    lucide: lucide,
    SEMANTIC_CUES: SEMANTIC_CUES,
    cueKind: cueKind,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PremiumLookCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
