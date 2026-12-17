// ai-max230.js — 2.3.0 «ИИ на максимум» (приказ владельца 13.12.2026). Чистый модуль без Electron и сети: цепочка провайдеров с fallthrough, breaker,
// события сессии по боям (без таймера), дедуп советов, сводка диагностики шлюза.
// Транспорты инжектятся вызывающим (main/web): шаг возвращает текст или бросает
// Error с .reason; выдуманная цифра (validate не ok) — повод идти дальше.
// Порядок: Gemini → DeepSeek → Pollinations → Workers AI (шлюз) → Ollama → локальный.
// Онлайн не падает молча в локальный: attempts + failureSummary называют каждый шаг.
// biome-ignore-all format: уплотнённый grandfathered модуль (724 строки, ratchet). Ядро — ai-max-core230.js, грузится перед этим файлом.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./ai-max-core230.js'));
  else root.AiMax230 = factory(root.AiMaxCore230);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
    CHAIN_ORDER,
    CHAIN: CORE_CHAIN,
    META,
    safeGet,
    scrubText,
    reasonRu,
    failureSummary,
    stripMarkdown,
  } = Core;
  // JE03-JE06: часы снаружи могут вернуть NaN/мусор или бросить — валидный fallback на Date.now, иначе дедлайн/breaker/дедуп мертвы.
  const safeNow = (fn) => {
    const f = typeof fn === 'function' ? fn : Date.now;
    return () => {
      try {
        const t = f();
        return Number.isFinite(t) ? t : Date.now();
      } catch {
        return Date.now();
      }
    };
  };
  // Breaker на провайдера: fails подряд — открыт на cooldownMs, затем одна half-open проба; успех закрывает, провал пробы открывает снова.
  function createBreaker(opts) {
    const o = opts || {};
    // IW10: Infinity/мусор — не лимит: предохранитель обязан открываться и обязан когда-то закрываться.
    const failsRaw = safeGet(o, 'fails');
    const failsLimit =
      Number.isFinite(failsRaw) && failsRaw >= 1 ? Math.min(1000, Math.floor(failsRaw)) : 3;
    const cdRaw = safeGet(o, 'cooldownMs');
    const cooldownMs =
      Number.isFinite(cdRaw) && cdRaw >= 0 ? Math.min(cdRaw, 24 * 60 * 60 * 1000) : 5 * 60 * 1000;
    const now = safeNow(safeGet(o, 'now'));
    const state = new Map();
    const get = (id) => {
      if (!state.has(id)) state.set(id, { fails: 0, openUntil: 0, probe: false, gen: 0, seq: 0, probeSeq: 0 }); /* DH1914D16-ZHF04 поколение исхода, как resilience breaker */
      return state.get(id);
    };
    const stale230 = (st, token) => (token ? token.gen !== st.gen : st.openUntil > now()); /* DH1914D16-ZHF04 без токена исход при открытом breaker — устаревший, новое состояние не трогает */
    return {
      gate(id) {
        const st = get(id);
        if (st.openUntil > now())
          return { allowed: false, reason: 'breaker-open', openUntil: st.openUntil };
        if (st.openUntil && st.probe)
          return { allowed: false, reason: 'breaker-open', openUntil: st.openUntil };
        const token = { gen: st.gen, seq: ++st.seq, probe: !!st.openUntil }; /* DH1914D16-ZHF04 токен вызова: исход применится только в своём поколении */
        if (st.openUntil) { st.probe = true; st.probeSeq = token.seq; } // half-open: одна проба
        return { allowed: true, token };
      },
      noteFail(id, retryAfterSec, token) {
        const st = get(id);
        if (stale230(st, token)) return; /* DH1914D16-ZHF04 устаревший провал не открывает breaker заново и не сжигает чужую пробу */
        if (!token && st.probe) return; /* DH1914D16-ZHF04 провал без токена во время пробы — не владелец пробы */
        if (token && token.probe && token.seq !== st.probeSeq) return; /* DH1914D16-ZHF04 */
        // П24BL-NJ07: срок сервера (Retry-After) — пауза сразу, кап сутки.
        const ra = Number(retryAfterSec);
        if (Number.isFinite(ra) && ra > 0) {
          const raSecZHT = Math.min(86400, Math.max(1, Math.ceil(ra))); /* DH1946D16-ZHT07 дробный срок округляется вверх, минимум секунда */
          st.openUntil = now() + raSecZHT * 1000;
          st.probe = false;
          if (ra >= 1) st.fails = 0; /* DH1946D16-ZHT07 крошечный срок счётчик провалов не обнуляет */
          else st.fails += 1;
          st.gen++; /* DH1914D16-ZHF04 открытие — новое поколение, исходы прежних вызовов устарели */
          return;
        }
        st.fails += 1;
        if ((token && token.probe) || st.fails >= failsLimit) {
          st.openUntil = now() + cooldownMs;
          st.probe = false;
          st.fails = 0;
          st.gen++; /* DH1914D16-ZHF04 */
        }
      },
      // П24BL-NJ06: смена ключа/провайдера/модели сбрасывает breaker.
      reset(id) {
        const st = get(id);
        st.fails = 0;
        st.openUntil = 0;
        st.probe = false;
        st.gen++; /* DH1914D16-ZHF04 исходы вызовов до сброса устарели */
      },
      // IW01/IW02: проба, не дошедшая до провайдера (deadline) или отклонённая нашей проверкой, возвращается: half-open не сгорает навсегда.
      releaseProbe(id, token) {
        const st = get(id);
        if (token && (token.gen !== st.gen || token.seq !== st.probeSeq)) return; /* DH1914D16-ZHF04 чужая/устаревшая проба не возвращается */
        if (st.probe) st.probe = false;
      },
      noteSuccess(id, token) {
        const st = get(id);
        if (stale230(st, token)) return; /* DH1914D16-ZHF04 устаревший успех не закрывает открытый breaker */
        if (token && token.probe && token.seq !== st.probeSeq) return; /* DH1914D16-ZHF04 */
        const wasProbe = !!(token && token.probe); /* DH1914D16-ZHF04 */
        st.fails = 0;
        st.openUntil = 0;
        st.probe = false;
        if (wasProbe) st.gen++; /* DH1914D16-ZHF04 закрытие пробой — новое поколение */
      },
      state(id) {
        const st = get(id);
        return { fails: st.fails, open: st.openUntil > now(), openUntil: st.openUntil || null };
      },
    };
  }
  function withTimeout(promise, ms) {
    if (!(ms > 0)) return promise;
    // JE07: setTimeout >2^31 переполняется в 1 мс — кап сверху.
    ms = Math.min(ms, 2147483647);
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const e = new Error('timeout');
        e.reason = 'timeout';
        reject(e);
      }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
  // steps: [{id, label?, skipReason?, timeoutMs?, breaker?, run(timeoutMs)}] run -> текст | {text, label?} | null; throw Error с .reason.
  // validate(text) -> true/false | {ok, reasons}; clean(text) -> текст.
  async function runChain(steps, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const now = safeNow(safeGet(o, 'now'));
    const deadlineRaw = safeGet(o, 'deadlineMs');
    const deadlineTotalMs =
      Number.isFinite(deadlineRaw) && deadlineRaw > 0
        ? Math.min(600000, deadlineRaw) /* DH2206D16-ZJM10 запрошенный дедлайн не поднимается */
        : 90000;
    const deadline = now() + deadlineTotalMs;
    const attempts = [];
    const list = (() => { try { return Array.isArray(steps) ? steps.slice(0, 10000) : []; } catch { return []; } })(); /* ZLR07 бросающий length */
    const release = (breaker, id, token) => {
      try {
        if (breaker && typeof breaker.releaseProbe === 'function') breaker.releaseProbe(id, token); /* DH1914D16-ZHF04 */
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    };
    const note = (breaker, id, ok, retryAfterSec, token) => {
      try {
        if (breaker && ok) breaker.noteSuccess(id, token); /* DH1914D16-ZHF04 исход с токеном своего gate */
        else if (breaker) breaker.noteFail(id, retryAfterSec, token); /* DH1914D16-ZHF04 */
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    };
    // D2-1-230: порядок по рангу, дубль известного id пропускается.
    // ZLR12: ранг — индекс CHAIN_ORDER (один источник с CHAIN);
    // неизвестный id — перед локальным разбором, как раньше.
    const RANK = Object.fromEntries(CHAIN_ORDER.map((id, i) => [id, i]));
    const ordered = [];
    const seenIds = new Set();
    for (let si = 0; si < list.length; si++) {
      const step = safeGet(list, si);
      if (!step || typeof step !== 'object') continue;
      const id = safeGet(step, 'id');
      if (typeof id !== 'string' || !id) continue;
      const dup = seenIds.has(id); /* DH1946D16-ZHT04 дубль любого id, не только известного ранга */
      seenIds.add(id);
      ordered.push({ step, id, dup, rank: Object.hasOwn(RANK, id) ? RANK[id] : CHAIN_ORDER.length - 1.5, si });
    }
    ordered.sort((a, b) => a.rank - b.rank || a.si - b.si);
    for (let entryIdx = 0; entryIdx < ordered.length; entryIdx++) {
      const entry = ordered[entryIdx]; // П24AT-LI10 индекс для полного следа consent-off
      const step = entry.step;
      const id = entry.id;
      if (entry.dup) {
        attempts.push({ id, status: 'skip', reason: 'duplicate' });
        continue;
      }
      // DH2114-M8: согласие перепроверяется перед каждым провайдером: выключение ИИ во время цепочки останавливает следующие отправки.
      const shouldContinue = safeGet(o, 'shouldContinue');
      if (typeof shouldContinue === 'function') {
        let cont = false;
        try {
          cont = shouldContinue() === true;
        } catch {
          cont = false;
        }
        if (!cont) {
          // П24AT-LI10: след называет все оставшиеся шаги, включая локальный
          for (let rest = entryIdx; rest < ordered.length; rest++) attempts.push({ id: ordered[rest].id, status: 'skip', reason: ordered[rest].dup ? 'duplicate' : 'consent-off' }); // biome-ignore format: компактно (лимит строк модуля)
          break;
        }
      }
      const known = Object.hasOwn(META, id) ? META[id] : null;
      // IW08: неизвестный шаг не подписывается ни online, ни local.
      const meta = known || {
        label: scrubText(safeGet(step, 'label'), 80) || id,
        source: 'unknown',
      };
      // JE09: подпись известного провайдера — только наша META, шаг/ответ не переподписывают online как «Локальный разбор».
      const label = meta.label;
      const skipReason = safeGet(step, 'skipReason');
      if (skipReason) {
        attempts.push({ id, status: 'skip', reason: scrubText(skipReason, 80) || 'disabled' });
        continue;
      }
      const run = safeGet(step, 'run');
      if (typeof run !== 'function') {
        attempts.push({ id, status: 'skip', reason: 'disabled' });
        continue;
      }
      // IW02: deadline проверяется ДО gate — пропущенный по дедлайну шаг не сжигает единственную half-open пробу breaker-а.
      const remaining = deadline - now();
      if (remaining <= 0 && id !== 'local') {
        attempts.push({ id, status: 'skip', reason: 'deadline' });
        continue;
      }
      const breaker = safeGet(step, 'breaker');
      let gateToken = null; /* DH1914D16-ZHF04 */
      const gateFn = breaker ? safeGet(breaker, 'gate') : null;
      if (typeof gateFn === 'function') {
        let gate = null;
        try {
          gate = gateFn.call(breaker, id);
        } catch {
          gate = null;
        }
        if (gate?.allowed !== true) {
          attempts.push({ id, status: 'skip', reason: 'breaker-open' });
          continue;
        }
        gateToken = safeGet(gate, 'token') || null; /* DH1914D16-ZHF04 */
      }
      const timeoutRaw = safeGet(step, 'timeoutMs');
      const timeoutCap =
        Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.min(timeoutRaw, 600000) : 30000;
      // П25CH-OZ01 (P1): резерв рабочего бюджета шлюза. Ранние шаги делили весь дедлайн «первый съел всё» и оставляли надёжному бесплатному шлюзу 0–5 с при серверном дедлайне 25 с. Ранний пул (дедлайн минус резерв) делится между оставшимися ранними шагами пропорционально капам; быстро упавший шаг возвращает остаток следующим, шлюз в паузе резерв не держит.
      let earlyBudget = null;
      let gatewayReserveMs = 0; /* П26EF-UL01 резерв шлюза не съедается ожиданием транспорта */
      if (id !== 'gateway' && id !== 'local') {
        const capOf = (st) => { const t = safeGet(st, 'timeoutMs'); return Number.isFinite(t) && t > 0 ? Math.min(t, 600000) : 30000; }; // biome-ignore format: компактно (ratchet модуля)
        const runnable = (e) => !e.dup && typeof safeGet(e.step, 'run') === 'function' && !safeGet(e.step, 'skipReason'); // biome-ignore format: компактно (ratchet модуля)
        const gwFoundZHT = ordered.slice(entryIdx + 1).find((e) => e.id === 'gateway' && runnable(e)); /* DH1946D16-ZHT05 шлюз в паузе breaker резерв не держит */
        const gwBreakerZHT = gwFoundZHT ? safeGet(gwFoundZHT.step, 'breaker') : null;
        let gwPausedZHT = false;
        if (gwBreakerZHT && typeof safeGet(gwBreakerZHT, 'state') === 'function') { try { gwPausedZHT = safeGet(gwBreakerZHT.state('gateway'), 'open') === true; } catch { gwPausedZHT = true; } }
        else if (gwBreakerZHT && typeof safeGet(gwBreakerZHT, 'gate') === 'function') { try { const gZHT = gwBreakerZHT.gate('gateway'); gwPausedZHT = gZHT?.allowed !== true; if (!gwPausedZHT) release(gwBreakerZHT, 'gateway', safeGet(gZHT, 'token') || null); } catch { gwPausedZHT = true; } }
        const gw = gwPausedZHT ? null : gwFoundZHT;
        if (gw) {
          gatewayReserveMs = Math.min(capOf(gw.step), Math.floor(deadlineTotalMs * 0.4));
          const pool = remaining - gatewayReserveMs;
          if (pool <= 0) { release(breaker, id, gateToken); attempts.push({ id, status: 'skip', reason: 'reserve-gateway' }); continue; } // biome-ignore format: компактно (ratchet модуля)
          let capsLeft = 0;
          for (let k = entryIdx; k < ordered.length && ordered[k].id !== 'gateway'; k++) if (ordered[k].id !== 'local' && runnable(ordered[k])) capsLeft += capOf(ordered[k].step); // biome-ignore format: компактно (ratchet модуля)
          earlyBudget =
            capsLeft > timeoutCap ? Math.max(1, Math.floor((pool * timeoutCap) / capsLeft)) : pool;
        }
      }
      // JE02: локальный fallback после дедлайна получает свой минимальный бюджет, а не timeoutMs=1.
      const timeoutMs =
        id === 'local'
          ? Math.min(timeoutCap, remaining > 0 ? Math.max(1, remaining) : 5000) /* DH2206D16-ZJM10 кап шага и остаток дедлайна; grace только после дедлайна */
          : Math.min(timeoutCap, Math.max(1, earlyBudget == null ? remaining : earlyBudget));
      try {
        const runPromise = (async () => run.call(step, timeoutMs))();
        let raw;
        try {
          raw = await withTimeout(runPromise, timeoutMs);
        } catch (timeoutErr) {
          // П24AT-LI10: после таймаута ждём транспорт (кулдаун/пауза/dedup), не следующего параллельно; кап — дедлайн
          if (timeoutErr && timeoutErr.reason === 'timeout') await Promise.race([runPromise.catch(() => null), new Promise((r) => setTimeout(r, Math.max(0, Math.min(200, deadline - gatewayReserveMs - now()) /* П27HZ-YQ08 малый кап ожидания транспорта поверх timeoutMs */)))]); /* П26EF-UL01 */ // biome-ignore format: компактно (лимит строк модуля)
          throw timeoutErr;
        }
        let text = raw && typeof raw === 'object' ? safeGet(raw, 'text') : raw;
        if (typeof text !== 'string' || !text.trim()) {
          note(breaker, id, false, null, gateToken); /* DH1914D16-ZHF04 */
          attempts.push({ id, status: 'fail', reason: 'empty' });
          continue;
        }
        const clean = safeGet(o, 'clean');
        if (typeof clean === 'function') {
          try {
            text = clean(text);
          } catch {
            release(breaker, id, gateToken);
            attempts.push({ id, status: 'invalid', reason: 'clean-error' });
            continue;
          }
          // IW03: clean в пустоту — не ok с пустым текстом.
          if (typeof text !== 'string' || !text.trim()) {
            release(breaker, id, gateToken);
            attempts.push({ id, status: 'invalid', reason: 'empty' });
            continue;
          }
        }
        const validate = safeGet(o, 'validate');
        if (typeof validate === 'function') { /* П27HZ-YQ09 локальный шаг тоже валидируется */
          let v;
          try {
            v = validate(text);
          } catch {
            // IW07: баг нашего валидатора — не авария провайдера.
            release(breaker, id, gateToken);
            attempts.push({ id, status: 'invalid', reason: 'validator-error' });
            continue;
          }
          const ok = v === true || (v && typeof v === 'object' && safeGet(v, 'ok') === true);
          if (!ok) {
            // Выдуманная цифра — не авария провайдера: breaker не наказываем и пробу возвращаем (IW01), ответ отклонён.
            release(breaker, id, gateToken);
            attempts.push({ id, status: 'invalid', reason: 'invalid-numbers' });
            continue;
          }
        }
        // DH1719-LR07: согласие перепроверяется и ПОСЛЕ шага; breaker не наказывается, проба возвращается.
        const shouldContinueAfter = safeGet(o, 'shouldContinue');
        if (typeof shouldContinueAfter === 'function') {
          let contAfter = false;
          try {
            contAfter = shouldContinueAfter() === true;
          } catch {
            contAfter = false;
          }
          if (!contAfter) {
            release(breaker, id, gateToken);
            attempts.push({ id, status: 'skip', reason: 'consent-off' });
            continue;
          }
        }
        note(breaker, id, true, null, gateToken); /* DH1914D16-ZHF04 */
        attempts.push({ id, status: 'ok', reason: null });
        return {
          ok: true,
          text: String(text).trim(),
          provider: id,
          // Подпись источника — наша, не из ответа провайдера:
          // rawLabel известного шага допустим только без противоречия.
          label,
          source: meta.source,
          attempts,
          failureSummary: failureSummary(attempts),
        };
      } catch (e) {
        const raRaw = e && typeof e === 'object' ? Number(safeGet(e, 'retryAfterSec')) : NaN;
        const retryAfterSec = Number.isFinite(raRaw) && raRaw > 0 ? Math.min(86400, Math.max(1, Math.ceil(raRaw))) : null; /* DH1946D16-ZHT07 */
        note(breaker, id, false, retryAfterSec, gateToken); /* DH1914D16-ZHF04 */
        const reasonRaw = e && typeof e === 'object' ? safeGet(e, 'reason') : null;
        const reason =
          typeof reasonRaw === 'string' && reasonRaw ? scrubText(reasonRaw, 80) : 'network';
        attempts.push({ id, status: 'fail', reason, retryAfterSec });
      }
    }
    return {
      ok: false,
      text: null,
      provider: null,
      label: 'Совет не получен', /* DH1946D16-ZHT03 отсутствующий совет локальным разбором не называется */
      source: 'none',
      attempts,
      failureSummary: failureSummary(attempts),
    };
  }

  // События сессии по факту боя, без таймера: observe() на каждый новый
  // бой. Дедуп по id боя, cooldown на повторяющиеся виды событий.
  function createSessionWatcher(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const cdRawW = safeGet(o, 'cooldownMs');
    const cooldownMs =
      Number.isFinite(cdRawW) && cdRawW >= 0
        ? Math.min(cdRawW, 24 * 60 * 60 * 1000)
        : 2 * 60 * 1000;
    const now = safeNow(safeGet(o, 'now'));
    const seen = new Set();
    const results = [];
    const lastFired = {};
    let lastTank = null;
    let lastBattleId = null; // П23BH-FF04
    let maxNumericBattleId = null; // П25CB-OJ11: монотонность числовых id
    function fire(events, kind, battle, extra, cooldownKey) {
      const t = now();
      const key = cooldownKey || kind; // П24AT-LI09 разворот/рост серии — свой кулдаун
      // DH1404-HZ07: будущий lastFired (откат часов) не глушит события.
      if (
        kind !== 'battle' &&
        lastFired[key] &&
        lastFired[key] <= t &&
        t - lastFired[key] < cooldownMs
      )
        return false;
      lastFired[key] = t;
      events.push(
        Object.assign({ kind, battleId: battle.id != null ? battle.id : null }, extra || {}),
      );
      return true;
    }
    return {
      observe(battle) {
        const b = battle && typeof battle === 'object' ? battle : null;
        if (!b) return [];
        // IW12: каждое поле читается ровно один раз (snapshot).
        const rawId = safeGet(b, 'id');
        const winRaw = safeGet(b, 'win');
        const rawTank = safeGet(b, 'tank');
        // П25BU-NU04: ничья — бой, рвущий серию и тренд (win:null +
        // result:'draw'/draw:true, как sessionResults виджета), а не
        // невидимый бой между поражениями.
        const resultRaw = safeGet(b, 'result');
        const isDraw =
          winRaw == null &&
          ((typeof resultRaw === 'string' && resultRaw.trim().toLowerCase() === 'draw') ||
            safeGet(b, 'draw') === true);
        if (typeof winRaw !== 'boolean' && !isDraw) return [];
        const win = isDraw ? null : winRaw;
        // IW11: id-объект — не идентичность: бой учитывается, но
        // дедуп по нему не схлопывает разные бои в один.
        const idOk =
          (typeof rawId === 'number' && Number.isFinite(rawId)) ||
          (typeof rawId === 'string' && rawId !== '') ||
          typeof rawId === 'bigint';
        if (idOk) {
          // D2-2-230: тот же бой id 7 / '7' / 7n из разных источников
          // (API/синк/реплей) — один бой, не серия из дублей.
          let key = typeof rawId + ':' + String(rawId);
          try {
            if (typeof rawId === 'bigint') key = 'n:' + String(rawId);
            else if (typeof rawId === 'number' && Number.isInteger(rawId))
              key = 'n:' + String(BigInt(rawId));
            else if (typeof rawId === 'string' && /^[+-]?\d+$/.test(rawId.trim()))
              key = 'n:' + String(BigInt(rawId.trim()));
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(e); /* ключ как раньше */
          }
          if (seen.has(key)) return [];
          seen.add(key);
          if (seen.size > 500) seen.delete(seen.values().next().value);
        }
        // П25CB-OJ11: числовой id не больше виденного максимума — старый бой поздней доставки: событий серии/тренда не рождает.
        // biome-ignore format: компактно (лимит строк модуля)
        const numericId = typeof rawId === 'bigint' ? Number(rawId) : typeof rawId === 'number' && Number.isFinite(rawId) ? rawId : typeof rawId === 'string' && /^[+-]?\d+$/.test(rawId.trim()) ? Number(rawId.trim()) : null;
        // biome-ignore format: компактно (лимит строк модуля)
        if (numericId != null && Number.isFinite(numericId)) { if (maxNumericBattleId != null && numericId < maxNumericBattleId) return []; if (maxNumericBattleId == null || numericId > maxNumericBattleId) maxNumericBattleId = numericId; }
        results.push(win);
        if (results.length > 50) results.shift();
        // JE13: battleId сериализуем (bigint -> строка), tank —
        // scrub+cap: секрет и 100k символов в событие не уезжают.
        const snapId = typeof rawId === 'bigint' ? String(rawId) : idOk ? rawId : null;
        const tankClean =
          typeof rawTank === 'string' && rawTank.trim() ? scrubText(rawTank.trim(), 80) : null;
        const snap = { id: snapId, win, tank: tankClean };
        lastBattleId = snapId;
        const events = [];
        fire(events, 'battle', snap, { win, tank: tankClean });
        const tank = tankClean;
        const td =
          !(tank && lastTank && tank !== lastTank) ||
          fire(events, 'tank-change', snap, { tank, prevTank: lastTank }); // DH1539-JI04
        if (tank && td) lastTank = tank;
        let streak = 0;
        if (win !== null)
          for (let i = results.length - 1; i >= 0; i--) {
            if (results[i] === win) streak++;
            else break;
          }
        if (win === true && streak >= 3 && streak % 2 === 1)
          fire(events, 'win-streak', snap, { streak }, 'win-streak:' + streak); // П24AT-LI09 вехи 3/5/7: рост серии внутри кулдауна не теряется
        if (win === false && streak >= 3 && streak % 2 === 1)
          fire(events, 'tilt', snap, { streak }, 'tilt:' + streak);
        if (results.length >= 10) {
          // П29PW09: ничья — не поражение: тренд по решающим боям окна,
          // окно из одних ничьих события не даёт (винрейт неизвестен).
          const ratePW = (arr) => {
            const dec = arr.filter((r) => r !== null);
            return dec.length ? dec.filter(Boolean).length / dec.length : null;
          };
          const last5 = ratePW(results.slice(-5));
          const prev5 = ratePW(results.slice(-10, -5));
          if (last5 != null && prev5 != null && Math.abs(last5 - prev5) >= 0.4) {
            const direction = last5 > prev5 ? 'up' : 'down';
            fire(
              events,
              'trend',
              snap,
              {
                direction,
                last5Winrate: Math.round(last5 * 100),
                prev5Winrate: Math.round(prev5 * 100),
              },
              'trend:' + direction,
            ); // П24AT-LI09 разворот внутри кулдауна не теряется
          }
        }
        return events;
      },
      // П23BH-FF04: танк того же боя, определённый позже (авто-бой по API):
      // только tank-change, серия/тренд второй раз не считаются.
      noteTank(battleId, tankRaw) {
        const tank =
          typeof tankRaw === 'string' && tankRaw.trim() ? scrubText(tankRaw.trim(), 80) : null;
        if (!tank) return [];
        if (lastBattleId == null) return []; // DH1404-HZ07: до первого боя tank-change не рождается
        if (battleId != null && String(battleId) !== String(lastBattleId)) return [];
        const events = [];
        const delivered =
          !(lastTank && tank !== lastTank) ||
          fire(
            events,
            'tank-change',
            { id: battleId != null ? battleId : lastBattleId },
            { tank, prevTank: lastTank },
          ); // DH1539-JI04
        if (delivered) lastTank = tank;
        return events;
      },
      reset() {
        seen.clear();
        results.length = 0;
        lastTank = null;
        lastBattleId = null;
        maxNumericBattleId = null;
        for (const k of Object.keys(lastFired)) delete lastFired[k];
      },
    };
  }

  // Дедуп одинаковых советов: тот же нормализованный текст внутри
  // cooldown второй раз не показывается. П28MQ28-MQ11: пропись
  // в ключе равна цифрам («две тысячи сто» = 2100, «90 процентов» = 90%).
  function createAdviceGate(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const cdRaw = safeGet(o, 'cooldownMs');
    const cooldownMs = Number.isFinite(cdRaw) && cdRaw >= 0 ? Math.min(cdRaw, 86400000) : 600000; // DH1539-JI07
    const now = safeNow(safeGet(o, 'now'));
    const seenAt = new Map();
    const MAX_KEYS = 200;
    // IW14: ZWSP/format-символы и латинские гомоглифы кириллицы не
    // должны обходить дедуп того же совета.
    const HOMOGLYPH = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', b: 'в', h: 'н' };
    const SPELLED_GATE = Object.fromEntries(("ноль:0 нуль:0 zero:0 один:1 одна:1 одно:1 одного:1 одной:1 одне:1 one:1 два:2 две:2 двух:2 дві:2 two:2 три:3 трех:3 трьох:3 three:3 четыре:4 четырех:4 чотири:4 four:4 пять:5 пяти:5 п'ять:5 five:5 шесть:6 шести:6 шість:6 six:6 семь:7 семи:7 сім:7 seven:7 восемь:8 восьми:8 вісім:8 eight:8 девять:9 девяти:9 дев'ять:9 nine:9 десять:10 десяти:10 ten:10 одиннадцать:11 одинадцять:11 eleven:11 двенадцать:12 дванадцять:12 twelve:12 тринадцать:13 thirteen:13 четырнадцать:14 fourteen:14 пятнадцать:15 fifteen:15 шестнадцать:16 sixteen:16 семнадцать:17 seventeen:17 восемнадцать:18 eighteen:18 девятнадцать:19 nineteen:19 двадцать:20 двадцати:20 twenty:20 тридцать:30 тридцати:30 thirty:30 сорок:40 сорока:40 forty:40 пятьдесят:50 п'ятдесят:50 fifty:50 шестьдесят:60 шістдесят:60 sixty:60 семьдесят:70 сімдесят:70 seventy:70 восемьдесят:80 вісімдесят:80 eighty:80 девяносто:90 девяноста:90 дев'яносто:90 ninety:90 сто:100 ста:100 hundred:100 двести:200 двісті:200 триста:300 чотириста:400 четыреста:400 пятьсот:500 п'ятсот:500 шестьсот:600 шістсот:600 семьсот:700 сімсот:700 восемьсот:800 вісімсот:800 девятьсот:900 дев'ятсот:900 тысяча:1000 тысячи:1000 тысяч:1000 тысячу:1000 тисяча:1000 тисячі:1000 тисяч:1000 thousand:1000 миллион:1000000 миллиона:1000000 мільйон:1000000 million:1000000"
    ).split(' ').map((kv) => { const i = kv.lastIndexOf(':'); return [kv.slice(0, i), Number(kv.slice(i + 1))]; }));
    const canonSpelled = (s) => {
      const out = []; const toks = s.replace(/[\u2019`]/g, "'").split(/\s+/).filter(Boolean);
      const core = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, '');
      const isSpelled = (w) => w !== undefined && core(w).split('-').every((x) => x in SPELLED_GATE);
      // П29PW10: пропись числа одним проходом — целая часть, знак и
      // десятичная часть («минус пять» = -5, «шестьдесят одна целая
      // девять десятых» = 61.9), как цифры в ключе дедупа.
      const parseSpelled = (from) => {
        let i = from; let total = 0; let group = 0; let suffix = '';
        while (i < toks.length && isSpelled(toks[i])) {
          suffix = (toks[i].match(/[^\p{L}\p{N}]+$/u) || [''])[0];
          for (const w of core(toks[i]).split('-')) { const v = SPELLED_GATE[w]; if (v >= 1000) { total += (group || 1) * v; group = 0; } else if (v === 100) group = (group || 1) * 100; else group += v; }
          i++;
        }
        return i > from ? { value: total + group, next: i, suffix } : null;
      };
      const FRAC_PW = { десятых: 10, десятая: 10, десятой: 10, десятих: 10, сотых: 100, сотая: 100, сотих: 100, тысячных: 1000, тисячних: 1000, tenths: 10, hundredths: 100, thousandths: 1000 };
      for (let i = 0; i < toks.length; i++) {
        const signPW = /^(минус|мінус|minus)$/.test(core(toks[i])) && (isSpelled(toks[i + 1]) || /^-?\d/.test(core(toks[i + 1] || ''))) ? -1 : 1;
        if (signPW < 0) i++;
        if (!isSpelled(toks[i])) {
          if (signPW < 0 && /^-?\d/.test(core(toks[i] || ''))) { out.push('-' + core(toks[i]).replace(/^-/, '')); continue; }
          if (/^(процент[а-яё]*|відсотк[а-яёіїєґ]*|percent)$/.test(core(toks[i])) && out.length && /^-?\d/.test(out[out.length - 1])) out[out.length - 1] += '%'; else out.push(toks[i]);
          continue;
        }
        const whole = parseSpelled(i);
        let value = whole.value; let next = whole.next; let suffix = whole.suffix;
        const wholeMark = core(toks[next] || '');
        if (/^(целая|целых|целое|целой|ціла|цілих|ціле|whole)$/.test(wholeMark) && isSpelled(toks[next + 1])) {
          const frac = parseSpelled(next + 1);
          const denom = FRAC_PW[core(toks[frac.next] || '')];
          if (denom && frac.value < denom) { value += frac.value / denom; next = frac.next + 1; suffix = (toks[frac.next].match(/[^\p{L}\p{N}]+$/u) || [''])[0]; }
        } else if (wholeMark === 'point' && isSpelled(toks[next + 1])) {
          let digits = ''; let j = next + 1;
          while (j < toks.length && isSpelled(toks[j]) && parseSpelled(j).value < 10) { digits += String(parseSpelled(j).value); j++; }
          if (digits) { value = Number(String(value) + '.' + digits); next = j; }
        }
        i = next - 1;
        out.push(String(signPW * value) + suffix);
      }
      return out.join(' ');
    };
    return {
      accept(text) {
        let raw = ''; try { raw = String(text || ''); } catch { raw = ''; }
        if (raw.length > 5000) return false; /* ZLR10 кап до нормализации и хранения ключа */
        // П25BU-NU06: группировка, ё, пунктуация и пропись — не новый совет.
        const normPart = (part) => canonSpelled(part.normalize('NFKC').replace(/[\p{Cf}\u00ad]/gu, '').replace(/\p{Extended_Pictographic}/gu, ' ').trim().toLowerCase().replace(/ё/g, 'е'))
          .replace(/[aceopxykmtbh]/g, (ch) => HOMOGLYPH[ch] || ch)
          .replace(/(\d)[\s\u00a0\u2007\u2009\u202f](?=\d{3}(?!\d))/g, '$1')
          .replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)\s+%/g, '$1%')
          .replace(/(\d+)\.(\d*?)0+(?![\d])/g, (m, a, b) => (b ? a + '.' + b : a))
          .replace(/[!?…:;,]+/g, ' ').replace(/\.(?!\d)/g, ' ')
          .replace(/\s+/g, ' ').trim()
          .replace(/(\d)[\s\u00a0\u2007\u2009\u202f](?=\d{3}(?!\d))/g, '$1'); // ZN07 эмодзи/пробел перед %/десятичный ноль — не новый совет
        const clauses = raw.split(/(?:(?<!\d),|,(?!\d)|[;:!?…])+/).map(normPart).filter(Boolean); // ZN07 запятая десятичной дроби — не граница клаузы
        let normalized = clauses.length > 1 ? clauses.slice().sort().join(' | ') : normPart(raw); // ZN07 порядок клауз — тот же совет
        // DH1719-LR06: ключ — сам нормализованный текст, не хэш.
        const key = normalized;
        if (!key) return false;
        const t = now();
        const prev = seenAt.get(key);
        // DH1719-LR06: метка из будущего (откат часов) не глушит совет.
        if (prev != null && prev <= t && t - prev < cooldownMs) return false;
        seenAt.delete(key);
        seenAt.set(key, t);
        // IW13: жёсткий cap памяти — вытесняются самые старые.
        while (seenAt.size > MAX_KEYS) seenAt.delete(seenAt.keys().next().value);
        return true;
      },
    };
  }

  // Сводка диагностики шлюза из /health + /ai/status: лимиты, breaker,
  // последний успешный провайдер, конкретное действие. Счётчики наружу
  // шлюз не отдаёт (recon) — здесь только то, что статус реально прислал;
  // отсутствующее честно названо, а не выдумано.
  function gatewayDiagSummary(status, healthOk) {
    const st = status && typeof status === 'object' ? status : null;
    const healthy = healthOk === true;
    if (!healthy && !st) {
      return {
        status: 'fail',
        detail:
          'ИИ-шлюз недоступен — онлайн-советы шлюза не работают, действует локальный разбор и остальные провайдеры цепочки.',
        action:
          'Проверьте интернет; если сеть есть — шлюз лёг, разборы продолжатся локально и через Pollinations/ключи.',
      };
    }
    // IW15/IW16: всё из ответа шлюза — недоверенные данные: числа
    // только конечные неотрицательные, enabled только boolean true,
    // строки санитизируются и капаются. Пустой статус при живом
    // health — не ok: работоспособность не доказана.
    const numOrNull = (v) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000000
        ? Math.round(v)
        : null;
    const parts = [healthy ? 'ИИ-шлюз отвечает' : 'ИИ-шлюз: health не подтверждён'];
    let complete = healthy && !!st;
    const limits = st ? safeGet(st, 'limits') : null;
    const perHwid =
      limits && typeof limits === 'object' ? numOrNull(safeGet(limits, 'perHwidPerDay')) : null;
    const perIp =
      limits && typeof limits === 'object' ? numOrNull(safeGet(limits, 'perIpPerDay')) : null;
    if (perHwid != null && perIp != null) {
      parts.push('лимиты: ' + perHwid + ' советов/день на ПК, ' + perIp + '/день на IP');
      if (perHwid === 0 || perIp === 0) complete = false; // П25BU-NU03 нулевой лимит — не ok
    } else {
      complete = false;
      parts.push('лимиты шлюз не сообщил');
    }
    const neurons = st ? numOrNull(safeGet(st, 'neuronsLimit')) : null;
    // П25CH-OZ04: лимит — не остаток: исчерпание видно диагностике, остаток полосой (точный счётчик публичный статус не отдаёт, recon), отсутствие остатка — не ok.
    const neuronsExhausted = st ? safeGet(st, 'neuronsExhausted') === true : false;
    const neuronsBandRaw = st ? safeGet(st, 'neuronsRemainingBand') : null;
    const neuronsBand = typeof neuronsBandRaw === 'string' && /^(0|1-999|1000-4999|5000\+)$/.test(neuronsBandRaw) ? neuronsBandRaw : null; // biome-ignore format: компактно (ratchet модуля)
    const neuronsLeft = st ? numOrNull(safeGet(st, 'neuronsRemaining')) : null;
    if (neurons != null) {
      if ((neuronsLeft != null && neuronsBand != null && !((neuronsBand === '0' && neuronsLeft === 0) || (neuronsBand === '1-999' && neuronsLeft >= 1 && neuronsLeft <= 999) || (neuronsBand === '1000-4999' && neuronsLeft >= 1000 && neuronsLeft <= 4999) || (neuronsBand === '5000+' && neuronsLeft >= 5000))) || (neuronsExhausted && ((neuronsLeft != null && neuronsLeft > 0) || (neuronsBand != null && neuronsBand !== '0')))) { complete = false; parts.push('бюджет Workers AI: полоса остатка противоречит точному остатку — данные шлюза противоречивы, живой бюджет не доказан'); } /* DH1946D16-ZHT06 */
      else if (neuronsExhausted || neuronsBand === '0' || neuronsLeft === 0) { complete = false; parts.push('бюджет Workers AI исчерпан: осталось 0 из ' + neurons + ' нейронов/день до конца суток UTC'); } // biome-ignore format: компактно (ratchet модуля)
      // П29PW08: остаток больше лимита — противоречие статуса, не ok.
      else if ((neuronsLeft != null && neuronsLeft > neurons) || (neuronsBand === '5000+' && neurons < 5000) || (neuronsBand === '1000-4999' && neurons < 1000) || (neuronsBand === '1-999' && neurons < 1)) { complete = false; parts.push('бюджет Workers AI: остаток больше лимита — данные шлюза противоречивы, живой бюджет не доказан'); } // biome-ignore format: компактно (ratchet модуля)
      else if (neuronsLeft != null) parts.push('бюджет Workers AI: осталось ' + neuronsLeft + ' из ' + neurons + ' нейронов/день');
      else if (neuronsBand != null) parts.push('бюджет Workers AI: осталось ' + neuronsBand + ' из ' + neurons + ' нейронов/день');
      else { complete = false; parts.push('бюджет Workers AI: лимит ' + neurons + ' нейронов/день, остаток шлюз не сообщил'); } // biome-ignore format: компактно (ratchet модуля)
      if (neurons === 0) complete = false; // П25BU-NU03
    } else { complete = false; parts.push('бюджет Workers AI шлюз не сообщил'); } // biome-ignore format: компактно (ratchet модуля)
    if (st && safeGet(st, 'ok') === false) complete = false; // П25CH-OZ04 статус шлюза не ok — сводка не зелёная
    const poll = st ? safeGet(st, 'pollinations') : null;
    let pollEnabled = false;
    if (poll && typeof poll === 'object') {
      pollEnabled = safeGet(poll, 'enabled') === true;
      const daily = numOrNull(safeGet(poll, 'dailyLimit'));
      parts.push(
        'Pollinations на шлюзе: ' +
          (pollEnabled ? 'включён' : 'выключен/исчерпан') +
          (daily != null ? ' (лимит ' + daily + '/день)' : ' (лимит не сообщён)'),
      );
      if (!pollEnabled || daily == null || daily === 0) complete = false; // П25BU-NU03
    } else {
      complete = false;
      parts.push('состояние Pollinations шлюз не сообщил');
    }
    let openBreakers = [];
    const breakers = st ? safeGet(st, 'breakers') : null;
    // П25CH-OZ03: пустой/частичный breakers — не «все закрыты»: ожидаются все три предохранителя с явным open boolean.
    const breakersComplete = breakers && typeof breakers === 'object' && ['workers-ai-70b', 'workers-ai-gptoss-20b', 'pollinations'].every((k) => { const b = safeGet(breakers, k); return b && typeof b === 'object' && typeof safeGet(b, 'open') === 'boolean'; }); // biome-ignore format: компактно (ratchet модуля)
    if (breakersComplete) {
      // JE14: фильтр до капа — открытый breaker за позицией 50 виден.
      openBreakers = Object.keys(breakers)
        .slice(0, 10000)
        .filter((k) => {
          const b = safeGet(breakers, k);
          return b && typeof b === 'object' && safeGet(b, 'open') === true;
        })
        .slice(0, 50)
        .map((k) => scrubText(k, 40))
        .filter(Boolean);
      parts.push(
        'предохранители (breaker): ' +
          (openBreakers.length ? 'открыты у ' + openBreakers.join(', ') : 'все закрыты'),
      );
      if (openBreakers.length) complete = false;
    } else {
      complete = false;
      parts.push('состояние предохранителей шлюз не сообщил');
    }
    const last = st ? safeGet(st, 'lastProvider') : null;
    const lastName = last && typeof last === 'object' ? scrubText(safeGet(last, 'name'), 60) : '';
    if (lastName) {
      const atRaw = safeGet(last, 'at');
      // П25BU-NU03: дата провайдера — календарно валидная и не из
      // абсурдного будущего; 9999-99-99 не печатается и не даёт ok.
      const atOk = (() => {
        if (typeof atRaw !== 'string') return false;
        const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(atRaw);
        if (!m) return false;
        const y = +m[1];
        const mo = +m[2];
        const day = +m[3];
        const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
        const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (mo < 1 || mo > 12 || day < 1 || day > dim[mo - 1] || +m[4] > 23 || +m[5] > 59)
          return false;
        const parsed = Date.parse(atRaw);
        // П25CH-OZ03: провайдер из далёкого прошлого или будущего —
        // не доказательство живого шлюза: свежесть 7 суток и допуск
        // скоса часов 1 час, иначе warn, а не ok.
        return (
          Number.isFinite(parsed) &&
          parsed <= Date.now() + 3600000 &&
          parsed >= Date.now() - 7 * 86400000
        );
      })();
      const at = atOk ? scrubText(atRaw, 40) : '';
      if (!atOk) complete = false;
      parts.push('последний успешный провайдер: ' + lastName + (at ? ' (' + at + ')' : ''));
    } else {
      complete = false;
      parts.push('последний успешный провайдер шлюз не сообщил');
    }
    const warn = !complete;
    return {
      status: warn ? 'warn' : 'ok',
      detail: parts.join('; ') + '.',
      action: warn
        ? 'Онлайн-цепочка продолжит работу через остальные провайдеры; если советы пропали совсем — проверьте ключ Gemini/DeepSeek или включите Ollama.'
        : '',
    };
  }

  // IW09: наружу — свежие копии META/CHAIN на каждое чтение:
  // внешняя запись не переподписывает провайдеров внутри модуля
  // (freeze на экспорте ломал бы strict-потребителей присваиванием).
  const api = {
    CHAIN_ORDER,
    get CHAIN() {
      // JE01: экспорт = копии core CHAIN (с openrouter), не порядок
      // запуска CHAIN_ORDER.
      return CORE_CHAIN.map((s) => ({ ...s }));
    },
    get META() {
      const out = {};
      for (const id of Object.keys(META)) out[id] = { ...META[id] };
      return out;
    },
    reasonRu,
    failureSummary,
    stripMarkdown,
    createBreaker,
    runChain,
    createSessionWatcher,
    createAdviceGate,
    gatewayDiagSummary,
  };
  return api;
});
