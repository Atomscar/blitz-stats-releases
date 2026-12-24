// ai-monitoring230.js — 2.3.0 «ИИ-мониторинг ошибок» поверх существующих
// систем, без дублей: каталог/сигнатуры — health-checks230.js, ack —
// report-guard230.js, fingerprint/scrub/классификация/очередь инжектятся
// из main, целостность — только статус integrity.js. Добавляет кластеры
// ошибок+триаж+proof-скелет, наблюдение за самодиагностикой (persistent/
// flapping, анти-спам), ИИ-анализ причины+действия с честным локальным
// fallback, allowlist-payload и dispatch с ack (тумблер = ноль сети).
const HealthChecks = require('./health-checks230.js');
const ReportGuard = require('./report-guard230.js');
// П23VF234: версия мониторинга — строгая форма OTA, нормализация пробелов/v.
// biome-ignore format: компактно (ratchet модуля)
const cleanDiagVersion = (v) => { const nv = typeof v === 'string' ? v.trim().replace(/^v/, '') : ''; return nv.length <= 32 && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.test(nv) ? nv : null; };

const {
  MAX_CLUSTERS,
  ANALYZE_COOLDOWN_MS,
  FLAP_WINDOW_MS,
  FLAP_TRANSITIONS,
  PERSISTENT_RUNS,
  CLASS_SEVERITY,
  SEVERITY_RANK,
  CHECK_SEVERITY,
  SCREEN_ALLOWLIST,
  isObj,
  safe,
  safeGet,
  cap,
  scrubSecretsText,
  normalizeForFingerprint,
  eventSignature,
  severityOf,
  integrityVerdict,
  findSecretLeaks,
  regressionProofSkeleton,
} = require('./ai-monitoring-core230.js');

