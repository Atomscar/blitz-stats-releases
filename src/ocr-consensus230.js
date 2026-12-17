// ocr-consensus230.js — ПО1 (2.3.0): консенсус OCR 2-из-3 для чисел и
// pixel-diff ROI своим кодом, без новых зависимостей. Чистые функции:
// движки (Tesseract сейчас; PP-OCR eslav и Windows.Media.Ocr sidecar —
// отдельные пакеты с моделями/нативным кодом и проверкой на Windows)
// отдают значения полей, здесь только голосование и сравнение кадров.
// Расхождение движков = низкая уверенность, а не «среднее» выдуманное
// число: экономика боя не должна получать факт из спора движков.

const MAX_FIELDS = 64;
const MAX_ROI_PIXELS = 1920 * 1200;

// П25CT-QJ02: одна канонизация имени движка для дедупа и подсчёта
// согласия: символы формата (Cf, включая U+200B) срезаются, пробелы
// схлопываются — один источник с невидимой добавкой не второй движок.
function canonEngineName(nm) {
  if (typeof nm !== 'string') return '';
  // П29PV29-PV07: гомоглифы кириллицы/греческого в имени движка — тот же
  // движок (tessеract = tesseract), второй источник не фабрикуется.
  const homo = {
    а: 'a',
    е: 'e',
    о: 'o',
    р: 'p',
    с: 'c',
    у: 'y',
    х: 'x',
    і: 'i',
    ѕ: 's',
    ј: 'j',
    һ: 'h',
    α: 'a',
    ε: 'e',
    ι: 'i',
    κ: 'k',
    ν: 'v',
    ο: 'o',
    ρ: 'p',
    τ: 't',
    υ: 'u',
    χ: 'x',
  };
  return nm
    .normalize('NFKC') /* ПDH1246D16-ZCX07 полноширинная форма имени движка — тот же движок */
    .toLowerCase()
    .replace(/[аеорсухіѕјһαεικνορτυχ]/g, (ch) => homo[ch] || ch)
    .replace(
      /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
      '',
    ) /* П28MG28-MG03 невидимки вне Cf */
    .replace(
      /[^\p{L}\p{N}]+/gu,
      '',
    ) /* ПDH1246D16-ZCX07 разделители имени (pp-ocr/ppocr, windows-ocr/windows ocr) — один движок */
    .toLowerCase();
}
function finiteNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}

