// popup-card-core.js — карточка сессии (распил порция 20): очистка имён, лучший танк и данные карточки, форматтеры и SVG 1200×630. Дословно из popup-card.js; публичный API прежний — реэкспорт оттуда (===), настройки/шаблон попапа и разбор боя остались в popup-card.js.
// biome-ignore format: компактно (модуль и до фронта >600 строк, П28MV28-MV02)
const { strictNumLoose: strictNum, countInt, safeGet, parseWinBool, scrubSecretText } = require('./obs-card.js'); // П28MV28-MV02
function cleanName(v) {
  if (typeof v !== 'string') return '';
  // JP29-230: невидимый префикс не съедает ник — читаем чанками, пока не наберётся 512 видимых символов (IJ12: дальше не сканируем).
  let out = '';
  // KR01-230: следующий чанк стартует с фактического end: пара суррогатов на границе 4096 не теряет emoji.
  for (let i = 0; i < v.length && [...out].length < 512; ) {
    let end = Math.min(v.length, i + 4096);
    const c = v.charCodeAt(end - 1);
    if (end < v.length && c >= 0xd800 && c <= 0xdbff) end -= 1;
    if (end === i) end = Math.min(v.length, i + 1);
    out += stripControls(v.slice(i, end), ' ');
    i = end;
  }
  return [...scrubSecretText(out.replace(/\s+/g, ' ').trim())].slice(0, 512).join(''); // П28MV28-MV02: секрет в нике/танке не едет в карточку сессии
}
// Управляющие символы вырезаем по charCode (regex с ними biome запрещает): keepWhitespace — оставить таб/перевод строки/CR (SVG).
function stripControls(s, replacement, keepWhitespace) {
  // ПЛОК2/GI14/IJ07/CT12/JP21/GL09/KR02-230: bidi/zero-width/C1/tag/ lone surrogate/VS/невидимки/нонхарактеры вырезаем.
  const ranges = [
    [0x200b, 0x200f],
    [0x202a, 0x202e],
    [0x2060, 0x206f],
    [0x180b, 0x180f],
    [0xfe00, 0xfe0f],
    [0xd800, 0xdfff],
    [0xe0000, 0xe007f],
    [0xfdd0, 0xfdef],
    [0xe0100, 0xe01ef],
    [0xfff0, 0xfffb],
    [0x1d173, 0x1d182],
  ];
  const singles = [
    0xfeff, 0x061c, 0x061d, 0x3164, 0x2800, 0x034f, 0x115f, 0x1160, 0xffa0, 0xfffe, 0xffff, 0x00ad,
    0x17b4, 0x17b5,
  ];
  let out = '';
  for (const ch of String(s)) {
    const code = ch.codePointAt(0);
    const isBidi =
      ranges.some(([lo, hi]) => code >= lo && code <= hi) ||
      singles.includes(code) ||
      code % 0x10000 >= 0xfffe;
    const isControl =
      (code < 32 || (code >= 127 && code <= 159)) &&
      !(keepWhitespace && (code === 9 || code === 10 || code === 13));
    // IJ07-230: невидимка вырезается, не становится пробелом в имени.
    out += isBidi ? '' : isControl ? replacement : ch;
  }
  return out;
}
// KS02-230: каноническая идентичность боя: ' 1 '/'01'/'1.0'/1 — один бой.
// П28JJ-ZT07: канон как normId session-core230 — bigint и hex/bin/oct тот же бой, экспонента точна строками.
// biome-ignore format: компактно (модуль и до фронта >600 строк)
function canonicalBattleId(idRaw) {
  if (typeof idRaw === 'bigint') return idRaw > 0n ? 'n:' + idRaw.toString() : null; // ПDH0759D16-YB02 0/отрицательный — не идентичность
  const t = typeof idRaw === 'string' ? idRaw.trim() : typeof idRaw === 'number' && Number.isFinite(idRaw) ? String(idRaw) : '';
  if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; // ПDH0759D16-YB02 placeholder-метка — не идентичность, как normId
  try {
    if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) { const rn = BigInt(t.replace(/^[+-]/, '')); return t[0] !== '-' && rn > 0n ? 'n:' + rn.toString() : null; }
    if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */
    if (/^[+-]?\d+(?:\.0*)?$/.test(t)) { const rn = BigInt(t.replace(/\.0*$/, '')); return rn > 0n ? 'n:' + rn.toString() : null; }
  } catch (e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }
  const em = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
  if (em) { const fr = em[3] != null ? em[3] : em[4] || ''; const dg = ((em[2] || '') + fr).replace(/^0+/, ''); const sh = Number(em[5]) - fr.length;
    if (!dg || em[1] === '-') return null; if (sh <= 10000) { if (sh >= 0) return 'n:' + dg + '0'.repeat(sh); const cut = dg.length + sh; if (cut > 0 && /^0*$/.test(dg.slice(cut))) return 'n:' + dg.slice(0, cut); } }
  if (/^-(\d+(\.\d*)?|\.\d+)$/.test(t)) return null; // ПDH0759D16-YB02 отрицательное число — не идентичность
  return 's:' + t; // П28OM28DH-OM05 нецелое/подтекание в Number — строковая идентичность, не n:0 и не округление
}
// DH1719-LQ05: неполный числитель не округляется в ровно 100/0 (класс FP04/GR08, как pctExact).
function pctCard(wins, battles) {
  /* П26EH-UR05: точное half-up по целым счётчикам (BigInt), как
     honestPct/pctExact; float toFixed половину сотой уводил вниз. */
  const v =
    Number.isSafeInteger(wins) && Number.isSafeInteger(battles) && battles > 0
      ? Number((10000n * BigInt(wins) * 2n + BigInt(battles)) / (2n * BigInt(battles))) / 100
      : +((100 * wins) / battles).toFixed(2);
  return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v;
}
function tankIdInfoZEE(row) {
  const a = canonicalBattleId(safeGet(row, 'tankId'));
  const b = canonicalBattleId(safeGet(row, 'tank_id'));
  const conflict = !!(a && b && a !== b);
  return {
    key: conflict ? null : a || b,
    raw: conflict ? null : a ? safeGet(row, 'tankId') : safeGet(row, 'tank_id'),
    conflict,
  };
} /* DH1429D16-ZEE01/ZEE02 обе формы id танка: конфликт — карантин, tank_id — тот же танк, что tankId */
function candFromAgg(t, source) {
  return {
    name: t.name,
    tankId: t.tankId != null ? t.tankId : null, // П29RW29-RW06
    battles: t.battles,
    wins: t.winsKnown ? t.wins : null,
    winrate: t.winsKnown ? pctCard(t.wins, t.battles) : null, // DH1719-LQ05
    avgDamage: Math.round(t.damage / t.battles),
    source,
  };
}
// Лучший танк сессии по среднему урону. rows — tracking-строки ({name, battles, wins, winrate, avgDamage}); sessionBattles — ручные записи ({tank, damage, win}) как запасной источник.
function bestSessionTank(rows, sessionBattles, maxBattles) {
  const canonTankZKY = (v) =>
    v
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/[а-яёіїєґ]/g, (ch) =>
        ch in
        {
          а: 'a',
          б: 'b',
          в: 'v',
          г: 'g',
          д: 'd',
          е: 'e',
          ё: 'e',
          ж: 'zh',
          з: 'z',
          и: 'i',
          й: 'y',
          к: 'k',
          л: 'l',
          м: 'm',
          н: 'n',
          о: 'o',
          п: 'p',
          р: 'r',
          с: 's',
          т: 't',
          у: 'u',
          ф: 'f',
          х: 'kh',
          ц: 'ts',
          ч: 'ch',
          ш: 'sh',
          щ: 'shch',
          ъ: '',
          ы: 'y',
          ь: '',
          э: 'e',
          ю: 'yu',
          я: 'ya',
          і: 'i',
          ї: 'yi',
          є: 'ye',
          ґ: 'g',
        }
          ? {
              а: 'a',
              б: 'b',
              в: 'v',
              г: 'g',
              д: 'd',
              е: 'e',
              ё: 'e',
              ж: 'zh',
              з: 'z',
              и: 'i',
              й: 'y',
              к: 'k',
              л: 'l',
              м: 'm',
              н: 'n',
              о: 'o',
              п: 'p',
              р: 'r',
              с: 's',
              т: 't',
              у: 'u',
              ф: 'f',
              х: 'kh',
              ц: 'ts',
              ч: 'ch',
              ш: 'sh',
              щ: 'shch',
              ъ: '',
              ы: 'y',
              ь: '',
              э: 'e',
              ю: 'yu',
              я: 'ya',
              і: 'i',
              ї: 'yi',
              є: 'ye',
              ґ: 'g',
            }[ch]
          : ch,
      )
      .replace(/[\s\-._()]+/g, '')
      .replace(/^obekt(?=\d)/, 'object')
      .replace(/^ob(?=\d)/, 'obj'); /* DH0026D17-ZKY08 транслит-канон танка, как session-core230 */
  let best = null;
  let bestRawAvg = null; // JP28-230: сравнение по неокруглённому среднему
  const cap = strictNum(maxBattles);
  const consider = (cand, rawAvg) => {
    // Пустое имя, NaN/отрицательный/нулевой ср. урон — не кандидат: такая строка не блокирует честный ручной fallback.
    if (!cand?.name || !(cand.battles > 0)) return;
    // ПAP-230: танк с боями больше всей сессии — чужая/битая строка, в карточку сессии не попадает. KR03-230: cap=0/отрицательный — кандидатов нет, а не «без капа».
    if (cap != null && cand.battles > cap) return;
    // FB02: cap среднего — не ниже cap одного боя при 1 бое (40000 честен).
    const avgCap = Math.max(20000, 50000 / cand.battles); // П28OM28DH-OM03 динамический кап, как damageCap продукта
    if (cand.avgDamage == null || !(cand.avgDamage > 0) || cand.avgDamage > avgCap) return;
    const raw = typeof rawAvg === 'number' && Number.isFinite(rawAvg) ? rawAvg : cand.avgDamage;
    if (!best || raw > bestRawAvg || (raw === bestRawAvg && cand.battles > best.battles)) {
      best = cand;
      bestRawAvg = raw;
    }
  };
  if (Array.isArray(rows)) {
    // GL20-230: дубли одного танка агрегируются (бои/победы/урон суммой), а не соревнуются как отдельные танки с завышенным средним.
    const byName = Object.create(null);
    // IJ11c-230: кап скана 10000 строк; IJ13a: name читается один раз.
    for (let i = 0; i < Math.min(rows.length, 10000); i++) {
      const r = safeGet(rows, i);
      if (!r || typeof r !== 'object') continue;
      const nameRaw = safeGet(r, 'name');
      const name = cleanName(typeof nameRaw === 'string' ? nameRaw : '');
      const battles = countInt(safeGet(r, 'battles'));
      if (!name || !battles) continue;
      const avgRaw = strictNum(safeGet(r, 'avgDamage'));
      const totalRaw = strictNum(safeGet(r, 'damage'));
      // GL21-230: avg и total обязаны сходиться (допуск на округление среднего); противоречие — строка битая, среднее не выдумываем. avg=0/нет при живом итоге — среднее
      // выводится из итога (AP07).
      let damage = null;
      if (totalRaw != null) {
        // KR05-230: присутствующий битый total (отрицательный/дробный) — противоречие, avg не принимается вместо него.
        if (totalRaw >= 0 && Number.isInteger(totalRaw)) {
          if (avgRaw == null || avgRaw === 0) damage = totalRaw;
          else if (
            avgRaw > 0 &&
            Math.abs(avgRaw * battles - totalRaw) <=
              (Number.isInteger(avgRaw) ? battles / 2 : battles)
          )
            /* ПDH2346D16-ZKP07 целое среднее сходится с итогом в пределах бои/2 */
            damage = totalRaw;
        }
      } else if (avgRaw != null && avgRaw > 0) damage = avgRaw * battles;
      const winsRaw = countInt(safeGet(r, 'wins'));
      const wins = winsRaw != null && winsRaw <= battles ? winsRaw : null;
      // П27HK-YH10+П29RW29-RW06: агрегация по tankId, когда он задан
      // (одноимённые танки разных id не сливаются), иначе по имени.
      const tankInfo = tankIdInfoZEE(r);
      if (tankInfo.conflict) continue; /* DH1429D16-ZEE01 */
      const tankIdKey = tankInfo.key;
      const nameKey = tankIdKey
        ? 'tank:' + tankIdKey
        : 'name:' + canonTankZKY(name); /* DH0026D17-ZKY08 */
      if (!byName[nameKey])
        byName[nameKey] = {
          name,
          tankId: tankIdKey ? tankInfo.raw : null,
          battles: 0,
          wins: 0,
          winsKnown: true,
          damage: 0,
          valid: true,
        };
      const agg = byName[nameKey];
      agg.battles += battles;
      if (wins == null) agg.winsKnown = false;
      else agg.wins += wins;
      if (damage == null) agg.valid = false;
      else agg.damage += damage;
    }
    const trackingTotalZB04 = Object.keys(byName).reduce((sum, k) => sum + byName[k].battles, 0);
    if (cap == null || trackingTotalZB04 <= cap) {
      /* ПDH0806D16-ZB04 сумма строк tracking больше сессии — источник противоречив, лучший танк не утверждается */
      for (const name of Object.keys(byName)) {
        const t = byName[name];
        if (!t.valid) continue;
        consider(candFromAgg(t, 'tracking'), t.damage / t.battles);
      }
    }
  }
  if (!best && Array.isArray(sessionBattles)) {
    // ПAP-230: null-прототип — танк '__proto__' не загрязняет Object.
    const byTank = Object.create(null);
    // EF27-230: дубли одного боя по id — один бой, не два в среднем.
    // ПDH1109D15-YZ07: конфликтный дубль id исключается целиком
    // (класс dupConflict/LQ01), лучший танк порядком не утверждается.
    const manual = [];
    const sigById = new Map();
    const conflictIds = new Set();
    for (let i = 0; i < Math.min(sessionBattles.length, 10000); i++) {
      const b = safeGet(sessionBattles, i);
      if (!b || typeof b !== 'object') continue;
      const bid = canonicalBattleId(safeGet(b, 'id')); // GL13/IJ03c-230
      const tankRaw = safeGet(b, 'tank');
      const name = cleanName(typeof tankRaw === 'string' ? tankRaw : '');
      const dmg = strictNum(safeGet(b, 'damage'));
      // GL03-230: ничья (result:'draw') — известный исход без победы, в знаменателе винрейта; конфликт win/result — исход неизвестен.
      const resultRaw = safeGet(b, 'result');
      const res = typeof resultRaw === 'string' ? resultRaw.trim().toLowerCase() : null;
      const winBool = parseWinBool(safeGet(b, 'win')); // IJ02c-230
      // KR04-230: draw + win:false — согласованная ничья, конфликт — win:true.
      const winSignal =
        winBool === true ||
        [
          'win',
          'wins',
          'won',
          'victory',
          'победа',
          'победы',
          'побед',
          'победил',
          'выиграл',
          'перемога',
          'перемоги',
          'перемог',
          'виграв',
        ].includes(res) /* DH0026D17-ZKY02 словарь исхода ядра */;
      const lossSignal =
        winBool === false ||
        [
          'loss',
          'losses',
          'defeat',
          'lost',
          'lose',
          'поражение',
          'поражения',
          'поражений',
          'проиграл',
          'поразка',
          'поразки',
          'поразок',
          'програв',
        ].includes(res) /* DH0026D17-ZKY02 */;
      const outcome =
        ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(res) &&
        !winSignal /* DH0026D17-ZKY02 */
          ? 'draw'
          : winSignal &&
              !lossSignal &&
              !['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(
                res,
              ) /* DH0026D17-ZKY02 */
            ? 'win'
            : lossSignal &&
                !winSignal &&
                !['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(
                  res,
                ) /* DH0026D17-ZKY02 */
              ? 'loss'
              : null;
      if (bid) {
        const sig = [
          canonTankZKY(name),
          dmg,
          outcome,
          /* DH0026D17-ZKY08 */ tankIdInfoZEE(b).conflict ? 'conflict' : tankIdInfoZEE(b).key || '',
        ].join(
          '|',
        ); /* DH1429D16-ZEE03 подпись дубля по обеим формам id */ /* ПDH0806D16-ZB03 tankId в подписи конфликтного дубля: разный tankId — конфликт, порядок не решает */
        if (sigById.has(bid) && sigById.get(bid) !== sig) conflictIds.add(bid);
        else sigById.set(bid, sig);
      }
      manual.push({ bid, name, dmg, outcome, tankInfo: tankIdInfoZEE(b) }); /* DH1429D16-ZEE03 */ // П29RW29-RW06 sweep ручного пути
    }
    const seenBattleIds = new Set();
    for (const { bid, name, dmg, outcome, tankInfo } of manual) {
      if (bid) {
        if (conflictIds.has(bid) || seenBattleIds.has(bid)) continue;
        seenBattleIds.add(bid);
      }
      // DG32-230: невозможный урон боя не усредняется в лучший танк.
      if (!name || dmg == null || !Number.isInteger(dmg) || dmg < 0 || dmg > 50000) continue; // GL04-230; YZ09 кап боя 50000
      if (tankInfo.conflict) continue; /* DH1429D16-ZEE03 конфликт форм id боя — карантин */
      const tankIdKey = tankInfo.key;
      const tankKey = tankIdKey
        ? 'tank:' + tankIdKey
        : 'name:' + canonTankZKY(name); /* DH0026D17-ZKY08 */
      if (!byTank[tankKey])
        byTank[tankKey] = {
          name,
          tankId: tankIdKey ? tankInfo.raw : null,
          battles: 0,
          wins: 0,
          winsKnown: true,
          damage: 0,
        };
      byTank[tankKey].battles += 1;
      if (outcome === 'win') byTank[tankKey].wins += 1;
      else if (outcome == null) byTank[tankKey].winsKnown = false;
      byTank[tankKey].damage += dmg;
    }
    const manualTotalZB04 = Object.keys(byTank).reduce((sum, k) => sum + byTank[k].battles, 0);
    if (cap == null || manualTotalZB04 <= cap) {
      /* ПDH0806D16-ZB04 sweep ручного пути: сумма боёв по танкам больше сессии — тот же противоречивый источник */
      for (const name of Object.keys(byTank)) {
        const t = byTank[name];
        consider(candFromAgg(t, 'manual'), t.damage / t.battles);
      }
    }
  }
  return best;
}
// KS09/KR07-230: одна проверка дат: строка/epoch, не древнее 2010, не будущее.
function cardDateOk(v) {
  if ((typeof v !== 'string' && typeof v !== 'number') || (typeof v === 'number' && !(v > 0)))
    return false;
  /* П27IQ-ZH05: ISO-строка с временем обязана нести зону в реальных
     пределах (+14:00..-12:00), как strictIsoMs рядом: наивное время и
     +14:01 — не момент, зависящий от зоны процесса. */
  if (typeof v === 'string') {
    const iso =
      /^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
        v.trim(),
      );
    if (iso) {
      if (+iso[1] > 23 || +iso[2] > 59 || (iso[3] !== undefined && +iso[3] > 59)) return false;
      if (iso[4] === undefined) return false;
      if (iso[4] !== 'Z') {
        const off = /^([+-])(\d{2}):?(\d{2})$/.exec(iso[4]);
        const mins = +off[2] * 60 + +off[3];
        if (+off[3] > 59 || mins > (off[1] === '+' ? 840 : 720)) return false;
      }
    }
  }
  if (fmtDateTime(v) === '—') return false;
  // П26EA-TU03: строковый epoch — тот же момент, что числовой:
  // '0' и отрицательный не печатают 1970/1914, секунды не 1970.
  const ms =
    typeof v === 'number'
      ? v < 100000000000
        ? v * 1000
        : v
      : /^-?\d+(?:\.\d+)?$/.test(v.trim())
        ? (() => {
            const n = Number(v.trim());
            return n > 0 ? (n < 100000000000 ? n * 1000 : n) : NaN;
          })()
        : Date.parse(v);
  return Number.isFinite(ms) && ms >= Date.UTC(2010, 0, 1) && ms <= Date.now() + 300000;
}
// Данные карточки сессии — только реальные цифры из sessionStats(). Пустая сессия: {empty:true} — карточку с нулями не рисуем.
function sessionCardData(input) {
  const inp = input && typeof input === 'object' ? input : {};
  const sesRaw = safeGet(inp, 'session'); // GL18-230
  const ses = sesRaw && typeof sesRaw === 'object' ? sesRaw : {};
  // Счётчики — целые: дробные/отрицательные бои — битые данные (null, а не округление вниз), невозможный винрейт (>100/отрицательный/NaN) пересчитываем из побед/боёв, отрицательный урон в карточку не попадает
  // (null, а не цифра).
  const battlesRaw = strictNum(safeGet(ses, 'battles'));
  // IJ12-230: ник карточки — максимум 80 символов, снимок один раз.
  const nicknameRaw = safeGet(inp, 'nickname');
  const nickname =
    typeof nicknameRaw === 'string' ? [...cleanName(nicknameRaw)].slice(0, 80).join('') : '';
  // CT13/CT14-230: абсурдные бои — null; мусорный generatedAt — null.
  const generatedRaw = safeGet(inp, 'generatedAt');
  const generatedAt =
    generatedRaw === undefined
      ? new Date().toISOString()
      : cardDateOk(generatedRaw)
        ? generatedRaw
        : null;
  if (
    battlesRaw != null &&
    (battlesRaw > 100000 || battlesRaw < 0 || !Number.isInteger(battlesRaw))
  ) {
    /* DH1206D16-ZCG04 дробный счётчик боёв — честный null карточки, не floor */
    return {
      empty: false,
      nickname,
      battles: null,
      wins: null,
      winrate: null,
      avgDamage: null,
      totalDamage: null,
      bestTank: null,
      startedAt: null,
      generatedAt,
    };
  }
  const battles =
    battlesRaw != null && battlesRaw > 0
      ? battlesRaw
      : 0; /* DH1206D16-ZCG04 целое гарантировано веткой выше */
  if (!battles) return { empty: true, battles: 0 };
  const winsRaw = countInt(safeGet(ses, 'wins'));
  const lossesZCG = countInt(safeGet(ses, 'losses')),
    drawsZCG = countInt(safeGet(ses, 'draws'));
  const outcomeBadZCG =
    (safeGet(ses, 'losses') != null && safeGet(ses, 'losses') !== '' && lossesZCG == null) ||
    (safeGet(ses, 'draws') != null && safeGet(ses, 'draws') !== '' && drawsZCG == null) ||
    (winsRaw || 0) + (lossesZCG || 0) + (drawsZCG || 0) >
      battles; /* DH1206D16-ZCG04 совместный кап исходов карточки */
  const wins = winsRaw != null && winsRaw <= battles && !outcomeBadZCG ? winsRaw : null;
  const avgRaw = strictNum(safeGet(ses, 'avgDamage'));
  const totalPresentRaw = safeGet(ses, 'damage');
  const totalRaw = countInt(totalPresentRaw);
  const totalNumRaw = strictNum(totalPresentRaw);
  // ПBO5-230: абсурдный урон (1e15) в карточку не попадает. FB02: сессия из 1 боя с 40000 урона честна (cap боя 50000).
  const avgCap = Math.max(20000, 50000 / battles); // П28OM28DH-OM03
  let avgDamage = avgRaw != null && avgRaw >= 0 && avgRaw <= avgCap ? Math.round(avgRaw) : null;
  // GL02-230: итог, дающий среднее выше cap, невозможен так же, как названное среднее выше cap: выведенное среднее cap не обходит.
  let totalDamage = totalRaw != null && totalRaw <= avgCap * battles ? totalRaw : null;
  // KR05-230: невозможная цифра при живой второй — null/null, не замена.
  const avgBad = avgRaw != null && (avgRaw < 0 || avgRaw > avgCap);
  const totalBad =
    totalNumRaw != null &&
    (totalNumRaw < 0 || !Number.isInteger(totalNumRaw) || totalNumRaw > avgCap * battles);
  if ((avgBad && totalDamage != null) || (totalBad && avgDamage != null)) {
    avgDamage = null;
    totalDamage = null;
  } else if (avgDamage != null && totalDamage != null) {
    // Средний × бои обязан сходиться с итогом (допуск на округление среднего); расхождение на порядки — одна из цифр битая, обе null.
    if (Math.abs(avgDamage * battles - totalDamage) > battles) {
      avgDamage = null;
      totalDamage = null;
    }
  } else if (avgDamage == null && totalDamage != null) {
    avgDamage = Math.round(totalDamage / battles);
  }
  /* DH1729D16-ZFW03 лучший танк не превышает итог сессии */
  let bestTankZFW = bestSessionTank(
    safeGet(inp, 'sessionTankRows'),
    safeGet(inp, 'sessionBattles'),
    battles,
  );
  if (
    bestTankZFW &&
    totalDamage != null &&
    bestTankZFW.avgDamage != null &&
    bestTankZFW.battles != null &&
    bestTankZFW.avgDamage * bestTankZFW.battles >
      totalDamage +
        bestTankZFW.battles /
          2 /* ПDH2346D16-ZKP07 округление целого среднего даёт допуск бои/2, не бои */
  )
    bestTankZFW = null;
  return {
    empty: false,
    nickname,
    battles,
    wins,
    winrate: wins != null ? pctCard(wins, battles) : null, // DH1719-LQ05
    avgDamage,
    totalDamage,
    bestTank: bestTankZFW /* DH1729D16-ZFW03 */,
    // DG33-230: мусорный startedAt — честный null, как generatedAt. GL19-230: старт из будущего — не факт (допуск на часы 5 минут).
    startedAt: (() => {
      const v = safeGet(ses, 'startedAt');
      if (!cardDateOk(v)) return null;
      // DA11-230: старт позже формирования карточки — противоречие
      // (битый store/синк), честный null, а не печать невозможного.
      const msOf = (x) =>
        typeof x === 'number'
          ? x < 100000000000
            ? x * 1000
            : x
          : typeof x === 'string' && /^-?\d+(?:\.\d+)?$/.test(x.trim())
            ? (() => {
                const n = Number(x.trim());
                return n > 0 ? (n < 100000000000 ? n * 1000 : n) : NaN;
              })()
            : Date.parse(x); // П26EA-TU03
      const genMs = generatedAt != null ? msOf(generatedAt) : NaN;
      return Number.isFinite(genMs) && msOf(v) > genMs + 300000 ? null : v;
    })(),
    generatedAt,
  };
}
function escXml(s) {
  return stripControls(scrubSecretText(s == null ? '' : String(s)), '', true)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/`/g, '&#96;'); // RZ02 sweep
}
function fmtInt(n) {
  // ПAP-230: false/''/[] — не ноль, отрицательный счётчик/урон — невозможная цифра: честное «—», а не печать мусора в карточку.
  const v = strictNum(n);
  // CT11-230: абсурд не печатается как 1e+308; ПDH1659D15-NF08: малое среднее — «<1».
  if (v == null || v < 0 || v > 1e12) return '—';
  return v > 0 && v < 0.5 ? '<1' : String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}
// DG34-230: счётчик дробным не бывает: 1.5 боя — «—», не округлённые 2.
function fmtCountInt(n) {
  const v = strictNum(n);
  if (v == null || v < 0 || v > 1e12 || !Number.isInteger(v)) return '—';
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}
function fmtPct(v) {
  const n = strictNum(v);
  if (n == null || n < 0 || n > 100) return '—';
  // EF26-230: 99,999% — не «100,00%», 0,001% — не «0,00%».
  // ПDH0849-WO02: десятичное half-up, как экран/виджет (1,025 -> 1,03).
  const dec = n.toFixed(10);
  const dotAt = dec.indexOf('.');
  let hundredths = Number(dec.slice(0, dotAt)) * 100 + Number(dec.slice(dotAt + 1, dotAt + 3));
  if (dec[dotAt + 3] >= '5') hundredths += 1;
  let text = (hundredths / 100).toFixed(2);
  if (n < 100 && text === '100.00') text = '99.99';
  if (n > 0 && text === '0.00') text = '<0.01'; // П26DJ-RY04
  return text.replace('.', ',') + '%';
}
function plural(n, one, few, many) {
  // П23J-AZ: дробное — «1,5 боя», отрицательное по модулю, bool/мусор — many.
  if (typeof n !== 'number' || !Number.isFinite(n)) return many;
  if (!Number.isInteger(n)) return few;
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function fmtDateTime(iso) {
  // FB12: true/[]/{} — не epoch 1970; только строка или положительный epoch.
  if (typeof iso === 'number') {
    if (!Number.isFinite(iso) || iso <= 0) return '—';
  } else if (typeof iso !== 'string' || !iso.trim()) return '—';
  // П26DQ-SU01: epoch-секунды и строка epoch — тот же момент, что мс.
  let norm = iso;
  if (typeof norm === 'string' && /^-?\d+(?:\.\d+)?$/.test(norm.trim())) norm = Number(norm.trim());
  // П26EA-TU03: строковые 0/отрицательный epoch — прочерк, как числовые.
  if (typeof norm === 'number' && (!Number.isFinite(norm) || norm <= 0)) return '—';
  if (typeof norm === 'number' && norm >= 1e9 && norm < 1e11) norm *= 1000;
  // ПAP-230: несуществующая дата (2026-02-30) не «перематывается» Date на другой день — проверяем календарь и время явно.
  if (typeof norm === 'string') {
    // GI16: календарь и для YYYY/MM/DD ('2026/02/31' не переносим).
    const m = /^(\d{4})[-/.](\d{2})[-/.](\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(
      norm.trim(),
    );
    if (m) {
      const y = +m[1];
      const mo = +m[2];
      const day = +m[3];
      const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
      const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      if (mo < 1 || mo > 12 || day < 1 || day > daysInMonth[mo - 1]) return '—';
      if (m[4] != null && (+m[4] > 23 || +m[5] > 59)) return '—';
      if (m[6] != null && +m[6] > 59) return '—';
    }
    // ПDH0346D16-UN02: время только с зоной -12:00..+14:00, как
    // форматтеры рендерера/web: наивное время не читается в поясе
    // процесса, смещение +15:00 — не факт карточки. Дата-день без
    // времени остаётся календарной датой (VQ07 ниже).
    const timeM =
      /^\d{4}[-/.]\d{2}[-/.]\d{2}[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
        norm.trim(),
      );
    if (timeM) {
      if (!timeM[4]) return '—';
      if (timeM[4] !== 'Z') {
        const off = /^([+-])(\d{2}):?(\d{2})$/.exec(timeM[4]);
        if (!off || +off[3] > 59 || +off[2] * 60 + +off[3] > (off[1] === '+' ? 840 : 720))
          return '—';
      }
    } else if (!/^\d{4}[-/.]\d{2}[-/.]\d{2}$/.test(norm.trim())) return '—';
    /* DH0709D16-WQ01: словесная («Feb 31 2026») и неоднозначная
       («02/03/2026») дата свободным Date.parse фактом карточки не
       становится: только строгий ISO/дата-день/epoch, как остальные
       форматтеры exe/web. */
  }
  // П27FA-VQ07: дата без времени — локальная календарная дата при любом
  // разделителе (дефисы Date.parse трактовал как полночь UTC).
  const dateOnly =
    typeof norm === 'string' ? /^(\d{4})[-/.](\d{2})[-/.](\d{2})$/.exec(norm.trim()) : null;
  // ПDH0849-WO05: год 0–99 Date трактует как 1900-е, а мусор вне эпохи
  // игры (2010–2100) — не выдуманная дата, а «—».
  if (dateOnly && (+dateOnly[1] < 2010 || +dateOnly[1] > 2100)) return '—';
  const d = dateOnly ? new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3]) : new Date(norm);
  if (Number.isNaN(d.getTime())) return '—';
  if (d.getFullYear() < 2010 || d.getFullYear() > 2100) return '—';
  const p = (x) => String(x).padStart(2, '0');
  const day = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${String(d.getFullYear()).padStart(4, '0')}`;
  return dateOnly ? day : `${day} ${p(d.getHours())}:${p(d.getMinutes())}`; // П28LR28-LR03 дата-день без выдуманных 00:00
}
const CARD_W = 1200;
const CARD_H = 630;
// Обрезка с многоточием до maxChars: длинная строка не уезжает за край карточки 1200px (шрифт 28 ≈ 15px/символ, x=64 → ≤75 симв.).
function fitText(s, maxChars) {
  const str = String(s == null ? '' : s);
  // GI18: режем по графемам (флаг/ZWJ/combining не делятся).
  let parts;
  try {
    parts = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(str)].map(
      (x) => x.segment,
    );
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    parts = [...str];
  }
  if (parts.length <= maxChars) return str;
  return `${parts
    .slice(0, Math.max(0, maxChars - 1))
    .join('')
    .trimEnd()}…`;
}
// SVG карточки 1200×630 в стиле приложения: тёмная тема, оранжевый акцент, эмблема-щит. main рендерит SVG в скрытом окне и снимает PNG через capturePage. Цвета цифр —
// нейтральные (пороговая шкала винрейта приложения здесь не применяется и не переопределяется).
function renderSessionCardSvg(data) {
  // IJ04d-230: снимок полей через safeGet — бросающий getter nickname.
  const src = data && typeof data === 'object' ? data : { empty: true };
  const btSrc = safeGet(src, 'bestTank');
  const d = {};
  for (const k of 'empty nickname battles wins avgDamage totalDamage startedAt generatedAt'.split(
    ' ',
  ))
    d[k] = safeGet(src, k);
  d.bestTank = null;
  if (btSrc && typeof btSrc === 'object') {
    d.bestTank = {};
    for (const k of 'name battles wins avgDamage'.split(' ')) d.bestTank[k] = safeGet(btSrc, k);
  }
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
    '" font-size="26" fill="#9aa7b5"' +
    // GL22-230: широкий (CJK) ник сжимается textLength'ом в карточку.
    (() => {
      const nick = typeof d.nickname === 'string' ? fitText(cleanName(d.nickname), 56) : '';
      const wide = [...('Карточка сессии' + (nick ? ' · ' + nick : ''))].reduce(
        (sum, ch) =>
          sum +
          (ch.codePointAt(0) >= 0x2e80
            ? 26
            : 'WMШЩЖЮФДЦwmшщжюф'.includes(ch)
              ? 25
              : ch !== ch.toLowerCase() && ch === ch.toUpperCase()
                ? 18
                : 14), // ПDH0629D16-WI04
        0,
      );
      return wide > CARD_W - 238
        ? ' textLength="' + (CARD_W - 238) + '" lengthAdjust="spacingAndGlyphs"'
        : '';
    })() +
    '>Карточка сессии' +
    // KS03-230: разделитель только при непустом очищенном нике.
    (typeof d.nickname === 'string' && cleanName(d.nickname)
      ? ' · ' + escXml(fitText(cleanName(d.nickname), 56))
      : '') +
    '</text>';
  if (d.empty === true) {
    // CT10-230: строка 'false' данные не прячет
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
  // FB12: render в обход sessionCardData не печатает невозможное: wins>battles, средний/итог выше cap боя — «—».
  const battlesOk =
    Number.isInteger(d.battles) && d.battles > 0 && d.battles <= 100000 ? d.battles : null;
  const winsOk =
    battlesOk != null && Number.isInteger(d.wins) && d.wins >= 0 && d.wins <= battlesOk
      ? d.wins
      : null;
  // KR06-230: среднее без боёв — не факт; avg/total обязаны сходиться.
  const renderCap = battlesOk != null ? Math.max(20000, 50000 / battlesOk) : 20000; // П28OM28DH-OM03
  let avgOk =
    battlesOk != null &&
    typeof d.avgDamage === 'number' &&
    d.avgDamage >= 0 &&
    d.avgDamage <= renderCap
      ? d.avgDamage
      : null;
  let totalOk =
    battlesOk != null &&
    Number.isInteger(d.totalDamage) &&
    d.totalDamage >= 0 &&
    d.totalDamage <= renderCap * battlesOk
      ? d.totalDamage
      : null;
  if (avgOk != null && totalOk != null && Math.abs(avgOk * battlesOk - totalOk) > battlesOk) {
    avgOk = null;
    totalOk = null;
  }
  const stats = [
    ['Бои', fmtCountInt(battlesOk)],
    // GI10: процент без валидных побед — не факт, честное «—».
    ['Винрейт', fmtPct(winsOk != null && battlesOk ? (100 * winsOk) / battlesOk : null)],
    ['Ср. урон', fmtInt(avgOk)],
    ['Победы', fmtCountInt(winsOk)],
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
  // KS03-230: имя только из невидимок — лучшего танка нет.
  const bt =
    d.bestTank && cleanName(typeof d.bestTank.name === 'string' ? d.bestTank.name : '')
      ? d.bestTank
      : null;
  let tankLine;
  let tankStatsLine = '';
  if (bt) {
    // Две строки: имя целиком и цифры отдельно — одна строка с длинным именем уезжала за 1200px. Каждая строка ≤75 символов (шрифт 28 ≈ 15px/символ при x=64).
    tankLine = fitText(
      'Лучший танк сессии: ' + cleanName(typeof bt.name === 'string' ? bt.name : ''),
      75,
    );
    // JP27-230: бои лучшего танка больше всей сессии — невозможное, «—».
    const btBattles =
      battlesOk != null && Number.isInteger(bt.battles) && bt.battles > 0 && bt.battles <= battlesOk
        ? bt.battles
        : null;
    const btWr =
      btBattles != null && Number.isInteger(bt.wins) && bt.wins >= 0 && bt.wins <= btBattles
        ? (100 * bt.wins) / btBattles
        : null;
    tankStatsLine = fitText(
      'По ср. урону: ' +
        fmtCountInt(btBattles) +
        ' ' +
        plural(btBattles, 'бой', 'боя', 'боёв') +
        ' · винрейт ' +
        fmtPct(btWr) +
        ' · ср. урон ' +
        // GL06-230: среднее лучшего танка — тот же cap, что у сессии.
        fmtInt(
          // KR06-230: среднее лучшего танка без его боёв — не факт.
          btBattles != null &&
            typeof bt.avgDamage === 'number' &&
            bt.avgDamage >= 0 &&
            bt.avgDamage <= Math.max(20000, 50000 / btBattles) // П28OM28DH-OM03
            ? bt.avgDamage
            : null,
        ),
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
    '" font-size="28" fill="#e8edf3"' +
    // ПDH0859-WP04: широкая строка танка сжимается как широкий ник (GL22).
    ([...tankLine].reduce(
      (sum, ch) =>
        sum +
        (ch.codePointAt(0) >= 0x2e80
          ? 28
          : 'WMШЩЖЮФДЦwmшщжюф'.includes(ch)
            ? 27
            : ch !== ch.toLowerCase() && ch === ch.toUpperCase()
              ? 20
              : 15), // ПDH0629D16-WI04
      0,
    ) >
    CARD_W - 128
      ? ' textLength="' + (CARD_W - 128) + '" lengthAdjust="spacingAndGlyphs"'
      : '') +
    '>' +
    escXml(tankLine) +
    '</text>' +
    (tankStatsLine
      ? '<text x="64" y="458" font-family="' +
        font +
        '" font-size="24" fill="#9aa7b5"' +
        ([...tankStatsLine].reduce(
          (sum, ch) =>
            sum +
            (ch.codePointAt(0) >= 0x2e80
              ? 24
              : 'WMШЩЖЮФДЦwmшщжюф'.includes(ch)
                ? 23
                : ch !== ch.toLowerCase() && ch === ch.toUpperCase()
                  ? 17
                  : 13), // ПDH0629D16-WI04
          0,
        ) >
        CARD_W - 128
          ? ' textLength="' + (CARD_W - 128) + '" lengthAdjust="spacingAndGlyphs"'
          : '') +
        '>' +
        escXml(tankStatsLine) +
        '</text>'
      : '') +
    '<text x="64" y="512" font-family="' +
    font +
    '" font-size="24" fill="#9aa7b5">Всего урона за сессию: ' +
    fmtCountInt(totalOk) +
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
module.exports = {
  canonicalBattleId, // DH1126-FM06: общий канон id боя для серии попапа
  CARD_W,
  CARD_H,
  cleanName,
  bestSessionTank,
  sessionCardData,
  renderSessionCardSvg,
};