function createMonitor(deps) {
  const d = isObj(deps) ? deps : {};
  const depNow = safeGet(d, 'now');
  // ZLR09: часы снаружи могут бросить/дать NaN — fallback на системные, как safeNow в ai-max.
  const now = () => {
    try {
      const t = typeof depNow === 'function' ? depNow() : Date.now();
      return Number.isFinite(t) ? t : Date.now();
    } catch {
      return Date.now();
    }
  };
  const safeSliceZLR = (v, capZLR) => {
    try {
      return Array.isArray(v) ? v.slice(0, capZLR) : [];
    } catch {
      return [];
    }
  }; /* ZLR07 бросающий length */
  const depScrub = safeGet(d, 'scrub');
  // IW25: бросающий scrub не роняет наблюдение — fallback на свой.
  const scrub = (t) => {
    let out = t;
    if (typeof depScrub === 'function') out = safe(() => depScrub(t), t);
    return scrubSecretsText(out == null ? '' : out);
  };
  const depClassify = safeGet(d, 'classify');
  const classify =
    typeof depClassify === 'function'
      ? depClassify
      : () => ({
          class: 'unknown',
          title: 'Неизвестная ошибка',
          cause: 'Причину определить автоматически не удалось.',
          nextStep: 'Откройте Настройки → Диагностика: там проверка и форма отчёта.',
        });
  const depLive = safeGet(d, 'liveSecrets');
  const liveSecrets = () => {
    const v = typeof depLive === 'function' ? safe(() => depLive(), []) : depLive;
    return Array.isArray(v) ? v : [];
  };
  // IW22/JE22: enabled читается вживую из deps при каждой отправке;
  // только true/функция-true разрешает сеть ('false'/0/null — нет),
  // undefined = не настроен (совместимость), false = ноль сети.
  const enabled = () => {
    const v = safeGet(d, 'enabled');
    if (typeof v === 'function') return safe(() => v(), false) === true;
    return v === undefined || v === true;
  };
  // JE25: таймауты онлайн-анализа/отправки конфигурируемы; дефолт
  // под реальный шлюз (~секунды), зависший dep не вешает монитор.
  const timeoutOf = (key, def) => {
    const v = safeGet(d, key);
    return Number.isFinite(v) && v > 0 ? Math.min(v, 600000) : def;
  };
  // П28MP28-MP06: таймер гонки снимается при settle зависимости.
  const withDepTimeout = (p, ms) => {
    let t = null;
    const limit = new Promise((_, reject) => {
      t = setTimeout(() => reject(new Error('dep-timeout')), ms);
      if (t && typeof t.unref === 'function') t.unref();
    });
    return Promise.race([Promise.resolve(p), limit]).finally(() => clearTimeout(t));
  };
  const depAi = safeGet(d, 'aiEnabled');
  const aiEnabled = () =>
    typeof depAi === 'function' ? safe(() => depAi(), false) === true : depAi === true;
  const depFingerprint = safeGet(d, 'fingerprint');
  const depSend = safeGet(d, 'send');
  const depOnline = safeGet(d, 'onlineAnalyze');

  const clustersByFp = new Map();
  const checkTrack = new Map(); // id -> {state, failRuns, transitions:[ms]}
  let lastSignature = '';
  let lastAnalyzeAt = 0;
  let lastIncidents = [];
  let lastIntegrity = integrityVerdict(null);
  let overflowClusters = 0;
  const counters = Object.fromEntries(
    'errorsObserved deduped analyses onlineAnalyses localAnalyses dispatchAttempts delivered blocked'
      .split(' ')
      .map((k) => [k, 0]),
  );

  function fingerprintOf(err) {
    if (typeof depFingerprint === 'function') {
      const fp = safe(() => depFingerprint(err), null);
      if (typeof fp === 'string' && /^[0-9a-f]{16,64}$/i.test(fp)) return fp.toLowerCase();
    }
    return eventSignature(err, scrub);
  }

  const publicCluster = (c) => ({ ...c, screens: c.screens.slice(), versions: c.versions.slice() });

  function observeError(err, opts) {
    const o = isObj(opts) ? opts : {};
    const atRaw = safeGet(o, 'at');
    const at = Number.isFinite(atRaw) ? atRaw : now();
    const fatal = safeGet(o, 'fatal') === true;
    const fp = fingerprintOf(err);
    counters.errorsObserved += 1;
    let c = clustersByFp.get(fp);
    const isNew = !c;
    if (isNew) {
      const incidentRaw = safe(() => classify(err), {}) || {};
      const incident = isObj(incidentRaw) ? incidentRaw : {};
      // IW23/IW25: class/title/cause — snapshot через safeGet и
      // санитизация: секрет в классе не уезжает в payload.
      const clsRaw = safeGet(incident, 'class');
      const cls =
        typeof clsRaw === 'string' && /^[a-z][a-z0-9_-]{0,40}$/i.test(clsRaw.trim())
          ? clsRaw.trim()
          : 'unknown';
      c = {
        fingerprint: fp,
        class: cls,
        severity: severityOf(cls, fatal, 1),
        title: cap(scrub(safeGet(incident, 'title') || 'Ошибка'), 160),
        cause: cap(scrub(safeGet(incident, 'cause') || ''), 300),
        action: cap(scrub(safeGet(incident, 'nextStep') || safeGet(incident, 'action') || ''), 300),
        count: 0,
        fatalCount: 0,
        firstSeenAt: at,
        lastSeenAt: at,
        screens: [],
        versions: [],
        sampleName: cap(scrub(safe(() => err?.name, '') || 'Error'), 80),
        sampleMessage: normalizeForFingerprint(safe(() => err?.message, '') || '', scrub),
      };
      if (clustersByFp.size >= MAX_CLUSTERS) {
        const victim = [...clustersByFp.values()].sort(
          (x, y) =>
            SEVERITY_RANK[y.severity] - SEVERITY_RANK[x.severity] ||
            x.lastSeenAt - y.lastSeenAt ||
            String(x.fingerprint).localeCompare(String(y.fingerprint), 'ru', { numeric: true }), // П29SX29-SX04
        )[0];
        // JE30: новый кластер хуже жертвы — не вытесняет critical.
        if (victim && SEVERITY_RANK[c.severity] > SEVERITY_RANK[victim.severity]) {
          overflowClusters += 1;
          c.count = 1;
          if (fatal) c.fatalCount = 1;
          return { cluster: publicCluster(c), isNew: false, deduped: true, overflow: true };
        }
        if (victim) {
          clustersByFp.delete(victim.fingerprint);
          overflowClusters += 1;
        }
      }
      clustersByFp.set(fp, c);
    } else {
      counters.deduped += 1;
    }
    c.count += 1;
    if (fatal) c.fatalCount += 1;
    // JE31: часы назад не уводят lastSeenAt раньше firstSeenAt.
    c.lastSeenAt = Math.max(c.lastSeenAt, at);
    c.firstSeenAt = Math.min(c.firstSeenAt, at);
    c.severity = severityOf(c.class, c.fatalCount > 0, c.count);
    const screen = safeGet(o, 'screen');
    if (SCREEN_ALLOWLIST.has(screen) && !c.screens.includes(screen)) c.screens.push(screen);
    const version = cleanDiagVersion(safeGet(o, 'version'));
    if (version && !c.versions.includes(version)) {
      c.versions.push(version);
      // IW26: cap версий кластера — память не растёт без предела.
      while (c.versions.length > 20) c.versions.shift();
    }
    return { cluster: publicCluster(c), isNew, deduped: !isNew };
  }

  function triage() {
    return [...clustersByFp.values()]
      .sort(
        (a, b) =>
          SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
          b.count - a.count ||
          b.lastSeenAt - a.lastSeenAt ||
          String(a.fingerprint).localeCompare(String(b.fingerprint), 'ru', { numeric: true }), // П29SX29-SX04 тай-брейк triage
      )
      .map(publicCluster);
  }

  function observeChecks(checks, opts) {
    const o = isObj(opts) ? opts : {};
    const atRaw2 = safeGet(o, 'at');
    const at = Number.isFinite(atRaw2) ? atRaw2 : now();
    // IW24: дубль id в одном прогоне — одна запись (худшее
    // состояние), persistentRuns растёт на прогон, не на дубль.
    const rankState = { ok: 0, unknown: 1, warn: 2, fail: 3 };
    const byId = new Map();
    // JE26: дедуп/худшее до капа — fail за позицией 500 виден.
    for (const raw of safeSliceZLR(checks, 10000)) {
      if (!isObj(raw)) continue;
      const id = safeGet(raw, 'id');
      if (typeof id !== 'string' || !id) continue;
      const snap = {
        id: id.slice(0, 80),
        // KXD/KX09: худший из state/status; {ok, fail} не маскируется.
        state: HealthChecks.checkState(raw),
        detail: safeGet(raw, 'detail'),
      };
      const prev = byId.get(snap.id);
      if (!prev || rankState[snap.state] > rankState[prev.state]) byId.set(snap.id, snap);
    }
    const list = [...byId.values()];
    const signature = HealthChecks.checksSignature(list);
    const changed = signature !== lastSignature;
    const newFailures = [];
    const recovered = [];
    const incidents = [];
    for (const c of list) {
      const state = c.state;
      let track = checkTrack.get(c.id);
      if (!track) {
        // DH1629-KL05: кап трека вытеснением старейших — ротация id
        // между прогонами/версиями не растит Map весь сеанс.
        while (checkTrack.size >= 512) checkTrack.delete(checkTrack.keys().next().value);
        track = { state: null, failRuns: 0, transitions: [] };
        checkTrack.set(c.id, track);
      } else {
        checkTrack.delete(c.id); // LRU: свежий id не вытесняется первым
        checkTrack.set(c.id, track);
      }
      if (track.state !== null && track.state !== state) {
        track.transitions.push(at);
        if (state === 'fail') newFailures.push(c.id);
        if (track.state === 'fail' && state === 'ok') recovered.push(c.id);
      } else if (track.state === null && state === 'fail') {
        newFailures.push(c.id);
      }
      track.transitions = track.transitions.filter((t) => at - t <= FLAP_WINDOW_MS);
      track.failRuns = state === 'fail' ? track.failRuns + 1 : 0;
      track.state = state;
      if (state === 'warn' || state === 'fail') {
        let severity = Object.hasOwn(CHECK_SEVERITY, c.id)
          ? CHECK_SEVERITY[c.id]
          : state === 'fail'
            ? 'medium'
            : 'low';
        if (state === 'warn' && SEVERITY_RANK[severity] < SEVERITY_RANK.medium) severity = 'medium';
        const flapping = track.transitions.length >= FLAP_TRANSITIONS;
        const persistent = track.failRuns >= PERSISTENT_RUNS;
        if ((flapping || persistent) && SEVERITY_RANK[severity] > 0)
          severity = Object.keys(SEVERITY_RANK)[SEVERITY_RANK[severity] - 1];
        incidents.push({
          id: c.id,
          state,
          severity,
          cause:
            cap(scrub(c.detail || ''), 300) ||
            (flapping
              ? 'Проверка дёргается между состояниями — аномалия, а не разовый сбой.'
              : 'Проверка не проходит.'),
          action: HealthChecks.actionFor(c.id, state),
          persistentRuns: track.failRuns,
          flapping,
        });
      }
    }
    incidents.sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        String(a.id).localeCompare(String(b.id), 'ru', { numeric: true }), // П29SX29-SX04 компаратор с нулём
    );
    lastIntegrity = integrityVerdict(safeGet(o, 'integrity'));
    if (lastIntegrity.state === 'fail' && !incidents.some((i) => i.id === 'integrity')) {
      incidents.unshift({
        id: 'integrity',
        state: 'fail',
        severity: 'critical',
        cause: lastIntegrity.detail,
        action: lastIntegrity.action,
        persistentRuns: 0,
        flapping: false,
      });
    }
    lastIncidents = incidents.map((i) => ({ ...i }));
    const hasProblems = incidents.length > 0;
    const analyzeReason = !hasProblems
      ? ''
      : changed
        ? 'changed'
        : lastAnalyzeAt === 0
          ? 'first-problem'
          : at - lastAnalyzeAt >= ANALYZE_COOLDOWN_MS
            ? 'cooldown-reminder'
            : '';
    const shouldAnalyze = analyzeReason !== '';
    if (shouldAnalyze) lastAnalyzeAt = at;
    lastSignature = signature;
    return {
      signature,
      changed,
      worst: incidents.some((i) => i.state === 'fail')
        ? 'fail'
        : incidents.length
          ? 'warn'
          : list.length
            ? 'ok'
            : 'unknown',
      incidents,
      newFailures,
      recovered,
      integrity: lastIntegrity,
      shouldAnalyze,
      analyzeReason,
    };
  }

  // Allowlist-payload для онлайн-ИИ: только токены и счётчики. Detail/
  // message/stack/ник/ключи сюда не попадают по построению.
  function payload(input) {
    const o = isObj(input) ? input : {};
    // IW33: checks дедуплицируются по id (худшее) и капаются.
    const rankState = { ok: 0, unknown: 1, warn: 2, fail: 3 };
    const byId = new Map();
    const checksRaw = safeGet(o, 'checks'); // JE27: snapshot один раз
    for (const raw of safeSliceZLR(checksRaw, 10000)) {
      if (!isObj(raw)) continue;
      const id = safeGet(raw, 'id');
      if (typeof id !== 'string' || !Object.hasOwn(HealthChecks.CHECK_CATALOG, id)) continue;
      // KXD/KX09: худший из state/status; {ok, fail} не маскируется.
      const state = HealthChecks.checkState(raw);
      const prev = byId.get(id);
      if (!prev || rankState[state] > rankState[prev.state]) byId.set(id, { id, state });
    }
    const checks = [...byId.values()].slice(0, 20);
    const integ = integrityVerdict(safeGet(o, 'integrity'));
    const version = cleanDiagVersion(safeGet(o, 'version'));
    return {
      version: version || 'unknown',
      checks,
      clusters: triage()
        .slice(0, 10)
        .map((c) => ({
          fingerprint: c.fingerprint.slice(0, 16),
          class: c.class,
          severity: c.severity,
          count: c.count,
          fatalCount: c.fatalCount,
        })),
      integrity: { state: integ.state, badCount: integ.badCount },
    };
  }

  function localAnalysis(input) {
    const o = isObj(input) ? input : {};
    const ext = safeGet(o, 'incidents');
    // IW27/IW29: инциденты снаружи/state() — недоверенные: snapshot,
    // allowlist состояния/тяжести, scrub причины и действия.
    const sanitizeIncident = (raw) => {
      if (!isObj(raw)) return null;
      const id = cap(scrub(safeGet(raw, 'id') || 'check'), 80) || 'check';
      const stateRaw = safeGet(raw, 'state');
      const state = ['ok', 'warn', 'fail', 'unknown'].includes(stateRaw) ? stateRaw : 'unknown';
      const sevRaw = safeGet(raw, 'severity');
      const severity = Object.hasOwn(SEVERITY_RANK, sevRaw) ? sevRaw : 'low';
      return {
        id,
        state,
        severity,
        cause: cap(scrub(safeGet(raw, 'cause') || ''), 300),
        action: cap(scrub(safeGet(raw, 'action') || ''), 300),
      };
    };
    // JE28: сортировка по тяжести до выбора главной проблемы.
    const extSliceZLR = safeSliceZLR(ext, 10000);
    const incidents = (extSliceZLR.length ? extSliceZLR : lastIncidents)
      .map(sanitizeIncident)
      .filter(Boolean)
      .sort(
        (a, b) =>
          SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
          String(a.id).localeCompare(String(b.id), 'ru', { numeric: true }) ||
          String(a.cause).localeCompare(String(b.cause), 'ru', { numeric: true }),
      ) // П29SX29-SX04 тай-брейк id/причина
      .slice(0, 50);
    const topClusters = triage().slice(0, 3);
    if (!incidents.length && !topClusters.length) {
      return {
        summary: 'Самодиагностика проблем не нашла.',
        likelyCauses: [],
        steps: ['Ничего делать не нужно.'],
        severity: 'info',
      };
    }
    const causes = [];
    const steps = [];
    for (const i of incidents.slice(0, 4)) {
      if (i.cause) causes.push(i.id + ': ' + i.cause);
      if (i.action && !steps.includes(i.action)) steps.push(i.action);
    }
    for (const c of topClusters) {
      if (c.cause) causes.push(c.title + ' (повторов: ' + c.count + '): ' + c.cause);
      if (c.action && !steps.includes(c.action)) steps.push(c.action);
    }
    const worstSev = incidents.length
      ? incidents[0].severity
      : topClusters.length
        ? topClusters[0].severity
        : 'info';
    return {
      summary: incidents.length
        ? `Главная проблема: ${incidents[0].id} (${incidents[0].state}). ${incidents[0].cause}`
        : `Главная ошибка: ${topClusters[0].title} (повторов: ${topClusters[0].count}).`,
      likelyCauses: causes.slice(0, 5),
      steps: steps.slice(0, 5),
      severity: worstSev === 'critical' || worstSev === 'high' ? 'critical' : 'warn',
    };
  }

  function cleanExplanation(value) {
    if (!isObj(value)) return null;
    const summary = cap(scrub(safeGet(value, 'summary') || ''), 600);
    const list = (v) =>
      safeSliceZLR(v, 10000)
        .map((x) => cap(scrub(x), 300))
        .filter(Boolean)
        .slice(0, 5);
    const likelyCauses = list(safeGet(value, 'likelyCauses'));
    const steps = list(safeGet(value, 'steps'));
    if (!summary || !steps.length) return null;
    const sevRaw = safeGet(value, 'severity');
    const severity = ['info', 'warn', 'critical'].includes(sevRaw) ? sevRaw : 'warn';
    return { summary, likelyCauses, steps, severity };
  }

  // DH1404-HZ06: дедуп по ключу входа, не один promise на все входы:
  // разные отчёты/разборы не схлопываются, одинаковые — один вызов.
  const analyzeInFlight = new Map();
  const dispatchInFlight = new Map();
  let lastOnlineAnalyzeAt = 0;
  const inputKey = (v) => {
    try {
      const id = isObj(v) ? safeGet(v, 'id') || safeGet(v, 'fingerprint') : null;
      if (typeof id === 'string' && id) return 'id:' + id.slice(0, 128);
      return 'json:' + JSON.stringify(v == null ? null : v).slice(0, 4096);
    } catch (_e) {
      return 'unkeyed:' + Math.random();
    }
  };
  function analyze(input) {
    const key = inputKey(input);
    if (analyzeInFlight.has(key)) return analyzeInFlight.get(key);
    const p = analyzeInner(input).finally(() => {
      if (analyzeInFlight.get(key) === p) analyzeInFlight.delete(key);
    });
    analyzeInFlight.set(key, p);
    return p;
  }
  async function analyzeInner(input) {
    const o = isObj(input) ? input : {};
    counters.analyses += 1;
    lastAnalyzeAt = now();
    const local = (label) => {
      counters.localAnalyses += 1;
      return { source: 'local', provider: 'local-rules', label, explanation: localAnalysis(o) };
    };
    const body = payload(o);
    if (!aiEnabled()) return local('Локальный разбор по правилам (ИИ выключен в настройках)');
    // DH1404-HZ06: ANALYZE_COOLDOWN_MS соблюдается внутри analyze, не
    // только гейтом shouldAnalyze вызывающего. Отдельная метка онлайн-
    // вызова: observeChecks ставит lastAnalyzeAt до вызова analyze.
    const nowMs = now();
    if (
      lastOnlineAnalyzeAt &&
      lastOnlineAnalyzeAt <= nowMs &&
      nowMs - lastOnlineAnalyzeAt < ANALYZE_COOLDOWN_MS
    )
      return local('Локальный разбор по правилам (онлайн-разбор на кулдауне)');
    lastOnlineAnalyzeAt = nowMs;
    if (typeof depOnline !== 'function' || findSecretLeaks(body, liveSecrets()).length)
      return local('Локальный разбор по правилам (онлайн-ИИ недоступен)');
    try {
      const res = await withDepTimeout(depOnline(body), timeoutOf('analyzeTimeoutMs', 30000));
      const explanation = cleanExplanation(isObj(res) ? safeGet(res, 'explanation') || res : null);
      if (!explanation || findSecretLeaks(explanation, liveSecrets()).length)
        throw new Error('online-bad-or-leaking-answer');
      counters.onlineAnalyses += 1;
      return {
        source: 'online',
        label: 'Онлайн-ИИ',
        explanation,
        provider:
          cap(scrub(isObj(res) ? safeGet(res, 'provider') || 'ai-gateway' : 'ai-gateway'), 60) ||
          'ai-gateway',
      };
    } catch (_e) {
      return local('Локальный разбор по правилам (онлайн-ИИ недоступен: шлюз не ответил)');
    }
  }

  // Dispatch готового отчёта (собирает buildReport, очередь — outbox):
  // тумблер выключен = ноль сети, секрет = блокировка, доставлено по ack.
  function dispatch(report) {
    const key = inputKey(report);
    if (dispatchInFlight.has(key)) return dispatchInFlight.get(key);
    const p = dispatchInner(report).finally(() => {
      if (dispatchInFlight.get(key) === p) dispatchInFlight.delete(key);
    });
    dispatchInFlight.set(key, p);
    return p;
  }
  async function dispatchInner(report) {
    const no = (reason, networkAttempts = 0, extra = {}) => ({
      delivered: false,
      reason,
      networkAttempts,
      permanent: false,
      ...extra,
    });
    if (!enabled()) return no('disabled');
    if (findSecretLeaks(report, liveSecrets()).length) {
      counters.blocked += 1;
      return no('secret-leak-blocked');
    }
    if (typeof depSend !== 'function') return no('no-sender');
    // JE23: тумблер мог выключиться во время leak-scan/liveSecrets —
    // перепроверка непосредственно перед сетью.
    if (!enabled()) return no('disabled');
    counters.dispatchAttempts += 1;
    let res;
    try {
      res = await withDepTimeout(depSend(report), timeoutOf('sendTimeoutMs', 15000));
    } catch (_e) {
      return no('network', 1, { status: 0 });
    }
    const verdict = ReportGuard.receiverAckVerdict(
      isObj(res) ? safeGet(res, 'status') : 0,
      isObj(res) ? safeGet(res, 'text') : '',
    );
    if (verdict.delivered) counters.delivered += 1;
    return {
      delivered: verdict.delivered,
      networkAttempts: 1,
      status: verdict.status,
      reason: verdict.delivered ? 'ack' : verdict.reason || 'no-ack',
      permanent: verdict.permanent === true,
      ackId: verdict.ackId || null,
      deduped: verdict.deduped === true,
    };
  }

  function state() {
    return {
      clusters: triage().slice(0, 20),
      clusterTotal: clustersByFp.size,
      overflowClusters,
      incidents: lastIncidents.map((i) => ({ ...i })),
      integrity: { ...lastIntegrity },
      lastSignature,
      lastAnalyzeAt: lastAnalyzeAt || null,
      counters: { ...counters },
    };
  }

  return {
    observeError,
    observeChecks,
    triage,
    clusters: triage,
    payload,
    analyze,
    dispatch,
    state,
    proofSkeleton: (cluster) => regressionProofSkeleton(cluster),
  };
}

module.exports = {
  MAX_CLUSTERS,
  ANALYZE_COOLDOWN_MS,
  CLASS_SEVERITY,
  SEVERITY_RANK,
  normalizeForFingerprint,
  eventSignature,
  severityOf,
  integrityVerdict,
  findSecretLeaks,
  regressionProofSkeleton,
  createMonitor,
};
