// p1-features-core4.js — распил p1-features.js (порция 4): coachPrompt/ Tankopedia-лайт/milestones/watchlist/playlist дословно; UMD, грузится после core3 и перед p1-features.js, API и порядок ключей прежние.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./p1-features-core.js'), require('./p1-features-core3.js'));
  else root.P1FeaturesCore4 = factory(root.P1FeaturesCore, root.P1FeaturesCore3);
})(typeof self !== 'undefined' ? self : this, function (Core, Core3) {
  // biome-ignore format: компактный список (лимит 550 строк ядра)
  var isArr = Core.isArr, isInt = Core.isInt, isSafeInt = Core.isSafeInt, oKeys = Core.oKeys,
      CREDIT_NOTE = Core.CREDIT_NOTE, isNum = Core.isNum, round = Core.round, numIn = Core.numIn,
      pctOrNull = Core.pctOrNull, pct2 = Core.pct2, readyWr230 = Core.readyWr230, pctTxt230 = Core.pctTxt230, isPastDateStr = Core.isPastDateStr, own = Core.own, pluralRu = Core.pluralRu; // FP05-230, П28KX28-LA03/LA07
  // biome-ignore format: компактный список (лимит 550 строк ядра)
  var coachPlan = Core3.coachPlan, cleanTankNameForPrompt = Core3.cleanTankNameForPrompt, cleanNicknameDisplay = Core3.cleanNicknameDisplay;
  // DH1734-LV03/LV04: строгая форма знака как marks-tracker230.
  var markOf230 = function (v) {
    var raw = v && typeof v === 'object' && !Array.isArray(v) ? v.m : v;
    var m =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'bigint'
          ? raw >= 0n && raw <= 4n
            ? Number(raw)
            : null /* DH2349D16-ZKP05 формы знака как трекер/фильтр */
          : typeof raw === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(raw.trim())
            ? Number(raw.trim().replace(',', '.'))
            : null;
    return isInt(m) && m >= 0 && m <= 4 ? m : null;
  };
  var canonPosIdZBM = function (v) {
    if (isSafeInt(v) && v > 0) return v;
    if (typeof v !== 'string') return null;
    var t = v.trim();
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      var bn = BigInt(t.replace(/^[+]/, ''));
      return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null;
    }
    if (/^[+]?0*[1-9]\d*\.000$/.test(t))
      return null; /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */
    if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
      var bn2 = BigInt(t.replace(/\.0+$/, ''));
      return bn2 > 0n && bn2 <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn2) : null;
    }
    if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
      var n = Number(t);
      return isSafeInt(n) && n > 0 ? n : null;
    }
    return null;
  }; // DH1109D16-ZBM02/ZBM03 формы id +123/123.0/0x7b — тот же аккаунт/танк
  var canonTankId230 = canonPosIdZBM; // DH1109D16-ZBM03 id танка каноничен классом
  // ПDH0144D17-ZLU02..ZLU04 остаток HN24: поля входа читаются снимком
  // безопасным чтением, списки — с капом сканирования (ZLU05/ZLU06).
  var sgZLU = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      return undefined;
    }
  };
  var snapZLU = (o, fields) => {
    if (!o || typeof o !== 'object') return o;
    var out = {};
    fields.forEach((k) => {
      out[k] = sgZLU(o, k);
    });
    return out;
  };
  var snapArrZLU = (v, fields, cap) => {
    var out = [];
    var len = 0;
    try {
      len = isArr(v) ? sgZLU(v, 'length') || 0 : 0;
    } catch (_e) {
      len = 0;
    }
    var n = Math.min(len, cap || 100000);
    for (var i = 0; i < n; i++) {
      var e = sgZLU(v, i);
      out.push(e && typeof e === 'object' ? snapZLU(e, fields) : e);
    }
    return out;
  };
  var snapInputZLU = (input) => {
    if (!input || typeof input !== 'object') return {};
    var o = snapZLU(input, [
      'todayStr',
      'scopeLabel',
      'lang',
      'accountId',
      'account_id',
      'region',
      'timeInBattlesSec',
    ]);
    o.career =
      snapZLU(sgZLU(input, 'career'), [
        'totalBattles',
        'regularBattles',
        'battles',
        'ratedBattles',
        'tournamentBattles',
        'wins',
        'winrate',
        'avgDamage',
        'accuracy',
        'survival',
        'recordDamage',
        'recordFrags',
        'recordXp',
        'lastBattleTime',
        'accountId',
        'account_id',
        'region',
      ]) || {};
    o.owner = sgZLU(input, 'owner');
    if (o.owner && typeof o.owner === 'object')
      o.owner = snapZLU(o.owner, ['accountId', 'account_id', 'region']);
    o.session = snapZLU(sgZLU(input, 'session'), ['battles', 'wins', 'winrate']) || null;
    o.topTanks = snapArrZLU(
      sgZLU(input, 'topTanks'),
      [
        'tankId',
        'tank_id',
        'name',
        'battles',
        'wins',
        'winrate',
        'mastery',
        'accountId',
        'account_id',
        'ownerAccountId',
        'region',
      ],
      100000,
    ).map((t) => {
      if (t && typeof t === 'object' && t.mastery && typeof t.mastery === 'object')
        t.mastery = snapZLU(t.mastery, [
          'm',
          'accountId',
          'account_id',
          'ownerAccountId',
          'region',
        ]);
      return t;
    });
    o.sessionTanks = snapArrZLU(
      sgZLU(input, 'sessionTanks'),
      ['tankId', 'tank_id', 'battles'],
      100000,
    );
    var mbt = sgZLU(input, 'masteryByTank');
    o.masteryByTank = {};
    if (mbt && typeof mbt === 'object') {
      try {
        oKeys(mbt)
          .slice(0, 100000)
          .forEach((k) => {
            var v = sgZLU(mbt, k);
            o.masteryByTank[k] =
              v && typeof v === 'object'
                ? snapZLU(v, ['m', 'accountId', 'account_id', 'ownerAccountId', 'region'])
                : v;
          });
      } catch (_e) {
        o.masteryByTank = {};
      }
    }
    return o;
  };
  /* DH1146D16-ZCA02 страж владельца вех/прогресса: явная метка без
     совпадающего владельца — чужая, legacy без меток — своя. */
  var foreignMarkOwnerZCA = function (o, owner) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
    var rawId =
      o.accountId != null ? o.accountId : o.account_id != null ? o.account_id : o.ownerAccountId;
    var regRaw = o.region;
    var hasId = rawId != null && rawId !== '';
    var hasReg = regRaw != null && regRaw !== '';
    if (!hasId && !hasReg) return false;
    var own =
      owner && typeof owner === 'object' ? owner : owner != null ? { accountId: owner } : null;
    if (!own) return true;
    var ownRaw = own.accountId != null ? own.accountId : own.account_id;
    var ownId = canonPosIdZBM(ownRaw);
    if (ownRaw != null && ownRaw !== '' && ownId == null) return true;
    if (hasId && (ownId == null || canonPosIdZBM(rawId) !== ownId)) return true;
    var canonReg = function (r) {
      var x = typeof r === 'string' ? r.trim().toLowerCase() : '';
      return x === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(x) ? x : null;
    };
    var ownReg = canonReg(own.region);
    if (own.region != null && own.region !== '' && !ownReg) return true;
    if (hasReg && (!canonReg(regRaw) || (ownReg && canonReg(regRaw) !== ownReg))) return true;
    return false;
  };
  var ownerFromInputZCA = function (input, career) {
    if (input && input.owner != null) return input.owner;
    if (input && (input.accountId != null || input.account_id != null || input.region != null))
      return {
        accountId: input.accountId != null ? input.accountId : input.account_id,
        region: input.region,
      };
    if (career && (career.accountId != null || career.account_id != null || career.region != null))
      return {
        accountId: career.accountId != null ? career.accountId : career.account_id,
        region: career.region,
      };
    return null;
  };
  function coachPrompt(input) {
    input = snapInputZLU(input); // ПDH0144D17-ZLU04 sweep HN24
    // biome-ignore format: компактно (лимит 550 строк ядра)
    var safeInput = Object.assign({}, input || {}, { topTanks: (isArr(input && input.topTanks) ? input.topTanks : []).filter(function (t) { return t && typeof t === 'object'; }).map(function (t) { return Object.assign({}, t, { name: cleanTankNameForPrompt(t.name) }); }) });
    var plan = coachPlan(safeInput);
    // DH2114-M2: язык задаёт вызывающий; localStorage — fallback веба.
    // biome-ignore format: компактно (лимит 550 строк ядра)
    var langPhrase = (function () { var l = input && input.lang; if (l !== 'en' && l !== 'uk' && l !== 'ru') { try { l = JSON.parse(localStorage.getItem('blitz-ideas-lang-v1') || '"ru"'); } catch (_e) { l = 'ru'; } } return l === 'en' ? 'in English' : l === 'uk' ? 'українською' : 'по-русски'; })();
    var c = (input && input.career) || {};
    var fmtNum = function (v, lo, hi, suffix) {
      // HN28-230: в промпт — округлённое значение, не 50.123456789.
      return numIn(v, lo, hi) != null
        ? String(round(v, 2)).replace('.', ',') + (suffix || '')
        : '—';
    };
    // biome-ignore format: компактно (лимит 550 строк ядра)
    var lines = ['Ты — тренер по World of Tanks Blitz. Отвечай ' + langPhrase + ', коротко, без звёздочек и воды.', 'Карьера игрока: боёв ' + fmtNum(c.totalBattles, 0, 1e6) + ', винрейт ' + fmtNum(c.winrate, 0, 100, '%') + ', средний урон ' + fmtNum(c.avgDamage, 0, 2e4) + ', точность ' + fmtNum(c.accuracy, 0, 100, '%') + ', выживаемость ' + fmtNum(c.survival, 0, 100, '%') + '.', 'План «что качать» (посчитан из реальных цифр):'];
    plan.grind.forEach(function (g) {
      lines.push('- ' + g.name + ': ' + g.reason);
    });
    lines.push('Три приоритета на следующую сессию:');
    plan.priorities.forEach(function (p, i) {
      lines.push(i + 1 + '. ' + p);
    });
    lines.push(
      'Оформи это как разбор тренера: 3 приоритета и план «что качать дальше», максимум 10 строк, конкретика по танкам и цифрам.',
    );
    var prompt = lines.join('\n');
    if (prompt.length > 3900) {
      prompt = prompt.slice(0, 3900);
      var cut = prompt.lastIndexOf('\n');
      if (cut > 0) prompt = prompt.slice(0, cut);
    }
    return prompt;
  }
  function tankSpec(tankId, specs) {
    // П27GX-YA06: версия источника только настоящая; нет/битая — «неизвестна», не 11.22.
    // biome-ignore format: компактно (лимит строк ядра)
    var specVersionRawZLU = sgZLU(specs, 'version');
    var specVersion =
      typeof specVersionRawZLU === 'string' && /^[\w.-]{1,32}$/.test(specVersionRawZLU.trim())
        ? specVersionRawZLU.trim()
        : null; // ПDH0144D17-ZLU03
    // biome-ignore format: компактно (лимит строк ядра)
    var noSpecReason = 'нет ТТХ для этого танка в файлах игры' + (specVersion ? ' ' + specVersion : '');
    // ПDH0144D16-TE01: канон id как TankSpecs.get/compareSpecs: '049'/' 49 ' — тот же танк.
    var idNum = canonTankId230(tankId);
    var idKey = idNum != null ? String(idNum) : '';
    // KK08-230: нечисловой/не-safe id — нет ТТХ, не available с NaN.
    if (idNum == null) /* ПDH0144D16-TE01 */ return { available: false, reason: noSpecReason };
    var tanksZLU = sgZLU(specs, 'tanks'); // ПDH0144D17-ZLU03 бросающий геттер таблицы — нет ТТХ, не исключение
    var row = null;
    try {
      row = tanksZLU && typeof tanksZLU === 'object' ? own(tanksZLU, idKey) : null;
    } catch (_e) {
      row = null;
    }
    if (!isArr(row) && tanksZLU && typeof tanksZLU === 'object') {
      try {
        var aliasRows = oKeys(tanksZLU)
          .slice(0, 100000)
          .filter(function (k) {
            return canonTankId230(k) === idNum;
          })
          .map(function (k) {
            return sgZLU(tanksZLU, k);
          })
          .filter(isArr);
        row =
          aliasRows.length &&
          aliasRows.every(function (r) {
            try {
              return JSON.stringify(r) === JSON.stringify(aliasRows[0]);
            } catch (_e2) {
              return r === aliasRows[0];
            }
          })
            ? aliasRows[0]
            : null;
      } catch (_e) {
        row = null;
      }
    } // WM10 алиас ключа таблицы, конфликт алиасов — нет ТТХ
    if (!isArr(row) || (sgZLU(row, 'length') || 0) < 12)
      return { available: false, reason: noSpecReason };
    row = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (i) {
      return sgZLU(row, i);
    }); // ПDH0144D17-ZLU03 элементы строки снимком
    row = row.map(function (v, i) {
      return i !== 9 && i !== 11 && typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())
        ? Number(v.trim())
        : v;
    }); // WM05 строгая десятичная форма всех числовых полей паспорта
    if (
      // ПMA5-230: HP — целое, дробное 100.5 не факт ТТХ (как LO05).
      !isInt(row[0]) ||
      numIn(row[0], 10, 1e4) == null ||
      !isInt(row[10]) ||
      row[10] < 1 ||
      row[10] >
        15 /* ПDH0144D17-ZLU10 уровень XII–XV как фильтр и справочник, танк не теряется целиком */
    )
      return { available: false, reason: noSpecReason };
    var code = function (v) {
      /* ПDH0144D16-TE03 строковый код '1' — тот же код */
      var n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
      return isInt(n) && n >= 0 && n <= 2 ? n : null;
    };
    // DH2144-U: физические капы tank-compare: вне капа — null.
    var intIn = function (v, lo, hi) {
      return isInt(v) && numIn(v, lo, hi) != null ? v : null;
    };
    // П27GX-YA06: валют две, цена целая с валютой (0 — только кредиты), ДПМ сходится с уроном/перезарядкой.
    // biome-ignore format: компактно (лимит строк ядра)
    var priceType = code(row[7]) === 0 || code(row[7]) === 1 ? code(row[7]) : null; // WM05 строковый тип цены
    // biome-ignore format: компактно (лимит строк ядра)
    var price = row[8] == null || priceType == null || !isInt(row[8]) || numIn(row[8], 0, 1e9) == null || (row[8] === 0 && priceType !== 0) ? null : row[8];
    var dmgVal = intIn(row[3], 1, 2000);
    var rawRelZLU = row[5] == null || numIn(row[5], 1, 60) == null ? null : round(row[5], 2);
    var relVal = code(row[9]) !== 0 ? null : rawRelZLU; // WM14 + ПDH0144D17-ZLU07 перезарядка только обычного орудия, неизвестный код — прочерк
    var dpmVal = intIn(row[6], 10, 10000);
    // biome-ignore format: компактно (лимит строк ядра)
    if (dpmVal != null && code(row[9]) !== 1 && code(row[9]) !== 2 && /* ПDH0144D16-TE03 */ dmgVal != null && rawRelZLU != null && Math.abs(dpmVal - (dmgVal * 60) / rawRelZLU) > Math.max(1, ((dmgVal * 60) / rawRelZLU) * 0.02) /* ПDH0144D17-ZLU07 сходимость ДПМ сверяется и при скрытой перезарядке */) dpmVal = null;
    return {
      available: true,
      tankId: idNum,
      hp: row[0],
      speed: numIn(row[1], 5, 120) == null ? null : round(row[1], 2), // ПDH0144D16-TE02
      viewRange: intIn(row[2], 50, 600),
      damage: intIn(row[3], 1, 2000),
      penetration: intIn(row[4], 1, 500),
      reload: relVal,
      dpm: dpmVal,
      priceType: priceType,
      price: price,
      gunType: code(row[9]),
      tier: row[10],
      tankType: code(row[11]),
      // ПРЕНД-C6: неизвестный код — «—», а не выдуманное «Обычное».
      gunTypeRu /* ПDH0144D16-TE03 */:
        code(row[9]) === 0
          ? 'Обычное'
          : code(row[9]) === 1
            ? 'Барабан'
            : code(row[9]) === 2
              ? 'Дозарядка'
              : '—',
      tankTypeRu:
        code(row[11]) === 0
          ? 'Исследуемый'
          : code(row[11]) === 1
            ? 'Премиум'
            : code(row[11]) === 2
              ? 'Коллекционный'
              : '—',
      // LC09-230 + П27GX-YA06: версия из specs — только безопасный
      // токен; нет настоящей — «версия неизвестна», не выдумка.
      source: specVersion ? 'Файлы игры, версия ' + specVersion : 'Файлы игры, версия неизвестна',
      note: 'Базовые значения без бонусов экипажа, оборудования и пайков — в бою цифры будут выше.',
    };
  }
  function compareSpecs(tankIds, specs) {
    var rows = [];
    var seenIds = /* @__PURE__ */ new Set();
    var dropped = 0;
    var duplicates = 0;
    // ПDH0144D17-ZLU06 кап как compareMany: сканирование входа до 100000,
    // сравнение до восьми танков, усечение названо числом, не молча.
    var idsLenZLU = 0;
    try {
      idsLenZLU = isArr(tankIds) ? sgZLU(tankIds, 'length') || 0 : 0;
    } catch (_e) {
      idsLenZLU = 0;
    }
    var inputCappedZLU = idsLenZLU > 100000;
    var uniqueIdsZLU = [];
    for (var iiZLU = 0; iiZLU < Math.min(idsLenZLU, 100000); iiZLU++) {
      var canonNum = canonTankId230(
        sgZLU(tankIds, iiZLU),
      ); /* ПDH0526D16-VS03 канон id тем же правилом, что tankSpec; ПDH0144D17-ZLU03 элемент снимком */
      if (canonNum == null) {
        dropped++;
        continue;
      } /* ПDH0526D16-VS03 каждый невалидный вход назван числом */
      var canonKey = String(canonNum);
      if (seenIds.has(canonKey)) {
        duplicates++;
        dropped++;
        continue;
      } /* ПDH0526D16-VS03 дубли считаются в dropped, как compareMany */
      seenIds.add(canonKey);
      uniqueIdsZLU.push(canonNum);
    }
    var truncatedCountZLU = Math.max(0, uniqueIdsZLU.length - 8);
    // ПDH0144D17-ZLU06 таблица алиасов нормализуется один раз: неизвестный
    // id не сканирует ключи таблицы заново на каждый id (было квадратично).
    var specsSnapZLU = { version: sgZLU(specs, 'version'), tanks: {} };
    var tanksRawZLU = sgZLU(specs, 'tanks');
    if (tanksRawZLU && typeof tanksRawZLU === 'object') {
      try {
        var exactZLU = {};
        var aliasZLU = {};
        var aliasConflictZLU = /* @__PURE__ */ new Set();
        oKeys(tanksRawZLU)
          .slice(0, 100000)
          .forEach((k) => {
            var cid = canonTankId230(k);
            if (cid == null) return;
            var r = sgZLU(tanksRawZLU, k);
            if (k === String(cid)) exactZLU[cid] = r;
            else if (Object.hasOwn(aliasZLU, cid)) {
              var sameZLU = false;
              try {
                sameZLU = JSON.stringify(aliasZLU[cid]) === JSON.stringify(r);
              } catch (_e2) {
                sameZLU = aliasZLU[cid] === r;
              }
              if (!sameZLU) aliasConflictZLU.add(cid);
            } else aliasZLU[cid] = r;
          });
        Object.keys(aliasZLU).forEach((cid) => {
          if (!aliasConflictZLU.has(Number(cid))) specsSnapZLU.tanks[cid] = aliasZLU[cid];
        });
        Object.keys(exactZLU).forEach((cid) => {
          if (isArr(exactZLU[cid])) specsSnapZLU.tanks[cid] = exactZLU[cid];
        });
      } catch (_e) {
        specsSnapZLU.tanks = {};
      }
    }
    uniqueIdsZLU.slice(0, 8).forEach((canonNum) => {
      var s = tankSpec(canonNum, specsSnapZLU);
      // DH2144-U: неизвестный танк не теряется молча — dropped числом.
      if (s.available) rows.push(s);
      else dropped++;
    });
    if (!rows.length)
      return {
        available: false,
        rows: [],
        dropped: dropped,
        duplicates: duplicates /* ПDH0526D16-VS03 */,
        truncated: truncatedCountZLU > 0,
        truncatedCount: truncatedCountZLU,
        inputCapped: inputCappedZLU /* ПDH0144D17-ZLU06 */,
        note: 'Нет ТТХ ни для одного из выбранных танков.',
      };
    function best(field, higher) {
      // DH2144-U: «лучший» только при >=2, без потерянных, все известны.
      if (rows.length < 2 || dropped > 0 || truncatedCountZLU > 0 || inputCappedZLU) return null; // ПDH0144D17-ZLU06 лучший по усечённому входу не объявляется
      if (
        (field === 'reload' || field === 'dpm') &&
        rows.some(function (r) {
          return r.gunType == null;
        })
      )
        return null; /* ПDH2346D16-ZKQ07 + ПDH0144D17-ZLU07 неизвестный тип орудия — лучший по перезарядке и ДПМ не называется */
      var src =
        field === 'reload'
          ? rows.filter(function (r) {
              return r.gunType === 0;
            })
          : rows;
      var vals = src
        .map(function (r) {
          return r[field];
        })
        .filter(isNum);
      if (vals.length < 2 || vals.length !== src.length) return null;
      return higher ? Math.max.apply(null, vals) : Math.min.apply(null, vals);
    }
    return {
      available: true,
      rows: rows,
      dropped: dropped,
      duplicates: duplicates /* ПDH0526D16-VS03 */,
      truncated: truncatedCountZLU > 0,
      truncatedCount: truncatedCountZLU,
      inputCapped: inputCappedZLU /* ПDH0144D17-ZLU06 */,
      best: {
        hp: best('hp', true),
        dpm: best('dpm', true),
        damage: best('damage', true),
        penetration: best('penetration', true),
        speed: best('speed', true),
        viewRange: best('viewRange', true),
        reload: best('reload', false),
      },
      creditNote: CREDIT_NOTE,
    };
  }
  function equipmentAdvice(tankType, tier) {
    // HN24-230: объект с бросающим toString — не класс танка.
    var t = typeof tankType === 'string' ? tankType.trim().toLowerCase() : ''; // WM07 аббревиатура с пробелами — тот же класс
    var base = {
      ht: [
        'Улучшенная броня — живучесть в размене.',
        'Досылатель — ДПМ в ближнем бою.',
        'Улучшенная оптика или вентиляция — обзор/все характеристики.',
      ],
      mt: ['Досылатель — ДПМ.', 'Стабилизатор — точность на ходу.', 'Улучшенная оптика — обзор.'],
      td: ['Досылатель — ДПМ.', 'Маскировочная сеть — незаметность.', 'Улучшенная оптика — обзор.'],
      lt: [
        'Улучшенная оптика — обзор.',
        'Маскировочная сеть — незаметность.',
        'Улучшенная вентиляция — все характеристики.',
      ],
    };
    var classRes = {
      lt: 'л[её]гк[a-zа-яё]*|light[\\s_-]*tank|light',
      ht: 'тяжёл[a-zа-яё]*|тяжел[a-zа-яё]*|heavy[\\s_-]*tank|heavy',
      td: 'пт-сау|пт|at[\\s_-]*spg|tank[\\s_-]*destroyer',
      mt: 'средн[a-zа-яё]*|medium[\\s_-]*tank|medium',
    }; // WM08 + ПDH0144D17-ZLU08 snake-формы класса
    var mentioned = function (k) {
      if (t === k) return true;
      var re = new RegExp('(^|[^a-zа-яё])(' + classRes[k] + ')([^a-zа-яё]|$)', 'g');
      var m;
      while ((m = re.exec(t))) {
        var before = t.slice(0, m.index + m[1].length);
        var clause = before.split(/[,;]|\s+(?:а|но|but)\s+/).pop();
        if (!/(^|[^a-zа-яё])(not|no|не|нет)([^a-zа-яё]|$)/.test(clause)) return true;
        if (re.lastIndex === m.index) re.lastIndex++;
      }
      return false;
    }; // WM08 отрицание относится к своему классу, явно названный другой получает совет
    var key = mentioned('lt')
      ? 'lt'
      : mentioned('ht')
        ? 'ht'
        : mentioned('td')
          ? 'td'
          : mentioned('mt')
            ? 'mt'
            : null; // WM07/WM08
    if (!key)
      return {
        advice: [],
        note: 'Для этого класса совета нет: в Blitz нет САУ, а неизвестный класс не подменяется средним танком.',
      };
    var advice = base[key].slice();
    // KK07-230: tier только целое 1..15; null/''/0 — не «низкий уровень» (ПDH0144D17-ZLU10).
    var tr =
      isInt(tier) && tier >= 1 && tier <= 15
        ? tier
        : typeof tier === 'string' &&
            /^\+?\d+$/.test(tier.trim()) &&
            Number(tier.trim()) >= 1 &&
            Number(tier.trim()) <= 15
          ? Number(tier.trim())
          : null;
    if (tr != null && tr <= 4)
      advice.push(
        'Низкий уровень: слотов оборудования меньше — сначала досылатель/оптика по классу.',
      );
    else if (tr != null && tr >= 8)
      advice.push(
        'Высокий уровень: все три слота — под роль танка, маскировка/оптика решают на открытых картах.',
      );
    return {
      advice: advice,
      note: 'Совет по классу и уровню танка, а не данные из API: оборудование игрока API не отдаёт. Подбирайте под свой стиль.',
    };
  }
  function peekabooInfo(tankId, specs) {
    var s = tankSpec(tankId, specs);
    if (!s.available) return { available: false, reason: s.reason };
    return {
      available: true,
      dpm: s.dpm,
      reload: s.reload,
      damage: s.damage,
      penetration: s.penetration,
      penetrationChance: null,
      trackRepairTime: null,
      note: 'Шанс пробития зависит от брони цели и угла — в API модели брони нет, поэтому не считается. Время ремонта гусеницы API не публикует. ДПМ и пробитие — из ТТХ.',
    };
  }
  // biome-ignore format: компактно, модуль >600 до NS28
  function milestones(input) {
    input = input || {}; var career = input.career || {}; var battleValsNS = [career.totalBattles, career.regularBattles, career.battles, career.ratedBattles, career.tournamentBattles]; var zeroBattlesNS = ((isInt(career.totalBattles) && career.totalBattles === 0) || (isInt(career.battles) && career.battles === 0) || (career.regularBattles === 0 && career.ratedBattles === 0 && career.tournamentBattles === 0)) && !battleValsNS.some(function (v) { return isInt(v) && v > 0 && v <= 1e6; }); // П28NS28-NS07 известный ноль боёв карьеры отменяет рекорды и Мастера ленты
    var feed = [];
    if (!zeroBattlesNS && numIn(career.recordDamage, 1, 5e4) != null /* ПDH0206D16-TO01 рекорд боя до 50000 */)
      feed.push({
        kind: 'damage',
        title: 'Рекорд урона за бой',
        value: career.recordDamage,
        // ПРЕНД-C6: дата рекорда неизвестна — lastBattleTime ею не является.
        date: null,
      });
    if (!zeroBattlesNS && isInt(career.recordFrags) && career.recordFrags >= 1 && career.recordFrags <= 14 /* DH1109D16-ZBM06 рекорд фрагов шире 7x7, кап как в квестах */)
      feed.push({
        kind: 'frags',
        title: 'Рекорд фрагов за бой',
        value: career.recordFrags,
        date: null,
      });
    if (!zeroBattlesNS && numIn(career.recordXp, 1, 1e4) != null)
      feed.push({ kind: 'xp', title: 'Рекорд опыта за бой', value: career.recordXp, date: null });
    if (isInt(career.totalBattles) && career.totalBattles >= 1 && career.totalBattles <= 1e6)
      feed.push({ kind: 'battles', title: 'Всего боёв', value: career.totalBattles, date: null });
    if (
      !zeroBattlesNS && career.lastBattleTime != null &&
      isFinite(new Date(career.lastBattleTime).getTime()) && // FE19: последний бой не в 2999 году и не до Blitz.
      new Date(career.lastBattleTime).getTime() >= Date.UTC(2014, 0, 1) &&
      new Date(career.lastBattleTime).getTime() <= Date.now() + 864e5
    )
      feed.push({
        kind: 'last',
        title: 'Дата последнего боя',
        value: career.lastBattleTime,
        date: career.lastBattleTime,
      });
    if (!zeroBattlesNS && numIn(input.timeInBattlesSec, 1, 1e9) != null)
      feed.push({ kind: 'time', title: 'Время в боях', value: input.timeInBattlesSec, date: null });
    var seenMasters = /* @__PURE__ */ new Set();
    var masters = (isArr(input.topTanks) ? input.topTanks : []).filter(function (t) {
      // DH1734-LV04: канонический id ('049'==49, tank_id) и строгий знак ('4'/{m:4}).
      var ownerZCA = ownerFromInputZCA(input, career); /* DH1146D16-ZCA02 */
      var battlesZCA = typeof t && t && typeof t.battles === 'string' && /^\d+$/.test(t.battles.trim()) ? Number(t.battles.trim()) : t && t.battles;
      var battlesBadZCA = t && t.battles != null && t.battles !== '' && !(isInt(battlesZCA) && battlesZCA >= 1 && battlesZCA <= 1000000); /* DH1146D16-ZCA10 бои 0/-5/1.5 — не веха, неизвестные бои знак не отменяют */
      if (!t || zeroBattlesNS || battlesBadZCA || foreignMarkOwnerZCA(t, ownerZCA) || foreignMarkOwnerZCA(t.mastery, ownerZCA) || markOf230(t.mastery) !== 4) return false; // П28NS28-NS07 + DH1146D16-ZCA02/ZCA10
      var cid = canonTankId230(t.tankId != null ? t.tankId : t.tank_id);
      var key = cid != null ? 'id:' + cid : 'name:' + String(t.name || '');
      if (seenMasters.has(key)) return false;
      seenMasters.add(key);
      return true;
    });
    masters.forEach(function (t) {
      // LC18-230: Мастер без имени — не пустая строка в ленте.
      var masterName = typeof t.name === 'string' ? cleanTankNameForPrompt(t.name) : '';
      if (masterName)
        feed.push({ kind: 'master', title: 'Мастер на танке', value: masterName, date: null });
    });
    return {
      available: feed.length > 0,
      feed: feed.slice(0, 100),
      total: feed.length, // MAXE-03c-230: паритет с exe
      note: 'Рекорды за бой — только из боёв, замеченных приложением/сайтом: API рекорды за бой не отдаёт.',
    };
  }
  function masteryProgress(masterySnapshots, tankNames, owner) {
    /* DH1146D16-ZCA02 владелец снимков */
    var dates = oKeys(masterySnapshots || {})
      // ПMA4-230: та же нижняя граница 2014, что в эволюции (KY07).
      .filter((d) => isPastDateStr(d) && d >= '2014-01-01')
      .sort();
    var byTank = /* @__PURE__ */ new Map();
    var markDatesZCA = new Set(); /* DH1146D16-ZCA09 даты с известными знаками */
    dates.forEach(function (d) {
      var day =
        masterySnapshots[d] && typeof masterySnapshots[d] === 'object' ? masterySnapshots[d] : {};
      oKeys(day).forEach(function (rawId) {
        // DH1734-LV03: старые снимки производителя хранили {m,at} — читаем строгую форму, рост знака по ним виден.
        if (foreignMarkOwnerZCA(day[rawId], owner))
          return; /* DH1146D16-ZCA02 чужой снимок знака вне прогресса */
        var v = markOf230(day[rawId]);
        if (v == null) return;
        // LC08-230: '049' и 49 — один танк; разметка — не танк. AV07-230 (паритет exe): безопасный токен-id (constructor/ __proto__) не теряется: Map-ключ, имя через own().
        var id = canonPosIdZBM(String(rawId)); // DH1109D16-ZBM03 снимок знака +7/7.0/0x7 — один танк
        if (id == null) return; /* DH1146D16-ZCA08 служебный токен constructor — не танк */
        markDatesZCA.add(d); /* DH1146D16-ZCA09 */
        var rec = byTank.get(id);
        if (!rec) {
          // biome-ignore format: компактная запись (лимит 550 строк ядра)
          rec = { first: d === dates[0] ? v : null, firstSeen: v, firstSeenDate: d, last: v, timeline: [{ date: d, mastery: v }] };
          byTank.set(id, rec);
          return;
        }
        // COREB04-230: знак — исторический max; дубль даты — одна точка с max.
        if (v <= rec.last) return;
        var lastPoint = rec.timeline[rec.timeline.length - 1];
        if (lastPoint && lastPoint.date === d) lastPoint.mastery = v;
        else rec.timeline.push({ date: d, mastery: v });
        rec.last = v;
        if (rec.firstSeenDate === d) {
          rec.firstSeen = v;
          if (rec.first != null) rec.first = v;
        }
      });
    });
    var rows = [];
    byTank.forEach(function (rec, id) {
      rows.push({
        tankId: id,
        name:
          typeof own(tankNames, id) === 'string' && cleanTankNameForPrompt(own(tankNames, id))
            ? cleanTankNameForPrompt(own(tankNames, id))
            : 'Танк #' + id,
        from: rec.firstSeen, // DH1414-IH05: первое наблюдение, не null у танка с середины истории
        to: rec.last,
        improved: rec.last > rec.firstSeen, // KK06-230: рост с первого наблюдения
        timeline: rec.timeline,
      });
    });
    rows.sort(function (x, y) {
      var dx = x.timeline.length ? x.to - x.timeline[0].mastery : -99;
      var dy = y.timeline.length ? y.to - y.timeline[0].mastery : -99;
      // ПDH0304D16-UB01: равный рост — тай-брейк имя -> tankId, порядок
      // не зависит от даты первого появления танка в снимках.
      return (
        y.improved - x.improved ||
        dy - dx ||
        String(x.name || '').localeCompare(String(y.name || ''), 'ru', { numeric: true }) ||
        (typeof x.tankId === 'number' && typeof y.tankId === 'number'
          ? ((x, y) => {
              const s = (v) => {
                const t =
                  typeof v === 'bigint'
                    ? v.toString()
                    : typeof v === 'number' && Number.isInteger(v)
                      ? BigInt(v).toString()
                      : typeof v === 'string'
                        ? v.trim()
                        : '';
                return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
              };
              const sx = s(x),
                sy = s(y);
              return sx === sy
                ? 0
                : !sx
                  ? 1
                  : !sy
                    ? -1
                    : sx.length !== sy.length
                      ? sx.length - sy.length
                      : sx < sy
                        ? -1
                        : 1;
            })(x.tankId, y.tankId)
          : String(x.tankId).localeCompare(String(y.tankId), 'ru', { numeric: true }))
      );
    });
    return {
      available:
        markDatesZCA.size >= 2 &&
        rows.length > 0 /* DH1146D16-ZCA09 второй снимок без знаков прогресс не подтверждает */,
      rows: rows.slice(0, 1000),
      totalRows: rows.length,
      truncated: rows.length > 1000, // MAXE-03d-230: паритет с exe
      from: dates[0] || null,
      to: dates[dates.length - 1] || null,
      improvedCount: rows.filter(function (r) {
        return r.improved;
      }).length,
      note: 'Знак 0 — нет, 1 — III класс, 2 — II класс, 3 — I класс, 4 — Мастер. Прогресс — только с даты начала снимков.',
    };
  }
  function grindAdvice(input) {
    var plan = coachPlan(snapInputZLU(input)); // ПDH0144D17-ZLU04 sweep HN24
    return {
      available: plan.available,
      grind: plan.grind,
      priorities: plan.priorities,
      note: plan.note,
    };
  }
  function watchlistSort(entries) {
    entries = snapArrZLU(
      entries,
      [
        'account_id',
        'accountId',
        'nickname',
        'name',
        'region',
        'battles',
        'wins',
        'winrate',
        'avgDamage',
        'missing',
        'stale',
      ],
      100000,
    ); // ПDH0144D17-ZLU02/ZLU05 снимок полей и кап сканирования входа, сортировка не режет список до десяти
    var seen = /* @__PURE__ */ new Set();
    var byKeyZLU = /* @__PURE__ */ new Map();
    var byNoRegionZLU = /* @__PURE__ */ new Map();
    var byAnyZLU = /* @__PURE__ */ new Map(); // ПDH0144D17-ZLU05 поиск дубля Map, не разворот seen и не линейный find
    var list = [];
    /* DH2124D16-ZJA03 карантин конфликтных дублей: перестановка входа итог не меняет, третий дубль карантин не воскрешает */
    var counterConflictZJA = /* @__PURE__ */ new WeakSet();
    var winsConflictZJA = /* @__PURE__ */ new WeakSet();
    var dmgConflictZJA = /* @__PURE__ */ new WeakSet();
    var dmgCapZJA = function (battles) {
      return battles > 0 ? Math.max(2e4, 5e4 / battles) : battles === 0 ? 0 : 5e4;
    }; /* DH2124D16-ZJA04 пол капа урона 50000, как validateWatchlist */
    var mergeWatchStats = function (prior, e) {
      if (!prior || !e) return;
      if (
        (!prior.nickname || prior.nickname === '—') &&
        [e.nickname, e.name].some(function (x) {
          return typeof x === 'string' && cleanNicknameDisplay(x);
        })
      )
        prior.nickname = cleanNicknameDisplay(
          [e.nickname, e.name].find(function (x) {
            return typeof x === 'string' && cleanNicknameDisplay(x);
          }),
        ); /* ПDH2009D16-ZIC02 ник дубля дополняет заглушку */
      var b = isInt(e.battles) && e.battles >= 0 && e.battles <= 1e6 ? e.battles : null;
      var w =
        isInt(e.wins) &&
        e.wins >= 0 &&
        e.wins <= 1e6 &&
        !(b != null && e.wins > b) &&
        !(e.battles != null && b == null)
          ? e.wins
          : null; /* ПDH2009D16-ZIC04 невозможные бои карантинят пару */
      /* DH2124D16-ZJA03 конфликт счётчиков дубля — карантин пары, а не победа порядка входа */
      if (prior.battles != null && b != null && prior.battles !== b) {
        counterConflictZJA.add(prior);
        prior.battles = null;
        prior.wins = null;
        prior.winrate = null;
        prior.avgDamage = null;
      } else if (prior.battles != null && prior.wins != null && w != null && prior.wins !== w) {
        winsConflictZJA.add(prior);
        prior.wins = null;
        prior.winrate = null;
      }
      if (!counterConflictZJA.has(prior)) {
        if (prior.battles == null && b != null) prior.battles = b;
        if (
          !winsConflictZJA.has(prior) &&
          prior.wins == null &&
          w != null &&
          !(prior.battles != null && w > prior.battles)
        )
          prior.wins = w;
        if (prior.battles === 0) {
          prior.winrate = null;
          prior.avgDamage = null;
        } /* ПDH2009D16-ZIC01 ноль боёв при слиянии — без винрейта и урона */ else if (
          prior.battles != null &&
          prior.battles > 0 &&
          prior.wins != null &&
          prior.wins <= prior.battles
        )
          prior.winrate = pct2(prior.wins, prior.battles);
        else if (!winsConflictZJA.has(prior) && prior.winrate == null && e.winrate != null)
          prior.winrate =
            prior.battles != null && prior.battles > 0
              ? readyWr230(e.winrate, prior.battles)
              : pctOrNull(
                  e.winrate,
                ); /* DH1926D16-ZHL03 готовый % достижим при известном знаменателе */
        var eDmgZJA =
          e.avgDamage != null
            ? numIn(e.avgDamage, 0, dmgCapZJA(b != null ? b : prior.battles))
            : null;
        if (prior.avgDamage != null && eDmgZJA != null && prior.avgDamage !== eDmgZJA) {
          dmgConflictZJA.add(prior);
          prior.avgDamage = null;
        } /* DH2124D16-ZJA03 конфликт урона — карантин */ else if (
          !dmgConflictZJA.has(prior) &&
          prior.battles !== 0 &&
          prior.avgDamage == null &&
          eDmgZJA != null
        )
          prior.avgDamage = eDmgZJA;
      }
      /* DH2124D16-ZJA02 missing/stale переживают слияние, только если итог реально без свежих счётчиков: свежая полная запись пометок не несёт в обоих порядках */
      var eFreshZJA = b != null && w != null;
      var priorFreshZJA = prior.battles != null && prior.wins != null;
      if (eFreshZJA && e.missing !== true) prior.missing = false;
      else if (e.missing === true && !priorFreshZJA) prior.missing = true;
      if (eFreshZJA && e.stale !== true) prior.stale = false;
      else if (e.stale === true && !priorFreshZJA) prior.stale = true;
    };
    (isArr(entries) ? entries : []).forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      /* DH2124D16-ZJA01 конфликт форм id в показе не выбирает игрока порядком полей: запись карантинится, как валидаторы сохранения и импорта */
      if (
        e.account_id != null &&
        e.accountId != null &&
        canonPosIdZBM(e.account_id) !== canonPosIdZBM(e.accountId)
      )
        return;
      var rawId = e.account_id != null ? e.account_id : e.accountId;
      // LC05-230: строковый id, принятый watchlistValidate, живёт и в sort.
      var id = canonPosIdZBM(rawId) != null ? canonPosIdZBM(rawId) : rawId; // DH1109D16-ZBM02 формы id аккаунта в вотчлисте — тот же аккаунт
      // П24BH-MY05 + П25CG-PD05: регион — только белый список eu/na/asia (как watchlistValidate), чужой регион фактом в выдачу не идёт; дубль без региона схлопывается с явным регионом того же id.
      var regionRaw = typeof e.region === 'string' ? e.region.trim().toLowerCase() : '';
      var regionNorm = regionRaw === 'com' ? 'na' : regionRaw; // П27HH-ZA02 com -> na
      if (['eu', 'na', 'asia'].indexOf(regionNorm) === -1) regionNorm = null;
      var seenKey = (regionNorm || '') + ':' + id; // DH2304-AP5
      var dupNoRegion = byNoRegionZLU.has(id) || (!regionNorm && byAnyZLU.has(id)); // ПDH0144D17-ZLU05
      if (regionNorm && byNoRegionZLU.has(id) && isSafeInt(id) && id > 0) {
        var priorNoRegion = byNoRegionZLU.get(id);
        if (priorNoRegion) {
          mergeWatchStats(priorNoRegion, e);
          priorNoRegion.region = regionNorm;
          seen.delete(':' + id);
          seen.add(seenKey);
          byNoRegionZLU.delete(id);
          byKeyZLU.set(seenKey, priorNoRegion); // ПDH0144D17-ZLU05
        }
        return;
      }
      if (!isSafeInt(id) || id <= 0 || seen.has(seenKey) || dupNoRegion) {
        if (isSafeInt(id) && id > 0)
          mergeWatchStats(
            regionNorm ? byKeyZLU.get(seenKey) || byNoRegionZLU.get(id) : byAnyZLU.get(id),
            e,
          );
        return;
      } // ПDH0144D17-ZLU05
      seen.add(seenKey);
      // HN03-230: whitelist полей — apiKey/token входа не едут в UI/storage.
      list.push({
        account_id: id,
        // П25CV-QQ07: ник игрока без танкового фолбэка — пустой/bidi ник честное «—», настоящее имя «Танк» сохраняется.
        nickname: (function () {
          // П28LA28-LG03: одна правда с watchlistValidate — первый видимый ник из nickname/name.
          var rawNick =
            [e.nickname, e.name].find(function (x) {
              return (
                typeof x === 'string' &&
                x
                  .replace(
                    /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
                    '',
                  )
                  .trim()
              );
            }) || (typeof e.nickname === 'string' ? e.nickname : e.name);
          if (typeof rawNick !== 'string') return '—';
          return (
            cleanNicknameDisplay(rawNick) || '—'
          ); /* DH1354D16-ZDR08 ник как сохранён, не танковая чистка */
        })(),
        region: regionNorm,
        // П24BH-MY04: невозможные счётчики — null, не факт: бои до
        // 1e6, побед не больше боёв.
        battles: isInt(e.battles) && e.battles >= 0 && e.battles <= 1e6 ? e.battles : null,
        wins:
          isInt(e.wins) &&
          e.wins >= 0 &&
          e.wins <= 1e6 &&
          !(e.battles != null && !(isInt(e.battles) && e.battles >= 0 && e.battles <= 1e6)) &&
          !(isInt(e.battles) && e.battles >= 0 && e.battles <= 1e6 && e.wins > e.battles)
            ? e.wins /* ПDH2009D16-ZIC04 */
            : null,
        // П25CG-PD06: одна правда о винрейте — при известных wins/battles
        // винрейт пересчитывается из них и ведёт сортировку, поле без
        // счётчиков остаётся как есть.
        // П25CV-QQ08: известный ноль боёв — винрейта не существует (null),
        // как невозможные счётчики MY04; без счётчиков поле как раньше.
        winrate:
          e.battles != null && !(isInt(e.battles) && e.battles >= 0 && e.battles <= 1e6)
            ? null /* ПDH2009D16-ZIC04 невозможные бои — без винрейта пары */
            : isInt(e.battles) && e.battles === 0
              ? null
              : isInt(e.battles) &&
                  e.battles > 0 &&
                  e.battles <= 1e6 &&
                  isInt(e.wins) &&
                  e.wins >= 0 &&
                  e.wins <= e.battles
                ? pct2(e.wins, e.battles) // П28KX28-LA03: края процента из счётчиков
                : isInt(e.battles) && e.battles > 0 && e.battles <= 1e6
                  ? readyWr230(e.winrate, e.battles)
                  : pctOrNull(e.winrate),
        avgDamage:
          isInt(e.battles) && e.battles === 0
            ? null
            : numIn(
                e.avgDamage,
                0,
                dmgCapZJA(
                  isInt(e.battles) && e.battles >= 0 && e.battles <= 1e6 ? e.battles : null,
                ),
              ) /* DH2124D16-ZJA04 */,
        missing: e.missing === true,
        stale: e.stale === true, // DH2304-AP11 + П28OT28-OT01 прежние данные помечены, не свежие
      });
      var pushedZLU = list[list.length - 1];
      byKeyZLU.set(seenKey, pushedZLU);
      if (!regionNorm) byNoRegionZLU.set(id, pushedZLU);
      if (!byAnyZLU.has(id)) byAnyZLU.set(id, pushedZLU); // ПDH0144D17-ZLU05
    });
    // П23AT-DU09: сортировка с учётом выборки — усадка винрейта к 50%
    // приором 30 боёв (1 бой 100% не возглавляет список над ветераном);
    // вторичный ключ — бои, затем ник для стабильного порядка.
    var score = function (e) {
      // П28OT28-OT03: без знаменателя — не приор 50, ниже известного, между собой по винрейту
      if (e.winrate == null) return -1;
      if (e.battles == null) return -0.5 + e.winrate / 1000;
      var exactWrVZ =
        e.wins != null && e.battles > 0
          ? (100 * e.wins) / e.battles
          : e.winrate; /* ПDH0544D16-VZ02 усадка от точной дроби wins/battles, не pct2-округления */
      return (exactWrVZ * e.battles + 50 * 30) / (e.battles + 30);
    };
    list.sort(function (a, b) {
      return (
        score(b) - score(a) ||
        (b.battles || 0) - (a.battles || 0) ||
        String(a.nickname).localeCompare(String(b.nickname), 'ru', { numeric: true }) ||
        // П26EB-230 (TY06): полное равенство — финальный тай-брейк
        // регион и account_id, порядок не зависит от входа.
        String(a.region || '').localeCompare(String(b.region || '')) ||
        a.account_id - b.account_id
      );
    });
    return list; /* ПDH0526D16-VS05 сортировка не режет вотчлист молча до десяти: лимит 10 — только валидатор сохранения, записи сверх него видны целиком */
  }
  function watchlistValidate(list) {
    var listLenZLU = 0;
    try {
      if (!isArr(list)) return { ok: false, error: 'watchlist — не список' };
      listLenZLU = sgZLU(list, 'length') || 0;
    } catch (_e) {
      return { ok: false, error: 'watchlist — не список' };
    } // ПDH0144D17-ZLU02
    if (listLenZLU > 10) return { ok: false, error: 'в watchlist максимум 10 игроков' };
    var seenIds = /* @__PURE__ */ new Set();
    for (var i = 0; i < listLenZLU; i++) {
      var e = sgZLU(list, i);
      // ПDH0144D17-ZLU02 бросающий геттер записи — поименный отказ, не исключение.
      if (e && typeof e === 'object' && !isArr(e)) {
        var threwZLU = false;
        var snapEntryZLU = {};
        ['account_id', 'accountId', 'nickname', 'name', 'region'].forEach(function (k) {
          try {
            snapEntryZLU[k] = e[k];
          } catch (_e2) {
            threwZLU = true;
          }
        });
        if (threwZLU) return { ok: false, error: 'элемент watchlist недоступен для чтения' };
        e = snapEntryZLU;
      }
      if (!e || typeof e !== 'object' || isArr(e)) {
        return { ok: false, error: 'элемент watchlist должен быть объектом' };
      }
      /* DH2124D16-ZJA01 конфликт форм id отклоняется поименно, равные формы — один id; дубль реального id ловится ниже тем же ключом */
      if (
        e.account_id != null &&
        e.accountId != null &&
        canonPosIdZBM(e.account_id) !== canonPosIdZBM(e.accountId)
      )
        return { ok: false, error: 'конфликт account_id/accountId в watchlist' };
      var id = e.account_id != null ? e.account_id : e.accountId;
      var idNum = canonPosIdZBM(id) != null ? canonPosIdZBM(id) : id;
      if (typeof idNum !== 'number' || !isSafeInt(idNum) || idNum <= 0) {
        return { ok: false, error: 'account_id watchlist должен быть положительным целым' };
      }
      var regRawHH = typeof e.region === 'string' ? e.region.trim().toLowerCase() : '';
      var regNorm = regRawHH === 'com' ? 'na' : regRawHH; // П27HH-ZA02 com -> na в ключе дубля
      var dupKey = regNorm + ':' + idNum; // DH2304-AP5
      // П24AS-LF06: пустой регион при сохранении станет регионом
      // настроек — дубль с явным регионом того же ID отклоняется.
      if (
        seenIds.has(dupKey) ||
        seenIds.has(':' + idNum) ||
        (regNorm === '' && [...seenIds].some((k) => k.endsWith(':' + idNum)))
      )
        return { ok: false, error: 'дубли account_id в watchlist' };
      seenIds.add(dupKey);
      // П28LA28-LG03: первый видимый ник из nickname/name, как sort (пустое name не прячет nickname).
      var name =
        [e.nickname, e.name].find(function (x) {
          return (
            typeof x === 'string' &&
            x
              .replace(
                /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
                '',
              )
              .trim()
          );
        }) || (e.nickname != null ? e.nickname : e.name);
      // П27FJ-WB09: ник только из невидимых символов (zero-width/bidi/Cf)
      // не сохраняется — после нормализации он пуст и запись молча гибла.
      if (
        typeof name !== 'string' ||
        !name
          .replace(
            /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
            '',
          )
          .trim() ||
        [
          ...name
            .normalize('NFC')
            .replace(
              /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
              '',
            )
            .trim(),
        ].length > 64 // кап по очищенному видимому нику, длина в кодовых точках; DH1354D16-ZDR06 NFC до капа: разложенная диакритика не считается дважды
      ) {
        return { ok: false, error: 'ник watchlist должен быть непустой строкой до 64 символов' };
      }
      // DH2304-AP6
      // П27HH-ZA02: com уже na в regNorm
      if (
        e.region != null &&
        !(typeof e.region === 'string' && regNorm === '') &&
        ['eu', 'na', 'asia'].indexOf(regNorm) === -1
      ) {
        return { ok: false, error: 'неизвестный регион watchlist' };
      }
    }
    return { ok: true };
  }
  function dailyPlaylist(input) {
    input = snapInputZLU(input); // ПDH0144D17-ZLU04 бросающий геттер topTanks — пустой честный плейлист
    var plan = coachPlan(input);
    var canonId = function (v) {
      if (typeof v === 'number' && isSafeInt(v) && v > 0) return v;
      if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
        var n = Number(v.trim());
        if (isSafeInt(n) && n > 0) return n;
      }
      return null; // LC10-230: сырой tankId — не танк плейлиста
    };
    var pickName = function (t, id) {
      return typeof t.name === 'string' && cleanTankNameForPrompt(t.name)
        ? cleanTankNameForPrompt(t.name)
        : 'Танк #' + id;
    };
    var sessionTanks = isArr(input.sessionTanks) ? input.sessionTanks : [];
    var played = /* @__PURE__ */ new Set();
    sessionTanks.forEach(function (t) {
      if (t && t.tankId != null && isSafeInt(t.battles) && t.battles > 0)
        played.add(canonId(t.tankId));
    });
    var picks = [];
    // ПAL-CV04/CV05: проблемные танки в плейлист «играть» не попадают.
    // biome-ignore format: компактно, лимит 550 строк ядра
    plan.grind.filter(function (g) { return g.kind !== 'problem'; }).slice(0, 3).forEach(function (g) {
      var gid = canonId(g.tankId);
      if (gid == null || picks.some(function (p) { return canonId(p.tankId) === gid; })) return;
      picks.push({ tankId: gid, name: pickName(g, gid), reason: g.reason, played: played.has(gid) });
    });
    var exactWrPL = function (t) {
      return !t
        ? null
        : t.wins != null
          ? isInt(t.wins) && isInt(t.battles) && t.battles > 0 && t.wins >= 0 && t.wins <= t.battles
            ? (100 * t.wins) / t.battles
            : null
          : isInt(t.battles) && t.battles > 0
            ? readyWr230(t.winrate, t.battles)
            : pctOrNull(t.winrate);
    }; /* DH1926D16-ZHL03 плейлист: счётчики — правда */
    var careerWr =
      input.career && isInt(input.career.regularBattles) && input.career.regularBattles > 0
        ? exactWrPL({
            wins: input.career.wins,
            battles: input.career.regularBattles,
            winrate: input.career.winrate,
          })
        : pctOrNull(input.career && input.career.winrate); /* DH1926D16-ZHL03 */
    // biome-ignore format: компактно, лимит 550 строк ядра
    var shrunkWr = function (t) { var wrVZ = exactWrPL(t); return wrVZ == null ? -Infinity : (wrVZ * t.battles + 50 * 30) / (t.battles + 30); }; /* ПDH0544D16-VZ02 + DH1926D16-ZHL03 */
    var ownerZCA = ownerFromInputZCA(input, input.career); /* DH1146D16-ZCA01 sweep плейлиста */
    var reliable = (isArr(input.topTanks) ? input.topTanks : [])
      .filter(function (t) {
        return (
          t && !foreignMarkOwnerZCA(t, ownerZCA) && exactWrPL(t) != null && isSafeInt(t.battles)
        ); /* DH1926D16-ZHL03 */
      })
      .slice()
      .sort(function (a, b) {
        // П28LL28-LO05: полное равенство — tankId, затем имя; состав пяти не зависит от входа.
        return (
          shrunkWr(b) - shrunkWr(a) ||
          b.battles - a.battles ||
          (canonId(a.tankId) == null ? Infinity : canonId(a.tankId)) -
            (canonId(b.tankId) == null ? Infinity : canonId(b.tankId)) ||
          String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true })
        );
      });
    reliable.forEach(function (t) {
      if (
        picks.length >= 5 ||
        !t ||
        picks.some(function (p) {
          return canonId(p.tankId) === canonId(t.tankId);
        })
      )
        return;
      // LC15-230: 1e12 боёв и объект вместо имени — не надёжный танк.
      if (
        canonId(t.tankId) != null &&
        (t.name == null || typeof t.name === 'string') &&
        isSafeInt(t.battles) &&
        t.battles >= 50 &&
        t.battles <= 1e6 &&
        exactWrPL(t) != null &&
        // ПAL-CV05: «надёжный» — винрейт с усадкой не ниже 50% и не
        // заметно ниже карьеры; 50 боёв при 30% надёжным не называется.
        (exactWrPL(t) * t.battles + 50 * 30) / (t.battles + 30) >=
          50 /* DH1926D16-ZHL03 гейт от точной дроби */ &&
        (careerWr == null ||
          (exactWrPL(t) * t.battles + careerWr * 30) / (t.battles + 30) >= careerWr - 5)
      )
        // biome-ignore format: компактно, лимит 550 строк ядра
        picks.push({ tankId: canonId(t.tankId), name: pickName(t, canonId(t.tankId)),
          reason: 'Надёжный танк: ' + t.battles.toLocaleString('ru-RU') + ' ' + pluralRu(t.battles, 'бой', 'боя', 'боёв') /* П27FN-WF06: группировка тысяч */ + ', винрейт ' + pctTxt230(exactWrPL(t)) + '.', /* DH1926D16-ZHL03 причина от точной дроби */
          played: played.has(canonId(t.tankId)) });
    });
    // HN29-230: дата из будущего (2999) — не «сегодня» плейлиста.
    // П27FN-WF06: фолбэк — игровой день 05:00 локально, не UTC-дата
    // (около полуночи плейлист подписывался чужим днём).
    var date = isPastDateStr(input.todayStr)
      ? input.todayStr
      : (function () {
          var gd = new Date();
          gd.setHours(gd.getHours() - 5);
          return (
            String(gd.getFullYear()).padStart(4, '0') +
            '-' +
            String(gd.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(gd.getDate()).padStart(2, '0')
          );
        })();
    // biome-ignore format: компактно, лимит 550 строк ядра
    return { available: picks.length > 0, date: date, picks: picks,
      note: 'Сыгранные сегодня танки отмечаются автоматически — по танкам сессии. Список пересчитывается по свежей статистике' +
        (typeof input.scopeLabel === 'string' && input.scopeLabel ? ' (выборка: ' + input.scopeLabel + ')' : '') + '.' };
  }
  // biome-ignore format: компактные экспорты (лимит 550 строк ядра)
  return {
    coachPrompt: coachPrompt, tankSpec: tankSpec, compareSpecs: compareSpecs,
    equipmentAdvice: equipmentAdvice, peekabooInfo: peekabooInfo, milestones: milestones,
    masteryProgress: masteryProgress, grindAdvice: grindAdvice, watchlistSort: watchlistSort,
    watchlistValidate: watchlistValidate, dailyPlaylist: dailyPlaylist,
  };
});
