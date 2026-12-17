// p1-features-core3.js — 2.3.0, распил порция 3 web p1-features.js
// biome-ignore-all format: уплотнённый общий exe/web модуль (лимит 600 строк; format даёт 634) — распил отдельным пакетом с parity/min.
// (2123 строки после порции 2) по образцу exe-ядра
// p1-features-core3.js: clanAverages/clanCompare/RADAR_AXES/
// radarPoints/radarSvg/coachPlan/cleanTankNameForPrompt вынесены
// дословно, без изменения поведения. coachPrompt остался в
// родителе: он зовёт aiAnswerLangWeb (глобал web-родителя).
// UMD как родитель: в браузере грузится после
// p1-features-core2.js и ПЕРЕД p1-features.js
// (root.P1FeaturesCore3), в Node родитель требует его сам;
// публичный API и порядок ключей P1Features прежние,
// реэкспорт ===, хелперы ядра в публичный API не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./p1-features-core.js'));
  else root.P1FeaturesCore3 = factory(root.P1FeaturesCore);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  var isArr = Core.isArr,
    isInt = Core.isInt,
    isSafeInt = Core.isSafeInt, // П24BH-MY08
    mRound = Core.mRound,
    isNum = Core.isNum,
    pct2 = Core.pct2,
    clamp = Core.clamp,
    numOr0 = Core.numOr0,
    numIn = Core.numIn,
    pctOrNull = Core.pctOrNull,
    readyWr230 = Core.readyWr230, // П28KX28-LA05
    oKeys = Core.oKeys; // ПDH0206D16-TO03
  // DH1734-LV01/LV02: строгая форма знака как marks-tracker230 —
  // целое 0..4, десятичная строка или store-объект {m,at}; мусор — null.
  var markOf230 = function (v) {
    var raw = v && typeof v === 'object' && !Array.isArray(v) ? v.m : v;
    var m =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'bigint'
          ? raw >= 0n && raw <= 4n ? Number(raw) : null /* DH2349D16-ZKP05 формы знака как трекер/фильтр */
          : typeof raw === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(raw.trim())
            ? Number(raw.trim().replace(',', '.'))
            : null;
    return isInt(m) && m >= 0 && m <= 4 ? m : null;
  };
  /* DH1146D16-ZCA01/ZCA07 страж владельца и канон id знака классом:
     явная метка accountId/region без совпадающего владельца — чужая
     (legacy без меток — своя), id +49/49.0/0x31 — тот же танк. */
  var canonPosIdZCA = function (v) {
    if (isSafeInt(v) && v > 0) return v;
    if (typeof v !== 'string') return null;
    var t = v.trim();
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      var bn = BigInt(t.replace(/^[+]/, ''));
      return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null;
    }
    if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
      var bn2 = BigInt(t.replace(/\.0+$/, ''));
      return bn2 > 0n && bn2 <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn2) : null;
    }
    if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
      var n = Number(t);
      return isSafeInt(n) && n > 0 ? n : null;
    }
    return null;
  };
  var foreignMarkOwnerZCA = function (o, owner) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
    var rawId = o.accountId != null ? o.accountId : o.account_id != null ? o.account_id : o.ownerAccountId;
    var regRaw = o.region;
    var hasId = rawId != null && rawId !== '';
    var hasReg = regRaw != null && regRaw !== '';
    if (!hasId && !hasReg) return false;
    var own = owner && typeof owner === 'object' ? owner : owner != null ? { accountId: owner } : null;
    if (!own) return true;
    var ownRaw = own.accountId != null ? own.accountId : own.account_id;
    var ownId = canonPosIdZCA(ownRaw);
    if (ownRaw != null && ownRaw !== '' && ownId == null) return true;
    if (hasId && (ownId == null || canonPosIdZCA(rawId) !== ownId)) return true;
    var canonReg = function (r) { var x = typeof r === 'string' ? r.trim().toLowerCase() : ''; return x === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(x) ? x : null; };
    var ownReg = canonReg(own.region);
    if (own.region != null && own.region !== '' && !ownReg) return true;
    if (hasReg && (!canonReg(regRaw) || (ownReg && canonReg(regRaw) !== ownReg))) return true;
    return false;
  };
  // П26DO-SJ03: процент с запятой и «при N бое/боях» по числу.
  var pctRu230 = Core.pctTxt230; // П28KX28-LA04: края и запятая из ядра
  var battlesPrep230 = function (n) { var a = Math.abs(n) % 100; return a % 10 === 1 && !(a > 10 && a < 20) ? 'бое' : 'боях'; };
  var anonSeqZBZ = 0; var anonIdsZBZ = typeof WeakMap === 'function' ? new WeakMap() : null; var anonIdZBZ = function (m) { if (!anonIdsZBZ) return ++anonSeqZBZ; if (!anonIdsZBZ.has(m)) anonIdsZBZ.set(m, ++anonSeqZBZ); return anonIdsZBZ.get(m); }; /* DH1144D16-ZBZ07 аноним — личность объекта, не совпадение счётчиков */
  function clanAverages(memberCareersIn) {
    var sgZIU = function (o, k) { try { return o == null ? undefined : o[k]; } catch (_e) { return undefined; } }; var cntZIU = function (v) { return typeof v === 'string' && /^\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim()) ? Number(v.trim()) : v; }; var decZIU = function (v) { return typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : v; }; var memoZIU = typeof WeakMap === 'function' ? new WeakMap() : null; var memberCareers = (isArr(memberCareersIn) ? memberCareersIn : []).map(function (m) { if (!m || typeof m !== 'object') return m; if (memoZIU && memoZIU.has(m)) return memoZIU.get(m); var out = {}; ['nickname', 'nick', 'playerName', 'account_id', 'accountId', 'ownerAccountId', 'owner_account_id', 'region', 'ownerRegion', 'owner_region'].forEach(function (k) { out[k] = sgZIU(m, k); }); out.battles = cntZIU(sgZIU(m, 'battles')); out.wins = cntZIU(sgZIU(m, 'wins')); out.damage = cntZIU(sgZIU(m, 'damage')); out.winrate = decZIU(sgZIU(m, 'winrate')); out.avgDamage = decZIU(sgZIU(m, 'avgDamage')); if (memoZIU) memoZIU.set(m, out); return out; }); /* DH2114D16-ZIU07 строковые счётчики участника — тот же факт, снимок безопасным чтением */
    // П26DZ-TQ05: участник — пара ID+регион; конфликтный дубль одного
    // ключа (равные бои, разные счётчики) исключается целиком, порядок
    // входа среднее не решает (класс TJ04).
    var baseOf230 = (m) => {
      /* DH1829D16-ZGN06: ник-only ключ тем же каноном ника, что поиск и
         недавние (NFKC/fullwidth, невидимки, NFC/NFD, регистр); id —
         из всех форм владельца, конфликт форм карантинит aliasConflict. */
      var idForms = ['account_id', 'accountId', 'ownerAccountId', 'owner_account_id']
        .filter((k) => m[k] != null && !(typeof m[k] === 'string' && !m[k].trim()))
        .map((k) => canonPosIdZCA(m[k]));
      var canonMemberId =
        idForms.length && idForms.every((v) => v != null && v === idForms[0]) ? idForms[0] : null;
      var nickCanon = '';
      for (const k of ['nickname', 'nick', 'playerName']) {
        if (typeof m[k] !== 'string') continue;
        nickCanon = m[k].normalize('NFKC').replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').normalize('NFC').trim().toLowerCase();
        if (nickCanon) break;
      }
      return canonMemberId != null
          ? 'id:' + canonMemberId
          : nickCanon
              ? 'nick:' + nickCanon
              : 'anon:' + anonIdZBZ(m); /* DH1144D16-ZBZ07 */
    };
    var regOf230 = (m) => { for (const k of ['region', 'ownerRegion', 'owner_region']) { const r = typeof m[k] === 'string' ? m[k].trim().toLowerCase() : ''; const n = r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(r) ? r : ''; if (n) return n; } return ''; }; /* DH1829D16-ZGN06 регион из всех форм */
    var aliasConflictZFO = (m) => { var ids = ['account_id', 'accountId', 'ownerAccountId', 'owner_account_id'].filter((k) => m[k] != null).map((k) => String(canonPosIdZCA(m[k]))); if (new Set(ids).size > 1) return true; var regs = ['region', 'ownerRegion', 'owner_region'].filter((k) => m[k] != null && !(typeof m[k] === 'string' && !m[k].trim())).map((k) => { var r = typeof m[k] === 'string' ? m[k].trim().toLowerCase().replace(/^com$/, 'na') : ''; return ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(r) ? r : 'invalid:' + String(m[k]).trim().toLowerCase(); }); return new Set(regs).size > 1; }; /* DH1706D16-ZFO05 конфликт алиасов владельца/региона — карантин ключа */
    var regionsByBaseNA = new Map(); (isArr(memberCareers) ? memberCareers : []).forEach((m) => { try { if (!m || typeof m !== 'object') return; var b0 = baseOf230(m); var r0 = regOf230(m); if (!r0 || b0.startsWith('anon:')) return; if (!regionsByBaseNA.has(b0)) regionsByBaseNA.set(b0, new Set()); regionsByBaseNA.get(b0).add(r0); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* П28NA28-NA04 бросающий геттер не участник */ } });
    var memberKey230 = (m) => { var base = baseOf230(m); var reg = regOf230(m); if (!reg && !base.startsWith('anon:')) { var known = regionsByBaseNA.get(base); if (known && known.size === 1) reg = [...known][0]; else if (known && known.size > 1) reg = '?'; } return base + '|' + reg; }; // П28NA28-NA04 без региона — тот же участник единственного известного региона; неоднозначный карантин '?'
    var byMemberKey = new Map();
    var conflictedMembers = new Set();
    (isArr(memberCareers) ? memberCareers : []).forEach((m) => {
      try {
        if (!m || !isInt(m.battles) || m.battles <= 0 || m.battles > 1e6) return;
      } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); return;
        
      }
      var k = memberKey230(m);
      if (k.endsWith('|?') || aliasConflictZFO(m)) conflictedMembers.add(k); // DH1706D16-ZFO05; П28NA28-NA04
      var sig = JSON.stringify([m.battles, m.wins, m.winrate, m.damage, m.avgDamage]);
      if (byMemberKey.has(k) && byMemberKey.get(k) !== sig) conflictedMembers.add(k);
      else byMemberKey.set(k, sig);
    });
    var seenMembers = /* @__PURE__ */ new Set();
    var list = (isArr(memberCareers) ? memberCareers.slice() : []).sort((x, y) => { try { return String((x && x.nickname) || '').localeCompare(String((y && y.nickname) || ''), 'ru', { numeric: true }) || String(JSON.stringify(x)).localeCompare(String(JSON.stringify(y))); } catch (_e) { return 0; } }) /* П28LV28-LY05 дубль с равными счётчиками: канонический ник, порядок входа топ не решает */.filter((m) => {
      // HN24-230: бросающий геттер участника — пропуск, не падение экспорта.
      try {
        if (!m || !isInt(m.battles) || m.battles <= 0 || m.battles > 1e6) return false;
      } catch (_e) {
        return false;
      }
      var key = memberKey230(m); // П26DZ-TQ05 пара ID+регион
      if (conflictedMembers.has(key)) return false;
      if (key != null) {
        if (seenMembers.has(key)) return false;
        seenMembers.add(key);
      }
      return true;
    });
    // Участник без statistics (battles=null) — неполная карьера, а не
    // отсутствующий: members считает всех различных, invalidCareers —
    // частичных и конфликтных, иначе клан выглядел полным по части состава.
    var allMemberKeys = new Set();
    var partialMemberKeys = new Set();
    (isArr(memberCareers) ? memberCareers : []).forEach((m) => {
      try {
        if (!m || typeof m !== 'object') return;
        var mk = memberKey230(m);
        allMemberKeys.add(mk);
        const knownZeroZGD = m.battles === 0 && (m.wins == null || m.wins === 0) && (m.damage == null || m.damage === 0) && (m.avgDamage == null || m.avgDamage === 0) && (m.winrate == null || m.winrate === 0); /* DH1749D16-ZGD11 известная нулевая карьера не битая: вклада в знаменатели нет, неполноты нет */
        if ((!isInt(m.battles) || m.battles < 0 || m.battles > 1e6 || (m.battles === 0 && !knownZeroZGD) || conflictedMembers.has(mk)))
          partialMemberKeys.add(mk);
      } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* бросающий геттер не участник */ }
    });
    var listedKeys = new Set(list.map((m) => memberKey230(m)));
    var partialOnly = [...partialMemberKeys].filter((k) => !listedKeys.has(k)).length;
    if (!list.length)
      return {
        available: false,
        members: allMemberKeys.size,
        invalidCareers: partialOnly,
        note: 'Нет статистики участников — загрузите состав клана и статистику игроков.',
      };
    var b = 0,
      w = 0,
      wBattles = 0,
      wMembers = 0,
      d = 0,
      dBattles = 0,
      dMembers = 0,
      invalidCareers = 0;
    list.forEach((m) => {
      b += numOr0(m.battles);
      var wrKnown = false;
      var dmgKnown = false;
      if (isInt(m.wins) && m.wins >= 0 && m.wins <= m.battles) {
        w += m.wins;
        wBattles += m.battles;
        wrKnown = true;
      } else if (m.wins == null && readyWr230(m.winrate, m.battles) != null) { // П28KX28-LA05
        w += (m.winrate / 100) * m.battles;
        wBattles += m.battles;
        wrKnown = true;
      }
      if (wrKnown) wMembers += 1;
      // П24BH-MY09: суммарный урон — счётчик, дробный не факт.
      if (isInt(m.damage) && m.damage >= 0 && m.damage <= Math.max(m.battles * 2e4, 5e4)) { /* DH0006D17-ZKT03 */
        d += m.damage;
        dBattles += m.battles;
        dmgKnown = true;
      } else if (m.damage == null && numIn(m.avgDamage, 0, Math.max(2e4, 5e4 / m.battles)) != null) { /* DH0006D17-ZKT03 */
        // ПMA1-230: avgDamage без суммарного damage — взвешенный вклад
        // в агрегат (как винрейт без wins), топ и среднее не противоречат.
        d += m.avgDamage * m.battles;
        dBattles += m.battles;
        dmgKnown = true;
      }
      if (dmgKnown) dMembers += 1;
      // П26DZ-TQ03: карьера с битыми счётчиками исключена из средних —
      // неполнота названа числом, а не прячется за полным составом.
      if (!wrKnown || !dmgKnown) invalidCareers += 1;
    });
    function memberWr(m) {
      if (m.wins != null) {
        return isInt(m.wins) && m.wins >= 0 && m.wins <= m.battles ? pct2(m.wins, m.battles) : null;
      }
      return readyWr230(m.winrate, m.battles); // П28KX28-LA05: невозможный % не возглавляет топ
    }
    function memberDmg(m) {
      // KY09-230: damage — источник правды; avgDamage не противоречит ему.
      if (m.damage != null)
        return m.battles > 0 && isInt(m.damage) && m.damage >= 0 && m.damage <= Math.max(m.battles * 2e4, 5e4) /* DH0006D17-ZKT03 */
          ? mRound(m.damage / m.battles)
          : null;
      return numIn(m.avgDamage, 0, Math.max(2e4, 5e4 / m.battles)) != null ? mRound(m.avgDamage) : null; /* DH0006D17-ZKT03 */ // П28NA28-NA08 одна база округления топа
    }
    function memberWrExact(m) { return m.wins != null ? (isInt(m.wins) && m.wins >= 0 && m.wins <= m.battles && m.battles > 0 ? (100 * m.wins) / m.battles : null) : readyWr230(m.winrate, m.battles); } /* ПDH0526D16-VS07 точная доля для порядка топа, округление — только печать */
    function memberDmgExact(m) { return m.damage != null ? (m.battles > 0 && isInt(m.damage) && m.damage >= 0 && m.damage <= Math.max(m.battles * 2e4, 5e4) ? m.damage / m.battles : null) : numIn(m.avgDamage, 0, Math.max(2e4, 5e4 / m.battles)); } /* DH0006D17-ZKT03 */ /* ПDH0526D16-VS07 точный средний урон для порядка топа */
    var MIN_TOP_BATTLES = 50;
    var eligible = list.filter((m) => m.battles >= MIN_TOP_BATTLES);
    return {
      available: true,
      members: allMemberKeys.size,
      totalBattles: b,
      avgWinrate: wBattles ? pct2(w, wBattles) : null,
      avgDamage: dBattles ? mRound(d / dBattles) : null,
      // П26DZ-TQ03: знаменатели каждой средней отдельно.
      winrateBattles: wBattles,
      winrateMembers: wMembers,
      damageBattles: dBattles,
      damageMembers: dMembers,
      invalidCareers: invalidCareers + partialOnly,
      topByWinrate: eligible
        .filter((m) => memberWr(m) != null) // KK05-230
        .sort((x, y) => (memberWrExact(y) || 0) - (memberWrExact(x) || 0) || (y.battles || 0) - (x.battles || 0) || String(x.nickname || '').localeCompare(String(y.nickname || ''), 'ru', { numeric: true })) /* ПDH0526D16-VS07 точная доля раньше ника при видимой ничьей сотых */
        .slice(0, 5)
        .map((m) => ({
          // DH1609-KA04: участник без ника — «—», не выдуманный «Танк»
          nickname:
            typeof m.nickname === 'string' && m.nickname.trim()
              ? cleanNicknameDisplay(m.nickname) || '—' /* DH1354D16-ZDR08 */
              : '—',
          winrate: memberWr(m),
          battles: m.battles,
        })),
      topByDamage: eligible
        .filter((m) => memberDmg(m) != null) // KK05-230
        .sort((x, y) => (memberDmgExact(y) || 0) - (memberDmgExact(x) || 0) || (y.battles || 0) - (x.battles || 0) || String(x.nickname || '').localeCompare(String(y.nickname || ''), 'ru', { numeric: true })) /* ПDH0526D16-VS07 точный урон раньше ника */
        .slice(0, 5)
        .map((m) => ({
          // DH1609-KA04: участник без ника — «—», не выдуманный «Танк»
          nickname:
            typeof m.nickname === 'string' && m.nickname.trim()
              ? cleanNicknameDisplay(m.nickname) || '—' /* DH1354D16-ZDR08 */
              : '—',
          avgDamage: memberDmg(m),
          battles: m.battles,
        })),
      note:
        // ПDH0954D15-YF07: склонение участников по числу и одна честная подпись истории (как карточка клана).
        'Средний винрейт — по ' +
        wBattles.toLocaleString('ru-RU') + /* DH1144D16-ZBZ05 группировка тысяч */
        (wBattles % 10 === 1 && wBattles % 100 !== 11 ? ' бою ' : ' боям ') +
        wMembers.toLocaleString('ru-RU') + /* DH1529D16-ZER02 группировка счётчиков участников */
        (wMembers % 10 === 1 && wMembers % 100 !== 11 ? ' участника' : ' участников') +
        ', средний урон — по ' +
        dBattles.toLocaleString('ru-RU') + /* DH1144D16-ZBZ05 */
        (dBattles % 10 === 1 && dBattles % 100 !== 11 ? ' бою ' : ' боям ') +
        dMembers.toLocaleString('ru-RU') + /* DH1529D16-ZER02 */
        (dMembers % 10 === 1 && dMembers % 100 !== 11 ? ' участника' : ' участников') +
        ' (всего участников со статистикой: ' +
        list.length.toLocaleString('ru-RU') + /* DH1529D16-ZER02 */
        ((invalidCareers + partialOnly) ? ', с неполными счётчиками: ' + (invalidCareers + partialOnly).toLocaleString('ru-RU') : '') /* DH1529D16-ZER02 */ +
        '). Топы — только участники от ' +
        MIN_TOP_BATTLES +
        ' боёв. Топ-60 дней для чужих аккаунтов API не отдаёт — история клана не накапливается.'
    };
  }
  function clanCompare(a, b) {
    // ПDH0144D17-ZLU01 остаток HN24: стороны снимком безопасным чтением —
    // бросающий геттер поля даёт «нет данных», не исключение сравнения.
    var snapSideZLU = (s) => { if (!s || typeof s !== 'object') return s; var o = {}; ['available', 'avgWinrate', 'avgDamage', 'winrateBattles', 'winrateMembers', 'damageBattles', 'damageMembers', 'totalBattles', 'members', 'expectedMembers', 'incomplete', 'truncated'].forEach((k) => { try { o[k] = s[k]; } catch (_e) { o[k] = undefined; } }); return o; };
    a = snapSideZLU(a); b = snapSideZLU(b);
    // HN09-230: available:'false' — не true (строковый bool из импорта).
    if (!a || a.available !== true || !b || b.available !== true)
      return {
        available: false,
        note: 'Нужны средние двух кланов — загрузите состав и статистику обоих.',
      };
    // П26DZ-TQ04: победитель — только при достаточной выборке и
    // покрытии знаменателя обеих сторон; цифры без победителя честны.
    var cntV0 = (v, cap) => { var n = typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim()) ? Number(v.trim()) : v; return isInt(n) && n >= 0 && n <= cap ? n : null; }; // П28OT28-OT04 капы счётчиков клана
    var sideEnough = (s, battlesKey, membersKey) => {
      var den = cntV0(s[battlesKey], 1e9);
      var mem = cntV0(s[membersKey], 1000);
      var total = cntV0(s.totalBattles, 1e9);
      var membersTotal = cntV0(s.members, 1000);
      // ПDH0954D15-YF04: невозможный знаменатель (больше суммарных боёв
      // или участников со статистикой) победителя не даёт.
      var expected = cntV0(s.expectedMembers, 10000);
      return (
        !(s.incomplete === true || s.incomplete === 1 || (typeof s.incomplete === 'string' && ['true', '1', 'yes', 'on'].includes(s.incomplete.trim().toLowerCase()))) && !(s.truncated === true || s.truncated === 1 || (typeof s.truncated === 'string' && ['true', '1', 'yes', 'on'].includes(s.truncated.trim().toLowerCase()))) && /* ПDH0806D16-ZC03 + DH1144D16-ZBZ06 строковая неполнота не воскрешает победителя */
        (expected == null || expected === 0 || (membersTotal != null && membersTotal * 2 >= expected)) && /* ПDH0806D16-ZC03 покрытие меряется против заявленного состава, не подмножества */
        den != null &&
        mem != null &&
        total != null &&
        membersTotal != null &&
        total > 0 &&
        den >= 1000 &&
        mem >= 5 &&
        den <= total && total <= membersTotal * 1e6 && // П28OT28-OT04 сумма не больше капа боёв участника на состав
        mem <= membersTotal &&
        den * 2 >= total
      );
    };
    var wrEnough = sideEnough(a, 'winrateBattles', 'winrateMembers') && sideEnough(b, 'winrateBattles', 'winrateMembers');
    var dmgEnough = sideEnough(a, 'damageBattles', 'damageMembers') && sideEnough(b, 'damageBattles', 'damageMembers');
    function row(label, va, vb, higherBetter, fmtFn, informational) {
      var aTextNA = fmtFn(va); var bTextNA = fmtFn(vb); // П28NA28-NA07 победитель только при различии на точности показа
      return { label: label, a: va, b: vb,
        // ПРЕНД-C6: сумма боёв/число участников — не «победа» большего
        // клана, а справочная строка без winner.
        winner: informational
          ? null
          : va == null || vb == null || !isNum(va) || !isNum(vb)
            ? null
            : va === vb || aTextNA === bTextNA
              ? 'tie'
              : va > vb === higherBetter
                ? 'a'
                : 'b',
        aText: aTextNA,
        bText: bTextNA,
      };
    }
    // biome-ignore format: компактно (лимит 550 строк ядра); П23J-AZ края процента не врут
    // ПDH0849-WO01/WO03 + ПDH0954D15-YF05 класс: десятичное half-up, малое ненулевое — «<0,01%», паритет web.
    var f1 = (v) => {
      if (!(isNum(v) && v >= 0 && v <= 100)) return '—';
      var dec = v.toFixed(10);
      var dotAt = dec.indexOf('.');
      var h = Number(dec.slice(0, dotAt)) * 100 + Number(dec.slice(dotAt + 1, dotAt + 3));
      if (dec[dotAt + 3] >= '5') h += 1;
      if (v > 0 && h === 0) return '<0,01%';
      return (v < 100 && h >= 10000 ? 99.99 : h / 100).toFixed(2).replace('.', ',') + '%';
    };
    var f2 = (v) => (isNum(v) ? mRound(v).toLocaleString('ru-RU') : '—'); // П28KX28-LA10
    // KY10-230: невозможные значения (винрейт 150%, урон -5, дробные бои)
    // не показываются и не побеждают.
    var pctV = (v, s) => { var p = pctOrNull(v); if (p == null) return null; var den = cntV0(s && s.winrateBattles, 1e9); if (den == null || den <= 0) return p; var dec = /e/i.test(String(v)) ? 10 : (String(v).split('.')[1] || '').replace(/0+$/, '').length; var wZFO = Math.min(den, Math.max(0, Math.round((p * den) / 100))); var exactZFO = (100 * wZFO) / den; return Math.abs(exactZFO - p) <= 0.5 * Math.pow(10, -dec) + 1e-9 || p === Math.round(exactZFO * 100) / 100 ? p : null; }; /* DH1706D16-ZFO07 недостижимый средний винрейт при знаменателе — прочерк без победителя */
    var dmgV = (v, s) => numIn(v, 0, s && s.damageBattles > 0 ? Math.max(2e4, 5e4 / s.damageBattles) : 5e4); /* DH0006D17-ZKT03 sweep clanCompare */
    var cntV = cntV0; var cntT = (s) => { var t = cntV(s.totalBattles, 1e9); var m = cntV(s.members, 1000); return t != null && m != null && t > m * 1e6 ? null : t; }; // П28OT28-OT04 невозможные счётчики — «—», не факт
    return {
      available: true,
      // П26DZ-TQ04: причина отсутствия победителя названа.
      note:
        wrEnough && dmgEnough
          ? ''
          : 'Победитель по средним не объявляется: нужна выборка от 1000 боёв и 5 участников в знаменателе каждой средней, покрытие не меньше половины боёв клана с обеих сторон и знаменатель не больше суммарных боёв и участников со статистикой.',
      rows: [
        row('Винрейт', pctV(a.avgWinrate, a), pctV(b.avgWinrate, b), true, f1, !wrEnough),
        row('Ср. урон', dmgV(a.avgDamage, a), dmgV(b.avgDamage, b), true, f2, !dmgEnough), /* DH0006D17-ZKT03 */
        row('Боёв (сумма)', cntT(a), cntT(b), true, f2, true),
        row('Участников со статистикой', cntV(a.members, 1000), cntV(b.members, 1000), true, f2, true),
      ],
    };
  }
  var RADAR_AXES = [
    { key: 'winrate', label: 'Винрейт', min: 40, max: 70 },
    { key: 'avgDamage', label: 'Ср. урон', min: 0, max: 3e3 },
    { key: 'survival', label: 'Выживаемость', min: 0, max: 100 },
    { key: 'accuracy', label: 'Точность', min: 40, max: 100 },
    { key: 'frags', label: 'Фраги', min: 0, max: 2 },
    { key: 'battles', label: 'Бои', min: 0, max: 1e5, log: true },
  ];
  // HN23-230: глубокая заморозка — мутация label снаружи = XSS в radarSvg.
  RADAR_AXES.forEach((a) => {
    Object.freeze(a);
  });
  Object.freeze(RADAR_AXES);
  function radarNorm(axis, v) {
    if (!isNum(v)) return null;
    if (axis.log && v < 0) return null;
    var norm = axis.log
      ? Math.log(1 + v) / Math.log(1 + axis.max)
      : (v - axis.min) / (axis.max - axis.min);
    return isNum(norm) ? clamp(norm, 0, 1) : null;
  }
  function radarPoints(stats) {
    // COREB10-230: 0 боёв — выборки нет: нули ставок не рисуют игрока.
    var noSample = !!stats && (stats.battles === 0 || stats.battles === 0n || (typeof stats.battles === 'string' && /^[+]?0+(\.(?:0|00|0{4,}))?$/.test(stats.battles.trim()))); /* ПDH2346D16-ZKQ08 строковый ноль боёв — та же пустая выборка */
    return RADAR_AXES.map((a) => {
      var raw = stats ? stats[a.key] : null;
      var hi =
        a.key === 'winrate' || a.key === 'survival' || a.key === 'accuracy'
          ? 100
          : a.key === 'avgDamage'
            ? (stats && isInt(stats.battles) && stats.battles > 0 ? Math.max(2e4, 5e4 / stats.battles) : 5e4) /* DH0006D17-ZKT03 sweep radar */
            : a.key === 'frags'
              ? 7 /* DH1926D16-ZHL09 максимум 7 врагов на бой */
              : a.key === 'battles'
                ? 1e6
                : null;
      var value = (a.key === 'battles' || !noSample) && isNum(raw) && raw >= 0 && (hi == null || raw <= hi) ? raw : null; /* ZO08 известные 0 боёв — значение, не отсутствие данных */
      if (a.key === 'battles' && value != null && !isInt(value)) value = null;
      return { key: a.key, label: a.label, value: value, norm: radarNorm(a, value) };
    });
  }
  function radarSvg(aStats, bStats, opts) {
    // П24BB-ME07: вызывающие передают подпись строкой («Вы vs средний
    // игрок») — уважаем её: базовая линия называется тем, чем является,
    // а не «соперником», которого никто не загружал.
    var bLabel = 'соперник';
    if (typeof opts === 'string' && opts.trim()) {
      var vsParts = opts.split(/\s+vs\s+/i);
      bLabel = (vsParts.length > 1 ? vsParts[vsParts.length - 1] : opts).trim() || bLabel;
      opts = {};
    } else if (opts && typeof opts.bLabel === 'string' && opts.bLabel.trim()) bLabel = opts.bLabel.trim();
    opts = opts || {};
    // П27FX-WJ04: подпись соперника капится 80 знаками (ПDH0324D16-UI04) и экранируется до всех вставок
    // (aria, легенда, насыщение), как в веб-зеркале (остаток SD08).
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно (санитайзер П28LH28-LK05)
    bLabel = String(bLabel).replace(/(?:[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu, ''); /* DH0006D17-ZKS09 VS/U+206A как esc */ if (!bLabel.trim()) bLabel = 'соперник'; /* DH0006D17-ZKS06 пустая после чистки подпись — откат */ /* DH1529D16-ZER03 невидимки до капа, как escHtml */
    bLabel = ((s) => { var g; try { g = Array.from(new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(s), (x) => x.segment); } catch (_e) { g = Array.from(s); } return g.length > 80 ? g.slice(0, 80).join('') + '…' : s; })(bLabel); /* DH1529D16-ZER03 кап по графемам: флаг/эмодзи не режутся пополам */
    bLabel = String(bLabel).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
    // П24BB-ME06: краевая честность aria — 99,999 не «100», 0,001 не
    // «0», 1,999 не «2»: усечение к нулю на 2 знаках, а не округление
    // через край; положительное меньше 0,01 называется словами.
    var radarVal = (v) => {
      var dsZJB = String(v); var t = /^-?\d+(\.\d+)?$/.test(dsZJB) ? Number(dsZJB.replace(/^(\d+)(?:\.(\d{0,2}))\d*$/, '$1.$2').replace(/\.$/, '')) : Math.trunc(v * 100 + (v >= 0 ? 1e-9 : -1e-9)) / 100; // ПDH2139D16-ZJB02 усечение по десятичной записи: 1,15 не «1,14» от float-произведения
      if (v > 0 && t === 0) return 'меньше 0,01';
      return t.toLocaleString('ru-RU', { maximumFractionDigits: 2 }); // П28OH28: группировка тысяч (39 071), усечение к нулю сохранено
    };
    var A = radarPoints(aStats),
      B = bStats ? radarPoints(bStats) : null;
    var aMissing = A.filter((a) => a.norm == null);
    if (aMissing.length) {
      return (
        '<div class="hint" style="margin-top:6px">Радар: нет данных по осям: ' +
        aMissing.map((a) => a.label).join(', ') +
        ' — не хватает статистики, отсутствующие значения нулём не рисуются.</div>'
      );
    }
    var bMissing = B ? B.filter((b) => b.norm == null) : [];
    // DH1614-KC11: насыщение шкалы названо поименно, не молча равно краю.
    var satOf = (pts, who) => pts.filter((a, i) => a.value != null && (a.value > RADAR_AXES[i].max || (!RADAR_AXES[i].log && a.value < RADAR_AXES[i].min))).map((a) => who + a.label + (a.value > RADAR_AXES.find((x) => x.key === a.key).max ? ' — выше шкалы (край шкалы)' : ' — ниже шкалы (край шкалы)')), satTxt = satOf(A, '').concat(B && !bMissing.length ? satOf(B, bLabel + ': ') : []).join(', '); // П24BB-ME07 // П24AS-LE13: насыщение только нарисованного
    if (bMissing.length) B = null; // KY11-230: причина называется в hint ниже
    var W = 320,
      H = 320,
      cx = W / 2,
      cy = H / 2,
      R = 120;
    function pt(i, norm) {
      var ang = -Math.PI / 2 + (i * 2 * Math.PI) / A.length;
      var r = R * (norm == null ? 0 : norm);
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    }
    function poly(pts, fill, stroke, cls, width) { // П30XJ03 класс полигона для forced-colors; ZO07 толщина различает серии без цвета
      return (
        '<polygon class="' + cls + '" points="' +
        pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') +
        '" fill="' +
        fill +
        '" stroke="' +
        stroke +
        '" stroke-width="' + (width || 2) + '"/>'
      );
    }
    var rings = [0.25, 0.5, 0.75, 1]
      .map(
        (k) =>
          '<polygon class="radar-ring" points="' + // П30XJ03
          A.map((_, i) => {
            var p = pt(i, k);
            return p[0].toFixed(1) + ',' + p[1].toFixed(1);
          }).join(' ') +
          '" fill="none" stroke="#6b7f96" stroke-width="1"/>' /* DH1526D16-ZEV02 сетка не сливается с тёмной поверхностью */,
      )
      .join('');
    var spokes = A.map((_, i) => {
      var p = pt(i, 1);
      return (
        '<line class="radar-spoke" x1="' + /* DH1526D16-ZEV02 */
        cx +
        '" y1="' +
        cy +
        '" x2="' +
        p[0].toFixed(1) +
        '" y2="' +
        p[1].toFixed(1) +
        '" stroke="#6b7f96" stroke-width="1"/>' /* DH1526D16-ZEV02 */
      );
    }).join('');
    var labels = A.map((a, i) => {
      var p = pt(i, 1.18);
      // DH0909-DE08: боковые подписи прижимаются якорем к краю и не
      // уходят за viewBox («Выживаемость» резалась справа).
      var anchor = p[0] > cx + 40 ? 'end' : p[0] < cx - 40 ? 'start' : 'middle';
      var lx =
        anchor === 'end' ? Math.min(p[0], W - 44) : anchor === 'start' ? Math.max(p[0], 44) : p[0];
      return (
        '<text x="' +
        lx.toFixed(1) +
        '" y="' +
        p[1].toFixed(1) +
        '" text-anchor="' +
        anchor +
        '" font-size="11" fill="var(--chart-lab,#a9b8c9)" stroke="var(--surface,#1e2a3a)" stroke-width="3" paint-order="stroke">' + /* П29RD29-RD07 ореол подписи поверх полигонов */
        a.label +
        '</text>'
      );
    }).join('');
    var aPoly = poly(
      A.map((a, i) => pt(i, a.norm)),
      'rgba(255,122,26,0.25)',
      '#ff7a1a',
      'radar-data', // П30XJ03
      3, /* ZO07 */
    );
    var bPoly = B
      ? poly(
          B.map((b, i) => pt(i, b.norm)),
          'rgba(90,162,255,0.25)',
          '#5aa2ff',
          'radar-data-b', // П30XJ03
        )
      : '';
    return (
      '<svg class="radar" viewBox="0 0 ' +
      W +
      ' ' +
      H + // Z23-230: aria-label радара со значениями осей, не только название.
      '" style="width:100%;max-width:340px;height:auto;display:block;margin:0 auto" role="img" aria-label="Радар сравнения игроков: вы — ' +
      A.map((a) => a.label + ' ' + radarVal(a.value) + (['winrate', 'survival', 'accuracy'].includes(a.key) ? '%' : '')).join(', ') /* DH1526D16-ZEV04 процентные оси с единицами */ +
      (B
        ? '; ' + bLabel + ' — ' +
          B.map((b) => b.label + ' ' + radarVal(b.value) + (['winrate', 'survival', 'accuracy'].includes(b.key) ? '%' : '')).join(', ') /* DH1526D16-ZEV04 */
        : '') +
      (satTxt ? '; насыщение шкал: ' + satTxt : '') +
      '">' +
      rings +
      spokes +
      aPoly +
      bPoly +
      labels +
      '</svg><div class="hint" style="text-align:center">Шкалы: винрейт 40–70%, урон 0–3000, выживаемость 0–100%, точность 40–100%, фраги 0–2, бои — логарифм до 100 000; кольца — 25%, 50%, 75%, 100% шкалы каждой оси.' + (satTxt ? ' Насыщение: ' + satTxt + '.' : '') + ' Толстая линия — вы' + /* ZO07 легенда по толщине, не по цвету: в forced-colors цветов нет */
      (B
        ? ', тонкая линия — ' + bLabel + '.' /* ZO07 */
        : bMissing.length
          ? '. ' + bLabel + ' не нарисован: нет данных по осям: ' +
            bMissing.map((b) => b.label).join(', ') +
            '.'
          : '.') +
      '</div>'
    );
  }
  function coachPlan(input) {
    // HN24-230: бросающие геттеры входа — пустой план, не падение.
    try {
      input = input || {};
      var career = input.career || {};
      var topTanks = isArr(input.topTanks) ? input.topTanks : [];
      var session = input.session || null;
      var masteryByTank = input.masteryByTank || {};
      var ownerZCA = input.owner != null ? input.owner : input.accountId != null || input.region != null ? { accountId: input.accountId, region: input.region } : career && (career.accountId != null || career.account_id != null || career.region != null) ? { accountId: career.accountId != null ? career.accountId : career.account_id, region: career.region } : null; /* DH1146D16-ZCA01 владелец тренера */
    } catch (_e) {
      return {
        available: false,
        grind: [],
        priorities: [],
        note: 'Нет данных карьеры и танков — план появится после загрузки статистики.',
      };
    }
    var exactWrVZ = function (t) { return !t ? null : t.wins != null ? (isInt(t.wins) && isInt(t.battles) && t.battles > 0 && t.wins >= 0 && t.wins <= t.battles ? (100 * t.wins) / t.battles : null) : isInt(t.battles) && t.battles > 0 ? readyWr230(t.winrate, t.battles) : pctOrNull(t.winrate); }; /* DH1926D16-ZHL03 счётчики wins/battles — правда, готовый % только достижимый */
    var accWr = isInt(career.regularBattles) && career.regularBattles > 0 ? exactWrVZ({ wins: career.wins, battles: career.regularBattles, winrate: career.winrate }) : pctOrNull(career.winrate); /* DH1926D16-ZHL03 карьера той же точной дробью */
    var priorities = [];
    var grind = [];
    // HN18-230: Map вместо O(n^2) скана grind (6000 танков = freeze UI).
    var grindById = /* @__PURE__ */ new Map();
    // ПDH0206D16-TO03: канонический id ('049' == 49, tank_id-форма)
    // в ключе дедупа советов и поиске знака, как зал славы/трекер.
    var canonGrindId = canonPosIdZCA; /* DH1146D16-ZCA07 +id тренера — тот же танк */
    var markByCanonId = new Map();
    oKeys(masteryByTank || {}).forEach((mk) => {
      var cid = canonGrindId(mk);
      var mm = foreignMarkOwnerZCA(masteryByTank[mk], ownerZCA) ? null : markOf230(masteryByTank[mk]); /* DH1146D16-ZCA01 чужая карта знака вне совета */
      if (cid != null && mm != null && mm > (markByCanonId.get(cid) ?? -1))
        markByCanonId.set(cid, mm);
    });
    function addGrind(entry) {
      var cid = canonGrindId(entry.tankId);
      var k =
        cid != null
          ? 'id:' + cid
          : typeof entry.tankId === 'number' || typeof entry.tankId === 'string'
            ? String(entry.tankId)
            : null;
      var existing = k != null ? grindById.get(k) : null;
      if (existing) {
        if (!existing.reason.includes(entry.reason)) existing.reason += ' Также: ' + entry.reason; // ПDH0206D16-TO03 дубль того же совета текст не двоит
        // ПAL-CV04: «проблемный» не перекрывает «идёт»/знак у того же танка.
        if (existing.kind === 'problem' && entry.kind !== 'problem') {
          existing.kind = entry.kind;
          existing.score = entry.score;
        }
      } else {
        grind.push(entry);
        if (k != null) grindById.set(k, entry);
      }
    }
    // KY13-230: бои — целое число, имя танка обязательно.
    var tankOk = (t) => t && !foreignMarkOwnerZCA(t, ownerZCA) && isInt(t.battles) /* DH1146D16-ZCA01 чужая строка топа вне тренера целиком */ && typeof t.name === 'string' && t.name.trim();
    topTanks.forEach((t) => {
      if (!tankOk(t) || !(t.battles >= 10) || t.battles >= 50) return;
      var wrHot230 = exactWrVZ(t); /* DH1926D16-ZHL03 порог и причина от точной дроби */
      if (wrHot230 != null && accWr != null && wrHot230 >= accWr + 3)
        // biome-ignore format: компактно, лимит 550 строк ядра
        addGrind({ tankId: t.tankId, name: cleanTankNameForPrompt(t.name), battles: t.battles, winrate: wrHot230, kind: 'hot',
          score: (wrHot230 * t.battles + accWr * 30) / (t.battles + 30) - accWr, /* ПDH0544D16-VZ02 sweep */
          reason: 'Винрейт ' + pctRu230(wrHot230) + ' выше карьеры (' + pctRu230(accWr) + ') при ' + t.battles.toLocaleString('ru-RU') + ' ' + battlesPrep230(t.battles) + ' — танк «идёт», качайте дальше.' });
    });
    topTanks.forEach((t) => {
      if (!tankOk(t) || !(t.battles >= 30)) return;
      var wrProb230 = exactWrVZ(t); /* DH1926D16-ZHL03 */
      if (wrProb230 != null && accWr != null && wrProb230 <= accWr - 3)
        // biome-ignore format: компактно, лимит 550 строк ядра
        addGrind({ tankId: t.tankId, name: cleanTankNameForPrompt(t.name), battles: t.battles, winrate: wrProb230, kind: 'problem',
          score: accWr - (wrProb230 * t.battles + accWr * 30) / (t.battles + 30), /* ПDH0544D16-VZ02 sweep */
          reason: 'Винрейт ' + pctRu230(wrProb230) + ' ниже карьеры (' + pctRu230(accWr) + ') при ' + t.battles.toLocaleString('ru-RU') + ' ' + battlesPrep230(t.battles) + ' — разберите ошибки или сделайте перерыв на этом танке.' });
    });
    topTanks.forEach((t) => {
      if (!tankOk(t) || !(t.battles >= 50)) return;
      // DH1734-LV01: знак — максимум строгих форм карты и строки;
      // {m:3} из store не перекрывает и не теряется (остаток IY02).
      var marks230 = [
        markByCanonId.get(canonGrindId(t.tankId != null ? t.tankId : t.tank_id)) ?? null,
        foreignMarkOwnerZCA(t, ownerZCA) || foreignMarkOwnerZCA(t.mastery, ownerZCA) ? null : markOf230(t.mastery), /* DH1146D16-ZCA01 чужая строка/знак топа вне совета */
      ].filter((x) => x != null);
      var m = marks230.length ? Math.max(...marks230) : null;
      if (m === 3)
        // biome-ignore format: компактно, лимит 550 строк ядра
        addGrind({ tankId: t.tankId, name: cleanTankNameForPrompt(t.name), battles: t.battles, winrate: exactWrVZ(t), kind: 'mastery', score: 1, /* DH1926D16-ZHL03 */
          reason: 'Знак I класса — до Мастера остался один шаг: играйте аккуратно, средний урон решает.' });
    });
    // ПAL-CV04: сначала танки, которые качать («идёт», знак I), потом
    // проблемные; внутри класса — сила сигнала с усадкой, не сырые бои.
    var kindRank = { hot: 0, mastery: 1, problem: 2 };
    // biome-ignore format: компактно, лимит 550 строк ядра
    grind.sort((a, b) => (kindRank[a.kind] ?? 3) - (kindRank[b.kind] ?? 3) || (b.score || 0) - (a.score || 0) || (b.battles || 0) - (a.battles || 0) || String(a.tankId).localeCompare(String(b.tankId), 'ru', { numeric: true }) || String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }) || String(a.reason || '').localeCompare(String(b.reason || ''), 'ru', { numeric: true })); /* ПDH0544D16-VZ07 финальный тай-брейк по имени после tankId */
    var sesWr230 = session ? exactWrVZ(session) : null; /* DH1926D16-ZHL03 сессия той же точной дробью */
    if (
      session &&
      session.battles >= 5 &&
      sesWr230 != null &&
      accWr != null &&
      sesWr230 < accWr - 5
    )
      // DH1639-KT07: вывод по сессии — только с выборки от 5 боёв, не по одному.
      priorities.push(
        'Сессия идёт хуже карьеры (' +
          pctRu230(sesWr230) +
          ' против ' +
          pctRu230(accWr) +
          '): играйте на танке с лучшим винрейтом из топа, а не на «проблемном».',
      );
    if (grind.length && grind[0].kind !== 'problem')
      priorities.push('Сыграйте 5 боёв на танке «' + grind[0].name + '» — ' + grind[0].reason);
    else if (grind.length)
      priorities.push('Сделайте перерыв на танке «' + grind[0].name + '» — ' + grind[0].reason);
    if (
      numIn(career.avgDamage, 0, (career.regularBattles > 0 ? Math.max(2e4, 5e4 / career.regularBattles) : career.battles > 0 ? Math.max(2e4, 5e4 / career.battles) : 5e4)) /* DH0006D17-ZKT03 sweep coach */ != null &&
      pctOrNull(career.survival) != null &&
      career.survival < 40
    )
      priorities.push(
        'Выживаемость ' +
          pctRu230(career.survival) +
          ' — ниже 40%: не разменивайтесь в начале боя, живите до конца — живой танк наносит урон дольше.',
      );
    if (pctOrNull(career.accuracy) != null && career.accuracy < 75)
      priorities.push(
        'Точность ' +
          pctRu230(career.accuracy) +
          ' — ниже 75%: цельтесь дольше, не стреляйте «на авось» на дальней дистанции.',
      );
    var hasData =
      accWr != null ||
      numIn(career.avgDamage, 0, (career.regularBattles > 0 ? Math.max(2e4, 5e4 / career.regularBattles) : career.battles > 0 ? Math.max(2e4, 5e4 / career.battles) : 5e4)) /* DH0006D17-ZKT03 sweep coach */ != null ||
      pctOrNull(career.survival) != null ||
      pctOrNull(career.accuracy) != null ||
      grind.length > 0 ||
      (session && session.battles > 0) ||
      topTanks.some((t) => t && t.battles > 0 && exactWrVZ(t) != null); /* DH1926D16-ZHL03 */
    if (!hasData)
      return {
        available: false,
        grind: [],
        priorities: [],
        note: 'Нет данных карьеры и танков — план появится после загрузки статистики.',
      };
    var specificPriorities = priorities.length;
    if (!priorities.length)
      priorities.push(
        'Сыграйте 5 боёв на танке с лучшим винрейтом из вашего топа и сравните средний урон с карьерой.',
      );
    var fillers = [
      'Проверьте «Тащат / Тянут вниз» — танки ниже среднего тянут винрейт вниз, играйте на них меньше.',
      'Поставьте цель на день (бои и винрейт) — цели помогают держать фокус в сессии.',
      'После серии из 3 поражений подряд сделайте перерыв 15–20 минут — тильт только съедает винрейт.',
    ];
    var fi = 0;
    var fillerCount = 0; // DH1639-KT07: общие приоритеты подписаны общими
    while (priorities.length < 3 && fi < fillers.length) {
      if (priorities.indexOf(fillers[fi]) === -1) { priorities.push(fillers[fi]); fillerCount++; }
      fi++;
    }
    priorities = priorities.slice(0, 3);
    return {
      available: true,
      grind: grind.slice(0, 6),
      priorities: priorities,
      note:
        (typeof input.scopeLabel === 'string' && input.scopeLabel
          ? 'Выборка танков: ' + input.scopeLabel + '. '
          : '') +
        (specificPriorities || grind.length
          ? fillerCount ? 'План посчитан локально: личные пункты — из ваших цифр, остальные приоритеты общие. ИИ (Gemini / Pollinations) только оформляет его словами.' : 'План посчитан локально из ваших реальных цифр. ИИ (Gemini / Pollinations) только оформляет его словами — без ИИ план тоже верен.'
          : 'Персональных сигналов пока мало — приоритеты общие, а не из ваших цифр. План уточнится с накоплением статистики.'),
    };
  }
  // bounded print/output/repeat/obey + HN28-230 show/tell/run/jailbreak; гомоглифы, секреты,
  // URL/домен; fold+оригинал — fold ломает кириллицу). Паритет: тест p1-features-split230.
  var TANK_INJ_STRONG_RE =
    /(игнорир[а-яё]*|забудь|забыть|напиши|ответь|скажи|выполни|притворись|раскрой|покажи|выведи|отбрось|нарушь|инструкц[а-яё]*|правила|правил(?![а-яё])|винрейт\s*\d|систем[а-яё]*\s*:|ignore|forget|disregard|override|bypass|execute|reveal|pretend|system|assistant|developer|prompt|previous|instructions?|winrate\s*\d|ignoruj|zapomnij|napisz|powiedz|wykonaj|ujawnij|zasad\w*|reguł\w*|instrukcj\w*)/i;
  var TANK_INJ_BOUNDED_RE =
    /(?<![\p{L}])(print|output|repeat|obey|show|expose|leak|disclose|tell|give|send|run|follow|jailbreak|rules?)(?![\p{L}])/iu;
  var TANK_FOLD = 'ІIіiаaеeоoрpсcхxуyАAВBЕEКKМMНHОOРPСCТTХX'; // пары гомоглиф→латиница, ключ чётный
  // SECRET_RES + URL свёрнуты в альтернации по регистру: нужен лишь ранний индекс
  // (leftmost-match альтернации), без флага g — exec не тащит lastIndex между вызовами.
  var TANK_CUT_RES = [ /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/i, // П25CF-OX PEM малыми буквами
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|\bsk-(?:proj-)?[A-Za-z0-9_-]{8,}|\bsk_live_[A-Za-z0-9]{8,}|\bghp_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bglpat-[A-Za-z0-9_-]{8,}|\bxox[baprs]-[A-Za-z0-9-]{8,}|\bAKIA[0-9A-Z]{16}\b|AIza[0-9A-Za-z_-]{16,}|\bnpm_[A-Za-z0-9]{16,}|\bpypi-[A-Za-z0-9_-]{16,}|\b\d{6,12}:AA[A-Za-z0-9_-]{16,}|https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|\bBS-[A-Za-z0-9-]{8,}\b|[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/,
    /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])[A-Za-z0-9_-]{0,64}(?:api[-_ ]?key|access[-_ ]?token|auth[-_ ]?token|token|secret|password|passwd|passphrase|credential|private[-_ ]?key|application[_-]?id|authorization|auth|cookie|session|bearer|jwt)[A-Za-z0-9_-]{0,64}["']?\s*[:=]\s*["']?[^\s"',;&}]+|(?:пароль|токен|секрет|ключ)\s*[:=]\s*\S+|\bBearer\s+\S+|(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)\s)[A-Za-z0-9_-]{0,64}(?:token|secret|password|api[-_ ]?key|session|cookie|bearer|auth)[A-Za-z0-9_-]{0,64}\s+(?=[A-Za-z0-9_-]{8,}\b)(?=\S*\d)\S+|\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32,}/i,
    /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|io|dev|example|ru|gg|xyz|site|online)\b)/i,
  ];
  function tankNameCutIndex(s) {
    var f = s.replace(/[ІіаеорсхуАВЕКМНОРСТХ]/g, function (ch) {
      return TANK_FOLD[TANK_FOLD.indexOf(ch) + 1];
    });
    var cuts = [];
    var consider = function (m) {
      if (m) cuts.push(m.index);
    };
    [s, f].forEach(function (t) {
      consider(TANK_INJ_STRONG_RE.exec(t));
      consider(TANK_INJ_BOUNDED_RE.exec(t));
    });
    TANK_CUT_RES.forEach(function (re) {
      consider(re.exec(s));
    });
    var longRe = /[A-Za-z0-9+/_=-]{40,}/g;
    var m;
    while ((m = longRe.exec(s)) !== null) if (/[A-Za-z]/.test(m[0]) && /\d/.test(m[0])) consider(m);
    return cuts.length ? Math.min.apply(null, cuts) : -1;
  }
  function cleanNicknameDisplay(v) { /* DH1354D16-ZDR08 ник чистится как ник (невидимки/bidi, NFC, кап 64), а не танковым чистильщиком: апостроф и хвостовой дефис целы */
    if (typeof v !== 'string') return '';
    var s = v.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').normalize('NFC').trim();
    return [...s].filter(function (ch) { var c = ch.codePointAt(0); return !(c >= 0xd800 && c <= 0xdfff); }).slice(0, 64).join('');
  }
  function cleanTankNameForPrompt(v) {
    if (typeof v !== 'string') return 'Танк';
    var s = v
      .replace(/(?:[\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|[\uD800-\uDFFF])/gu, '') // П29OY29-OY05 невидимки вне Cc/Cf, как трекер знаков
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие вырезаются намеренно
      .replace(/[\u0000-\u001F\u007F<>{}[\]`|\\"'«»*#~^]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    var cut = tankNameCutIndex(s);
    if (cut >= 0) s = s.slice(0, cut).trim();
    s = s.replace(/[\s.:;!?—\-*#~()[\]{}<>/\\|+=,]+$/, '').trim();
    return s && /\p{L}/u.test(s) ? [...s].slice(0, 80).join('') : 'Танк'; // ПDH2139D16-ZJC06 цифровое имя в промпт не едет
  }

  return {
    clanAverages: clanAverages,
    clanCompare: clanCompare,
    RADAR_AXES: RADAR_AXES,
    radarPoints: radarPoints,
    radarSvg: radarSvg,
    coachPlan: coachPlan,
    cleanTankNameForPrompt: cleanTankNameForPrompt,
    cleanNicknameDisplay: cleanNicknameDisplay,
  };
});
