// popup-card.js — 2.2.7 пакет 4 (п.9–10): шаблоны попапа после боя и
// карточка сессии PNG. Чистая логика без Electron: main.js только
// wiring (окно тоста, буфер обмена, диалог сохранения).
//
// Честные определения (API Wargaming не отдаёт ни рекорды за бой, ни
// танк одного боя):
// - «рекорд» = урон одиночного боя выше максимума, который приложение
//   само наблюдало (maxBattleDamage / журнал боёв), ЛИБО выше всех
//   предыдущих одиночных боёв текущей сессии по журналу. Подпись в
//   попапе называет, какой именно рекорд побит; «рекорд карьеры» не
//   обещаем — настоящий карьерный максимум API не публикует.
// - «серия ≥3» = текущая серия побед по журналу (Celebrate.
//   currentWinStreak: агрегаты «k боёв» серию обрывают — порядок
//   внутри агрегата неизвестен).
// - лучший танк сессии = по среднему урону среди танков сессии
//   (tracking-строки API; если их нет — ручные записи с названием
//   танка). Нет данных — null, карточка честно пишет, что танк не
//   определён, а не выдумывает.
const POPUP_TEMPLATES = ['always', 'win', 'record', 'streak', 'off'];
const POPUP_POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'widget-display'];
const POPUP_DURATION_MIN = 3;
const POPUP_DURATION_MAX = 15;
const POPUP_DURATION_DEFAULT = 6;
// 2.2.8: 0 = «не закрывать сам» (заказ пользователя 12.12.2026).
// Варианты в UI: 3/5/8/12 с и «не закрывать сам»; старые значения
// 4/6/10/15 из store сохраняются как есть (кламп 3–15), дефолт 6.
const POPUP_DURATION_NEVER = 0;
const POPUP_DURATION_CHOICES = [3, 5, 8, 12, 0];
// Строгая цифра: число или числовая строка. null/''/false/[]/объекты
// цифрой НЕ являются (Number(null)===0, Number(false)===0,
// Number([])===0 — битый store не должен молча менять поведение,
// напр. превращать длительность в «не закрывать сам»).
function strictNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
// Неотрицательное целое-счётчик (бои/победы/медали): дробное и
// отрицательное — битые данные, а не цифра для показа.
function countInt(v) {
  const n = strictNum(v);
  return n != null && Number.isInteger(n) && n >= 0 ? n : null;
}
function cleanName(v) {
  if (typeof v !== 'string') return '';
  return stripControls(v, ' ').replace(/\s+/g, ' ').trim();
}
// Управляющие символы вырезаем по charCode (regex с ними biome
// запрещает): keepWhitespace — оставить таб/перевод строки/CR (SVG).
function stripControls(s, replacement, keepWhitespace) {
  let out = '';
  for (const ch of String(s)) {
    const code = ch.charCodeAt(0);
    // ПЛОК2-230: bidi/zero-width тоже вырезаем — U+202E в нике
    // переворачивал текст PNG-карточки.
    const isBidi =
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x2060 ||
      code === 0xfeff ||
      code === 0x061c;
    const isControl =
      isBidi ||
      ((code < 32 || code === 127) &&
        !(keepWhitespace && (code === 9 || code === 10 || code === 13)));
    out += isControl ? replacement : ch;
  }
  return out;
}
// Нормализация настроек попапа. Старый store без новых полей: шаблон
// выводится из battlePopups (выкл → 'off', иначе 'always') — поведение
// существующих пользователей не меняется, настройки не сбрасываются.
function normalizePopupSettings(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  let template = POPUP_TEMPLATES.includes(s.popupTemplate) ? s.popupTemplate : null;
  if (s.battlePopups === false) template = 'off';
  if (!template) template = 'always';
  const position = POPUP_POSITIONS.includes(s.popupPosition) ? s.popupPosition : 'bottom-right';
  // «Не закрывать сам» — только настоящий числовой 0 из UI. null/''/
  // false/'0'/[] — битый store: дефолт 6, а не вечный попап.
  const rawDur = s.popupDurationSec;
  let durationSec;
  if (rawDur === POPUP_DURATION_NEVER) {
    durationSec = POPUP_DURATION_NEVER;
  } else {
    const n = strictNum(rawDur);
    durationSec =
      n != null && n > 0
        ? Math.min(POPUP_DURATION_MAX, Math.max(POPUP_DURATION_MIN, Math.round(n)))
        : POPUP_DURATION_DEFAULT;
  }
  // 2.2.8: моделька танка и совет в попапе — отдельные выключатели,
  // по умолчанию включены; старый store без полей = включено.
  // Строка 'false' из битого store — тоже выключено, не «истина».
  const boolSetting = (v) => !(v === false || v === 'false' || v === 0 || v === '0');
  return {
    template,
    position,
    durationSec,
    model: boolSetting(s.popupModel),
    advice: boolSetting(s.popupAdvice),
  };
}
// Показывать ли попап для этого боя по шаблону. battle:
// {win: true|false|null, record, sessionRecord, winStreak, test}.
// Тестовый показ (кнопка «Проверить») — всегда: пользователь явно
// нажал проверку, даже если шаблон «выключено». Настоящий бой при
// шаблоне 'off' не показывается никогда.
function shouldShowPopup(settings, battle) {
  const b = battle && typeof battle === 'object' ? battle : {};
  if (b.test === true) return true;
  const { template } = normalizePopupSettings(settings);
  if (template === 'off') return false;
  if (template === 'always') return true;
  if (template === 'win') return b.win === true;
  if (template === 'record') return b.record === true || b.sessionRecord === true;
  if (template === 'streak') {
    // Серия побед — только на победе и только конечная целая:
    // устаревший winStreak на поражении и Infinity не показываем.
    const n = strictNum(b.winStreak);
    return b.win === true && n != null && Number.isInteger(n) && n >= 3;
  }
  return true;
}
// Позиция окна попапа в workArea дисплея. 'widget-display' здесь — тот
// же правый нижний угол: выбор дисплея делает main (дисплей виджета,
// если виджет виден, иначе основной) — честно, монитор игры по
// списку процессов определить нельзя.
function popupPosition(position, workArea, width, height, margin) {
  const src = workArea && typeof workArea === 'object' ? workArea : {};
  const wa = {
    x: strictNum(src.x) ?? 0,
    y: strictNum(src.y) ?? 0,
    width: strictNum(src.width) > 0 ? strictNum(src.width) : 1280,
    height: strictNum(src.height) > 0 ? strictNum(src.height) : 800,
  };
  // NaN/мусор в размере окна не даёт NaN-координат setPosition:
  // фолбэк — реальный размер тоста из main (452×292).
  const w = strictNum(width) > 0 ? strictNum(width) : 452;
  const h = strictNum(height) > 0 ? strictNum(height) : 292;
  const mRaw = strictNum(margin);
  const m = mRaw != null && mRaw >= 0 ? mRaw : 16;
  const left = wa.x + m;
  const right = wa.x + wa.width - w - m;
  const top = wa.y + m;
  const bottom = wa.y + wa.height - h - m;
  let out;
  if (position === 'bottom-left') out = { x: left, y: bottom };
  else if (position === 'top-right') out = { x: right, y: top };
  else if (position === 'top-left') out = { x: left, y: top };
  else out = { x: right, y: bottom }; // bottom-right и widget-display
  // ПН-4: попап не уезжает за экран даже на маленьком workArea.
  out.x = Math.min(Math.max(out.x, wa.x), Math.max(wa.x, wa.x + wa.width - w));
  out.y = Math.min(Math.max(out.y, wa.y), Math.max(wa.y, wa.y + wa.height - h));
  // setPosition ждёт целые координаты.
  out.x = Math.round(out.x);
  out.y = Math.round(out.y);
  return out;
}
// Рекорд сессии: урон боя выше всех предыдущих одиночных боёв сессии
// (prevDamages — только известные уроны одиночных боёв). Первый бой
// сессии рекордом не считается: сравнивать не с чем.
function isSessionRecord(prevDamages, damage) {
  if (!Array.isArray(prevDamages) || !prevDamages.length) return false;
  const d = strictNum(damage);
  if (d == null || d <= 0) return false;
  let max = null;
  for (const v of prevDamages) {
    const n = strictNum(v); // null/''/false цифрой не являются
    // Отрицательный/бесконечный «предыдущий урон» — битая база:
    // игнорируем, рекорд по ней не утверждаем.
    if (n != null && n >= 0 && (max == null || n > max)) max = n;
  }
  return max != null && d > max;
}
// Лучший танк сессии по среднему урону. rows — tracking-строки
// ({name, battles, wins, winrate, avgDamage}); sessionBattles — ручные
// записи ({tank, damage, win}) как запасной источник.
function bestSessionTank(rows, sessionBattles, maxBattles) {
  let best = null;
  const cap = strictNum(maxBattles);
  const consider = (cand) => {
    // Пустое имя, NaN/отрицательный/нулевой ср. урон — не кандидат:
    // такая строка не блокирует честный ручной fallback.
    if (!cand?.name || !(cand.battles > 0)) return;
    // ПAP-230: танк с боями больше всей сессии — чужая/битая строка,
    // в карточку сессии не попадает.
    if (cap != null && cap > 0 && cand.battles > cap) return;
    if (cand.avgDamage == null || !(cand.avgDamage > 0)) return;
    if (
      !best ||
      cand.avgDamage > best.avgDamage ||
      (cand.avgDamage === best.avgDamage && cand.battles > best.battles)
    )
      best = cand;
  };
  if (Array.isArray(rows)) {
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue;
      const name = cleanName(typeof r.name === 'string' ? r.name : '');
      const battles = countInt(r.battles);
      if (!name || !battles) continue;
      const avgRaw = strictNum(r.avgDamage);
      const totalRaw = strictNum(r.damage);
      // ПAP-230: avgDamage=0 при живом итоге — битое среднее, а не
      // ноль: среднее выводится из итога. Отрицательное — битая строка.
      const avgDamage =
        avgRaw != null && avgRaw > 0
          ? Math.round(avgRaw)
          : (avgRaw === 0 || avgRaw == null) && totalRaw != null && totalRaw > 0
            ? Math.round(totalRaw / battles)
            : null;
      const winsRaw = countInt(r.wins);
      const wins = winsRaw != null && winsRaw <= battles ? winsRaw : null;
      const winrate = wins != null ? +((100 * wins) / battles).toFixed(2) : null;
      consider({ name, battles, wins, winrate, avgDamage, source: 'tracking' });
    }
  }
  if (!best && Array.isArray(sessionBattles)) {
    // ПAP-230: null-прототип — танк '__proto__' не загрязняет Object.
    const byTank = Object.create(null);
    for (const b of sessionBattles) {
      if (!b || typeof b !== 'object') continue;
      const name = cleanName(typeof b.tank === 'string' ? b.tank : '');
      const dmg = strictNum(b.damage);
      if (!name || dmg == null || dmg < 0) continue;
      if (!byTank[name]) byTank[name] = { name, battles: 0, wins: 0, winsKnown: true, damage: 0 };
      byTank[name].battles += 1;
      // ПAP-230: исход не записан (win не boolean) — победы неизвестны,
      // а не выдуманные 0% винрейта.
      if (b.win === true) byTank[name].wins += 1;
      else if (b.win !== false) byTank[name].winsKnown = false;
      byTank[name].damage += dmg;
    }
    for (const name of Object.keys(byTank)) {
      const t = byTank[name];
      consider({
        name: t.name,
        battles: t.battles,
        wins: t.winsKnown ? t.wins : null,
        winrate: t.winsKnown ? +((100 * t.wins) / t.battles).toFixed(2) : null,
        avgDamage: Math.round(t.damage / t.battles),
        source: 'manual',
      });
    }
  }
  return best;
}
// Данные карточки сессии — только реальные цифры из sessionStats().
// Пустая сессия: {empty:true} — карточку с нулями не рисуем.
function sessionCardData(input) {
  const inp = input && typeof input === 'object' ? input : {};
  const ses = inp.session && typeof inp.session === 'object' ? inp.session : {};
  // Счётчики — целые: дробные бои округляем вниз, невозможный
  // винрейт (>100/отрицательный/NaN) пересчитываем из побед/боёв,
  // отрицательный урон в карточку не попадает (null, а не цифра).
  // ПAP-230: дробные бои округляем вниз, как обещает комментарий выше.
  const battlesRaw = strictNum(ses.battles);
  const battles = battlesRaw != null && battlesRaw > 0 ? Math.floor(battlesRaw) : 0;
  if (!battles) return { empty: true, battles: 0 };
  const winsRaw = countInt(ses.wins);
  const wins = winsRaw != null && winsRaw <= battles ? winsRaw : null;
  const avgRaw = strictNum(ses.avgDamage);
  const totalRaw = countInt(ses.damage);
  let avgDamage = avgRaw != null && avgRaw >= 0 ? Math.round(avgRaw) : null;
  let totalDamage = totalRaw;
  if (avgDamage != null && totalDamage != null) {
    // Средний × бои обязан сходиться с итогом (допуск на округление
    // среднего); расхождение на порядки — одна из цифр битая, обе null.
    if (Math.abs(avgDamage * battles - totalDamage) > battles) {
      avgDamage = null;
      totalDamage = null;
    }
  } else if (avgDamage == null && totalDamage != null) {
    avgDamage = Math.round(totalDamage / battles);
  }
  return {
    empty: false,
    nickname: typeof inp.nickname === 'string' ? cleanName(inp.nickname) : '',
    battles,
    wins,
    winrate: wins != null ? +((100 * wins) / battles).toFixed(2) : null,
    avgDamage,
    totalDamage,
    bestTank: bestSessionTank(inp.sessionTankRows, inp.sessionBattles, battles),
    startedAt: ses.startedAt || null,
    generatedAt: inp.generatedAt || new Date().toISOString(),
  };
}
function escXml(s) {
  return stripControls(s == null ? '' : s, '', true)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
function fmtInt(n) {
  // ПAP-230: false/''/[] — не ноль, отрицательный счётчик/урон —
  // невозможная цифра: честное «—», а не печать мусора в карточку.
  const v = strictNum(n);
  if (v == null || v < 0) return '—';
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}
function fmtPct(v) {
  const n = strictNum(v);
  if (n == null || n < 0 || n > 100) return '—';
  return n.toFixed(2).replace('.', ',') + '%';
}
function plural(n, one, few, many) {
  const a = Math.abs(Math.round(Number(n) || 0)) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function fmtDateTime(iso) {
  if (!iso) return '—';
  // ПAP-230: несуществующая дата (2026-02-30) не «перематывается»
  // Date на другой день — проверяем календарь и время явно.
  if (typeof iso === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(iso.trim());
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const day = Number(m[3]);
      const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
      const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      if (mo < 1 || mo > 12 || day < 1 || day > daysInMonth[mo - 1]) return '—';
      if (m[4] != null && (Number(m[4]) > 23 || Number(m[5]) > 59)) return '—';
      if (m[6] != null && Number(m[6]) > 59) return '—';
    }
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (x) => String(x).padStart(2, '0');
  return (
    p(d.getDate()) +
    '.' +
    p(d.getMonth() + 1) +
    '.' +
    String(d.getFullYear()).padStart(4, '0') +
    ' ' +
    p(d.getHours()) +
    ':' +
    p(d.getMinutes())
  );
}
const CARD_W = 1200;
const CARD_H = 630;
// Обрезка с многоточием до maxChars: длинная строка не уезжает за
// край карточки 1200px (шрифт 28 ≈ 15px/символ, x=64 → ≤75 симв.).
function fitText(s, maxChars) {
  const str = String(s == null ? '' : s);
  // ПЛОК2-230: режем по кодовым точкам, не по UTF-16 (lone surrogate).
  const points = [...str];
  if (points.length <= maxChars) return str;
  return (
    points
      .slice(0, Math.max(0, maxChars - 1))
      .join('')
      .trimEnd() + '…'
  );
}
// SVG карточки 1200×630 в стиле приложения: тёмная тема, оранжевый
// акцент, эмблема-щит. main рендерит SVG в скрытом окне и снимает
// PNG через capturePage. Цвета цифр — нейтральные (пороговая шкала
// винрейта приложения здесь не применяется и не переопределяется).
function renderSessionCardSvg(data) {
  const d = data && typeof data === 'object' ? data : { empty: true };
  const font = "'Segoe UI', Arial, sans-serif";
  const head =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" viewBox="0 0 ' +
    CARD_W +
    ' ' +
    CARD_H +
    '">' +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#1c2836"/><stop offset="1" stop-color="#0d141f"/></linearGradient></defs>' +
    '<rect width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" fill="url(#bg)"/>' +
    '<rect x="0" y="0" width="' +
    CARD_W +
    '" height="8" fill="#ff7a1a"/>' +
    // Эмблема: щит со звездой (свой вектор, без чужих ассетов).
    '<g transform="translate(64,52)"><path d="M40 0 L80 14 V46 C80 74 62 92 40 104 C18 92 0 74 0 46 V14 Z" fill="#16202e" stroke="#ff7a1a" stroke-width="4"/>' +
    '<path d="M40 22 L47 40 L66 40 L51 52 L56 71 L40 59 L24 71 L29 52 L14 40 L33 40 Z" fill="#ffb347"/></g>' +
    '<text x="172" y="104" font-family="' +
    font +
    '" font-size="46" font-weight="700" fill="#f5f8fc">Blitz Stats</text>' +
    '<text x="174" y="146" font-family="' +
    font +
    '" font-size="26" fill="#9aa7b5">Карточка сессии' +
    (d.nickname ? ' · ' + escXml(fitText(cleanName(String(d.nickname)), 56)) : '') +
    '</text>';
  if (d.empty) {
    return (
      head +
      '<text x="64" y="330" font-family="' +
      font +
      '" font-size="40" font-weight="700" fill="#e8edf3">В сессии пока нет боёв</text>' +
      '<text x="64" y="382" font-family="' +
      font +
      '" font-size="26" fill="#9aa7b5">Сыграйте бой — и здесь появятся реальные цифры сессии.</text>' +
      '</svg>'
    );
  }
  const stats = [
    ['Бои', fmtInt(d.battles)],
    ['Винрейт', fmtPct(d.winrate)],
    ['Ср. урон', fmtInt(d.avgDamage)],
    ['Победы', fmtInt(d.wins)],
  ];
  let blocks = '';
  stats.forEach((st, i) => {
    const x = 64 + i * 272;
    blocks +=
      '<rect x="' +
      x +
      '" y="208" width="248" height="148" rx="16" fill="#16202e" stroke="#2b3a4d"/>' +
      '<text x="' +
      (x + 24) +
      '" y="262" font-family="' +
      font +
      '" font-size="24" fill="#9aa7b5">' +
      escXml(st[0]) +
      '</text>' +
      '<text x="' +
      (x + 24) +
      '" y="326" font-family="' +
      font +
      '" font-size="54" font-weight="700" fill="#f5f8fc">' +
      escXml(st[1]) +
      '</text>';
  });
  const bt = d.bestTank;
  let tankLine;
  let tankStatsLine = '';
  if (bt) {
    // Две строки: имя целиком и цифры отдельно — одна строка с
    // длинным именем уезжала за 1200px. Каждая строка ≤75 символов
    // (шрифт 28 ≈ 15px/символ при x=64).
    tankLine = fitText('Лучший танк сессии: ' + cleanName(String(bt.name || '')), 75);
    tankStatsLine = fitText(
      'По ср. урону: ' +
        fmtInt(bt.battles) +
        ' ' +
        plural(bt.battles, 'бой', 'боя', 'боёв') +
        ' · винрейт ' +
        fmtPct(bt.winrate) +
        ' · ср. урон ' +
        fmtInt(bt.avgDamage),
      75,
    );
  } else {
    tankLine = 'Лучший танк сессии не определён: нет данных по танкам.';
  }
  return (
    head +
    blocks +
    '<text x="64" y="420" font-family="' +
    font +
    '" font-size="28" fill="#e8edf3">' +
    escXml(tankLine) +
    '</text>' +
    (tankStatsLine
      ? '<text x="64" y="458" font-family="' +
        font +
        '" font-size="24" fill="#9aa7b5">' +
        escXml(tankStatsLine) +
        '</text>'
      : '') +
    '<text x="64" y="512" font-family="' +
    font +
    '" font-size="24" fill="#9aa7b5">Всего урона за сессию: ' +
    fmtInt(d.totalDamage) +
    '</text>' +
    '<text x="64" y="566" font-family="' +
    font +
    '" font-size="22" fill="#6b7a8c">Сессия с ' +
    escXml(fmtDateTime(d.startedAt)) +
    ' · сформировано ' +
    escXml(fmtDateTime(d.generatedAt)) +
    '</text>' +
    '</svg>'
  );
}
// 2.2.8: какой танк сыграл бой — по диффу tanks/stats против прошлого
// снимка. Честно только при ровно одном кандидате с приростом ровно
// в 1 бой: агрегат, несколько кандидатов или нет снимка — null
// (танк и знак не выдумываем). Знак: before из прошлого снимка,
// after из текущего; gained — знак вырос именно за этот бой.
// API отдал 0 — знака нет, даже если в игре он есть.
function identifyBattleTank(prevTanks, curTanks) {
  if (!prevTanks || typeof prevTanks !== 'object') return null;
  if (!curTanks || typeof curTanks !== 'object') return null;
  // Неконсистентный снимок танк не утверждает: нечисловой id,
  // дробные/отрицательные бои, отрицательная дельта у любого танка.
  for (const id of Object.keys(prevTanks).concat(Object.keys(curTanks))) {
    if (!/^[1-9]\d{0,15}$/.test(id)) return null;
  }
  for (const id of Object.keys(prevTanks)) {
    if (!Object.hasOwn(curTanks, id)) return null;
  }
  const cand = [];
  for (const id of Object.keys(curTanks)) {
    // ПAP-230: битая запись снимка (null/не-объект) в любом из
    // снимков — танк не утверждаем, а не считаем её нулём боёв.
    if (!curTanks[id] || typeof curTanks[id] !== 'object') return null;
    if (Object.hasOwn(prevTanks, id) && (!prevTanks[id] || typeof prevTanks[id] !== 'object'))
      return null;
    const cur = curTanks[id];
    const prevKnown = Object.hasOwn(prevTanks, id);
    const prev = prevKnown ? prevTanks[id] : { battles: 0, mastery: null };
    const curBattles = countInt(cur.battles);
    const prevBattles = countInt(prev.battles);
    if (curBattles == null || prevBattles == null) return null;
    const db = curBattles - prevBattles;
    if (db === 1) cand.push({ id, cur, prev, prevKnown: !!prevKnown });
    else if (db !== 0) return null; // агрегат (>1) или откат (<0) — не один бой
  }
  if (cand.length !== 1) return null;
  const { id, cur, prev, prevKnown } = cand[0];
  const validM = (v) => {
    const n = strictNum(v);
    return n != null && Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
  };
  // ПТОЧ: mark вне 0–4 — не Мастер (показываем 0). А валидный откат
  // знака 4→3 невозможен: снимок противоречив, танк не утверждаем.
  const beforeRaw = validM(prev.mastery);
  const afterRaw = validM(cur.mastery);
  if (beforeRaw != null && afterRaw != null && afterRaw < beforeRaw) return null;
  // Танки в прошлом снимке были, а этого не было — база знака
  // неизвестна: не «0 → Мастер за бой». Пустой прошлый снимок —
  // честный ноль (первый танк аккаунта).
  const baselineKnown = prevKnown || Object.keys(prevTanks).length === 0;
  // ПAP-230: знак отсутствует/бит в снимке — неизвестен (null), а не
  // выдуманный 0. Ноль честен только для танка, которого в пустом
  // прошлом снимке ещё не было.
  const masteryBefore = !baselineKnown
    ? null
    : beforeRaw != null
      ? beforeRaw
      : prevKnown
        ? null
        : 0;
  const masteryAfter = afterRaw;
  return {
    tankId: Number(id),
    masteryBefore,
    masteryAfter,
    masteryGained:
      masteryAfter != null &&
      ((masteryBefore != null && beforeRaw != null) || (baselineKnown && !prevKnown))
        ? masteryAfter > (masteryBefore ?? 0)
        : false,
  };
}
// 2.2.8: медали именно за этот бой — прирост счётчиков
// account/achievements против прошлого списка. Нет прошлого снимка
// (первая загрузка) — пусто: все медали pre-existing, не «за бой».
// Знаки классности сюда не попадают: у них своя иконка и иерархия.
function medalsGained(prevList, curList) {
  if (!Array.isArray(prevList) || !prevList.length) return [];
  if (!Array.isArray(curList)) return [];
  // ПAP-230: null-прототип — медаль 'constructor' считается честно.
  const prev = Object.create(null);
  for (const a of prevList) {
    if (!a || a.id == null) continue;
    const id = String(a.id);
    const c = countInt(a.count);
    // Битый счётчик в прошлом снимке: прирост по этой медали не
    // утверждаем (null-маркер), а не считаем от нуля.
    if (c == null) prev[id] = null;
    else if (prev[id] == null && id in prev) continue;
    else prev[id] = Math.max(prev[id] || 0, c);
  }
  const seen = new Set();
  const out = [];
  for (const a of curList) {
    if (!a || a.id == null) continue;
    const id = String(a.id);
    if (seen.has(id)) continue; // дубли id в cur — одна медаль
    seen.add(id);
    if (id.indexOf('markOfMastery') === 0) continue;
    const cur = countInt(a.count); // дробный счётчик — битые данные
    if (cur == null) continue;
    let gained;
    if (!(id in prev)) {
      // Медали не было в прошлом снимке: за один бой честен только
      // первый экземпляр (count=1). count=5 — снимок неполон,
      // «+5 за бой» не выдумываем.
      if (cur !== 1) continue;
      gained = 1;
    } else {
      if (prev[id] == null) continue;
      gained = cur - prev[id];
      // +98 одной медали за бой — неполный прошлый снимок, не бой.
      if (gained <= 0 || gained > 10) continue;
    }
    // ПAP-230: картинка — только непустая строка; объект в image
    // ронял тост, а не показывал медаль без иконки.
    const image = [a.imageBig, a.image, a.fbImage].find(
      (v) => typeof v === 'string' && v.trim() !== '',
    );
    out.push({
      id,
      name: cleanName(typeof a.name === 'string' ? a.name : '') || id,
      image: image || null,
      gained,
    });
  }
  return out.slice(0, 6);
}
// 2.2.8: серия побед/поражений по журналу одиночных боёв (агрегат
// серию обрывает — порядок внутри него неизвестен). n<2 — серии нет.
function battleStreak(history) {
  if (!Array.isArray(history) || !history.length) return null;
  // wins/battles строкой ('1') — как в Celebrate: через strictNum,
  // но только ровно 0/1 победы в ровно одном бою.
  const singleWin = (h) => {
    if (!h || typeof h !== 'object') return null;
    if (strictNum(h.battles) !== 1) return null;
    const w = strictNum(h.wins);
    return w === 1 ? true : w === 0 ? false : null;
  };
  const win = singleWin(history[history.length - 1]);
  if (win == null) return null;
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (singleWin(history[i]) !== win) break;
    n++;
  }
  return n >= 2 ? { win, n } : null;
}
// 2.2.8: прогресс дневной цели для попапа. Нет цели — null (элемента
// в попапе нет). Цель по боям приоритетнее винрейтной: полоска —
// про количество, винрейт-цель полоской честно не показать.
function dailyGoalProgress(daily, goals) {
  const d = daily && typeof daily === 'object' ? daily : {};
  const g = goals && typeof goals === 'object' ? goals : {};
  const targetBattles = strictNum(g.targetBattles);
  if (targetBattles != null && targetBattles > 0) {
    const curRaw = strictNum(d.battles);
    const cur = curRaw != null && curRaw > 0 ? Math.floor(curRaw) : 0;
    const target = Math.ceil(targetBattles); // цель — целое число боёв
    const done = cur >= target;
    return {
      kind: 'battles',
      cur,
      target,
      // ПAP-230: 996/1000 — не 100%: полоска полная только при цели.
      pct: Math.min(done ? 100 : 99, Math.round((100 * cur) / target)),
      done,
    };
  }
  const targetWinrate = strictNum(g.targetWinrate);
  const curWinrate = strictNum(d.winrate);
  if (
    targetWinrate != null &&
    targetWinrate > 0 &&
    targetWinrate <= 100 &&
    curWinrate != null &&
    curWinrate >= 0 &&
    curWinrate <= 100
  ) {
    const done = curWinrate >= targetWinrate;
    return {
      kind: 'winrate',
      cur: curWinrate,
      target: targetWinrate,
      pct: Math.min(done ? 100 : 99, Math.round((100 * curWinrate) / targetWinrate)),
      done,
    };
  }
  return null;
}
// 2.2.8: пилюли «бой против среднего игрока на этом танке».
// exp — expectedPerBattle эталонов; нет эталона/цифры боя — пилюли нет.
function vsAveragePills(battle, exp) {
  const b = battle && typeof battle === 'object' ? battle : {};
  const e = exp && typeof exp === 'object' ? exp : {};
  const out = {};
  // Эталон — конечный положительный; цифра боя — неотрицательная,
  // фраги целые. Infinity/отрицательное/дробные фраги — пилюли нет.
  const dmg = strictNum(b.damage);
  const expDmg = strictNum(e.damage);
  if (dmg != null && dmg >= 0 && expDmg != null && expDmg > 0)
    out.damage = Math.round(dmg - expDmg);
  const frags = countInt(b.frags);
  const expFrags = strictNum(e.frags);
  if (frags != null && expFrags != null && expFrags > 0) out.frags = +(frags - expFrags).toFixed(2);
  const xp = strictNum(b.xp);
  const expXp = strictNum(e.xp);
  if (xp != null && xp >= 0 && expXp != null && expXp > 0) out.xp = Math.round(xp - expXp);
  return out;
}

module.exports = {
  POPUP_TEMPLATES,
  POPUP_POSITIONS,
  POPUP_DURATION_MIN,
  POPUP_DURATION_MAX,
  POPUP_DURATION_DEFAULT,
  POPUP_DURATION_NEVER,
  POPUP_DURATION_CHOICES,
  CARD_W,
  CARD_H,
  normalizePopupSettings,
  shouldShowPopup,
  popupPosition,
  isSessionRecord,
  bestSessionTank,
  sessionCardData,
  renderSessionCardSvg,
  identifyBattleTank,
  medalsGained,
  battleStreak,
  dailyGoalProgress,
  vsAveragePills,
};
