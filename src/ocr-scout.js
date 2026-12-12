// Blitz Stats — OCR-скаут состава боя (идея №2). КАРКАС, не готовый сканер.
// Замысел (как BlitzPredict, https://blitzpredict.info/): игрок делает
// скриншот экрана загрузки 7×7, приложение локально распознаёт ники (OCR),
// тянет статистику 14 игроков из официального API WG и показывает HUD:
// кто опасен, кто слабый, сила своей и чужой команды.
// Честность — главный принцип (как у BlitzPredict):
//   ТОЛЬКО точное совпадение ника (без учёта регистра, уникальное).
//   Исправленные, похожие, дублирующиеся или сомнительные ники —
//   «не распознано», статистика НЕ приписывается чужому игроку.
//   Автозахвата экрана, оверлея поверх игры и фонового слежения — НЕТ:
//   только скриншот, который игрок выбрал сам.
// Что здесь готово: геометрия ростера 7×7, чистка ников, точное
// сопоставление, агрегаты команд, контракт OCR-движка.
// Чего НЕ хватает (осталось сделать): сам OCR-движок. В Electron нет
// встроенного OCR; нужен tesseract.js (MIT, ~30 МБ traineddata) или
// внешний tesseract.exe. Модуль принимает ocr-функцию снаружи, поэтому
// движок подключается одной строкой, когда появится зависимость.
// Скриншот игры не читается из памяти/файлов игры — только файл, выбранный игроком.
'use strict';

// Геометрия стандартного ростера 7×7 в долях ширины/высоты скриншота.
// Левая команда x 0.02–0.46, правая 0.54–0.98; строки — в средней полосе
// экрана загрузки (0.18–0.82 высоты). Компактный ростер (preferential)
// уже/выше — для него та же сетка, но строки плотнее: параметр compact.
function rosterGeometry(width, height, compact) {
  const rows = [];
  const top = compact ? 0.22 : 0.18;
  const bottom = compact ? 0.78 : 0.82;
  for (let i = 0; i < 7; i++) {
    const y0 = top + ((bottom - top) * i) / 7;
    const y1 = top + ((bottom - top) * (i + 1)) / 7;
    rows.push({
      index: i,
      left: {
        x: Math.round(width * 0.02),
        y: Math.round(height * y0),
        w: Math.round(width * 0.44),
        h: Math.round(height * (y1 - y0)),
      },
      right: {
        x: Math.round(width * 0.54),
        y: Math.round(height * y0),
        w: Math.round(width * 0.44),
        h: Math.round(height * (y1 - y0)),
      },
    });
  }
  return rows;
}

// Чистка строки OCR в кандидата на ник: убираем клан-тег [TAG], пробелы
// по краям, мусорные символы. Ник в Blitz: 3–24 символа, латиница/цифры/_/-.
function cleanNickname(raw) {
  if (!raw) return '';
  let s = String(raw)
    .replace(/^\s*\[[^\]]*\]\s*/, '')
    .trim();
  s = s.replace(/[\s|Il]{2,}/g, ''); // артефакты OCR на границах
  s = s.replace(/[^A-Za-z0-9_\-.\u0400-\u04FF]/g, '');
  return s.slice(0, 24);
}

function isPlausibleNickname(s) {
  return typeof s === 'string' && s.length >= 3 && s.length <= 24;
}

// Точное сопоставление: lookup(nickname) -> {account_id, nickname} | null.
// Дубликат внутри ростера или несколько кандидатов — воздержаться.
function resolveNicknames(rawNames, lookup) {
  const seen = new Map(); // lower -> count
  const cleaned = rawNames.map(cleanNickname);
  cleaned.forEach(function (n) {
    const k = n.toLowerCase();
    if (k) seen.set(k, (seen.get(k) || 0) + 1);
  });
  return cleaned.map(function (name, i) {
    const team = i < 7 ? 'ally' : 'enemy';
    const row = i % 7;
    if (!isPlausibleNickname(name))
      return {
        team: team,
        row: row,
        raw: rawNames[i],
        nickname: null,
        status: 'unrecognized',
        reason: 'не распознано',
      };
    if ((seen.get(name.toLowerCase()) || 0) > 1)
      return {
        team: team,
        row: row,
        raw: rawNames[i],
        nickname: name,
        status: 'abstained',
        reason: 'дубликат ника в ростере',
      };
    let found = null;
    try {
      found = lookup(name);
    } catch (e) {
      found = null;
    }
    if (!found)
      return {
        team: team,
        row: row,
        raw: rawNames[i],
        nickname: name,
        status: 'unrecognized',
        reason: 'точного совпадения в API нет',
      };
    return {
      team: team,
      row: row,
      raw: rawNames[i],
      nickname: found.nickname || name,
      accountId: found.account_id,
      status: 'trusted',
    };
  });
}

// Агрегаты команд по доверенным игрокам. statsById: account_id -> {winrate, avgDamage, battles}.
function teamStrength(resolved, statsById) {
  function agg(team) {
    const list = resolved.filter(function (r) {
      return r.team === team && r.status === 'trusted' && statsById[r.accountId];
    });
    if (!list.length) return { trusted: 0, avgWinrate: null, avgDamage: null };
    let wr = 0,
      dmg = 0;
    list.forEach(function (r) {
      wr += Number(statsById[r.accountId].winrate) || 0;
      dmg += Number(statsById[r.accountId].avgDamage) || 0;
    });
    return {
      trusted: list.length,
      avgWinrate: +(wr / list.length).toFixed(1),
      avgDamage: Math.round(dmg / list.length),
    };
  }
  const ally = agg('ally'),
    enemy = agg('enemy');
  let verdict = 'недостаточно данных';
  if (ally.avgWinrate != null && enemy.avgWinrate != null) {
    const d = ally.avgWinrate - enemy.avgWinrate;
    verdict =
      d >= 2
        ? 'своя команда сильнее'
        : d <= -2
          ? 'команда противника сильнее'
          : 'команды примерно равны';
  }
  return { ally: ally, enemy: enemy, verdict: verdict };
}

