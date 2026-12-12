// Blitz Stats — Premium Look 1.0.1 (пункты 25–30).
// Общий модуль сайта (blitz-stats-web/premium-look.js) и .exe
// (blitz-stats-exe-v2/src-build/renderer/premium-look.js). Файлы должны
// оставаться БАЙТ-В-БАЙТ одинаковыми; правки — здесь, затем пересборка
// premium-look.min.js через tools/build-web.sh (сайт) и копия в .exe.
// UMD: браузер (window.PremiumLook) + Node (module.exports, для тестов).
//
// Лицензии:
// - Иконки Lucide 1.89.0 — ISC (см. vendor/lucide-LICENSE.txt и
//   THIRD-PARTY-NOTICES.md). Из 29 вендоренных иконок 7 — производные от
//   Feather (MIT, Cole Bemis): check, clipboard, command, download, moon,
//   search, x. Атрибуция — в THIRD-PARTY-NOTICES.md и на экране
//   «О программе» / в настройках («Остальное»).
// - game-icons.net (CC BY 3.0) и Kenney UI Pack (CC0) НЕ используются:
//   свои SVG классов танков точнее повторяют игру, а Kenney — растровый
//   набор, чуждый чистому интерфейсу статистики (см. README, п. 26).
// - uisfx НЕ используется: текущий синтез уже без файлов и работает;
//   здесь только семантический слой поверх него (см. SEMANTIC_CUES).
// - html-to-image / html2canvas НЕ используются: PNG-карточка остаётся
//   canvas-рендером P2 (см. README, п. 29).
// - Hover-звук НЕ делается — запрет зафиксирован (см. README, п. 27/28).
// Секретов в файле нет.
((global) => {
  var VERSION = '1.0.1';

  // ---- 25. Палитра Okabe–Ito (Okabe & Ito 2008) ----
  // Канонические hex — точные, сверены с публикацией:
  var OKABE = {
    orange: '#E69F00',
    sky: '#56B4E9',
    bluishGreen: '#009E73',
    yellow: '#F0E442',
    blue: '#0072B2',
    vermillion: '#D55E00',
    reddishPurple: '#CC79A7',
    black: '#000000',
  };
  // Текстобезопасные производные: ТОТ ЖЕ тон, что у канонических цветов,
  // светлота подобрана под 4.5:1 на фоне карточки/страницы. Канонический
  // вермильон #D55E00 даёт на карточке #182130 только 4.18:1, а небесно-
  // голубой #56B4E9 на белом — 2.31:1, поэтому для МЕЛКОГО ТЕКСТА берутся
  // производные; #D55E00 остаётся каноническим цветом для заливок,
  // полосок и графики (там порог 3:1 — 4.18:1 его проходит).
  // Замеры — в README (все пары пересчитаны по WCAG 2.1).
  var CB = {
    dark: {
      win: '#56B4E9',
      loss: '#E86A00',
      lossGraphic: '#D55E00',
      mid: '#E69F00',
      high: '#CC79A7',
      neutral: '#e8edf3',
    },
    light: {
      win: '#0072B2',
      loss: '#B34700',
      lossGraphic: '#D55E00',
      mid: '#B45309',
      high: '#7c3aed',
      neutral: '#1a2430',
    },
  };
  // ПАW6-230: палитра заморожена — внешняя мутация CB не меняет цвета глобально.
  Object.freeze(CB.dark);
  Object.freeze(CB.light);
  Object.freeze(CB);
  Object.freeze(OKABE);
  function cbColors(scheme) {
    return scheme === 'light' ? CB.light : CB.dark;
  }
  function colorblindOn(settings) {
    // ПАW6-230: строка 'false' из хранилища — выключено, не true.
    if (!settings) return false;
    var v = settings.colorblind;
    return v === true || v === 1 || v === 'true' || v === '1';
  }

  function luminance(hex) {
    var h = String(hex == null ? '' : hex)
      .replace('#', '')
      .trim();
    // ПРЕНД-C8: короткий #rgb расширяется; невалидный hex — null, не NaN.
    // ПАW6-230: #rgba / #RRGGBBAA — альфа отбрасывается, яркость по RGB.
    if (/^[0-9a-fA-F]{4}$/.test(h)) h = h.slice(0, 3);
    if (/^[0-9a-fA-F]{8}$/.test(h)) h = h.slice(0, 6);
    if (/^[0-9a-fA-F]{3}$/.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    var r = parseInt(h.slice(0, 2), 16) / 255;
    var g = parseInt(h.slice(2, 4), 16) / 255;
    var b = parseInt(h.slice(4, 6), 16) / 255;
    var f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    r = f(r);
    g = f(g);
    b = f(b);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    var la = luminance(a),
      lb = luminance(b);
    if (la == null || lb == null) return null;
    var hi = Math.max(la, lb),
      lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  // 5-полосная шкала для дальтоников: [порог, цвет-тёмная-схема, цвет-светлая].
  // Полосы различаются И цветом, И светлотой, И тоном (голубой/оранжевый/
  // фиолетовый/нейтральный/вермильон) — не только «красный против зелёного».
  // bands — по убыванию порогов; ниже последнего порога — low.
  function cbBand(v, bands, low, scheme) {
    var c = cbColors(scheme);
    if (v == null || isNaN(v)) return c.neutral;
    // ПАW6-230: bands/low могут быть null/битыми — нейтральный цвет, не бросок.
    var list = Array.isArray(bands) ? bands : [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!Array.isArray(b) || typeof b[0] !== 'number' || !isFinite(b[0])) continue;
      if (v >= b[0]) {
        var col = scheme === 'light' ? b[2] : b[1];
        return typeof col === 'string' && col ? col : c.neutral;
      }
    }
    var lowCol = Array.isArray(low) ? (scheme === 'light' ? low[1] : low[0]) : null;
    return typeof lowCol === 'string' && lowCol ? lowCol : c.neutral;
  }
  // Шкала винрейта/метрик в режиме для дальтоников.
  // high, win, mid, neutral (4-й порог — своя шкала у каждой метрики), loss.
  var CB_BANDS = [
    [70, '#CC79A7', '#7c3aed'],
    [60, '#56B4E9', '#0072B2'],
    [50, '#E69F00', '#B45309'],
  ];
  var CB_LOW = ['#F07D12', '#B34700'];
  function cbScale(v, thresholds, scheme) {
    // thresholds: [tHigh, tWin, tMid, tNeutral] — пороги конкретной метрики.
    // ПРЕНД-C8: без валидных порогов — шкала винрейта по умолчанию, не краш.
    if (
      !Array.isArray(thresholds) ||
      thresholds.length < 4 ||
      thresholds.slice(0, 4).some((t) => typeof t !== 'number' || !isFinite(t))
    )
      thresholds = [70, 60, 50, 40];
    // ПАW6-230: пороги нормализуются по убыванию — [40,50,60,70] та же шкала.
    thresholds = thresholds
      .slice(0, 4)
      .slice()
      .sort((a, b) => b - a);
    var c = cbColors(scheme);
    var bands = [
      [thresholds[0], CB_BANDS[0][1], CB_BANDS[0][2]],
      [thresholds[1], CB_BANDS[1][1], CB_BANDS[1][2]],
      [thresholds[2], CB_BANDS[2][1], CB_BANDS[2][2]],
      [thresholds[3], c.neutral, c.neutral],
    ];
    return cbBand(v, bands, CB_LOW, scheme);
  }
  function cbWinrate(w, scheme) {
    return cbScale(w, [70, 60, 50, 40], scheme);
  }

  // ---- 26. Lucide 1.89.0 — вендоренные SVG (inner content) ----
  // Источник: npm-пакет lucide-static@1.89.0, файлы package/icons/*.svg.
  // Каждый значок — 24×24, stroke 2px, currentColor. Вставляются как
  // inline-SVG через lucide(name, size); внешних запросов нет, в Electron
  // работает офлайн. Свои SVG НЕ заменяются: флаги наций, значки классов
  // танков (геометрия как в игре) и знаки классности (картинки из игры).
  var LUCIDE = {
    check: '<path d="M20 6 9 17l-5-5" />',
    'circle-help':
      '<circle cx="12" cy="12" r="10" />\n  <path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" />\n  <path d="M12 17h.01" />',
    clipboard:
      '<rect width="8" height="4" x="8" y="2" rx="1" ry="1" />\n  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />',
    'cloud-rain':
      '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />\n  <path d="M16 14v6" />\n  <path d="M8 14v6" />\n  <path d="M12 16v6" />',
    command: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />',
    download:
      '<path d="M12 15V3" />\n  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />\n  <path d="m7 10 5 5 5-5" />',
    ellipsis:
      '<circle cx="12" cy="12" r="1" />\n  <circle cx="19" cy="12" r="1" />\n  <circle cx="5" cy="12" r="1" />',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />\n  <circle cx="12" cy="12" r="3" />',
    flame:
      '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />',
    'gamepad-2':
      '<line x1="6" x2="10" y1="11" y2="11" />\n  <line x1="8" x2="8" y1="9" y2="13" />\n  <line x1="15" x2="15.01" y1="12" y2="12" />\n  <line x1="18" x2="18.01" y1="10" y2="10" />\n  <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258q-.01-.075-.017-.151A4 4 0 0 0 17.32 5" />',
    home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />\n  <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />',
    'key-round':
      '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />\n  <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />',
    'layout-grid':
      '<rect width="7" height="7" x="3" y="3" rx="1" />\n  <rect width="7" height="7" x="14" y="3" rx="1" />\n  <rect width="7" height="7" x="14" y="14" rx="1" />\n  <rect width="7" height="7" x="3" y="14" rx="1" />',
    medal:
      '<path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.8A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.14a2 2 0 0 1 .14 2.2L16.79 15" />\n  <path d="M11 12 5.12 2.2" />\n  <path d="m13 12 5.88-9.8" />\n  <path d="M8 7h8" />\n  <circle cx="12" cy="17" r="5" />\n  <path d="M12 18v-2h-.5" />',
    moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />',
    newspaper:
      '<path d="M15 18h-5" />\n  <path d="M18 14h-8" />\n  <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2" />\n  <rect width="8" height="4" x="10" y="6" rx="1" />',
    palette:
      '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />\n  <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />\n  <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />\n  <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />\n  <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />',
    'refresh-cw':
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />\n  <path d="M21 3v5h-5" />\n  <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />\n  <path d="M8 16H3v5" />',
    search: '<path d="m21 21-4.34-4.34" />\n  <circle cx="11" cy="11" r="8" />',
    settings:
      '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />\n  <circle cx="12" cy="12" r="3" />',
    snowflake:
      '<path d="m10 20-1.25-2.5L6 18" />\n  <path d="M10 4 8.75 6.5 6 6" />\n  <path d="m14 20 1.25-2.5L18 18" />\n  <path d="m14 4 1.25 2.5L18 6" />\n  <path d="m17 21-3-6h-4" />\n  <path d="m17 3-3 6 1.5 3" />\n  <path d="M2 12h6.5L10 9" />\n  <path d="m20 10-1.5 2 1.5 2" />\n  <path d="M22 12h-6.5L14 15" />\n  <path d="m4 10 1.5 2L4 14" />\n  <path d="m7 21 3-6-1.5-3" />\n  <path d="m7 3 3 6h4" />',
    sparkles:
      '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />\n  <path d="M20 2v4" />\n  <path d="M22 4h-4" />\n  <circle cx="4" cy="20" r="2" />',
    sun: '<circle cx="12" cy="12" r="4" />\n  <path d="M12 2v2" />\n  <path d="M12 20v2" />\n  <path d="m4.93 4.93 1.41 1.41" />\n  <path d="m17.66 17.66 1.41 1.41" />\n  <path d="M2 12h2" />\n  <path d="M20 12h2" />\n  <path d="m6.34 17.66-1.41 1.41" />\n  <path d="m19.07 4.93-1.41 1.41" />',
    swords:
      '<path d="m13 19 6-6" />\n  <path d="M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5" />\n  <path d="m14.828 6.172 2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586" />\n  <path d="m16 16 4 4" />\n  <path d="m19 21 2-2" />\n  <path d="m5 14 4 4" />\n  <path d="m5 21-2-2" />\n  <path d="M7.5 16.5 4 20" />',
    trophy:
      '<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2" />\n  <path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2" />\n  <path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3" />\n  <path d="M4 22h16" />\n  <path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z" />\n  <path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3" />',
    'volume-2':
      '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />\n  <path d="M16 9a5 5 0 0 1 0 6" />\n  <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />',
    'volume-x':
      '<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z" />\n  <path d="m16.5 14.5 5-5" />\n  <path d="m16.5 9.5 5 5" />',
    wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2" />\n  <path d="M17.5 8a2.5 2.5 0 1 1 2 4H2" />\n  <path d="M9.8 4.4A2 2 0 1 1 11 8H2" />',
    x: '<path d="M18 6 6 18" />\n  <path d="m6 6 12 12" />',
  };

  // Иконки Feather (MIT) среди вендоренных — по списку в LICENSE Lucide:
  var FEATHER_DERIVED = ['check', 'clipboard', 'command', 'download', 'moon', 'search', 'x'];
  function lucide(name, size) {
    // ПРЕНД-C8: только собственные иконки ('constructor' — не иконка),
    // размер — только число (attribute breakout невозможен).
    if (!Object.hasOwn(LUCIDE, name)) return '';
    var inner = LUCIDE[name];
    var num = Number(size);
    var s = isFinite(num) && num > 0 ? Math.min(64, Math.max(8, Math.round(num))) : 16;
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
  var SEMANTIC_CUES = {
    success: { web: 'update', exe: 'update' },
    error: { web: 'loss', exe: 'loss' },
    achievement: { web: 'record', exe: 'record' },
    win: { web: 'win', exe: 'win' },
    loss: { web: 'loss', exe: 'loss' },
    record: { web: 'record', exe: 'record' },
    update: { web: 'update', exe: 'update' },
    click: { web: null, exe: null },
  };
  function cueKind(cue, platform) {
    var c = Object.hasOwn(SEMANTIC_CUES, cue) ? SEMANTIC_CUES[cue] : null;
    if (!c) return null;
    return platform === 'exe' ? c.exe : c.web;
  }

  // ---- 28a. Silent success: тосты/плашки только для ошибок ----
  // В приложении нет отдельного тоста — есть одна строка updateMsg
  // (блок .notice). Успех теперь НЕ показывается: само состояние
  // интерфейса (сохранённое значение, сменившаяся тема, обновлённые
  // цифры) — подтверждение. Ошибки и «загружаю…» показываются как раньше.
  // Классификатор — по тексту, чтобы не переписывать ~30 мест присвоения
  // updateMsg: сначала отсекаются ошибки и загрузка, потом — успех.
  // ПРЕНД-C8: отрицания успеха — ошибки, а не silent success:
  // «не включено», «не сохранено», «Обновлено, но ключ не сохранён»
  // обязаны показываться пользователю.
  var ERROR_MARKERS = [
    'не удалось',
    'ошибк',
    'не загрузи',
    'не сохрани',
    'отменено',
    'не включ',
    'не сохран',
    'не сброш',
    'не обновл',
    'не загруж',
    'не смен',
    'не выключ',
    'не примен',
    'не деактив',
    'не нача',
    'не применён',
    'не применен',
  ];
  var SUCCESS_MARKERS = [
    'обновлен',
    'обновлена',
    'обновлено',
    'обновлены',
    'сохранён',
    'сохранена',
    'сохранено',
    'сохранены',
    'сохранен',
    'сохранена',
    'сменён',
    'сменена',
    'сменено',
    'сменен',
    'включён',
    'включена',
    'включено',
    'включен',
    'выключен',
    'выключена',
    'выключено',
    'начата',
    'начато',
    'сброшена',
    'сброшен',
    'сброшено',
    'загружен',
    'загружена',
    'загружено',
    'загружены',
    'вышли из',
    'деактивирована',
    'применён',
    'применена',
    'данные обновлены',
    'ключ сохранён',
    'ключ изменён',
  ];
  // ПАW6-230: частичный успех и побочный эффект показываются пользователю.
  var SIDE_EFFECT_MARKERS = [
    'частично',
    'потерян',
    'потеряна',
    'потеряно',
    'предупрежден',
    'однако',
    'не всё',
    'не все',
  ];
  function isSilentSuccess(msg) {
    if (!msg || typeof msg !== 'string') return false;
    var m = msg.toLowerCase();
    for (var i = 0; i < ERROR_MARKERS.length; i++) {
      if (m.indexOf(ERROR_MARKERS[i]) !== -1) return false;
    }
    for (var k = 0; k < SIDE_EFFECT_MARKERS.length; k++) {
      if (m.indexOf(SIDE_EFFECT_MARKERS[k]) !== -1) return false;
    }
    if (/(^|[\s,;])но\s/.test(m)) return false; // «обновлено, но сессия сброшена»
    for (var j = 0; j < SUCCESS_MARKERS.length; j++) {
      if (m.indexOf(SUCCESS_MARKERS[j]) !== -1) return true;
    }
    return false;
  }

  // ---- 28b. Дельта-подсветка изменившихся чисел ----
  // render() полностью пересоздаёт DOM, поэтому сравнение — по порядку
  // элементов .val: снимок текстов до перерисовки, подсветка после.
  // Подсвечиваются только ИЗМЕНИВШИЕСЯ значения; при первой загрузке
  // (снимка нет) ничего не мигает.
  function valKey(el) {
    try {
      if (el && typeof el.getAttribute === 'function') {
        var k = el.getAttribute('data-flash-key');
        if (k) return k;
      }
      if (el && el.id) return '#' + el.id;
    } catch (_e) {
      /* нет DOM */
    }
    return null;
  }
  function snapshotVals(doc) {
    var out = [];
    try {
      var nodes = doc.querySelectorAll('.val');
      for (var i = 0; i < nodes.length; i++)
        out.push({ k: valKey(nodes[i]), t: nodes[i].textContent });
    } catch (_e) {
      /* нет DOM — тесты/Node */
    }
    return out;
  }
  function flashChanged(doc, prev) {
    if (!prev || !prev.length) return 0;
    var n = 0;
    try {
      var nodes = doc.querySelectorAll('.val');
      // ПРЕНД-C8: сравнение по ключу элемента, а не по позиции —
      // вставка в начало не мигает всем. Без ключей — мультисет текстов:
      // неизменённые значения не мигают, мигает только новое/изменённое.
      var prevByKey = Object.create(null);
      var prevTexts = [];
      prev.forEach((entry) => {
        if (entry && typeof entry === 'object') {
          if (entry.k) prevByKey[entry.k] = entry.t;
          else prevTexts.push(entry.t);
        } else prevTexts.push(entry);
      });
      for (var i = 0; i < nodes.length; i++) {
        // ПАW6-230: один битый узел не блокирует подсветку остальных.
        try {
          var key = valKey(nodes[i]);
          var text = nodes[i].textContent;
          var changed = false;
          if (key && Object.hasOwn(prevByKey, key)) {
            changed = prevByKey[key] !== text;
          } else if (key && Object.keys(prevByKey).length) {
            // новый ключевой элемент не мигает, даже если prev смешанный
            changed = false;
          } else {
            var idx = prevTexts.indexOf(text);
            if (idx === -1) changed = true;
            else prevTexts.splice(idx, 1);
          }
          if (changed) {
            nodes[i].classList.add('delta-flash');
            n++;
          }
        } catch (_e2) {
          /* узел пропущен, остальные подсвечиваются */
        }
      }
    } catch (_e) {
      /* нет DOM */
    }
    return n;
  }

  // ---- 28c. View Transitions при смене периода ----
  // Только смена периода (один вызов); остальное — существующая анимация
  // view-anim агента анимаций, её не трогаем. Fallback — обычный вызов.
  // При prefers-reduced-motion — тоже обычный вызов, без перехода.
  function withViewTransition(fn) {
    // ПРЕНД-C8: fn выполняется ровно один раз — fallback в catch не
    // зовёт её повторно, если она уже бросала (load() дважды).
    var called = false;
    function run() {
      if (called) return;
      called = true;
      fn();
    }
    // ПАW6-230: без VT / при reduced-motion ошибка fn пробрасывается,
    // а не глотается — load() не падает по-тихому.
    var hasVt = false;
    var reduced = false;
    try {
      hasVt = typeof document !== 'undefined' && !!document.startViewTransition;
      reduced =
        typeof window !== 'undefined' &&
        !!window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_e0) {
      hasVt = false;
    }
    if (!hasVt || reduced) {
      run();
      return false;
    }
    try {
      // 2.1.11.3 (web) / 2.2.6 (exe): ready/finished без catch — при новой
      // анимации раньше окончания предыдущей AbortError «Transition was
      // skipped» падал как unhandled rejection в консоль (шум, не ломает
      // контролы). В exe та же ошибка: смена периода дважды подряд.
      var vt = document.startViewTransition(() => {
        run();
      });
      // ПАW6-230: catch на всех трёх промисах VT, включая
      // updateCallbackDone — иначе unhandled rejection.
      ['ready', 'finished', 'updateCallbackDone'].forEach((name) => {
        if (vt && vt[name] && typeof vt[name].catch === 'function')
          vt[name].catch(() => {
            if (typeof window !== 'undefined' && window.__swallowedErrors != null)
              window.__swallowedErrors += 1;
          });
      });
      return true;
    } catch (_e) {
      if (!called) {
        run(); // VT не стартовал — обычный вызов, ошибка fn видна
        return false;
      }
      throw _e; // fn уже бросала синхронно — не глотаем
    }
  }

  // ---- 28d. Ctrl+K — командная палитра ----
  // Список команд — данные; выполнение — в index.html (runPremiumCommand),
  // потому что команды зовут load()/window.blitz той стороны.
  // Команды, которых нет на стороне (нет аккаунта / нет PNG), фильтруются
  // при показе по полю needs.
  var COMMANDS = [
    { id: 'refresh', title: 'Обновить статистику', hint: 'Живые данные сервера' },
    { id: 'new-session', title: 'Новая сессия', hint: 'Сбросить счётчик сессии' },
    { id: 'go-main', title: 'Перейти: Статистика', hint: 'Главная вкладка' },
    { id: 'go-vehicles', title: 'Перейти: Техника', hint: 'Статистика по танкам' },
    { id: 'go-session', title: 'Перейти: Сессия', hint: 'Бои сессии и история' },
    { id: 'settings', title: 'Открыть настройки', hint: 'Тема, звук, ключи' },
    {
      id: 'colorblind',
      title: 'Режим для дальтоников: вкл/выкл',
      hint: 'Палитра Okabe–Ito',
    },
    { id: 'scheme', title: 'Схема: тёмная / светлая', hint: 'Переключить схему' },
    {
      id: 'copy-nick',
      title: 'Скопировать ник',
      hint: 'Ник текущего аккаунта',
      needs: 'account',
    },
    {
      id: 'export-png',
      title: 'Скачать PNG-карточку',
      hint: 'Статистика картинкой',
      needs: 'account',
    },
    { id: 'whats-new', title: 'Что нового', hint: 'История версий' },
    { id: 'search', title: 'Найти игрока', hint: 'По нику или клану' },
  ];
  function filterCommands(q, hasAccount) {
    // ПРЕНД-C8: q любого типа не крашит; поиск также по id команды.
    // Мёртвое поле keys убрано: реальных хоткеев у команд нет, палитра
    // открывается Ctrl+K — выдумывать сочетания нельзя.
    var query = '';
    try {
      query = String(q == null ? '' : q)
        .toLowerCase()
        .replace(/ё/g, 'е')
        .trim();
    } catch (_e) {
      query = ''; // ПАW6-230: бросающий toString у q — пустой запрос, не краш
    }
    return COMMANDS.filter((c) => {
      if (c.needs === 'account' && !hasAccount) return false;
      if (!query) return true;
      var hay = (c.id + ' ' + c.title + ' ' + c.hint).toLowerCase().replace(/ё/g, 'е');
      return query.split(/\s+/).every((w) => hay.indexOf(w) !== -1);
    });
  }

  var api = {
    VERSION: VERSION,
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
    FEATHER_DERIVED: FEATHER_DERIVED,
    lucide: lucide,
    SEMANTIC_CUES: SEMANTIC_CUES,
    cueKind: cueKind,
    isSilentSuccess: isSilentSuccess,
    snapshotVals: snapshotVals,
    flashChanged: flashChanged,
    withViewTransition: withViewTransition,
    COMMANDS: COMMANDS,
    filterCommands: filterCommands,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PremiumLook = api;
})(typeof window !== 'undefined' ? window : globalThis);
