// Blitz Stats 2.2.8, пакет ПЭ: покрытие ТТХ Tankopedia (скриншот
// пользователя 12 Dec 2026 08:52 CET: Type 59, 94 боя — «Данных по
// танку нет — ни в файлах игры, ни в энциклопедии»).
//
// Причина была не в данных: Type 59 (id 49) есть и в каталоге 742
// танков, и в таблице ТТХ tank-specs.js. Рендерер спрашивал
// TankSpecs.get(id) — такого метода у таблицы нет (она отдаёт
// {version, tanks:{id:[...]}}), и ждал p.profile.gun у профиля, а
// main отдаёт плоский профиль {hasData, hp, damage, ...}. Оба
// источника молча давали null — пустой результат для ВСЕХ танков.
// Плюс fetchTankProfile кэшировал отрицательный результат навсегда:
// один сбой/отсутствие ключа — и танк «без данных» до инвалидации
// энциклопедии.
//
// Этот модуль — единый чистый слой main+renderer:
//  - coverage: аудит покрытия каталога таблицей ТТХ числами;
//  - localProfile: базовые ТТХ из локальной таблицы и метаданных
//    каталога, когда энциклопедия недоступна (нет ключа, офлайн,
//    танка нет в энциклопедии) — существующий танк не бывает пустым;
//  - mergeProfile: поля, которые API не отдало, дополняются из
//    локальной таблицы; локальный профиль НЕ кэшируется в main,
//    чтобы позже подтянулась энциклопедия;
//  - directoryRows: справочник для Tankopedia/сравнения, включая
//    сыгранные танки вне каталога (новые танки аккаунта);
//  - tankopediaRows: строки экрана Tankopedia; нет данных совсем —
//    честная причина и путь обновления, а не пустой экран.
// Цифры не выдумываются: нет официального значения — «—» по полю.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pe228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  // biome-ignore format: компактно (лимит 600); П26EL-VC04 капы, П27GX-YA01 масса — килограммы, кап 200 т
  const FIELD_CAPS = { hp: 10000, speed: 120, damage: 2000, penetration: 500, dpm: 10000, fireRate: 120, reload: 60, aimTime: 10, dispersion: 2, viewRange: 600, enginePower: 3000, weight: 200000 }; // П27GX-YA01: масса энциклопедии — килограммы (показ делит на 1000), кап 200 т, не 200 кг
  function posOrNull(v, max) {
    return isNum(v) && v > 0 && v <= (max || 10000) ? v : null;
  }
  function strOrEmpty(v) {
    return typeof v === 'string' ? v.trim() : '';
  }
  function safeWordOrEmpty(v) {
    const s = strOrEmpty(v);
    return /^[A-Za-z][A-Za-z0-9_-]*$/.test(s) ? s.slice(0, 32) : '';
  } /* ПDH1224D16-ZCN08 нация/класс — безопасное слово до 32, как чистка меты */
  function safeNameOrEmpty(v) {
    return [...strOrEmpty(v).replace(/[\p{Cc}\p{Cf}\u00ad\u061c\u180e\u2060]/gu, '')]
      .slice(0, 128)
      .join('');
  } /* ПDH1224D16-ZCN08 имя — кап 128 и чистка bidi/управляющих, как чистка меты */
  function tierOrNull(v) {
    return Number.isInteger(v) && v >= 1 && v <= 15
      ? v
      : null; /* ПDH1224D16-ZCN03 справочник/профиль до XV, как энциклопедия и фильтр */
  }
  function imageOrEmpty(v) {
    const u = strOrEmpty(v);
    // FW-230: кавычки/пробелы/угловые скобки в URL — выход из атрибута
    // src (onerror-инжект), такой URL не картинка.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в URL запрещены намеренно
    if (!u || /[\s"'<>`\\\u0000-\u001f\u007f]/.test(u)) return '';
    if (/^https:\/\//i.test(u)) {
      try {
        const parsed = new URL(u);
        // Креды в URL картинки не нужны и не должны утекать в DOM/лог.
        if (!parsed.hostname || parsed.username || parsed.password) return '';
        // GZ27-230: query/fragment (token=...) в картинку не едут.
        return parsed.origin + parsed.pathname;
      } catch (_e) {
        return '';
      }
    }
    if (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(u)) return u;
    // ПEZ4-230: относительный локальный путь ('../assets/<plik>.webp') — да;
    // любая схема (javascript: и пр.), protocol-relative и кавычки — нет.
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.indexOf('//') === 0) return '';
    // GZ27-230: traversal запрещён, кроме одного ../assets/<файл>.
    const rel = u.replace(/^\.\//, '');
    if (rel.startsWith('../')) {
      return /^\.\.\/assets\/[\w][\w./-]*$/.test(rel) && !rel.includes('/../') ? rel : '';
    }
    if (rel.split('/').includes('..')) return '';
    return /^[\w/-][\w./-]*$/.test(rel) ? rel : '';
  }
  // ПEZ4-230: канонический id танка — '049' и 49 один танк.
  function canonId(v) {
    /* DH2209D16-ZJN03 канон id как TankSpecs.get: +49/49.0/0x31/4.9e1 — танк 49 */
    if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
    if (typeof v === 'bigint') return v > 0n && v <= 9007199254740991n ? Number(v) : null;
    if (typeof v !== 'string') return null; // WM11 Symbol/объект — не танк, не throw
    const t = v.trim();
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      const b = BigInt(t.replace(/^[+]/, ''));
      return b > 0n && b <= 9007199254740991n ? Number(b) : null;
    }
    const m = /^[+]?(\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
    if (m) {
      const c = m[1].replace(/^0+(?=\d)/, '');
      const n = Number(c);
      return c !== '0' && Number.isSafeInteger(n) ? n : null;
    }
    if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
      const n = Number(t);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    return null;
  }
  // П23AB-BR05: локаль UI из <html lang> (index ставит при смене языка);
  // в Node/тестах document нет — прежний ru-RU, поведение не меняется.
  function uiLoc() {
    const l = String(
      (typeof document !== 'undefined' &&
        document.documentElement &&
        document.documentElement.lang) ||
        'ru',
    )
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0]; // ZDF01 канон BCP47
    return l.indexOf('en') === 0
      ? 'en-US'
      : l.indexOf('uk') === 0 || l.indexOf('ua') === 0
        ? 'uk-UA'
        : 'ru-RU';
  }
  function fmtInt(v) {
    // П23J-AZ: ТТХ/цена неотрицательны; -0 не печатаем, огромное — «—»; П28OQ28-OQ04 малое — «<1».
    if (!isNum(v) || v < 0 || v < 0.5) return isNum(v) && v > 0 ? '<1' : v === 0 ? '0' : '—';
    const r = Math.round(v);
    return r < 0 || r > Number.MAX_SAFE_INTEGER ? '—' : (r === 0 ? 0 : r).toLocaleString(uiLoc());
  }
  function fmtDec(v) {
    // ПЛОК3-230: без экспоненты («1e+21 км/ч») и float-хвоста
    // («0,123456789012 м»); вне разумного диапазона ТТХ — «—».
    if (!isNum(v) || Math.abs(v) > 1e7 || (v !== 0 && Math.abs(v) < 0.0005)) return '—';
    return (v === 0 ? 0 : v).toLocaleString(uiLoc(), {
      maximumFractionDigits: 3,
    }); /* DH1506D16-ZEN03 минус ноль — обычный ноль */
  }

  function fmtIntPos(v, cap) {
    return posOrNull(v, cap) != null ? fmtInt(v) : '—';
  } /* ПDH1224D16-ZCN06 показ с физическим капом поля */
  function fmtDecPos(v, cap) {
    return posOrNull(v, cap) != null ? fmtDec(v) : '—';
  }
  function fmtArmor(v) {
    return isNum(v) && v >= 0 && v <= 1000
      ? fmtInt(v)
      : '—'; /* ПDH1224D16-ZCN06 броня — кап 1000, как mergeProfile */
  }
  // DH2144-U: валидная строка ТТХ — паспорт 12 полей, HP>0, уровень 1..11.
  function hasValidSpecRow(row) {
    // biome-ignore format: компактно (лимит 600 строк модуля)
    const cn = (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : v);
    return (
      Array.isArray(row) &&
      row.length >= 12 &&
      posOrNull(cn(row[0])) != null &&
      tierOrNull(cn(row[10])) != null
    ); // WM05
  }

  function specRowOf(table, id) {
    const cid = canonId(id);
    if (cid == null || !table || typeof table !== 'object') return null;
    let direct;
    try {
      direct = table[String(cid)];
    } catch {
      return null;
    }
    if (Array.isArray(direct)) return direct;
    let keys;
    try {
      keys = Object.keys(table);
    } catch {
      return null;
    }
    const rows = keys
      .filter((k) => canonId(k) === cid)
      .map((k) => {
        try {
          return table[k];
        } catch {
          return null;
        }
      })
      .filter(Array.isArray);
    return rows.length &&
      rows.every((r) => {
        try {
          return JSON.stringify(r) === JSON.stringify(rows[0]);
        } catch {
          return r === rows[0];
        }
      })
      ? rows[0]
      : null;
  } // WM10 алиас ключа таблицы, конфликт алиасов — null
  // Аудит покрытия: catalog — [{id, name, tier, nation, type}], specs — tank-specs.js {tanks:{id:[...]}}. Возвращает числа и поименный список танков без ТТХ (для отчёта и тестов).
  function coverage(catalog, specs) {
    // ПCX4-230: дубль id каталога считается один раз.
    const seenIds = new Set();
    const rows = (Array.isArray(catalog) ? catalog : []).filter((t) => {
      if (!t || typeof t !== 'object' || t.id == null) return false;
      // GZ25-230: мусорный id — не танк каталога, в total не считается.
      const cid = canonId(t.id);
      if (cid == null) return false;
      const k = String(cid);
      if (seenIds.has(k)) return false;
      seenIds.add(k);
      return true;
    });
    const table = (specs && specs.tanks) || {};
    const without = rows.filter((t) => !hasValidSpecRow(specRowOf(table, t.id))); // WM10
    return {
      total: rows.length,
      withSpecs: rows.length - without.length,
      withoutSpecs: without.length,
      without: without.map((t) => ({
        id: t.id,
        name: t.name || '',
        tier: t.tier != null ? t.tier : null,
        nation: t.nation || '',
        type: t.type || '',
      })),
    };
  }

  // Локальный профиль танка в той же плоской форме, что отдаёт fetchTankProfile из энциклопедии. meta — {name, tier, nation, type, image} каталога/аккаунта; spec —
  // P1Features.tankSpec(). hasData true, если известен хоть танк (мета), хоть его ТТХ: карточка/3D/Tankopedia покажут базовое и честные «—», а не пустоту.
  function localProfile(tankId, meta, spec) {
    // FW-230: boolean/мусор — не танк №1 (Number(true)=1 врал);
    // пустая мета {} — не данные, hasData честно false.
    const id = canonId(tankId);
    const m = meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : null;
    const sRaw = spec && spec.available ? spec : null;
    const sId = sRaw && sRaw.tankId != null ? canonId(sRaw.tankId) : null;
    const s = sRaw && (sRaw.tankId == null || (id != null && sId === id)) ? sRaw : null; // WM02 чужой tankId не подмешивается
    const metaHasData = !!(
      m &&
      (strOrEmpty(m.name) ||
        strOrEmpty(m.nation) ||
        strOrEmpty(m.type) ||
        tierOrNull(m.tier) != null ||
        imageOrEmpty(m.imageLarge || m.image))
    );
    // GZ26-230: spec.available без единого числа — не данные.
    const specHasData = !!(
      s &&
      (posOrNull(s.hp, FIELD_CAPS.hp) != null ||
        posOrNull(s.speed, FIELD_CAPS.speed) != null ||
        posOrNull(s.damage, FIELD_CAPS.damage) != null ||
        posOrNull(s.penetration, FIELD_CAPS.penetration) != null ||
        posOrNull(s.dpm, FIELD_CAPS.dpm) != null ||
        posOrNull(s.viewRange, FIELD_CAPS.viewRange) != null ||
        tierOrNull(s.tier) != null)
    );
    return {
      tankId: id,
      hasData: metaHasData || specHasData,
      source: 'local',
      name: m ? safeNameOrEmpty(m.name) : '' /* ПDH1224D16-ZCN08 */,
      // DH2144-U: уровень ТТХ главнее меты каталога (паспорт — факт).
      tier: (s ? tierOrNull(s.tier) : null) || (m && tierOrNull(m.tier)) || null,
      nation: m ? safeWordOrEmpty(m.nation) : '' /* ПDH1224D16-ZCN08 */,
      type: m ? safeWordOrEmpty(m.type) : '',
      image: m ? imageOrEmpty(m.imageLarge || m.image) : '',
      hp: s ? posOrNull(s.hp, FIELD_CAPS.hp) : null,
      speed: s ? posOrNull(s.speed, FIELD_CAPS.speed) : null,
      damage: s ? posOrNull(s.damage, FIELD_CAPS.damage) : null,
      penetration: s ? posOrNull(s.penetration, FIELD_CAPS.penetration) : null,
      dpm: s ? posOrNull(s.dpm, FIELD_CAPS.dpm) : null,
      fireRate: null,
      reload: s ? posOrNull(s.reload, FIELD_CAPS.reload) : null,
      depression: null,
      elevation: null,
      aimTime: null,
      dispersion: null,
      viewRange: s ? posOrNull(s.viewRange, FIELD_CAPS.viewRange) : null,
      enginePower: null,
      weight: null,
      armorHull: null,
      armorTurret: null,
    };
  }

  // Слияние профиля энциклопедии с локальным: API — главный, пустые
  // поля добираются из локальной таблицы. Нет API-профиля — локальный.
  const PROFILE_FIELDS = [
    'name',
    'tier',
    'nation',
    'type',
    'image',
    'hp',
    'speed',
    'damage',
    'penetration',
    'dpm',
    'fireRate',
    'reload',
    'depression',
    'elevation',
    'aimTime',
    'dispersion',
    'viewRange',
    'enginePower',
    'weight',
    'armorHull',
    'armorTurret',
  ];
  function mergeProfile(api, local) {
    if (!api || !api.hasData) return local;
    const POS_FIELDS = new Set([
      'hp',
      'speed',
      'damage',
      'penetration',
      'dpm',
      'fireRate',
      'reload',
      'aimTime',
      'dispersion',
      'viewRange',
      'enginePower',
      'weight',
    ]);
    // ПEZ4-230: поля API санитизируются так же, как локальные: tier 99 и
    // image 'javascript:...' из API не проходят.
    const sanitize = (f, v) => {
      if (f === 'tier') return tierOrNull(v);
      if (f === 'image') return imageOrEmpty(v) || null;
      // biome-ignore format: компактно (лимит 600); П27GX-YA01 масса <1000 — не килограммы, null
      if (POS_FIELDS.has(f)) { const n = posOrNull(v, FIELD_CAPS[f]); return f === 'weight' && (n == null || n < 1000) ? null : n; }
      if (f === 'depression' || f === 'elevation') return isNum(v) && Math.abs(v) <= 90 ? v : null;
      if (f === 'armorHull' || f === 'armorTurret') {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
        const armorNum = (x) => (isNum(x) && x >= 0 && x <= 1000 ? x : null); // П26EL-VC04
        // DH2144-U: side≠sides — борт неизвестен (null).
        const sideA = armorNum(v.side);
        const sideB = armorNum(v.sides);
        const armor = {
          front: armorNum(v.front),
          sides: sideA != null && sideB != null && sideA !== sideB ? null : (sideB ?? sideA),
          rear: armorNum(v.rear),
        };
        return armor.front != null || armor.sides != null || armor.rear != null ? armor : null;
      }
      if (f === 'name') return safeNameOrEmpty(v) || null; /* ПDH1224D16-ZCN08 */
      if (f === 'nation' || f === 'type') return safeWordOrEmpty(v) || null;
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    };
    // GZ24-230: только whitelist-поля — extra/__proto__/source-spoof
    // из API не переезжают в профиль и кэш.
    const out = {
      tankId: canonId(api.tankId),
      hasData: true,
      source: ['api', 'api+local', 'local'].includes(api.source) ? api.source : null,
    };
    for (const f of PROFILE_FIELDS) {
      try {
        out[f] = sanitize(f, api[f]);
      } catch (_e) {
        out[f] = null; // бросающий getter поля — поле неизвестно, не краш
      }
    }
    // DH2144-U: ДПМ вне ×0,5..×2 от урон*60/перезарядка — null.
    const checkDpm = () => {
      if (out.dpm == null || out.damage == null) return false;
      const expected =
        out.fireRate != null
          ? out.damage * out.fireRate
          : out.reload != null && out.reload >= 1
            ? (out.damage * 60) / out.reload
            : null;
      if (expected != null && expected > 0 && (out.dpm < expected / 2 || out.dpm > expected * 2)) {
        out.dpm = null;
        return true; /* ПDH1224D16-ZCN05 противоречивый ДПМ занулён до добора локального */
      }
      return false;
    };
    // ПEZ4-230: локальный профиль дополняет только тот же tankId.
    const apiId = canonId(api.tankId);
    const localId = local ? canonId(local.tankId) : null;
    if (
      !local ||
      !local.hasData ||
      (apiId == null) !== (localId == null) ||
      (apiId != null && apiId !== localId)
    ) {
      checkDpm();
      out.hasData = PROFILE_FIELDS.some((f) => out[f] != null && out[f] !== '');
      if (!out.hasData) out.source = null; // WM01 пустой api-профиль не данные и не кэш
      return out;
    }
    checkDpm(); /* ПDH1224D16-ZCN05 сначала противоречие API, потом добор локального ДПМ */
    let filled = false;
    for (const f of PROFILE_FIELDS) {
      if (out[f] == null) {
        let lv = null;
        try {
          lv = sanitize(f, local[f]);
        } catch (_e) {
          lv = null;
        }
        if (lv != null) {
          out[f] = lv;
          filled = true;
        }
      }
    }
    if (filled) out.source = 'api+local';
    if (checkDpm() && out.dpm == null) {
      try {
        const lvDpm = sanitize('dpm', local.dpm);
        if (lvDpm != null) {
          out.dpm = lvDpm;
          if (checkDpm()) out.dpm = null;
          else out.source = 'api+local';
        }
      } catch (_e) {
        out.dpm = null;
      }
    } /* ПDH1224D16-ZCN05 добор после зануления по заполненным полям */
    out.hasData = PROFILE_FIELDS.some((f) => out[f] != null && out[f] !== '');
    if (!out.hasData) out.source = null; // WM01
    return out;
  }

  // Кэшировать в main можно только настоящий профиль энциклопедии: локальный пересчитывается мгновенно, а его кэш навсегда закрыл бы путь к энциклопедии после ввода ключа/возврата
  // сети. Отрицательный результат не кэшируется никогда (баг ПЭ).
  function shouldCacheProfile(profile) {
    // ПЭ-2: api+local кэшируется — энциклопедия уже получена, локальные поля статичны; не кэшируется только чисто локальный профиль. CQ10: api+local не кэшируем — локальные дополнения
    // должны освежиться из энциклопедии, а не замёрзнуть навсегда.
    return !!(
      profile &&
      profile.hasData &&
      profile.source === 'api' &&
      PROFILE_FIELDS.some((f) => profile[f] != null && profile[f] !== '')
    ); // WM01 пустой профиль не кэшируется
  }

  // Справочник танков для Tankopedia и сравнения. metaMap —
  // FALLBACK_TANK_META {id:{name,tier,nation,type}}, specs —
  // tank-specs.js, played — сыгранные танки аккаунта
  // [{tankId, battles, name, tier, nation, type}]. Сыгранные первыми
  // по боям, остальные по уровню вниз и имени. Танк аккаунта вне
  // каталога не теряется: строка есть, hasSpecs честно false.
  // biome-ignore format: компактно (лимит 600); П29RA29-RA05/06/07
  function directoryRows(metaMap, specs, played) {
    const meta = metaMap && typeof metaMap === 'object' ? metaMap : {};
    const table = (specs && specs.tanks) || {};
    const playedById = {};
    // DH2144-U: бои на танке выше lifetime-капа 1e9 — не факт (null).
    const battlesOrNull = (v) => (Number.isSafeInteger(v) && v >= 0 && v <= 1000000000 ? v : null);
    // П29RA29-RA07: бросающий getter одной записи не роняет справочник.
    const safeRow = (t) => { try { return t && typeof t === 'object' ? { tankId: t.tankId, battles: t.battles, name: t.name, tier: t.tier, nation: t.nation, type: t.type, isPremium: t.isPremium } : null; } catch (_e) { return null; } };
    (Array.isArray(played) ? played : []).forEach((rawT) => {
      const t = safeRow(rawT);
      if (!t || t.tankId == null) return;
      const cid = canonId(t.tankId);
      if (cid == null) return;
      const key = String(cid);
      const prev = playedById[key];
      if (!prev) { playedById[key] = t; return; }
      const tupleZCN = (r) => ['name', 'tier', 'nation', 'type', 'isPremium'].map((f) => (r[f] == null ? '' : String(r[f]))).join('\u0001'); const prevBattlesZCN = battlesOrNull(prev.battles); const tBattlesZCN = battlesOrNull(t.battles); const winnerZCN = (tBattlesZCN || 0) > (prevBattlesZCN || 0) || ((tBattlesZCN || 0) === (prevBattlesZCN || 0) && tupleZCN(t) < tupleZCN(prev)) ? t : prev; const loserZCN = winnerZCN === t ? prev : t; const merged = Object.assign({}, winnerZCN); for (const f of ['name', 'tier', 'nation', 'type', 'isPremium']) if (merged[f] == null || merged[f] === '') merged[f] = loserZCN[f]; merged.battles = prevBattlesZCN == null && tBattlesZCN == null ? null : Math.max(prevBattlesZCN || 0, tBattlesZCN || 0); playedById[key] = merged; /* ПDH1224D16-ZCN04 конфликт дублей — одна запись целиком (больше боёв, тай-брейк кортеж), пустые поля добираются, поля разных записей не смешиваются */
    });
    const seen = new Set();
    const rows = [];
    const safeSpec = (key) => specRowOf(table, key); // WM10 алиас ключа и в справочнике
    const push = (id, name, tier, nation, type, isPremium) => {
      // ПCX4-230: '__proto__'/мусор в meta — не танк с tankId NaN.
      // GZ23-230: hex/scientific ключ ('0x31') — не танк 49.
      const cid = canonId(id);
      if (cid == null) return;
      const key = String(cid);
      if (seen.has(key) || !name) return;
      seen.add(key);
      const p = playedById[key];
      const specRow = safeSpec(key); const specOk = hasValidSpecRow(specRow); const codeOf = (v) => (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v); const specTier = specOk ? tierOrNull(codeOf(specRow[10])) : null; const specType = specOk ? codeOf(specRow[11]) : null; // WM04 паспорт ТТХ главнее меты, WM05 строковые коды
      rows.push({
        tankId: cid,
        // DH2144-U: имя справочника — короткий токен, не 100000 символов.
        name: safeNameOrEmpty(String(name)), /* ПDH1224D16-ZCN08 */
        tier: specTier != null ? specTier : tierOrNull(codeOf(tier)) != null ? tierOrNull(codeOf(tier)) : p ? tierOrNull(codeOf(p.tier)) : null, // WM04 + DH2209D16-ZJN05
        nation: safeWordOrEmpty(nation) || (p ? safeWordOrEmpty(p.nation) : ''), /* DH2209D16-ZJN05 нация сыгранного при неполной мете */
        type: safeWordOrEmpty(type) || (p ? safeWordOrEmpty(p.type) : ''), /* DH2209D16-ZJN05 класс сыгранного при неполной мете */
        battles: p ? battlesOrNull(p.battles) : null,
        hasSpecs: specOk,
        // П29RA29-RA06: премиум/коллекционность не теряются в справочнике.
        isPremium: specType === 0 || specType === 1 || specType === 2 ? specType === 1 : typeof isPremium === 'boolean' ? isPremium : p && typeof p.isPremium === 'boolean' ? p.isPremium : false, // WM04
        tankType: Number.isInteger(specType) && specType >= 0 && specType <= 2 ? specType : null, // WM04/WM05
      });
    };
    const safeKeys = (o) => { try { return Object.keys(o); } catch (_e) { return []; } };
    const safeMeta = (id) => { try { const m = meta[id]; return m && typeof m === 'object' ? { name: m.name, tier: m.tier, nation: m.nation, type: m.type, isPremium: m.isPremium } : null; } catch (_e) { return null; } };
    safeKeys(meta).forEach((id) => { const m = safeMeta(id); if (m) push(id, strOrEmpty(m.name), m.tier, m.nation, m.type, m.isPremium); });
    safeKeys(table).forEach((id) => {
      const r = safeSpec(id);
      // CQ05: танк только в таблице ТТХ тоже получает строку.
      if (hasValidSpecRow(r)) { const m = safeMeta(id); push(id, (m && strOrEmpty(m.name)) || 'Танк ' + canonId(id), r[10], null, null, m ? m.isPremium : undefined); } // WM10
    });
    Object.keys(playedById).forEach((id) => {
      const p = playedById[id];
      push(id, strOrEmpty(p.name) || 'Танк ' + id, p.tier, p.nation, p.type, p.isPremium);
    });
    rows.sort(
      (a, b) =>
        (b.battles != null) - (a.battles != null) ||
        (b.battles || 0) - (a.battles || 0) ||
        (b.tier || 0) - (a.tier || 0) ||
        String(a.name).localeCompare(String(b.name), 'ru', { numeric: true }) || ((x, y) => { const s = (v) => { const t = typeof v === 'bigint' ? v.toString() : typeof v === 'number' && Number.isInteger(v) ? BigInt(v).toString() : typeof v === 'string' ? v.trim() : ''; return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : ''; }; const sx = s(x), sy = s(y); return sx === sy ? 0 : !sx ? 1 : !sy ? -1 : sx.length !== sy.length ? sx.length - sy.length : sx < sy ? -1 : 1; })(a.tankId, b.tankId), // RA05 тай-брейк id
    );
    return rows;
  }

  // Строки экрана Tankopedia: [[подпись, значение], ...] + примечание.
  // spec — P1Features.tankSpec(), profile — плоский профиль main,
  // labels — {tierRu, nationRu, typeRu, name} из рендерера.
  // Барабан/дозарядка: перезарядки одного выстрела нет — честное
  // объяснение вместо «null с». Броня/УВН — только если энциклопедия отдала.
  // biome-ignore format: компактно (лимит 600); П29RA29-RA04
  function tankopediaRows(spec, profile, labels) {
    const canonNums = (o, fields) => { if (!o || typeof o !== 'object') return o; const c = Object.assign({}, o); for (const f of fields) if (typeof c[f] === 'string' && /^-?\d+(\.\d+)?$/.test(c[f].trim())) c[f] = Number(c[f].trim()); return c; }; // WM05 строгие строковые числа
    const s0 = spec && spec.available ? canonNums(spec, ['hp', 'speed', 'viewRange', 'damage', 'penetration', 'reload', 'dpm', 'price', 'priceType', 'tier']) : null;
    const sHas = !!(s0 && (['hp', 'speed', 'viewRange', 'damage', 'penetration', 'reload', 'dpm'].some((f) => posOrNull(s0[f], FIELD_CAPS[f]) != null) || (isNum(s0.price) && s0.price >= 0 && s0.price <= 1e9 && (s0.priceType === 0 || s0.priceType === 1)) || tierOrNull(s0.tier) != null || (s0.tankTypeRu && s0.tankTypeRu !== '—') || (s0.gunTypeRu && s0.gunTypeRu !== '—'))); // WM12 available без значений — не данные
    const s = sHas ? s0 : null;
    const p = profile && profile.hasData ? canonNums(profile, ['hp', 'speed', 'viewRange', 'damage', 'penetration', 'reload', 'dpm', 'aimTime', 'dispersion', 'enginePower', 'weight', 'depression', 'elevation']) : null; // WM05
    const lab = labels || {};
    const rows = [];
    const head = [
      lab.name || (p && p.name) || '',
      lab.tierRu || '',
      lab.nationRu || '',
      lab.typeRu || '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (head) rows.push(['Танк', head]);
    if (s) {
      rows.push([
        'Базовые ТТХ (файлы игры)',
        'HP ' +
          fmtIntPos(s.hp, FIELD_CAPS.hp) +
          ' · скорость ' +
          fmtDecPos(s.speed, FIELD_CAPS.speed) +
          ' км/ч · обзор ' +
          fmtIntPos(s.viewRange, FIELD_CAPS.viewRange) +
          ' м',
      ]);
      rows.push([
        'Орудие',
        'урон ' +
          fmtIntPos(s.damage, FIELD_CAPS.damage) +
          ' · пробитие ' +
          fmtIntPos(s.penetration, FIELD_CAPS.penetration) +
          ' мм · ' +
          (posOrNull(s.reload, FIELD_CAPS.reload) != null
            ? 'перезарядка ' + fmtDec(s.reload) + ' с'
            : 'перезарядка —' + (/барабан|дозаряд/i.test(String(s.gunTypeRu || '')) ? ' (' + String(s.gunTypeRu).toLowerCase() + ')' : '')) + // П29RA29-RA04 скобка только барабан/дозарядка
          ' · ДПМ ' +
          fmtIntPos(s.dpm, FIELD_CAPS.dpm),
      ]);
      rows.push([
        'Тип',
        [s.tankTypeRu && s.tankTypeRu !== '—' ? s.tankTypeRu : '', s.gunTypeRu && s.gunTypeRu !== '—' ? 'орудие: ' + String(s.gunTypeRu).toLowerCase() : ''] // RA04
          .filter(Boolean)
          .join(' · ') || '—',
      ]);
      if (isNum(s.price) && s.price > 0 && s.price <= 1e9) { const cr230 = Math.round(s.price); const crWord230 = cr230 % 10 === 1 && cr230 % 100 !== 11 ? 'кредит' : cr230 % 10 >= 2 && cr230 % 10 <= 4 && (cr230 % 100 < 12 || cr230 % 100 > 14) ? 'кредита' : 'кредитов'; rows.push(['Цена', s.priceType === 1 ? fmtInt(s.price) + ' золота' : s.priceType === 0 ? fmtInt(s.price) + ' ' + crWord230 : '—']); } else rows.push(['Цена', s.price === 0 && s.priceType === 0 ? 'нет цены покупки' : '—']); // WM13 цена 0 названа, неизвестная — прочерк
    } else if (p && (posOrNull(p.hp, FIELD_CAPS.hp) != null || posOrNull(p.damage, FIELD_CAPS.damage) != null)) { /* ПDH1224D16-ZCN06 */
      rows.push([
        'ТТХ (энциклопедия)',
        'HP ' +
          fmtIntPos(p.hp, FIELD_CAPS.hp) +
          ' · скорость ' +
          fmtDecPos(p.speed, FIELD_CAPS.speed) +
          ' км/ч · обзор ' +
          fmtIntPos(p.viewRange, FIELD_CAPS.viewRange) +
          ' м',
      ]);
      rows.push([
        'Орудие',
        'урон ' +
          fmtIntPos(p.damage, FIELD_CAPS.damage) +
          ' · пробитие ' +
          fmtIntPos(p.penetration, FIELD_CAPS.penetration) +
          ' мм · перезарядка ' +
          fmtDecPos(p.reload, FIELD_CAPS.reload) +
          ' с · ДПМ ' +
          fmtIntPos(p.dpm, FIELD_CAPS.dpm),
      ]);
    }
    if (p) {
      const armor = (a) =>
        a && (a.front != null || a.sides != null || a.rear != null)
          ? fmtArmor(a.front) + ' / ' + fmtArmor(a.sides) + ' / ' + fmtArmor(a.rear) + ' мм'
          : null;
      const hull = armor(p.armorHull);
      const turret = armor(p.armorTurret);
      if (hull || turret) {
        rows.push([
          'Броня (лоб/борт/корма)',
          'корпус ' + (hull || '—') + ' · башня ' + (turret || '—'),
        ]);
      }
      if (
        isNum(p.depression) ||
        isNum(p.elevation) ||
        posOrNull(p.aimTime, FIELD_CAPS.aimTime) != null || /* ПDH1224D16-ZCN06 */
        posOrNull(p.dispersion, FIELD_CAPS.dispersion) != null
      ) {
        // GZ28-230: УВН — оба угла со своим знаком, elevation не теряется
        // и положительный depression не переворачивается в минус.
        const arc = (v) => {
          const t = isNum(v) && Math.abs(v) <= 90 ? fmtDec(v) : '—'; // П28OQ28-OQ05 без «—°»
          return t === '—' ? '—' : (v > 0 ? '+' : '') + t.replace('-', '−') + '°';
        };
        const arcPair =
          arc(p.depression) !== '—' && arc(p.elevation) !== '—'
            ? arc(p.depression) + ' / ' + arc(p.elevation)
            : arc(p.depression) !== '—'
              ? arc(p.depression)
              : '— / ' + arc(p.elevation);
        rows.push([
          'УВН / сведение / разброс',
          arcPair +
            ' · ' +
            (posOrNull(p.aimTime, FIELD_CAPS.aimTime) != null ? fmtDec(p.aimTime) + ' с' : '—') + /* ПDH1224D16-ZCN06 */
            ' · ' +
            (posOrNull(p.dispersion, FIELD_CAPS.dispersion) != null ? fmtDec(p.dispersion) + ' м' : '—'),
        ]);
      }
      const weightKg = posOrNull(p.weight, FIELD_CAPS.weight); // П27GX-YA01
      if (posOrNull(p.enginePower, FIELD_CAPS.enginePower) != null || (weightKg != null && weightKg >= 1000)) { /* ПDH1224D16-ZCN06 */
        // biome-ignore format: компактно (лимит 600); П27GX-YA01 один знак всегда (36,0 т)
        rows.push([
          'Двигатель / масса',
          (posOrNull(p.enginePower, FIELD_CAPS.enginePower) != null ? fmtInt(p.enginePower) + ' л.с.' : '—') +
            ' · ' +
            (weightKg != null && weightKg >= 1000 ? (Math.round(weightKg / 100) / 10).toLocaleString(uiLoc(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' т' : '—'), // П27GX-YA01: один знак всегда (36,0 т)
        ]);
      }
    }
    if (rows.length <= 1) {
      return {
        available: false,
        rows: rows,
        note:
          'Данных по танку пока нет: его нет в локальном справочнике. ' +
          'Обновите приложение — справочник приходит с новой версией игры; ' +
          'с введённым ключом детали подтянутся из энциклопедии.',
      };
    }
    return {
      available: true,
      rows: rows,
      note: s
        ? 'Базовые значения без экипажа, оборудования и пайка — в бою цифры выше.'
        : 'Значения из энциклопедии, стандартная комплектация.',
    };
  }

  // Совет по оборудованию: P1Features.equipmentAdvice ждёт класс
  // танка строкой и отдаёт {advice:[...]} — рендерер раньше передавал
  // объект ТТХ и читал несуществующий .text (совет всегда был про СТ).
  function equipmentAdviceText(p1, tankType, tier) {
    if (!p1 || typeof p1.equipmentAdvice !== 'function' || !tankType) return '';
    let adv = null;
    try {
      adv = p1.equipmentAdvice(tankType, tier);
    } catch (_e) {
      return '';
    }
    // GZ29-230: бросающий getter advice — пустой совет, не краш экрана.
    let list = [];
    try {
      list = adv && Array.isArray(adv.advice) ? adv.advice : [];
    } catch (_e) {
      return '';
    }
    return list.filter((x) => typeof x === 'string' && x.trim()).join(' ');
  }

  return {
    coverage: coverage,
    localProfile: localProfile,
    mergeProfile: mergeProfile,
    shouldCacheProfile: shouldCacheProfile,
    directoryRows: directoryRows,
    tankopediaRows: tankopediaRows,
    equipmentAdviceText: equipmentAdviceText,
  };
});