// Главный конвейер. ocr(imagePath, geometry) — внешняя функция движка:
// возвращает {names: string[14]} (порядок: 7 своих, 7 чужих) или бросает.
// lookup(nickname) — синхронный поиск точного ника (через WG account/list
// с type=exact + сверка, кэш — на стороне main). fetchStats(ids) —
// асинхронный запрос статистики доверенных игроков.
async function scanBattleScreenshot(opts) {
  opts = opts || {};
  if (!opts.imagePath)
    return {
      ok: false,
      reason: 'no-image',
      message: 'Выбери скриншот экрана загрузки боя (PNG/JPG).',
    };
  if (typeof opts.ocr !== 'function') {
    return {
      ok: false,
      reason: 'ocr-not-installed',
      message:
        'OCR-движок не установлен. Установи tesseract.js (MIT): npm install tesseract.js — и передай его как ocr-функцию (см. WIRING). Скриншот никуда не отправляется, распознавание локальное.',
    };
  }
  let ocrOut;
  try {
    ocrOut = await opts.ocr(
      opts.imagePath,
      rosterGeometry(opts.width || 1920, opts.height || 1080, !!opts.compact),
    );
  } catch (e) {
    return {
      ok: false,
      reason: 'ocr-failed',
      message: 'OCR не смог прочитать скриншот: ' + ((e && e.message) || e),
    };
  }
  const names = (ocrOut && ocrOut.names) || [];
  if (names.length < 14)
    return {
      ok: false,
      reason: 'bad-geometry',
      message:
        'OCR вернул меньше 14 строк (' +
        names.length +
        ') — скриншот не похож на экран загрузки 7×7.',
    };
  const resolved = resolveNicknames(
    names,
    opts.lookup ||
      function () {
        return null;
      },
  );
  const trustedIds = resolved
    .filter(function (r) {
      return r.status === 'trusted';
    })
    .map(function (r) {
      return r.accountId;
    });
  let statsById = {};
  if (trustedIds.length && typeof opts.fetchStats === 'function') {
    try {
      statsById = (await opts.fetchStats(trustedIds)) || {};
    } catch (e) {
      statsById = {};
    }
  }
  const players = resolved.map(function (r) {
    const st = (r.accountId != null && statsById[r.accountId]) || null;
    return {
      team: r.team,
      row: r.row,
      nickname: r.nickname,
      status: r.status,
      reason: r.reason || null,
      winrate: st ? st.winrate : null,
      avgDamage: st ? st.avgDamage : null,
      battles: st ? st.battles : null,
    };
  });
  return {
    ok: true,
    players: players,
    strength: teamStrength(resolved, statsById),
    trustedCount: trustedIds.length,
    totalRows: 14,
  };
}

// 2.2.8 (П1, №8): порядок имён для resolveNicknames — сначала 7 своих
// (левая колонка сверху вниз), потом 7 чужих. ocrEngine в main.js раньше
// собирал построчно (левая, правая, левая, правая...) — команды в
// результате перемешивались. Эта функция — единственный контракт порядка.
function orderRosterNames(leftNames, rightNames) {
  const left = Array.isArray(leftNames) ? leftNames.slice(0, 7) : [];
  const right = Array.isArray(rightNames) ? rightNames.slice(0, 7) : [];
  while (left.length < 7) left.push('');
  while (right.length < 7) right.push('');
  return left.concat(right);
}

// Фундамент парсинга состава из сырого текста OCR (когда движок отдаёт
// весь экран одним текстом, а не по ячейкам): строки с клан-тегом или
// правдоподобным ником, максимум 14, порядок как в тексте. Сомнительные
// строки отбрасываются, а не чинятся догадками.
function parseRosterLines(text) {
  const out = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach(function (line) {
      if (out.length >= 14) return;
      const clean = cleanNickname(line);
      // Ник в Blitz — латиница/цифры/_/-: кириллический мусор OCR не ник.
      if (isPlausibleNickname(clean) && /^[A-Za-z0-9_-]+$/.test(clean)) out.push(clean);
    });
  return out;
}

// Предобработка/параметры OCR (№2): ники — одна строка латиницы/цифр,
// поэтому PSM single-line и белый список символов честнее полного
// словаря: меньше мусорных букв в никах. Применяет main.js через
// worker.setParameters; здесь только контракт, чтобы тестировалось.
const OCR_PARAMS = {
  tessedit_pageseg_mode: '7', // одна текстовая строка
  tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-[]',
  preserve_interword_spaces: '0',
};

module.exports = {
  rosterGeometry: rosterGeometry,
  orderRosterNames: orderRosterNames,
  parseRosterLines: parseRosterLines,
  OCR_PARAMS: OCR_PARAMS,
  cleanNickname: cleanNickname,
  isPlausibleNickname: isPlausibleNickname,
  resolveNicknames: resolveNicknames,
  teamStrength: teamStrength,
  scanBattleScreenshot: scanBattleScreenshot,
};
