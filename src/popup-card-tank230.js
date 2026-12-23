// popup-card-tank230.js — распил popup-card-core.js под baseline 2.3.4
// (заморозка 23 Dec 2026): cleanName/stripControls/canonicalBattleId/
// pctCard/tankIdInfoZEE/candFromAgg/bestSessionTank дословно из
// popup-card-core.js, API родителя прежний (реэкспорт ===).
// biome-ignore format: компактно, как popup-card-core.js
const { strictNumLoose: strictNum, countInt, safeGet, parseWinBool, scrubSecretText } = require('./obs-card.js');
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
module.exports = { cleanName, stripControls, canonicalBattleId, pctCard, bestSessionTank };
