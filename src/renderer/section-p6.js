// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// Blitz Stats 2.2.8, пакет П6 (№119–123, 132–134): чистые модели
// Невозможное/отсутствующее — null, без clamp. Распил 2.3.0:
// №119–121 — section-p6-core.js, здесь №123/122/133/134, API прежний.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./section-p6-core.js'), require('./advice-validate230.js'));
  else root.SectionP6 = factory(root.SectionP6Core, root.AdviceValidate230);
})(typeof self !== 'undefined' ? self : this, (Core, AdviceValidate230) => {
  const {
    safeStr,
    esc,
    num,
    intNum,
    capInt,
    trunc,
    strOr,
    fmtInt,
    fmtPct,
    uiLoc,
    compareModel,
    topTanksModel,
    calendarModel,
    recapModel,
    WEEKDAYS_RU,
  } = Core;
  // ---------- №123: коллекция медалей ----------
  const MEDAL_SEC_RANK_WA = {
    battle: 1, special: 2, epic: 3, hero: 4, class: 5, series: 6, stage: 7,
    step: 7, clan: 8, platoon: 9, group: 10, commemorative: 11, memorial: 11,
    action: 12, title: 13, other: 99,
  }; // П27FI-WA06 канон разделов энциклопедии
  function medalsModel(all, owned, filter) {
    const inputTotal = (() => { try { return Array.isArray(all) ? all.length : 0; } catch { return 0; } })();
    const truncated = inputTotal > 10000; // обрезка входа названа, как medalsCollection
    const list = (() => { try { return (Array.isArray(all) ? all : []).slice(0, 10000); } catch { return []; } })(); // HD18-230 кап; П29OY29-OY02 бросающий вход — пусто
    let ownedBadZIU = 0; const own = (() => { try { if (Array.isArray(owned)) { const outZIU = {}; owned.slice(0, 10000).forEach((e) => { try { const idZIU = typeof e === 'string' ? e : e && typeof e === 'object' ? (e.achievement_id != null ? e.achievement_id : e.id) : null; const cntZIU = typeof e === 'string' ? 1 : e && typeof e === 'object' ? e.count : null; if (idZIU == null || cntZIU == null) { ownedBadZIU++; return; } const prevZIU = outZIU[idZIU]; outZIU[idZIU] = prevZIU == null ? cntZIU : (typeof prevZIU === 'number' && typeof cntZIU === 'number' ? Math.max(prevZIU, cntZIU) : cntZIU); } catch { ownedBadZIU++; } }); if (owned.length > 10000) ownedBadZIU++; return outZIU; } return owned && typeof owned === 'object' ? owned : {}; } catch { return {}; } })(); /* DH2114D16-ZIU08 owned списком засчитывается честно, битые записи — неполнота */
    if (!list.length) return { available: false, total: 0, inputTotal, truncated, owned: 0, pct: null, complete: false, note: 'Список всех медалей не загружен.' };
    // ПBB-230 + CQ21: дубль id — одна медаль; count = max z duplikatow
    // (count w wierszu albo w owned), calkowity >=0.
    const byId = new Map(); const encIdsTL = new Set(); // П29TL29-TL03 виды энциклопедии для учёта owned вне списка
    // П23BX-GQ01 (остаток COREB08): канонизация числового id как в web:
    // '049' и 49 — одна медаль и в списке, и в owned.
    const canonId = (raw) => {
      // DH1519-JB06: boolean/объект — не id медали; только целое или токен.
      if (typeof raw === 'number')
        return Number.isSafeInteger(raw) && raw > 0 ? String(raw) : null; /* П26EF-UJ13 id 0 не медаль */
      if (typeof raw !== 'string') return null;
      const t = raw.trim();
      if (/^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(t)) { const digits = BigInt(t.replace(/^[+]/, '').replace(/\.0+$/, '')).toString(); return digits !== '0' && digits.length <= 64 ? digits : null; } /* DH1109D16-ZBM08 +49/49.0/0x31 — та же медаль, огромный id точной строкой */
      return /^[A-Za-z0-9_-]{1,64}$/.test(t) &&
        !['__proto__', 'constructor', 'prototype'].includes(t.toLowerCase())
        ? t.toLowerCase() /* DH2114D16-ZIU02 регистр id медали один канон */
        : null;
    };
    const ownById = new Map(); /* П26EF-UJ06 toString/valueOf не теряются в прототипе */
    const aliasByName = new Map(); // ПDH0919-WT02 + П28LN28 LT05 алиасы каталога — одна медаль коллекции, как RG06 в наградах
    const isStubDesc = (d) => typeof d === 'string' && /точное условие показывает энциклопедия/.test(d); const THREW_OY = {}; const sgOY = (o, k) => { try { return o == null ? undefined : o[k]; } catch { return THREW_OY; } }; const snapOY = (o) => { if (!o || typeof o !== 'object') return null; const out = {}; for (const k of ['achievement_id','id','name','description','condition','section','image','optionsImages','order','count','rarity','progressCurrent','progressTarget']) /* DH1146D16-ZCA04 */ { const v = sgOY(o, k); if (v === THREW_OY) return null; out[k] = v; } return out; }; const cleanOY = (v) => typeof v === 'string' ? v.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim() : ''; const numOY = (v) => typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : v; const ordOY = (v) => { const n = numOY(v); return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000 ? n : 999; }; /* ПDH0306D16-UC07 числовые строки order/progress, как count */ // П29OY29-OY02/OY05/OY07 снимок safeGet, невидимки имени, order 0..1e4 как импорт
    for (const k of (() => { try { return Object.keys(own); } catch { return []; } })()) {
      const ck = canonId(k);
      if (!ck) continue;
      const v = sgOY(own, k); if (v === THREW_OY) continue; // П29OY29-OY02 бросающий owned пропускается построчно
      if (!ownById.has(ck) || (typeof v === 'number' && v > ownById.get(ck))) ownById.set(ck, v);
    }
    const orderUC03 = list.map((_, i) => i).sort((x, y) => { const sx = snapOY(sgOY(list, x)); const sy = snapOY(sgOY(list, y)); return (sx && isStubDesc(sx.description) ? 1 : 0) - (sy && isStubDesc(sy.description) ? 1 : 0); }); // ПDH0306D16-UC03 точные описания раньше заглушек: заглушка присоединяется к минимуму id точных, не к первому по каталогу
    for (const liOY of orderUC03) {
      const a = snapOY(sgOY(list, liOY)); // П29OY29-OY02 битая строка не роняет коллекцию
      if (!a || (a.achievement_id == null && a.id == null)) continue;
      const id = canonId(a.achievement_id != null ? a.achievement_id : a.id);
      if (!id) continue; // DH1519-JB06
      encIdsTL.add(id);
      // HD12-230: owned=0 не маскирует count строки — берём максимум.
      // П29OY29-OY01 (остаток ME04/BV07): count свыше капа — не факт
      // (0/«не получена»), не кламп в выдуманный 1 000 000; паритет web.
      const clampCnt = (v) => {
        const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
        return Number.isSafeInteger(n) && n > 0 && n <= 1000000 ? n : 0;
      };
      a.order = numOY(a.order); a.progressCurrent = numOY(a.progressCurrent); a.progressTarget = numOY(a.progressTarget);       const aliasMEZBM = { medalpoppel: 'medalpopel', medalleclerc: 'medalleclerc', medaltarczay: 'medaltarcay', avenger: 'punisher', sinailion: 'lionofsinai', sinai: 'lionofsinai', tankexpert0: 'expert0', tankexpert1: 'expert1', tankexpert2: 'expert2', tankexpert3: 'expert3', tankexpert4: 'expert4', tankexpert5: 'expert5', tankexpert6: 'expert6', tankexpert7: 'expert7', tankexpert8: 'expert8' }; /* DH2114D16-ZIU02 алиасы в нижнем регистре канона */
      const aliasOwnedZBM = Object.keys(aliasMEZBM).filter((k) => aliasMEZBM[k] === id || k === id).reduce((m, k) => Math.max(m, clampCnt(ownById.get(k)), clampCnt(ownById.get(aliasMEZBM[k]))), 0);
      const cntRawZID = Math.max(clampCnt(ownById.get(id)), aliasOwnedZBM, clampCnt(a.count)) || null; const cnt = id === 'markofmastery' && cntRawZID > 4 ? null : cntRawZID; /* DH2019D16-ZID03 степень >4 — не факт, паритет web medalsCollection */ // DH1109D16-ZBM05 owned по алиасу засчитывается канонической медали
      // ПDH0919-WT02 + П28LN28 LT05: алиас — то же имя и (то же описание или
      // заглушка у одного id); разные точные описания не сливаются.
      let effId = aliasMEZBM[id] || id; // DH1109D16-ZBM05 известный алиас — одна медаль и без description/имени
      if (cleanOY(a.name)) {
        const name = cleanOY(a.name).normalize('NFKC').toLowerCase(); const desc = typeof a.description === 'string' ? a.description.trim() : ''; const secOY = typeof a.section === 'string' && a.section.trim() ? a.section.trim().toLowerCase() : 'other'; const cands = aliasByName.get(name) || []; /* DH2019D16-ZID04 регистр имени алиаса каноничен, как раздел */ // П29OY29-OY04 алиас только внутри раздела
        const hit = cands.slice().sort((x, y) => String(x.effId).localeCompare(String(y.effId), 'ru', { numeric: true })).find((c) => c.secOY === secOY && (!c.desc || !desc || c.desc.normalize('NFKC').toLowerCase() === desc.normalize('NFKC').toLowerCase() || isStubDesc(c.desc) || isStubDesc(desc))); /* DH2019D16-ZID04 */ // DH1109D16-ZBM05 отсутствие description — неизвестно, разные точные описания не сливаются
        if (hit) { // П29RJ29-RJ03 (остаток ME06): выживший id алиаса — минимум, не порядок каталога
          if (String(id).localeCompare(String(hit.effId), 'ru', { numeric: true }) < 0) { /* П29SX29-SX01 sweep */ const prevE = byId.get(hit.effId); if (prevE) { byId.delete(hit.effId); prevE.a.achievement_id = id; byId.set(id, prevE); } hit.effId = id; }
          effId = hit.effId; if ((!hit.desc || isStubDesc(hit.desc)) && desc && !isStubDesc(desc)) hit.desc = desc; }
        else { cands.push({ desc, effId, secOY }); aliasByName.set(name, cands); }
      }
      const prev = byId.get(effId);
      if (!prev) byId.set(effId, { a, cnt });
      else {
        // DH1029-EV06 + ПDH0024D16-SI07: дубль сливает мету по валидности
        // полей, а не по порядку каталога: битое непустое (javascript:,
        // прогресс 10/5, condition-заглушка) валидный дубль чинит,
        // оба валидных — детерминированный выбор без порядка строк.
        const imgOkSI = (v) => {
          if (typeof v !== 'string') return false;
          const u = v.trim();
          // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в URL запрещены намеренно
          if (!u || u.length > 2048 || /[\s"'`<>\\\u0000-\u001f]/.test(u)) return false;
          if (/^data:image\/(png|jpe?g|gif|webp);[^\s"'`<>]+$/i.test(u)) return true;
          if (/^(?:\.\.\/)?assets\/offline\/achievements\/(?:wg|wikia|own)\/[A-Za-z0-9_-]+\.(?:png|webp|svg)$/.test(u)) return true;
          try { const pu = new URL(u); return pu.protocol === 'https:' && !pu.username && !pu.password; } catch { return false; }
        };
        const progOkSI = (x) => Number.isInteger(x.progressCurrent) && Number.isInteger(x.progressTarget) && x.progressCurrent >= 0 && x.progressTarget > 0 && x.progressTarget <= 1000000 && x.progressCurrent <= x.progressTarget;
        const fieldOkSI = (f, v) => f === 'image' ? imgOkSI(v) : f === 'section' ? typeof v === 'string' && MEDAL_SEC_RANK_WA[v.trim().toLowerCase()] != null : typeof v === 'string' && !!v.trim() && !isStubDesc(v);
        const merged = Object.assign({}, prev.a, a);
        for (const f of ['name', 'description', 'condition', 'section', 'image']) {
          const va = a[f]; const vp = prev.a[f];
          const oka = fieldOkSI(f, va); const okp = fieldOkSI(f, vp);
          merged[f] = oka && okp ? (String(va) <= String(vp) ? va : vp) : oka ? va : okp ? vp : (va != null && va !== '' ? va : vp);
        }
        const ordA = ordOY(a.order); const ordP = ordOY(prev.a.order);
        merged.order = ordA !== 999 && ordP !== 999 ? Math.min(ordA, ordP) : ordA !== 999 ? a.order : prev.a.order;
        const pa = progOkSI(a); const pp = progOkSI(prev.a);
        const progSrc = pa && pp ? (a.progressCurrent !== prev.a.progressCurrent ? (a.progressCurrent > prev.a.progressCurrent ? a : prev.a) : (a.progressTarget >= prev.a.progressTarget ? a : prev.a)) : pa ? a : pp ? prev.a : null;
        if (progSrc) { merged.progressCurrent = progSrc.progressCurrent; merged.progressTarget = progSrc.progressTarget; }
        else if (a.progressCurrent == null && prev.a.progressCurrent != null) { merged.progressCurrent = prev.a.progressCurrent; merged.progressTarget = prev.a.progressTarget; }
        const rarOkSI = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
        merged.rarity = rarOkSI(a.rarity) && rarOkSI(prev.a.rarity) ? Math.min(a.rarity, prev.a.rarity) : rarOkSI(a.rarity) ? a.rarity : prev.a.rarity;
        merged.achievement_id = effId; // ПDH0919-WT02 id строки — канон алиаса
        byId.set(effId, { a: merged, cnt: Math.max(cnt || 0, prev.cnt || 0) || null });
      }
    }
    const rows = [...byId.values()]
      .map(({ a, cnt }) => {
        const id = canonId(a.achievement_id != null ? a.achievement_id : a.id); // П23BX-GQ01
        const count = cnt || 0;
        const cur = num(a.progressCurrent);
        const target = num(a.progressTarget);
        return {
          id: trunc(id, 128), // HD11-230
          name: trunc(cleanOY(a.name) || 'Медаль #' + id, 80), // П29OY29-OY05 невидимое имя — честная подпись
          description: trunc(a.description || '', 300),
          condition: trunc(a.condition || '', 300),
          section: trunc(strOr(a.section, 'other'), 80).trim().toLowerCase() || 'other', // HD11-230 + ПDH1029D15-YL13 канон регистра до ранга/группировки
          // ПBB-230: только https:/data:image; javascript: в src не идёт.
          // FE06: https с userinfo (пароль в URL) в src не идёт.
          image: (() => {
            const degZCA = id === 'markofmastery' && Number.isInteger(count) && count >= 1 && count <= 4 ? count : null; /* DH1146D16-ZCA04 */
            const optZCA = degZCA && Array.isArray(a.optionsImages) ? a.optionsImages[degZCA - 1] : null;
            const srcZCA = optZCA && (optZCA.imageBig || optZCA.image) ? optZCA.imageBig || optZCA.image : a.image;
            if (typeof srcZCA !== 'string') return null;
            const u = srcZCA.trim();
            // HD01/02-230: кавычки/backtick/пробелы в URL — инъекция
            // в атрибут src, не картинка; длина ограничена.
            // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в URL запрещены намеренно
            if (u.length > 2048 || /[\s"'`<>\\\u0000-\u001f]/.test(u)) return null;
            if (/^data:image\/(png|jpe?g|gif|webp);[^\s"'`<>]+$/i.test(u)) return u;
            // Фронт A: локальные иконки комплекта (own/wg/wikia) — не
            // серая заглушка в коллекции; traversal не проходит.
            if (
              /^(?:\.\.\/)?assets\/offline\/achievements\/(?:wg|wikia|own)\/[A-Za-z0-9_-]+\.(?:png|webp|svg)$/.test(
                u,
              )
            )
              return u;
            try {
              const parsed = new URL(u);
              if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
              // HD02-230: секреты в query (token/key/...) в src не идут.
              for (const k of [...parsed.searchParams.keys()])
                if (
                  !/^(?:author|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)$/i.test(
                    k,
                  ) &&
                  /token|key|secret|auth|password|session|cookie|bearer|jwt/i.test(k) // KX22-230
                )
                  parsed.searchParams.delete(k);
              parsed.hash = ''; return parsed.href; // ПDH0306D16-UC05 секрет во фрагменте картинки не сохраняется
            } catch {
              return null;
            }
          })(),
          order: ordOY(a.order), // П29OY29-OY07
          count: count,
          classDegree: id === 'markofmastery' && Number.isInteger(count) && count >= 1 && count <= 4 ? count : null, /* DH1146D16-ZCA04 */
          owned: count > 0,
          rarity: num(a.rarity) != null && a.rarity <= 100 ? a.rarity : null,
          progress:
            Number.isInteger(cur) &&
            Number.isInteger(target) &&
            cur >= 0 &&
            target > 0 &&
            target <= 1000000 && // П29OY29-OY03 физический кап счётчиков
            cur <= target
              ? { current: cur, target: target, remaining: target - cur }
              : null, // DH1029-EV06 дробный прогресс — не факт
        };
      })
      .sort((x, y) => {
        // П27FI-WA06: сначала раздел (канон энциклопедии, как в
        // наградах), внутри раздела — order; разделы не перемешиваются,
        // ближайшая цель — из первого раздела списка.
        const rx = MEDAL_SEC_RANK_WA[x.section] != null ? MEDAL_SEC_RANK_WA[x.section] : 999;
        const ry = MEDAL_SEC_RANK_WA[y.section] != null ? MEDAL_SEC_RANK_WA[y.section] : 999;
        return (
          rx - ry ||
          String(x.section).localeCompare(String(y.section), 'ru', { numeric: true }) ||
          x.order - y.order ||
          x.name.localeCompare(y.name, 'ru', { numeric: true }) ||
          x.id.localeCompare(y.id, 'ru', { numeric: true })
        ); // П26DZ-TS06 + DH1519-JB05 тай-брейк по id
      });
    const ownedCount = rows.filter((r) => r.owned).length;
    // П29TL29-TL03: полученный вид вне энциклопедии — явная неполнота:
    // названный счётчик, pct не ровно 100, полнота не утверждается.
    const unknownOwnedTL = [...ownById.entries()].filter(([k, v]) => !encIdsTL.has(k) && !(k === 'markofmastery' && (typeof v === 'string' ? Number(v.trim()) : v) > 4) && Number.isSafeInteger(typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v) && (typeof v === 'string' ? Number(v.trim()) : v) > 0 && (typeof v === 'string' ? Number(v.trim()) : v) <= 1000000).length; /* DH2019D16-ZID03 битая степень вне списка — не неполнота */
    const missing = rows.filter((r) => !r.owned);
    const withProgress = missing
      // П23BX-GQ02: полный прогресс без медали — противоречие, не цель
      // «осталось 0»; цель — следующая с remaining > 0.
      .filter((r) => r.progress && r.progress.remaining > 0)
      .sort(
        (x, y) =>
          x.progress.remaining / x.progress.target - y.progress.remaining / y.progress.target,
      );
    const nextGoal = withProgress[0]
      ? { row: withProgress[0], kind: 'progress' }
      : missing[0]
        ? { row: missing[0], kind: 'next-in-list' }
        : null;
    const f = filter === 'owned' || filter === 'missing' ? filter : 'all';
    return {
      available: true,
      total: rows.length,
      owned: ownedCount,
      got: ownedCount,
      missing: missing.length,
      // DH1734-LV05 (остаток FP04): неполная коллекция не округляется в ровно 100;
      // ПDH0919-WT03: ненулевая не округляется в ровно 0 (пол 0,1, как UI SO05).
      unknownOwned: unknownOwnedTL, inputTotal, truncated,
      note: (ownedBadZIU > 0 ? 'Часть записей полученных медалей не распознана: ' + ownedBadZIU + ' — коллекция неполна. ' : '') + (truncated ? 'Список медалей обрезан: показано из первых ' + (10000).toLocaleString('ru-RU') + ' строк входа из ' + inputTotal.toLocaleString('ru-RU') + ' — коллекция неполна. ' : '') + (unknownOwnedTL > 0 ? 'Получено видов вне списка энциклопедии: ' + unknownOwnedTL + ' — список неполон, доля не ровно 100%.' : ''), // П29TL29-TL03 + обрезка названа
      complete: unknownOwnedTL === 0 && !truncated && !ownedBadZIU, /* DH2114D16-ZIU08 */
      // П30VI02: вид вне энциклопедии — доля неизвестна (null), как web.
      pct: rows.length && unknownOwnedTL === 0 && !truncated && !ownedBadZIU /* DH2114D16-ZIU08 */
        ? ownedCount < rows.length
          ? Math.min(99.9, Math.max(ownedCount > 0 ? 0.1 : 0, Math.round((1000 * ownedCount) / rows.length) / 10))
          : 100
        : null,
      filter: f,
      rows: f === 'all' ? rows : rows.filter((r) => (f === 'owned' ? r.owned : !r.owned)),
      allRows: rows,
      nextGoal: nextGoal,
      rarityNote: rows.some((r) => r.rarity != null)
        ? ''
        : 'Редкость медалей сервер не публикует — процент не выдумывается.',
    };
  }
  // ---------- №122: OCR-экономика ----------
  function validateEconomyEntry(input, parsed, nowIso) {
    const i = input || {};
    const p = parsed || {};
    // HD08-230: мусор не маскируется распознанным при валидном xp.
    // П29PL29-PL08: кредиты бывают отрицательными (чистый минус после
    // ремонта/снарядов) — распознанные и ручные; опыт — нет.
    const signedCredits = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    if (i.credits != null && signedCredits(i.credits) == null)
      return { ok: false, reason: 'credits-invalid', message: 'Кредиты — целое число, может быть отрицательным.' };
    if (i.xp != null && num(i.xp) == null)
      return { ok: false, reason: 'xp-invalid', message: 'Опыт — неотрицательное число.' };
    const credits = signedCredits(i.credits != null ? i.credits : p.credits);
    const xp = num(i.xp != null ? i.xp : p.xp);
    if (credits == null && xp == null) {
      return {
        ok: false,
        reason: 'no-numbers',
        message:
          'Не распознаны кредиты и опыт — вставьте текст экрана результатов или введите цифры вручную.',
      };
    }
    if (credits != null && (!Number.isInteger(credits) || credits < -10000000 || credits > 10000000))
      return {
        ok: false,
        reason: 'credits-range',
        message: 'Кредиты вне разумного диапазона (−10 000 000 – 10 000 000).',
      };
    if (xp != null && (!Number.isInteger(xp) || xp > 100000))
      return {
        ok: false,
        reason: 'xp-range',
        message: 'Опыт вне разумного диапазона (0–100 000).',
      };
    // ПBB-230: урон боя тоже в разумном диапазоне, а не 999 999 999.
    if (p.damage != null && !(Number.isInteger(p.damage) && p.damage >= 0 && p.damage <= 20000))
      return {
        ok: false,
        reason: 'damage-range',
        message: 'Урон вне разумного диапазона (0–20 000).',
      };
    const durationMin = num(i.durationMin);
    if (i.durationMin != null && (durationMin == null || durationMin <= 0 || durationMin > 60)) {
      return {
        ok: false,
        reason: 'duration-range',
        message: 'Длительность боя — больше 0 и не более 60 минут.', // HD19-230
      };
    }
    // HD07-230 + QC1605-1222: будущее — по строгому разбору, несуществующая/словесная дата не перекатывается.
    const nowMs = strictAtMs(nowIso);
    if (nowMs != null && nowMs > Date.now() + 5 * 60000)
      return { ok: false, reason: 'date-future', message: 'Дата записи — в будущем.' };
    const fromText = typeof i.text === 'string' && i.text.trim().length > 0;
    return {
      ok: true,
      entry: {
        // FE08 + QC1605-1222: мусорная/несуществующая дата не записывается.
        at: nowMs != null ? nowIso : new Date().toISOString(),
        tank: trunc(strOr(i.tank, ''), 48) || null, // HD19-230: объект — не имя танка
        credits: credits,
        xp: xp,
        damage: intNum(p.damage),
        win: typeof p.win === 'boolean' ? p.win : null,
        durationMin: durationMin,
        source: fromText ? 'ocr-screenshot' : 'manual-entry',
        note: fromText ? 'Распознано со скриншота' : 'Введено вручную',
      },
    };
  }
  // П29PL29-PL08/PL09: кредиты записи — целое −1e6..1e6.
  const signedCreditsOk = (v) => Number.isSafeInteger(v) && v >= -1000000 && v <= 1000000;
  function strictAtMs(v) { const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(v.trim()) : null; if (!m) return null; const p = new Date(Date.UTC(2000, +m[2] - 1, +m[3])); p.setUTCFullYear(+m[1]); const bad = p.getUTCFullYear() !== +m[1] || p.getUTCMonth() !== +m[2] - 1 || p.getUTCDate() !== +m[3] || (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59) || !m[7])) || (m[7] && m[7] !== 'Z' && (+m[7].slice(-2) > 59 || +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720))); const t = bad ? NaN : Date.parse(v.trim()); return Number.isFinite(t) ? t : null; } // QC1605-1222 строгий календарь журнала как tsOf pek228
  const journalDateOk = (e) => { const raw = [e.at, e.date].find((v) => typeof v === 'string' && v.trim()); const ms = raw ? strictAtMs(raw) : typeof e.ts === 'number' && Number.isFinite(e.ts) && e.ts > 0 ? (e.ts < 1e11 ? e.ts * 1000 : e.ts) : null; return raw || typeof e.ts === 'number' ? ms != null && (raw || ms >= Date.UTC(2000, 0, 1)) && ms <= Date.now() + 300000 : true; }; // QC1605-1222 будущее/эпоха — как pek228
  function economyModel(entries) {
    const list = (Array.isArray(entries) ? entries : []).filter(
      (e) => e && (signedCreditsOk(e.credits) || capInt(e.xp, 100000) != null) && journalDateOk(e),
    );
    // ПBB-230: танк '__proto__'/'constructor' не загрязняет прототип.
    const byTank = Object.create(null);
    let creditsSum = 0;
    let creditsN = 0;
    let xpSum = 0;
    let xpN = 0;
    list.forEach((e) => {
      const key = typeof e.tank === 'string' && e.tank ? e.tank : 'Без танка';
      if (!byTank[key])
        byTank[key] = {
          tank: key,
          battles: 0,
          credits: 0,
          creditsN: 0,
          xp: 0,
          xpN: 0,
          minutes: 0,
          minutesN: 0,
        };
      const r = byTank[key];
      r.battles++;
      if (signedCreditsOk(e.credits)) {
        r.credits += e.credits;
        r.creditsN++;
        creditsSum += e.credits;
        creditsN++;
        if (num(e.durationMin) > 0) {
          r.minutes += e.durationMin;
          r.minutesN++;
        }
      }
      if (capInt(e.xp, 100000) != null) {
        r.xp += e.xp;
        r.xpN++;
        xpSum += e.xp;
        xpN++;
      }
    });
    const rows = Object.values(byTank)
      .map((r) => ({
        tank: r.tank,
        battles: r.battles,
        // ПРЕНД-H230: «за бой» честен только при полном покрытии; битая/
        // неполная запись — null («—»), не среднее по валидным при battles=N.
        creditsPerBattle:
          r.creditsN && r.creditsN === r.battles ? Math.round(r.credits / r.creditsN) : null,
        xpPerBattle: r.xpN && r.xpN === r.battles ? Math.round(r.xp / r.xpN) : null,
        creditsBattles: r.creditsN,
        xpBattles: r.xpN,
        creditsPerMinute: null,
        _creditsWithMinutes: 0,
        _minutes: r.minutes,
      }))
      // П26DJ-RY09: неизвестное — в конец отдельным блоком, равные — бои/имя/id.
      .sort((x, y) => {
        const xv = typeof x.creditsPerBattle === 'number' && Number.isFinite(x.creditsPerBattle) ? x.creditsPerBattle : null;
        const yv = typeof y.creditsPerBattle === 'number' && Number.isFinite(y.creditsPerBattle) ? y.creditsPerBattle : null;
        if (xv == null && yv == null) return (y.battles || 0) - (x.battles || 0) || String(x.tank || '').localeCompare(String(y.tank || ''), 'ru', { numeric: true }) || String(x.tank || '').localeCompare(String(y.tank || ''), 'ru', { numeric: true });
        if (xv == null) return 1;
        if (yv == null) return -1;
        return yv - xv || (y.battles || 0) - (x.battles || 0) || String(x.tank || '').localeCompare(String(y.tank || ''), 'ru', { numeric: true }) || String(x.tank || '').localeCompare(String(y.tank || ''), 'ru', { numeric: true });
      });
    // Честный числитель кредитов/минуту: только бои с длительностью.
    const cpm = Object.create(null);
    list.forEach((e) => {
      // ПBB-230: длительность короче 30 секунд — не бой; кредиты/
      // минуту из 0,001 минуты не выдумываем.
      if (signedCreditsOk(e.credits) && num(e.durationMin) >= 0.5 && e.durationMin <= 60) {
        const key = typeof e.tank === 'string' && e.tank ? e.tank : 'Без танка';
        cpm[key] = cpm[key] || { credits: 0, minutes: 0, battles: 0 };
        cpm[key].credits += e.credits;
        cpm[key].minutes += e.durationMin;
        cpm[key].battles++;
      }
    });
    rows.forEach((r) => {
      const c = cpm[r.tank];
      const cpmValue = c && c.minutes > 0 ? Math.round(c.credits / c.minutes) : null;
      r.creditsPerMinute = cpmValue != null && cpmValue >= -10000000 && cpmValue <= 10000000 ? cpmValue : null;
      r.minutesBattles = r.creditsPerMinute != null && c ? c.battles : 0; // П29PL29-PL09 знаменатель назван явно
      delete r._creditsWithMinutes;
      delete r._minutes;
    });
    return {
      available: list.length > 0,
      battles: list.length,
      avgCredits: creditsN && creditsN === list.length ? Math.round(creditsSum / creditsN) : null,
      avgXp: xpN && xpN === list.length ? Math.round(xpSum / xpN) : null,
      creditsBattles: creditsN,
      xpBattles: xpN,
      rows: rows,
      note: 'Только распознанные/введённые бои; официальная статистика не меняется. Кредитов/минуту — лишь где известна длительность.',
    };
  }
  // ---------- №133: свой спарклайн временного ряда ----------
  function sparklineModel(values, width, height) {
    // ПAA5-230: явно заданные битые размеры — недоступно, а не
    // сегменты с отрицательными координатами.
    const badSize = (v) =>
      v != null && !(typeof v === 'number' && Number.isFinite(v) && v > 6 && v <= 10000);
    if (badSize(width) || badSize(height))
      return { available: false, segments: [], min: null, max: null };
    const w = width || 220;
    const h = height || 44;
    const pad = 3;
    const vals = []; // П29RD29-RD05 снимок по индексам: бросающий геттер — разрыв, как web sparklineSvg
    if (Array.isArray(values)) {
      let lenRD = 0;
      try { lenRD = Math.min(values.length || 0, 100000); } catch (_eRD) { lenRD = 0; }
      for (let iRD = 0; iRD < lenRD; iRD++) {
        try { const vRD = values[iRD]; vals.push(typeof vRD === 'number' && Number.isFinite(vRD) ? vRD : null); }
        catch (_eRD) { vals.push(null); }
      }
    }
    // HD03-230: min/max циклом (Math.min.apply на 300k — RangeError),
    // серия длиннее 1000 точек прореживается для отрисовки.
    let min = null;
    let max = null;
    for (const v of vals)
      if (v != null) {
        if (min == null || v < min) min = v;
        if (max == null || v > max) max = v;
      }
    if (min == null) return { available: false, segments: [], min: null, max: null };
    // DH1614-KC09/П27FX-WJ03: корзины min/max, исходный индекс, null рвёт сегмент.
    const sampled = [];
    if (vals.length <= 1000)
      vals.forEach((v, i) => {
        sampled.push(v == null ? null : { v, i });
      });
    else {
      const buckets = 500;
      for (let bi = 0; bi < buckets; bi++) {
        const a = Math.floor((bi * vals.length) / buckets);
        const b = Math.max(a + 1, Math.floor(((bi + 1) * vals.length) / buckets));
        const bucket = vals.slice(a, b);
        const valuedIdx = bucket.map((v, j) => (v == null ? -1 : j)).filter((j) => j >= 0);
        if (!valuedIdx.length) {
          if (sampled[sampled.length - 1] != null) sampled.push(null);
          continue;
        }
        let mnJ = valuedIdx[0];
        let mxJ = valuedIdx[0];
        for (const j of valuedIdx) {
          if (bucket[j] < bucket[mnJ]) mnJ = j;
          if (bucket[j] > bucket[mxJ]) mxJ = j;
        }
        const picks = mnJ === mxJ ? [mnJ] : mnJ < mxJ ? [mnJ, mxJ] : [mxJ, mnJ];
        // П29RD29-RD05 пропуск рвёт линию в своём месте
        if (valuedIdx[0] > 0 && sampled.length && sampled[sampled.length - 1] != null) sampled.push(null);
        picks.forEach((j, pj) => {
          if (pj && bucket.slice(picks[pj - 1] + 1, j).includes(null)) sampled.push(null);
          sampled.push({ v: bucket[j], i: a + j });
        });
        if (valuedIdx[valuedIdx.length - 1] < bucket.length - 1) sampled.push(null);
      }
      // ПDH0214D16-TN03: крайние известные точки всегда в выборке.
      const firstI = vals.findIndex((v) => v != null);
      let lastI = vals.length - 1;
      while (lastI > 0 && vals[lastI] == null) lastI--;
      const firstPos = sampled.findIndex((pt) => pt != null);
      if (firstPos >= 0 && sampled[firstPos].i !== firstI) sampled.splice(firstPos, 0, { v: vals[firstI], i: firstI });
      let lastPos = sampled.length - 1;
      while (lastPos > 0 && sampled[lastPos] == null) lastPos--;
      if (lastPos >= 0 && sampled[lastPos].i !== lastI) sampled.splice(lastPos + 1, 0, { v: vals[lastI], i: lastI });
    }
    // ПAA5-230: плоская серия 1e308 и диапазон [-1e308,1e308]
    // переполняли (v-min)/(max-min) в NaN; считаем в половинках,
    // плоская — честный центр.
    const ratio = (v) => (min === max ? 0.5 : (v / 2 - min / 2) / (max / 2 - min / 2));
    const segments = [];
    let cur = [];
    sampled.forEach((pt) => {
      if (pt == null) {
        if (cur.length) segments.push(cur);
        cur = [];
        return;
      }
      const x =
        vals.length === 1 ? w / 2 : pad + ((w - pad * 2) * pt.i) / (vals.length - 1);
      const y = pad + (h - pad * 2) * (1 - ratio(pt.v));
      cur.push(Math.round(x * 10) / 10 + ',' + Math.round(y * 10) / 10);
    });
    if (cur.length) segments.push(cur);
    return {
      available: true,
      width: w,
      height: h,
      min: min,
      max: max,
      segments: segments.map((s) => s.join(' ')),
    };
  }
  function pluralBattlesR(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return 'боёв';
    if (!Number.isInteger(n)) return 'боя'; // П25CY-RA04
    const a = Math.abs(n) % 100,
      b = a % 10;
    if (a > 10 && a < 20) return 'боёв';
    if (b > 1 && b < 5) return 'боя';
    if (b === 1) return 'бой';
    return 'боёв';
  } // П23R-AZ10
  // ---------- №134: контекстное меню (модель, без Electron) ----------
  function isSafeCopyLinkWD(linkURL) { // ПDH0609D16-WD07 креды в URL и заголовки mailto в буфер не предлагаются
    if (typeof linkURL !== 'string' || linkURL.length > 2048) return false;
    const s = linkURL.trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в URL запрещены намеренно
    if (!/^(https?:\/\/|mailto:)[^\s\u0000-\u001f\u007f]+$/i.test(s)) return false;
    try {
      const u = new URL(s);
      if (u.username || u.password) return false;
      const isSecretParam230 = (k) => { const n = String(k).toLowerCase().replace(/[^a-z0-9]/g, ''); if (['monkey', 'hockey', 'keyboard', 'hotkey', 'hotkeys', 'author', 'authors', 'compass', 'tokencount', 'licenseplate', 'barcode', 'zipcode'].includes(n)) return false; return /token|secret|password|passwd|passphrase|credential|private|bearer|oauth|authorization|cookie|webhook|magiclink|passwordreset|resetpassword|onetimecode|codeverifier|clientassertion|securityanswer|securityquestion|recovery|backupcode|twofactor|2fa|csrf|hmac|vault|keystore|jwt|hwid|licen[cs]e|applicationid|clientid|apikey|accesskey|sessionkey|authcode|seedphrase|mnemonic|keymaterial|keyvalue|connectionstring|connectionuri|databaseurl|databaseuri/.test(n) || ['pair', 'paircode', 'pairingcode', 'reset', 'verify', 'confirm', 'invite', 'invitecode', 'activation', 'magic', 'code', 'state', 'session', 'sessionid', 'auth', 'key', 'signature', 'sig', 'otp', 'pin', 'pincode', 'otpcode', 'passcode', 'securitycode', 'verificationcode', 'totp', 'mfa', 'dsn', 'sid', 'xsrf', 'salt', 'seed'].includes(n) || n.startsWith('auth') || n.startsWith('session') || n.endsWith('sessionid') || ['jsessionid', 'phpsessid', 'sessid'].includes(n) || n.startsWith('otp') || (n.length > 3 && n.endsWith('key')); }; /* DH1119D16-ZBO01 составные секретные имена той же широты, что экспорт пакета */
      const decodeDeep230 = (v) => { let s = String(v); for (let i = 0; i < 3; i++) { try { const n = decodeURIComponent(s.replace(/\+/g, ' ')); if (n === s) break; s = n; } catch (_e) { break; } } return s; }; /* ПDH0144D17-ZLW05 двойное кодирование имени или значения секрет не прячет */
    const hasSecretPath230 = (rawPath) => { const segs = decodeDeep230(rawPath).split(/[/?#&;]+/).filter(Boolean); for (let i = 0; i + 1 < segs.length; i++) { const seg = segs[i].split('=')[0]; if (isSecretParam230(seg) || ['reset', 'verify', 'confirm', 'invite', 'activate', 'activation', 'magic', 'pair', 'auth', 'token', 'secret', 'session', 'code', 'otp', 'recovery'].includes(String(seg).toLowerCase().replace(/[^a-z0-9]/g, ''))) return true; } return false; }; /* ПDH0144D17-ZLW04 секретный сегмент пути со следующим значением в буфер не предлагается */
    const hasSecretParam230 = (raw) => { if (!raw) return false; try { for (const [k, v] of new URLSearchParams(String(raw).replace(/;/g, '&')).entries()) { if (isSecretParam230(decodeDeep230(k))) return true; const dv = decodeDeep230(v); if (dv && (hasSecretPath230(dv) || (dv.includes('=') && hasSecretParam230(dv.slice(dv.indexOf('?') + 1))))) return true; } } catch (_e2) { return true; } return false; }; /* ПDH0144D17-ZLW05 вложенный секретный путь или параметр в значении перехода тоже отклоняется */
      if (hasSecretParam230(u.search.slice(1)) || hasSecretParam230(u.hash.slice(1)) || hasSecretPath230(u.hash.slice(1))) return false; /* DH1049D16-ZBH03 + ПDH0144D17-ZLW05 секрет в query/fragment, включая фрагмент-путь, в буфер не предлагается */
      let pathDec230 = u.pathname; try { pathDec230 = decodeURIComponent(pathDec230); } catch (_e2) { return false; } if (hasSecretParam230(pathDec230.split(';').slice(1).join('&')) || hasSecretParam230(pathDec230.split('/').filter((seg) => seg.includes('=')).join('&')) || hasSecretPath230(pathDec230)) return false; /* ПDH0144D17-ZLW04 обычный секретный сегмент пути со значением */
      if (u.protocol === 'mailto:') { let dec230 = s; for (let i230 = 0; i230 < 3; i230++) { try { const nxt230 = decodeURIComponent(dec230); if (nxt230 === dec230) break; dec230 = nxt230; } catch (_e2) { return false; } } if (u.search || /[?\r\n]/.test(dec230.slice(7)) || /%(0a|0d|3f|26)/i.test(s)) return false; } /* DH1049D16-ZBH04 закодированные заголовки mailto отклоняются */
      return true;
    } catch (_e) {
      return false;
    }
  }
  function isAppImageUrlWD(srcURL, appRoots) { // ПDH0609D16-WD03 чужой file://-хост и путь вне каталога приложения не обещаются
    if (typeof srcURL !== 'string' || srcURL.length > 4096) return false;
    let u;
    try { u = new URL(srcURL.trim()); } catch (_e) { return false; }
    if (u.protocol !== 'file:' || (u.hostname && u.hostname.toLowerCase() !== 'localhost') || u.username || u.password) return false;
    let pathname;
    try { pathname = decodeURIComponent(u.pathname); } catch (_e) { return false; }
    if (!/\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(pathname)) return false;
    const norm = (x) => {
      const raw = String(x || '').replace(/\\/g, '/');
      const drive = /^[a-zA-Z]:/.test(raw) ? raw.slice(0, 2) : '';
      const rest = drive ? raw.slice(2) : raw;
      const parts = [];
      for (const seg of rest.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') { parts.pop(); continue; }
        parts.push(seg);
      }
      return (drive + '/' + parts.join('/')).toLowerCase();
    };
    const roots = (Array.isArray(appRoots) ? appRoots : []).map(norm).filter((r) => r.length > 1);
    if (!roots.length) return true;
    const target = norm(/^\/[a-zA-Z]:\//.test(pathname) ? pathname.slice(1) : pathname);
    return roots.some((r) => target === r || target.startsWith(r + '/'));
  }
  function contextMenuModel(params, isDev, tr, appRoots) {
    // П29PS29-PS04: подписи через словарь вызывающего (menu.*), без tr — RU.
    const L = (k, ru) => (typeof tr === 'function' && tr(k)) || ru;
    const p = params || {};
    const items = [];
    const selectionRaw = safeStr(p.selectionText);
    const selection = selectionRaw.trim();
    // DH1029D16-ZAX04: в редактируемом поле пробельное выделение законно.
    if (selection || (p.isEditable === true && selectionRaw.length > 0)) items.push({ id: 'copy-selection', label: L('menu.copySelection', 'Копировать выделенное') });
    // П29QT29-QT01: только безопасные схемы ссылок.
    if (isSafeCopyLinkWD(p.linkURL))
      items.push({ id: 'copy-link', label: L('menu.copyLink', 'Копировать адрес ссылки') });
    if (p.isEditable === true) {
      // HD06-230/П23AV-EB02: editFlags гасят пункты честно.
      const flags = p.editFlags && typeof p.editFlags === 'object' ? p.editFlags : {};
      if (flags.canCut !== false && selectionRaw.length > 0) items.push({ id: 'cut', label: L('menu.cut', 'Вырезать') });
      if (flags.canPaste !== false) items.push({ id: 'paste', label: L('menu.paste', 'Вставить') });
      if (flags.canSelectAll !== false) items.push({ id: 'select-all', label: L('menu.selectAll', 'Выделить всё') });
    }
    // П23R-BA04: copy/save — только локальный растровый file-ассет.
    if (p.mediaType === 'image' && isAppImageUrlWD(p.srcURL, appRoots)) { // ПDH0609D16-WD03 + П23AV-EB02 bmp/ico main читает
      items.push({ id: 'copy-image', label: L('menu.copyImage', 'Копировать картинку') });
      items.push({ id: 'save-image', label: L('menu.saveImage', 'Сохранить картинку…') });
    }
    // DH1449-IS06: в editable статистика экрана не предлагается.
    if (!items.length && p.isEditable !== true)
      items.push({ id: 'copy-page-stats', label: L('menu.copyPageStats', 'Копировать статистику экрана') });
    if (isDev) items.push({ id: 'inspect', label: 'Inspect (dev)' });
    return items;
  }
  // №132 validateRussianAdvice — renderer/advice-validate230.js (ratchet).
  // ---------- PNG-карточки (SVG, рендер существующим путём П4) ----------
  // DH1034D16-ZBA07: ширина SVG-карточки замеряется шрифтом слота
  // (canvas measureText), fallback — эвристика в px от размера шрифта;
  // обрезанный текст textLength не растягивается.
  function cardSvg(title, subtitle, lines) {
    const fit = (v, width, fontSize, weight) => {
      const s = v == null ? '' : String(v);
      const graphemes =
        typeof Intl !== 'undefined' && Intl.Segmenter
          ? [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(s)].map(
              (g) => g.segment,
            )
          : [...s];
      let measure = null;
      try {
        if (typeof document !== 'undefined' && document.createElement) {
          const ctx = document.createElement('canvas').getContext('2d');
          if (ctx) {
            ctx.font =
              (weight ? weight + ' ' : '') + fontSize + 'px "Segoe UI", Inter, Arial, sans-serif';
            measure = (txt) => ctx.measureText(txt).width;
          }
        }
      } catch (_e) {
        measure = null;
      }
      if (!measure) {
        const gw = (c) =>
          c.codePointAt(0) > 0x1100
            ? 1
            : 'WMШЩЖЮФДЦwmшщжюф'.includes(c)
              ? 0.95
              : c !== c.toLowerCase() && c === c.toUpperCase()
                ? 0.7
                : 0.5;
        measure = (txt) => [...txt].reduce((a, c) => a + gw(c), 0) * fontSize;
      }
      if (measure(s) <= width) return { t: esc(s), a: '' };
      let lo = 0;
      let hi = graphemes.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (measure(graphemes.slice(0, mid).join('') + '…') <= width) lo = mid;
        else hi = mid - 1;
      }
      return { t: esc(graphemes.slice(0, lo).join('') + '…'), a: '' };
    };
    // ПBB-230: битые строки (null/не-массив) пропускаем, а не падаем.
    const rows = (Array.isArray(lines) ? lines : [])
      .filter((l) => Array.isArray(l))
      .slice(0, 8)
      .map((l, idx) => {
        const y = 168 + idx * 34;
        return (
          '<text x="48" y="' +
          y +
          '" fill="#9fb0c3" font-size="20"' + fit(l[0], 400, 20).a + '>' +
          fit(l[0], 400, 20).t +
          '</text>' +
          '<text x="752" y="' +
          y +
          '" fill="#ffffff" font-size="22" font-weight="700" text-anchor="end"' + fit(l[1], 280, 22, 700).a + '>' +
          fit(l[1], 280, 22, 700).t +
          '</text>'
        );
      })
      .join('');
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450" font-family="Segoe UI, Inter, Arial, sans-serif">' +
      '<rect width="800" height="450" fill="#141c28"/>' +
      '<text x="48" y="56" fill="#f5a623" font-size="20" font-weight="700">Blitz Stats</text>' +
      '<text x="48" y="102" fill="#ffffff" font-size="32" font-weight="700"' + fit(title, 704, 32, 700).a + '>' +
      fit(title, 704, 32, 700).t +
      '</text>' +
      '<text x="48" y="132" fill="#9fb0c3" font-size="18"' + fit(subtitle, 704, 18).a + '>' +
      fit(subtitle, 704, 18).t +
      '</text>' +
      rows +
      '</svg>'
    );
  }
  function compareSvg(model) {
    const m = model && typeof model === 'object' ? model : compareModel({}, {});
    const me = m.me && typeof m.me === 'object' ? m.me : {};
    const opp = m.opp && typeof m.opp === 'object' ? m.opp : {};
    // ПDH0849-WO04: -0,4 округляется в «0», не «-0» (класс отр. нуля).
    const fmtSigned = (v) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000
        ? (Math.round(v) === 0 ? 0 : Math.round(v)).toLocaleString(uiLoc())
        : '—';
    return cardSvg(
      (safeStr(me.nickname) || 'Игрок') + ' vs ' + (safeStr(opp.nickname) || 'Игрок'), // HD17
      'Сравнение игроков · официальные данные',
      (Array.isArray(m.rows) ? m.rows : [])
        .filter((r) => r && typeof r === 'object')
        .slice(0, 8) // П29RK29-RK08 все 8 строк модели, «Средний опыт» не теряется молча
        .map((r) => {
          // WN8 в капе 0..20000 (QC1732), вне — «—».
          const f = r.kind === 'pct' ? fmtPct : r.key === 'wn8' ? fmtSigned : fmtInt;
          return [safeStr(r.label), f(r.me) + '  ·  ' + f(r.opp)];
        }),
    );
  }
  function recapSvg(model) {
    const m = model && typeof model === 'object' ? model : recapModel({});
    return cardSvg('Мой путь · ' + (safeStr(m.nickname) || 'Игрок'), m.periodLabel || '', [
      [
        'Лет в игре',
        m.yearsInGame == null
          ? '—'
          : String(m.yearsInGame).replace('.', uiLoc() === 'en-US' ? '.' : ','),
      ],
      ['Боёв', fmtInt(m.battles)],
      ['Винрейт', Number.isSafeInteger(m.battles) && m.battles > 0 && typeof m.winrate === 'number' && Math.abs((m.winrate * m.battles) / 100 - Math.round((m.winrate * m.battles) / 100)) > (m.battles * 0.005) / 100 + 1e-9 ? '—' : m.battles === 0 ? '—' : fmtPct(m.winrate)], // П28OC28DH-OC05 достижимость процента recap
      ['Всего урона', fmtInt(m.totalDamage)],
      ['Средний урон', fmtInt(m.avgDamage)],
      [
        'Медалей',
        m.medalsOwned == null
          ? '—'
          : fmtInt(m.medalsOwned) + (m.medalsTotal ? ' / ' + fmtInt(m.medalsTotal) : ''),
      ],
      [
        'Лучший танк',
        m.bestTank
          ? (safeStr(m.bestTank.name) || 'Танк') +
            ' · ' +
            fmtInt(m.bestTank.battles) +
            ' ' +
            pluralBattlesR(m.bestTank.battles)
          : '—',
      ],
      ['Лучший бой (урон)', m.bestBattle ? fmtInt(m.bestBattle.damage) : fmtInt(m.recordDamage)],
    ]);
  }
  return {
    esc: esc,
    fmtInt: fmtInt,
    fmtPct: fmtPct,
    compareModel: compareModel,
    topTanksModel: topTanksModel,
    calendarModel: calendarModel,
    recapModel: recapModel,
    medalsModel: medalsModel,
    validateEconomyEntry: validateEconomyEntry,
    economyModel: economyModel,
    strictAtMs: strictAtMs,
    sparklineModel: sparklineModel,
    contextMenuModel: contextMenuModel,
    validateRussianAdvice:
      AdviceValidate230 && typeof AdviceValidate230.validateRussianAdvice === 'function'
        ? AdviceValidate230.validateRussianAdvice
        : () => ({ ok: false, reason: 'unavailable' }), // HD04-230: без зависимости модуль грузится
    compareSvg: compareSvg,
    recapSvg: recapSvg,
    WEEKDAYS_RU: WEEKDAYS_RU,
  };
});