// Одно поле, голоса движков: [{ value, confidence? }, ...] или числа/null.
// Согласие — значения в пределах tolerance (для целых полей 0).
// Возврат: { value, confidence: 'high'|'low'|'none', votes, agreed }.
// high только при >=2 согласившихся и отсутствии противоречащего голоса
// с не меньшей уверенностью; один голос — low (проверить нечем).
// opts: { tolerance, integer, min, max } — невозможное значение голоса
// (дробные кредиты, отрицательный урон) не факт, а отсутствие голоса.
function consensusField(votes, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  // DH2049-H/F06: каждое поле opts читается ровно один раз (flip-геттер
  // не меняет tolerance между проверкой и кластеризацией).
  const toleranceRaw = safeGet(o, 'tolerance');
  const tolerance = finiteNum(toleranceRaw) != null && toleranceRaw >= 0 ? toleranceRaw : 0;
  const min = finiteNum(safeGet(o, 'min'));
  const max = finiteNum(safeGet(o, 'max'));
  const integer = safeGet(o, 'integer') === true;
  const plausible = (v) =>
    v != null &&
    (!integer || Number.isSafeInteger(v)) &&
    (min == null || v >= min) &&
    (max == null || v <= max);
  // DH1814-MQ09: один объект голоса дважды — один голос; кап 8 после
  // фильтра пустых/невозможных, а не до него.
  const seenVotes = new Set();
  // П29PV29-PV06: кап не прячет спор и не зависит от порядка: голоса
  // учитываются все до большого bounded-капа, сверх него — честный low.
  const votesTruncated = Array.isArray(votes) && votes.length > 10000;
  const list = (Array.isArray(votes) ? votes.slice(0, 10000) : [])
    .filter((v) => {
      if (!v || typeof v !== 'object') return true;
      if (seenVotes.has(v)) return false;
      seenVotes.add(v);
      return true;
    })
    .map((v) => {
      if (v && typeof v === 'object') {
        const value = finiteNum(safeGet(v, 'value'));
        if (!plausible(value)) return null;
        const c = finiteNum(safeGet(v, 'confidence'));
        // П24BK-NF04: одна шкала на границе — доля 0..1; процентная
        // форма OCR (5 из 100) делится на 100, вне 0..100 — слабая
        // уверенность 0, а не кламп в максимум и не «без уверенности».
        return {
          value,
          confidence: c == null ? null : c >= 0 && c <= 1 ? c : c > 1 && c <= 100 ? c / 100 : 0,
          // ПDH0246D16-TV06: именованный голос несёт движок; безымянный
          // объект-копия distinct-идентичности для high не даёт.
          engine: canonEngineName(
            safeGet(v, 'engine') != null ? safeGet(v, 'engine') : safeGet(v, 'engineName'),
          ),
        };
      }
      const value = finiteNum(v);
      // Голое число — legacy-контракт «позиция = отдельный движок» (2-из-3).
      return plausible(value) ? { value, confidence: null, engine: null } : null;
    })
    .filter(Boolean);
  /* DH1826D16-ZGM04 дубли одного именованного движка — один голос, как consensusNumbers: кластер/agreed/значение по различным источникам; спор дублей — conflict low */
  let engineConflictZGM = false;
  const dedupedListZGM = [];
  const seenEngineVoteZGM = new Map();
  for (const v of list) {
    if (v.engine) {
      const prevZGM = seenEngineVoteZGM.get(v.engine);
      if (prevZGM) {
        if (prevZGM.value !== v.value) engineConflictZGM = true;
        continue;
      }
      seenEngineVoteZGM.set(v.engine, v);
    }
    dedupedListZGM.push(v);
  }
  list.length = 0;
  list.push(...dedupedListZGM);
  if (!list.length) return { value: null, confidence: 'none', votes: 0, agreed: 0 };
  // Кластеры согласия: голоса сортируются по значению, кластер —
  // только если весь размах (max-min) внутри tolerance. Цепочка
  // 100-102-104 при tolerance=2 не склеивается в «согласие троих»,
  // результат не зависит от порядка движков.
  const sortedVotes = [...list].sort((a, b) => a.value - b.value);
  const clusters = [];
  for (const vote of sortedVotes) {
    const last = clusters[clusters.length - 1];
    if (last && vote.value - last.votes[0].value <= tolerance) last.votes.push(vote);
    else clusters.push({ votes: [vote] });
  }
  for (const cl of clusters) {
    // Представитель кластера — медиана голосов, не среднее спора.
    cl.value = cl.votes[Math.floor(cl.votes.length / 2)].value;
  }
  clusters.sort((a, b) => b.votes.length - a.votes.length || a.value - b.value);
  const best = clusters[0];
  const rival = clusters[1] || null;
  // Измеренная уверенность соперника не ниже, чем у согласия, — не
  // high. Неизвестная уверенность (голые числа 2-из-3) не блокирует:
  // большинство голосов и есть консенсус.
  const explicitConf = (votes) => {
    const cs = votes.map((v) => v.confidence).filter((c) => c != null);
    return cs.length ? Math.max(...cs) : null;
  };
  const bestConf = explicitConf(best.votes);
  const rivalConf = rival ? explicitConf(rival.votes) : null;
  // EY07-230: high требует абсолютной уверенности: не меньше двух
  // согласившихся голосов с confidence >= 0.6 (порог предварительной
  // записи) или без confidence (голые числа — прежняя семантика:
  // большинство и есть консенсус). Согласие движков на 0.05 — low.
  const strongVotes = best.votes.filter((v) => v.confidence == null || v.confidence >= 0.6).length;
  // ПDH0246D16-TV06: high — два различных сильных источника: именованные
  // движки по канону имени, голые числа по позиции; безымянные объекты нет.
  const strongSources = new Set();
  best.votes.forEach((v, i) => {
    if (v.confidence != null && v.confidence < 0.6) return;
    if (v.engine) strongSources.add('engine:' + v.engine);
    else if (v.engine === null) strongSources.add('bare:' + i);
  });
  const high =
    !engineConflictZGM /* DH1826D16-ZGM04 */ &&
    !votesTruncated &&
    best.votes.length >= 2 &&
    strongVotes >= 2 &&
    strongSources.size >= 2 &&
    (!rival || rival.votes.length < best.votes.length) &&
    !(rivalConf != null && bestConf != null && rivalConf >= bestConf) &&
    !(rivalConf != null && bestConf == null && rivalConf > 0.5);
  // П28NY28-NY03: равные кластеры (2 на 2, 1 на 1) — спор движков без
  // победителя: меньший кластер значением поля не утверждается,
  // честное отсутствие значения и agreed=0; одинокий голос — low как раньше.
  const tied = !!rival && rival.votes.length === best.votes.length;
  const resultZGM = {
    value: tied ? null : best.value,
    confidence: high ? 'high' : 'low',
    votes: list.length,
    agreed: tied ? 0 : best.votes.length,
  };
  if (engineConflictZGM) resultZGM.conflict = true; /* DH1826D16-ZGM04 */
  return resultZGM;
}

// Поля боя по движкам: [{ credits: 123, xp: 45 }, { credits: 123 }, ...]
// -> { credits: consensusField(...), xp: ... }. Ключи капаются, значения
// не-числа честно игнорируются как отсутствие голоса. Поля боя по
// умолчанию — целые >= 0 (кредиты/опыт/урон); opts[k] может ослабить.
function consensusNumbers(engineFields, opts) {
  const enginesRaw = Array.isArray(engineFields) ? engineFields : []; // DH1814-MQ09: кап после дедупа/фильтра
  // DH1634-KO05: один движок дважды — один голос: дедуп по идентичности
  // объекта и по имени движка (engine/name), если оно задано строкой.
  const seenEngines = new Set();
  const seenEngineNames = new Map();
  const conflictFields = new Set(); // П29QY29-QY09 спор внутри движка
  const engines = [];
  // П28JP-KA03: та же правдоподобность, что у голоса поля ниже
  // (дефолты целые >= 0, opts ослабляет честно); {value} — как голос.
  const plausibleField = (k, v) => {
    const per = opts && typeof opts === 'object' ? safeGet(opts, k) : null;
    const src =
      per && typeof per === 'object'
        ? per
        : opts &&
            typeof opts === 'object' &&
            ['tolerance', 'integer', 'min', 'max'].some((x) => safeGet(opts, x) != null)
          ? opts
          : null;
    const o = {
      integer: k !== 'accuracy',
      min: 0,
    }; /* DH2319D16-ZKI04 accuracy — процент, не счётчик */
    const capZCX = {
      damage: 50000,
      frags: 14,
      credits: 10000000,
      xp: 100000,
      baseXp: 100000,
      freeXp: 100000,
      assisted: 50000,
      blocked: 50000,
      shots: 1000,
      hits: 1000,
      penetrations: 1000,
      accuracy: 100,
      mastery: 4,
      masteryDegree: 4,
      hitpointsLeft: 20000,
      hitpointsMax: 20000,
      hpLeft: 20000,
      hpMax: 20000,
      creditsSpent: 10000000,
      consumablesCost: 10000000,
      repairCost: 10000000,
      ammoCost: 10000000,
      durationSecs: 3600,
      spotted: 14,
      droppedCapture: 100,
      capture: 100,
      capturePoints: 100,
      dropped_capture_points: 100,
      damageReceived: 50000,
      battleTime: 3600,
    }[k];
    if (capZCX != null)
      /* DH1709D16-ZFR05 капы spotted/droppedCapture и соседних полей боя */ o.max =
        capZCX; /* ПDH1246D16-ZCX05 физические капы известных полей боя по умолчанию, как парсер экрана */
    if (src)
      for (const x of ['integer', 'min', 'max'])
        if (safeGet(src, x) !== undefined) o[x] = safeGet(src, x);
    const num = finiteNum(v && typeof v === 'object' ? safeGet(v, 'value') : v);
    return (
      num != null &&
      (o.integer !== true || Number.isSafeInteger(num)) &&
      (finiteNum(o.min) == null || num >= o.min) &&
      (finiteNum(o.max) == null || num <= o.max)
    );
  };
  for (const e of enginesRaw) {
    if (!e || typeof e !== 'object') continue;
    if (seenEngines.has(e)) continue;
    seenEngines.add(e);
    const nm = safeGet(e, 'engine') != null ? safeGet(e, 'engine') : safeGet(e, 'engineName');
    const key = canonEngineName(nm);
    if (!key) {
      engines.push(e);
      continue;
    }
    // П27HK-YH03: пустая первая запись движка не блокирует содержательную
    // того же имени — записи одного движка сливаются по полям (первое
    // заданное значение поля побеждает, пробелы заполняет поздняя запись),
    // голос по-прежнему один.
    const prev = seenEngineNames.get(key);
    if (!prev) {
      const copy = {};
      try {
        for (const k of Object.keys(e)) copy[k] = safeGet(e, k);
      } catch (_e) {
        engines.push(e);
        seenEngineNames.set(key, e);
        continue;
      }
      seenEngineNames.set(key, copy);
      engines.push(copy);
    } else {
      try {
        for (const k of Object.keys(e)) {
          // П28JP-KA03: невалидная первая запись (строка/отрицательное/
          // дробное при дефолтах поля) не блокирует валидную того же
          // движка — как пустая; валидная первая по-прежнему побеждает.
          const lateVal = safeGet(e, k);
          if (plausibleField(k, prev[k]) && plausibleField(k, lateVal)) {
            const a = finiteNum(
              prev[k] && typeof prev[k] === 'object' ? safeGet(prev[k], 'value') : prev[k],
            );
            const b = finiteNum(
              lateVal && typeof lateVal === 'object' ? safeGet(lateVal, 'value') : lateVal,
            );
            if (a != null && b != null && a !== b) conflictFields.add(k); // П29QY29-QY09 first-wins спор не стирает
          }
          if (prev[k] == null || (!plausibleField(k, prev[k]) && plausibleField(k, lateVal)))
            prev[k] = lateVal;
        }
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        /* битая поздняя запись голос не отменяет */
      }
    }
  }
  // П29PV29-PV06: движки сверх капа не прячут спор молча.
  const enginesTruncated = engines.length > 64;
  engines.splice(64);
  // DH2049-H/F05: ключи ранжируются по числу движков (и известным полям
  // боя), а не по порядку первого движка: 64 мусорных ключа одного
  // движка не вытесняют настоящее поле остальных.
  const KNOWN_FIELDS = [
    'damage',
    'credits',
    'xp',
    'baseXp',
    'freeXp',
    'frags',
    'assisted',
    'blocked',
    'shots',
    'hits',
    'penetrations',
    'accuracy',
    'mastery',
    'masteryDegree',
    'hitpointsLeft',
    'hitpointsMax',
    'hpLeft',
    'hpMax',
    'creditsSpent',
    'consumablesCost',
    'repairCost',
    'ammoCost',
    'durationSecs',
    'spotted',
    'droppedCapture',
    'capture',
    'capturePoints',
    'dropped_capture_points',
    'damageReceived',
    'battleTime',
  ]; /* DH2319D16-ZKI04 реестр полей боя сессии целиком */ /* DH1709D16-ZFR05 известные поля боя не вытесняются мусором */
  const keyStats = new Map();
  engines.forEach((e, engineIdx) => {
    if (!e || typeof e !== 'object') return;
    let own = [];
    try {
      own = Object.keys(e);
    } catch (err) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(err);
      return;
    }
    let unknownSeenZGM = 0;
    for (const k of own) {
      if (k === 'engine' || k === 'engineName') continue; // П25BZ-OD10 служебный ключ не поле результата
      if (!KNOWN_FIELDS.includes(k) && ++unknownSeenZGM > 512)
        continue; /* DH1826D16-ZGM05 кап — на мусорные ключи, известное поле боя за срезом не теряется */
      const st = keyStats.get(k) || { count: 0, first: engineIdx };
      st.count += 1;
      keyStats.set(k, st);
    }
  });
  const keys = [...keyStats.entries()]
    .sort(
      (a, b) =>
        b[1].count - a[1].count ||
        (KNOWN_FIELDS.includes(b[0]) ? 1 : 0) - (KNOWN_FIELDS.includes(a[0]) ? 1 : 0) ||
        a[1].first - b[1].first,
    )
    .slice(0, MAX_FIELDS)
    .map(([k]) => k);
  const out = {};
  for (const k of keys) {
    const perField = opts && typeof opts === 'object' ? safeGet(opts, k) : null;
    const srcOpts =
      perField && typeof perField === 'object'
        ? perField
        : opts &&
            typeof opts === 'object' &&
            (safeGet(opts, 'tolerance') != null ||
              safeGet(opts, 'integer') != null ||
              safeGet(opts, 'min') != null ||
              safeGet(opts, 'max') != null)
          ? opts
          : null;
    // DH2049-H/F04: дефолты полей боя (целые >= 0) не теряются от того,
    // что передан только tolerance; явный min/max/integer ослабляет честно.
    const fieldOpts = { integer: k !== 'accuracy', min: 0 }; /* DH2319D16-ZKI04 */
    const capFieldZCX = {
      damage: 50000,
      frags: 14,
      credits: 10000000,
      xp: 100000,
      baseXp: 100000,
      freeXp: 100000,
      assisted: 50000,
      blocked: 50000,
      shots: 1000,
      hits: 1000,
      penetrations: 1000,
      accuracy: 100,
      mastery: 4,
      masteryDegree: 4,
      hitpointsLeft: 20000,
      hitpointsMax: 20000,
      hpLeft: 20000,
      hpMax: 20000,
      creditsSpent: 10000000,
      consumablesCost: 10000000,
      repairCost: 10000000,
      ammoCost: 10000000,
      durationSecs: 3600,
      spotted: 14,
      droppedCapture: 100,
      capture: 100,
      capturePoints: 100,
      dropped_capture_points: 100,
      damageReceived: 50000,
      battleTime: 3600,
    }[k];
    if (capFieldZCX != null)
      /* DH1709D16-ZFR05 */ fieldOpts.max =
        capFieldZCX; /* ПDH1246D16-ZCX05 согласие движков невозможное не легализует */
    if (srcOpts) {
      for (const key of ['tolerance', 'integer', 'min', 'max']) {
        const v = safeGet(srcOpts, key);
        if (v !== undefined) fieldOpts[key] = v;
      }
    }
    const result = consensusField(
      engines.map((e) => {
        if (!e || typeof e !== 'object') return null;
        const raw = safeGet(e, k);
        const nm = safeGet(e, 'engine') != null ? safeGet(e, 'engine') : safeGet(e, 'engineName');
        // ПDH0246D16-TV06: имя движка едет в голос, безымянные копии high не фабрикуют уже в consensusField.
        return raw && typeof raw === 'object'
          ? { value: safeGet(raw, 'value'), confidence: safeGet(raw, 'confidence'), engine: nm }
          : { value: raw, engine: nm };
      }),
      fieldOpts,
    );
    // П25BZ-OD10: high только при двух различных именованных движках,
    // согласившихся со значением: безымянные копии одного источника
    // не фабрикуют уверенность.
    if (enginesTruncated && result.confidence === 'high') result.confidence = 'low';
    if (conflictFields.has(k)) {
      result.confidence = 'low';
      result.conflict = true;
    } // П29QY29-QY09
    if (!KNOWN_FIELDS.includes(k) && result.confidence === 'high')
      result.confidence = 'low'; /* DH1826D16-ZGM05 мусорное поле high не получает */
    if (result.confidence === 'high') {
      // П26DX-230 (TL05): тот же нормализованный tolerance, что в
      // кластеризации: строка '2' не расширяет согласие именованных.
      const tol =
        typeof fieldOpts.tolerance === 'number' &&
        Number.isFinite(fieldOpts.tolerance) &&
        fieldOpts.tolerance >= 0
          ? fieldOpts.tolerance
          : 0;
      const namedAgree = new Set();
      for (const e of engines) {
        const nm = safeGet(e, 'engine') != null ? safeGet(e, 'engine') : safeGet(e, 'engineName');
        // П27FO-XG07: голос-объект {value,confidence} извлекается тем
        // же каноном, что в кластеризации consensusField, иначе
        // именованное согласие двух движков не видно и high падает в low.
        const rawVote = safeGet(e, k);
        const v =
          rawVote && typeof rawVote === 'object'
            ? finiteNum(safeGet(rawVote, 'value'))
            : finiteNum(rawVote);
        // ПDH0126D16-TB02: именованное согласие — только правдоподобный
        // голос с уверенностью не ниже порога; слабые/невалидные и
        // безымянные копии high не фабрикуют.
        const confRawTB =
          rawVote && typeof rawVote === 'object' ? finiteNum(safeGet(rawVote, 'confidence')) : null;
        const confTB =
          confRawTB == null
            ? null
            : confRawTB >= 0 && confRawTB <= 1
              ? confRawTB
              : confRawTB > 1 && confRawTB <= 100
                ? confRawTB / 100
                : 0;
        if (
          canonEngineName(nm) &&
          v != null &&
          plausibleField(k, rawVote) &&
          (confTB == null || confTB >= 0.6) &&
          result.value != null &&
          Math.abs(v - result.value) <= tol
        )
          namedAgree.add(canonEngineName(nm));
      }
      if (namedAgree.size < 2) result.confidence = 'low';
    }
    // '__proto__'/'constructor' — обычное поле результата, не мутация
    // прототипа и не потерянное поле.
    Object.defineProperty(out, k, {
      value: result,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  /* DH2319D16-ZKI03 межполевые инварианты боя одним местом: согласованное движками невозможное — conflict/low, не high */
  const markConflictZKI = (fields) => {
    for (const f of fields)
      if (out[f] && out[f].value != null) {
        out[f].confidence = 'low';
        out[f].conflict = true;
      }
  };
  const valZKI = (f) => (out[f] && out[f].value != null ? out[f].value : null);
  if (valZKI('hits') != null && valZKI('shots') != null && out.hits.value > out.shots.value)
    markConflictZKI(['hits', 'shots']); /* ПDH1246D16-ZCX06 hits<=shots */
  if (
    valZKI('penetrations') != null &&
    valZKI('hits') != null &&
    out.penetrations.value > out.hits.value
  )
    markConflictZKI(['penetrations', 'hits', 'shots']);
  if (
    valZKI('penetrations') != null &&
    valZKI('shots') != null &&
    out.penetrations.value > out.shots.value
  )
    markConflictZKI(['penetrations', 'hits', 'shots']);
  if (valZKI('xp') != null && valZKI('baseXp') != null && out.xp.value < out.baseXp.value)
    markConflictZKI(['xp', 'baseXp']);
  if (
    valZKI('accuracy') != null &&
    valZKI('hits') != null &&
    valZKI('shots') != null &&
    out.shots.value > 0
  ) {
    const pctZKV = (out.hits.value / out.shots.value) * 100;
    const accRawZKV = out.accuracy.value;
    const accOkZKV =
      Math.abs(accRawZKV - pctZKV) <= 1.5 ||
      (accRawZKV <= 1 && Math.abs(accRawZKV * 100 - pctZKV) <= 1.5);
    if (!accOkZKV) markConflictZKI(['accuracy', 'hits', 'shots']);
  } /* ПDH0009D17-ZKV06 шкала — проценты: 1 при 1/100 согласован, доля <=1 — запасная трактовка */
  if (
    valZKI('hitpointsLeft') != null &&
    valZKI('hitpointsMax') != null &&
    out.hitpointsLeft.value > out.hitpointsMax.value
  )
    markConflictZKI(['hitpointsLeft', 'hitpointsMax']);
  if (valZKI('hpLeft') != null && valZKI('hpMax') != null && out.hpLeft.value > out.hpMax.value)
    markConflictZKI(['hpLeft', 'hpMax']);
  // ПDH0109D17-ZLP08: алиасы одной величины и парные поля сверяются
  // крест-накрест, не только внутри своей формы имени: остаток HP в
  // алиасной форме против максимума, мастерство против степени,
  // точность при нуле выстрелов — conflict/low, не high.
  const aliasGroupsZLP = [
    ['hitpointsLeft', 'hpLeft'],
    ['hitpointsMax', 'hpMax'],
    ['mastery', 'masteryDegree'],
    ['durationSecs', 'battleTime'],
    ['capture', 'capturePoints'],
    ['droppedCapture', 'dropped_capture_points'],
  ];
  for (const group of aliasGroupsZLP) {
    const present = group.filter((f) => valZKI(f) != null);
    if (present.length > 1 && new Set(present.map((f) => out[f].value)).size > 1)
      markConflictZKI(present);
  }
  for (const left of ['hitpointsLeft', 'hpLeft'])
    for (const max of ['hitpointsMax', 'hpMax'])
      if (valZKI(left) != null && valZKI(max) != null && out[left].value > out[max].value)
        markConflictZKI([left, max]);
  if (
    valZKI('accuracy') != null &&
    valZKI('shots') != null &&
    out.shots.value === 0 &&
    out.accuracy.value > 0
  )
    markConflictZKI(['accuracy', 'shots', 'hits']);
  return out;
}

// Pixel-diff ROI двух RGBA-кадров (pixelmatch-класс, свой код):
// a/b — Uint8Array/Buffer/Uint8ClampedArray (ImageData.data) длиной
// width*height*4, roi — {x,y,width,height} в пикселях (по умолчанию
// весь кадр), threshold — порог канала 0..255. Возврат null при
// невалидном входе (не «кадры одинаковы»), иначе
// { diffPixels, totalPixels, ratio, changed }.
function pixelDiffRoi(a, b, frame, opts) {
  const width = frame && finiteNum(safeGet(frame, 'width'));
  const height = frame && finiteNum(safeGet(frame, 'height'));
  if (!width || !height || width < 1 || height < 1) return null;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (width * height > MAX_ROI_PIXELS) return null;
  const need = width * height * 4;
  const okBuf = (v) =>
    (v instanceof Uint8Array || v instanceof Uint8ClampedArray) && v.length >= need;
  if (!okBuf(a) || !okBuf(b)) return null;
  const roi = (opts && safeGet(opts, 'roi')) || { x: 0, y: 0, width, height };
  // DH2049-H/F07: ROI клиппится пересечением с кадром: x=-5 при ширине
  // 10 даёт 5 пикселей, а не 10 со сдвигом.
  const rxRaw = Math.floor(finiteNum(safeGet(roi, 'x')) || 0);
  const ryRaw = Math.floor(finiteNum(safeGet(roi, 'y')) || 0);
  const rwRaw = Math.floor(finiteNum(safeGet(roi, 'width')) || 0);
  const rhRaw = Math.floor(finiteNum(safeGet(roi, 'height')) || 0);
  const rx = Math.max(0, rxRaw);
  const ry = Math.max(0, ryRaw);
  const rw = Math.min(width, rxRaw + rwRaw) - rx;
  const rh = Math.min(height, ryRaw + rhRaw) - ry;
  if (rw < 1 || rh < 1) return null;
  const thresholdRaw = opts ? safeGet(opts, 'threshold') : null;
  const threshold = finiteNum(thresholdRaw) != null ? Math.min(255, Math.max(0, thresholdRaw)) : 24;
  const changedRatioRaw = opts ? safeGet(opts, 'changedRatio') : null;
  const changedRatio =
    finiteNum(changedRatioRaw) != null ? Math.min(1, Math.max(0, changedRatioRaw)) : 0.001;
  let diff = 0;
  for (let y = ry; y < ry + rh; y++) {
    let i = (y * width + rx) * 4;
    for (let x = 0; x < rw; x++, i += 4) {
      // EY08-230: сравниваем premultiplied RGB — смена только альфы
      // (мерцание прозрачности статичного экрана) не изменение кадра
      // и не повод гонять повторный OCR того же экрана.
      const aA = a[i + 3] / 255;
      const bA = b[i + 3] / 255;
      if (
        Math.abs(a[i] * aA - b[i] * bA) > threshold ||
        Math.abs(a[i + 1] * aA - b[i + 1] * bA) > threshold ||
        Math.abs(a[i + 2] * aA - b[i + 2] * bA) > threshold ||
        // ПDH0246D16-TV07: исчезновение в прозрачность с другим прямым
        // RGB — изменение, даже когда premultiplied совпал (чёрный
        // непрозрачный = белый прозрачный); EY08: та же картинка с
        // другой альфой (прямой RGB тот же) изменением не считается.
        (Math.abs(a[i + 3] - b[i + 3]) > threshold &&
          (Math.abs(a[i] - b[i]) > threshold ||
            Math.abs(a[i + 1] - b[i + 1]) > threshold ||
            Math.abs(a[i + 2] - b[i + 2]) > threshold))
      )
        diff++;
    }
  }
  const total = rw * rh;
  const ratio = total ? diff / total : 0;
  return { diffPixels: diff, totalPixels: total, ratio, changed: ratio > changedRatio };
}

module.exports = { consensusField, consensusNumbers, pixelDiffRoi };
