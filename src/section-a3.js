// Blitz Stats — раздел А3 списка 2.2.8 (пакет П3, п.44/47/48/49/50). Чистые функции без Electron и сети (сеть аналитики — инъекция send):
// п.47 полосы-распределения ТТХ среди танков того же уровня; п.48 DPM/«пикабу» и шанс пробития из ТТХ (честные допущения); п.49 танк против
// среднего по уровню (период источник не даёт); п.50 сторож полей ответов WG API для диагностики; п.44 анонимная аналитика: opt-in, по
// умолчанию выкл, без ключа — полное молчание, свой минимальный клиент вместо SDK. Источники данных: tank-specs.js (базовые ТТХ из файлов
// игры) и blitzkit-averages.json (эталонные средние, дата внутри файла). Нет данных — честный null, цифры не выдумываются. Распил порция
// 19: ядро п.47–49 и схемы п.50 — section-a3-core.js дословно; здесь проверка полей WG, её сводка и п.44 аналитика.

const { strictCount, pluralRu } = require('./strict-num230.js'); // П28OH28

// LA30-230: хук диагностики не бросает наружу.
const noteSwallowed = (e) => {
  try {
    globalThis.__blitzNoteSwallowed?.(e);
  } catch (_e) {
    return undefined; // хук не роняет вызывающего
  }
  return undefined;
};

const Core = require('./section-a3-core.js');
const {
  BAND_FIELDS,
  BAND_MIN_PEERS,
  distributionBands,
  SHELL_NORM_DEG,
  effectiveArmor,
  penChance,
  peekaboo,
  gunVsArmor,
  tankAverage,
  tierAverage,
  WG_FIELD_SCHEMAS,
  getPath,
  typeOk,
  fnv1a,
} = Core;

// Распил: константы/санитизация п.44 — section-a3-analytics-core.js дословно; клиент и состояние согласия здесь, API прежний (===).
const {
  ANALYTICS_EVENTS,
  ANALYTICS_QUEUE_MAX,
  ANALYTICS_TTL_MS,
  ANALYTICS_BATCH_MAX,
  ANALYTICS_DEFAULT_HOST,
  sanitizeAnalyticsProps,
  cleanAppVersion,
  safeNowMs,
  anonymousId,
  sanitizeQueuedEvent,
} = require('./section-a3-analytics-core.js');

// payload — распарсенный ответ WG ({status, data}); accountId нужен для account/info и tanks/stats (data[accountId]). Ответ-ошибка WG
// (status !== 'ok') сторож не судит: это не пропажа полей.
function checkWgPayload(endpoint, payload, accountId) {
  const schema = Object.hasOwn(WG_FIELD_SCHEMAS, endpoint) ? WG_FIELD_SCHEMAS[endpoint] : null;
  if (!schema) return null;
  // JS19-230: ключ аккаунта 'abc'/дробный/>2^53 — fail, не warn.
  const idOk =
    typeof accountId === 'number'
      ? Number.isSafeInteger(accountId) && accountId > 0
      : typeof accountId === 'string' &&
        /^[1-9]\d*$/.test(accountId) &&
        Number.isSafeInteger(Number(accountId));
  // LA19-230: нет/битый accountId — fail, ключ 'null' аккаунтом не является.
  if ((schema.root === 'account' || schema.root === 'tankList') && !idOk) {
    const issues = [{ path: 'data.<account>', kind: 'semantic', severity: 'critical' }];
    const sig = 'wg-fields:' + endpoint + ':' + fnv1a(endpoint + '|data.<account>:semantic');
    return { endpoint: endpoint, status: 'fail', issues: issues, signature: sig };
  }
  if (!payload || payload.status !== 'ok') {
    return { endpoint: endpoint, status: 'skip', issues: [], signature: null };
  }
  // LA17-230: status ok без данных — слом ответа, не skip из диагностики.
  if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    const issues = [{ path: 'data', kind: 'missing', severity: 'critical' }];
    return {
      endpoint: endpoint,
      status: 'fail',
      issues: issues,
      signature: 'wg-fields:' + endpoint + ':' + fnv1a(endpoint + '|data:missing'),
    };
  }
  let samples = [];
  let invalidEntries = 0; // EO11/EO12: null/мусор в списке — слом, не пропуск
  if (schema.root === 'account') {
    const acc = payload.data[String(accountId)] || payload.data[Number(accountId)];
    if (acc) samples = [acc];
  } else if (schema.root === 'tankList') {
    const list = payload.data[String(accountId)] || payload.data[Number(accountId)];
    // Все образцы, не первые 5: битый 6-й танк — тоже слом ответа.
    if (Array.isArray(list)) {
      samples = list.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
      invalidEntries = list.length - samples.length;
    }
    // Пустой список танков при присутствующем аккаунте — не слом: судить не по чему (skip), в отличие от отсутствующего аккаунта.
    if (Array.isArray(list) && list.length === 0)
      return { endpoint: endpoint, status: 'skip', issues: [], signature: null };
  } else if (schema.root === 'vehicleMap') {
    const vals = Object.values(payload.data);
    samples = vals.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    invalidEntries = vals.length - samples.length;
  } else {
    samples = [payload.data];
  }
  if (!samples.length && invalidEntries > 0) {
    const issues = [{ path: 'data.<entry>', kind: 'type', severity: 'critical' }];
    return {
      endpoint: endpoint,
      status: 'fail',
      issues: issues,
      signature: 'wg-fields:' + endpoint + ':' + fnv1a(endpoint + '|data.<entry>:type'),
    };
  }
  if (!samples.length) {
    // Запрошенный аккаунт отсутствует в ok-ответе — это fail, а не skip: summary skip фильтрует, и partial исчезал из диагностики.
    // LA18-230: пустая энциклопедия при ok — тоже fail, не skip.
    if (schema.root === 'account' || schema.root === 'tankList' || schema.root === 'vehicleMap') {
      const issues = [{ path: 'data.<account>', kind: 'missing', severity: 'critical' }];
      return {
        endpoint: endpoint,
        status: 'fail',
        issues: issues,
        signature: 'wg-fields:' + endpoint + ':' + fnv1a(endpoint + '|data.<account>:missing'),
      };
    }
    return { endpoint: endpoint, status: 'skip', issues: [], signature: null };
  }
  const issues = [];
  // ПТЕЛ230: критичное поле обязано быть целым в КАЖДОМ сэмпле, а не «хоть в одном»: 1 целый танк из 2 — это слом ответа, а не warn.
  // Необязательное — как раньше: пропажа во всех сэмплах = warn.
  const check = (fields, severity) => {
    for (const [path, type] of fields) {
      const badCount = samples.filter((s) => !typeOk(getPath(s, path), type)).length;
      // ПCY27-230: необязательное поле ПРИСУТСТВУЕТ, но битое в части сэмплов — тоже issue; отсутствует везде — warn как раньше.
      const presentBad = samples.filter(
        (s) => getPath(s, path) !== undefined && !typeOk(getPath(s, path), type),
      ).length;
      const bad =
        severity === 'critical' ? badCount > 0 : badCount === samples.length || presentBad > 0;
      if (!bad) continue;
      const present = samples.some((s) => getPath(s, path) !== undefined);
      issues.push({
        path: path,
        kind: present ? 'type' : 'missing',
        severity: severity,
      });
    }
  };
  check(schema.critical, 'critical');
  check(schema.optional, 'optional');
  if (invalidEntries > 0) issues.push({ path: 'data.<entry>', kind: 'type', severity: 'critical' });
  // Семантика счётчиков: целые >= 0, wins<=battles, hits<=shots, survived<=battles. Невозможное в критичных полях = fail.
  const counterPaths = [
    'statistics.all.battles',
    'statistics.all.wins',
    'statistics.all.damage_dealt',
    'all.battles',
    'all.wins',
    'all.damage_dealt',
  ];
  for (const path of counterPaths) {
    if (!schema.critical.some(([p]) => p === path)) continue;
    if (samples.some((sm) => strictCount(getPath(sm, path)) == null)) {
      if (!issues.some((i) => i.path === path))
        issues.push({ path: path, kind: 'semantic', severity: 'critical' });
    }
  }
  // AO08: семантика необязательных полей (hits/survived) — warn, не fail: критичность следует за схемой поля, а не за фактом невозможности.
  const pair = (winsPath, battlesPath, severity) => {
    if (
      samples.some((sm) => {
        const w = strictCount(getPath(sm, winsPath));
        const b = strictCount(getPath(sm, battlesPath));
        return w != null && b != null && w > b;
      }) &&
      !issues.some((i) => i.path === winsPath)
    )
      issues.push({ path: winsPath, kind: 'semantic', severity: severity });
  };
  pair('statistics.all.wins', 'statistics.all.battles', 'critical');
  pair('statistics.rating.wins', 'statistics.rating.battles', 'optional'); // ПCY28-230
  pair('all.wins', 'all.battles', 'critical');
  pair('statistics.all.hits', 'statistics.all.shots', 'optional');
  pair('all.hits', 'all.shots', 'optional');
  pair('statistics.all.survived_battles', 'statistics.all.battles', 'optional');
  pair('all.survived_battles', 'all.battles', 'optional');
  // LA22-230: победы+поражения не превышают бои (ничьи — остаток).
  const sumPair = (wPath, lPath, bPath, severity) => {
    const badSum = samples.some((sm) => {
      const w = strictCount(getPath(sm, wPath));
      const l = strictCount(getPath(sm, lPath));
      const b = strictCount(getPath(sm, bPath));
      return w != null && l != null && b != null && w + l > b;
    });
    if (badSum && !issues.some((i) => i.path === wPath))
      issues.push({ path: wPath, kind: 'semantic', severity: severity });
  };
  sumPair('statistics.all.wins', 'statistics.all.losses', 'statistics.all.battles', 'critical');
  sumPair('all.wins', 'all.losses', 'all.battles', 'critical');
  sumPair(
    'statistics.rating.wins',
    'statistics.rating.losses',
    'statistics.rating.battles',
    'optional',
  );
  // ПDX8/9-wgapi: семантика id/знака/уровня — тип number сам по себе пропускал tank_id=-5.5, mark=99, tier=99 и пустое имя танка.
  const semantic = (path, okFn, severity) => {
    if (
      samples.some((sm) => {
        const v = getPath(sm, path);
        return v !== undefined && !okFn(v);
      }) &&
      !issues.some((i) => i.path === path)
    )
      issues.push({ path: path, kind: 'semantic', severity: severity || 'critical' });
  };
  if (endpoint === 'tanks/stats') {
    semantic('tank_id', (v) => Number.isInteger(v) && v > 0);
    semantic('mark_of_mastery', (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 4));
    for (const f of ['spotted', 'frags', 'survived_battles', 'xp', 'shots', 'hits', 'losses'])
      semantic('all.' + f, (v) => strictCount(v) != null);
  } else if (endpoint === 'encyclopedia/vehicles') {
    semantic('name', (v) => typeof v === 'string' && v.trim().length > 0);
    semantic('tier', (v) => Number.isInteger(v) && v >= 1 && v <= 15);
  } else if (endpoint === 'account/info') {
    semantic('nickname', (v) => typeof v === 'string' && v.trim().length > 0);
    // HX08-230: необязательные счётчики невозможны (xp=-5.5, shots=-1, hits=-5) — warn по тяжести схемы, а не молчаливый ok.
    for (const f of ['xp', 'shots', 'hits', 'frags', 'survived_battles', 'losses'])
      semantic('statistics.all.' + f, (v) => strictCount(v) != null, 'optional');
    for (const f of ['battles', 'wins'])
      semantic('statistics.rating.' + f, (v) => strictCount(v) != null, 'optional');
    // LA22-230: timestamp не из далёкого будущего (0/малые — placeholder).
    for (const f of ['updated_at', 'last_battle_time'])
      semantic(
        f,
        (v) => {
          const n = strictCount(v);
          return n != null && n <= Date.now() / 1000 + 300;
        },
        'optional',
      );
  }
  // JS19-230: дубль tank_id в одном ответе — слом, не два танка.
  if (endpoint === 'tanks/stats') {
    const seenTanks = new Set();
    const dup = samples.some((sm) => {
      if (!Number.isInteger(sm.tank_id)) return false;
      const seen = seenTanks.has(sm.tank_id);
      seenTanks.add(sm.tank_id);
      return seen;
    });
    if (dup && !issues.some((i) => i.path === 'tank_id'))
      issues.push({ path: 'tank_id', kind: 'semantic', severity: 'critical' });
  }
  issues.sort((a, b) => (a.path < b.path ? -1 : 1));
  const status = issues.some((i) => i.severity === 'critical')
    ? 'fail'
    : issues.length
      ? 'warn'
      : 'ok';
  const signature = issues.length
    ? 'wg-fields:' +
      endpoint +
      ':' +
      fnv1a(endpoint + '|' + issues.map((i) => i.path + ':' + i.kind).join(','))
    : null;
  return { endpoint: endpoint, status: status, issues: issues, signature: signature };
}

// Сводка для диагностики по последним проверкам каждого endpoint.
function wgFieldCheckSummary(results) {
  // ПК-230: в store рядом лежат записи сторожа {endpoint,issues} и записи схемы {endpoint,errors,warnings} — вторая форма раньше роняла
  // сводку (.map по undefined issues) красным TypeError.
  const normalized = (Array.isArray(results) ? results : []).map((r) => {
    if (!r || typeof r !== 'object' || Array.isArray(r.issues)) return r;
    const errs = Array.isArray(r.errors) ? r.errors : [];
    const warns = Array.isArray(r.warnings) ? r.warnings : [];
    if (!errs.length && !warns.length && r.status === 'ok')
      return { endpoint: r.endpoint, status: 'ok', issues: [], signature: null };
    const toIssue = (severity) => (e) => ({
      path: e && typeof e.path === 'string' ? e.path.replace(/^\$\./, '') : 'field',
      kind: 'type',
      severity: severity,
    });
    return {
      endpoint: r.endpoint,
      status: errs.length ? 'fail' : warns.length ? 'warn' : r.status,
      issues: errs.map(toIssue('critical')).concat(warns.map(toIssue('optional'))),
      signature: null,
    };
  });
  const list = normalized.filter((r) => r && typeof r === 'object' && r.status !== 'skip');
  if (!list.length) return null;
  // LA21-230: status/endpoint/path/signature — белый список; critical issue при status ok — не «поля на месте», инъекции в detail нет.
  const endpointOk = (r) => typeof r.endpoint === 'string' && /^[a-z]+\/[a-z]+$/.test(r.endpoint);
  const hasCritical = (r) =>
    Array.isArray(r.issues) && r.issues.some((i) => i && i.severity === 'critical');
  const bad = list.filter(
    (r) =>
      !['ok', 'warn', 'fail'].includes(r.status) ||
      !endpointOk(r) ||
      hasCritical(r) ||
      r.status !== 'ok',
  );
  if (!bad.length) {
    return {
      status: 'ok',
      detail:
        'Поля ответов игрового API на месте (' +
        list.length +
        ' ' +
        pluralRu(list.length, 'проверка', 'проверки', 'проверок') +
        ').', // П28OH28
      signature: null,
    };
  }
  const parts = bad.map(
    (r) =>
      (endpointOk(r) ? r.endpoint : 'endpoint') +
      ': ' +
      (Array.isArray(r.issues) ? r.issues : [])
        .filter((i) => i && typeof i === 'object' && typeof i.path === 'string')
        .map(
          (i) =>
            (/^[\w.]+$/.test(i.path) ? i.path.slice(0, 64) : 'field') +
            (i.kind === 'missing'
              ? ' пропало'
              : i.kind === 'semantic'
                ? ' невозможное значение'
                : ' сменило тип'),
        )
        .join(', '),
  );
  return {
    status: bad.some((r) => r.status === 'fail' || hasCritical(r)) ? 'fail' : 'warn',
    detail: ('Игровой API изменил ответ — ' + parts.join('; ') + '.').slice(0, 500),
    signature: bad
      .map((r) => r.signature)
      .filter((sig) => typeof sig === 'string' && /^wg-fields:[a-z/]+:[0-9a-f]+$/.test(sig))
      .join(' ')
      .slice(0, 200),
  };
}

// opts: {enabled, projectKey, host, distinctId, appVersion, send, storage:{load,save}, now} — send(url, bodyObj) -> Promise<bool>. storage
// хранит очередь офлайн (main пишет в userData); без storage — очередь только в памяти. Y03: поколение согласия общее для всех клиентов
// процесса. main создаёт новый клиент на каждое событие, поэтому clear() одного экземпляра обязан останавливать in-flight flush другого —
// иначе отзыв согласия не работает.
let analyticsConsentGen = 0;
// FY28-230: подписи событий, стёртых clear(): если persist упал и старый файл очереди остался, новый клиент того же процесса не воскрешает
// отозванные события из storage.
const analyticsClearedSigs = new Set();
function analyticsEventSig(e) {
  return JSON.stringify([e.event, e.timestamp, e.distinct_id, e.properties]);
}
function dropClearedAnalytics(list) {
  return list.filter((e) => !analyticsClearedSigs.has(analyticsEventSig(e)));
}
// AO47: flush сериализуется на весь процесс (main создаёт новый клиент и новый storage-объект на каждое событие, файл очереди один) и
// очередь перечитывается: одна офлайн-пачка не уходит дважды из двух экземпляров.
let analyticsFlushChain = Promise.resolve();
function createAnalyticsClient(opts) {
  const o = opts || {};
  const consentGen = analyticsConsentGen;
  let revoked = false;
  // ПCY29-230: только https-хост PostHog (или дефолт), чужой/http — молчание.
  const hostRaw = String(o.host || ANALYTICS_DEFAULT_HOST).replace(/\/+$/, '');
  const host = /^https:\/\/(eu|us)\.i\.posthog\.com$/.test(hostRaw) ? hostRaw : null;
  let queue = [];
  // П25CN-PW05: включённость проверяется до чтения очереди с диска —
  // выключенная аналитика файл очереди не трогает вовсе.
  const active = () =>
    host != null &&
    !revoked &&
    consentGen === analyticsConsentGen &&
    o.enabled === true &&
    !!String(o.projectKey || '').trim();
  if (active()) {
    try {
      const saved = o.storage && o.storage.load ? o.storage.load() : null;
      if (Array.isArray(saved))
        queue = dropClearedAnalytics(
          saved
            .map((raw) => sanitizeQueuedEvent(raw, o.appVersion, safeNowMs(o.now)))
            .filter(Boolean),
        ).slice(-ANALYTICS_QUEUE_MAX);
    } catch (_e) {
      queue = [];
    }
  }
  // JS05-230: события после упавшего persist живут только в памяти — flush домерживает их к файловой очереди, а не теряет.
  const unsavedSigs = new Set();
  const persist = () => {
    try {
      if (o.storage && o.storage.save) {
        o.storage.save(queue);
        // AC: глотающий save (catch внутри) не считается успехом — перечитываем и сверяем сигнатуры, иначе событие терялось.
        if (o.storage.load && queue.length) {
          const back = o.storage.load();
          const backSigs = new Set(
            (Array.isArray(back) ? back : []).map((raw) =>
              analyticsEventSig(sanitizeQueuedEvent(raw, o.appVersion, safeNowMs(o.now)) || raw),
            ),
          );
          const missing = queue.filter((e) => !backSigs.has(analyticsEventSig(e)));
          if (missing.length) throw new Error('analytics persist not verified');
        }
      }
      unsavedSigs.clear();
    } catch (_e) {
      for (const e of queue) unsavedSigs.add(analyticsEventSig(e));
      noteSwallowed(_e); // очередь в памяти важнее падения
    }
  };
  function track(event, props) {
    if (!active()) return false;
    if (!ANALYTICS_EVENTS.includes(event)) return false;
    queue.push({
      event: event,
      distinct_id: anonymousId(o.distinctId),
      timestamp: new Date(safeNowMs(o.now)).toISOString(),
      properties: Object.assign(sanitizeAnalyticsProps(props), {
        $lib: 'blitz-stats',
        $geoip_disable: true, // EB13: PostHog не обогащает IP геолокацией
        app_version: cleanAppVersion(o.appVersion),
      }),
    });
    if (queue.length > ANALYTICS_QUEUE_MAX) queue = queue.slice(-ANALYTICS_QUEUE_MAX);
    schedulePersist(); // П25CN-PW05: запись очереди коалесцируется, не на каждое событие
    return true;
  }
  // П25CN-PW05: отложенная запись очереди (1 с), flush и clear
  // пишут немедленно через persist() ниже по вызовам.
  let persistTimer = null;
  function schedulePersist() {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persist();
    }, 1000);
    if (persistTimer && typeof persistTimer.unref === 'function') persistTimer.unref();
  }
  let flushInFlight = null;
  async function doFlush() {
    // Y03: согласие перепроверяется непосредственно перед отправкой, а не только в момент вызова flush(): отзыв в том же тике останавливает
    // пакет до сетевого вызова.
    await Promise.resolve();
    if (!active()) {
      // HX11-230: нет ключа/выключено/битый хост — очередь НЕ уничтожаем: события ждут ключа, а не пропадают при flush без ключа. Стирает
      // только отзыв согласия (revoked/смена поколения, ПCG3-230).
      if (revoked || consentGen !== analyticsConsentGen) {
        if (consentGen === analyticsConsentGen) {
          queue = [];
          persist();
        }
        return { sent: 0, queued: 0 };
      }
      return { sent: 0, queued: queue.length };
    }
    // AO47: очередь могла уже отправить другой клиент с тем же storage.
    if (o.storage?.load) {
      try {
        const saved = o.storage.load();
        if (Array.isArray(saved)) {
          const clean = (raw) => sanitizeQueuedEvent(raw, o.appVersion, safeNowMs(o.now));
          const fromFile = dropClearedAnalytics(saved.map(clean).filter(Boolean));
          const fileSigs = new Set(fromFile.map(analyticsEventSig));
          const memoryOnly = queue.filter(
            (e) => unsavedSigs.has(analyticsEventSig(e)) && !fileSigs.has(analyticsEventSig(e)),
          );
          queue = fromFile.concat(memoryOnly).slice(-ANALYTICS_QUEUE_MAX);
        }
      } catch (_e) {
        noteSwallowed(_e); // память важнее
      }
    }
    if (!queue.length || typeof o.send !== 'function') {
      return { sent: 0, queued: queue.length };
    }
    let sent = 0;
    while (queue.length) {
      if (!active()) {
        if (consentGen === analyticsConsentGen) {
          queue = [];
          persist();
        }
        break;
      }
      const batch = queue.slice(0, ANALYTICS_BATCH_MAX);
      let ok = false;
      try {
        // LA20-230: зависший send не блокирует глобальную цепочку flush навсегда; main передаёт реальный sendTimeoutMs (10 c), дефолт
        // короткий — очередь при таймауте сохраняется для повтора.
        const timeoutMs =
          Number.isFinite(o.sendTimeoutMs) && o.sendTimeoutMs > 0
            ? Math.min(o.sendTimeoutMs, 60000)
            : 150;
        ok = await Promise.race([
          Promise.resolve().then(() =>
            o.send(host + '/batch/', { api_key: String(o.projectKey).trim(), batch: batch }),
          ),
          new Promise((res) => {
            const t = setTimeout(() => res(false), timeoutMs);
            if (t && typeof t.unref === 'function') t.unref();
          }),
        ]);
      } catch (_e) {
        ok = false;
      }
      if (ok !== true) break; // ПCY30-230: только строго true = отправлено
      // LA23-230: удаляем именно отправленный batch по идентичности: track во время flush и trim очереди не теряют чужие события.
      const batchSet = new Set(batch);
      queue = queue.filter((e) => !batchSet.has(e));
      sent += batch.length;
      persist();
    }
    return { sent: sent, queued: queue.length };
  }
  function flush() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      persist(); // П25CN-PW05: перед отправкой очередь на диске
    }
    // Мьютекс: параллельный flush ждёт тот же прогон, одна пачка не уходит дважды.
    if (flushInFlight) return flushInFlight;
    const run = analyticsFlushChain.then(doFlush, doFlush);
    analyticsFlushChain = run.catch((e) => noteSwallowed(e));
    flushInFlight = run;
    const clearFlight = () => {
      if (flushInFlight === run) flushInFlight = null;
    };
    run.then(clearFlight, clearFlight);
    return run;
  }
  return {
    track: track,
    flush: flush,
    active: active,
    queued: () => queue.length,
    clear: () => {
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      revoked = true;
      analyticsConsentGen += 1; // останавливает flush всех прежних клиентов
      for (const e of queue) analyticsClearedSigs.add(analyticsEventSig(e));
      try {
        const saved = o.storage && o.storage.load ? o.storage.load() : null;
        if (Array.isArray(saved))
          for (const raw of saved) {
            const e = sanitizeQueuedEvent(raw, o.appVersion, safeNowMs(o.now));
            if (e) analyticsClearedSigs.add(analyticsEventSig(e));
          }
      } catch (_e) {
        noteSwallowed(_e);
      }
      while (analyticsClearedSigs.size > 2000)
        analyticsClearedSigs.delete(analyticsClearedSigs.values().next().value);
      queue = [];
      persist();
    },
  };
}

// AO11: BAND_FIELDS нельзя переписать снаружи (proxy-ignore, не freeze: freeze бросал бы в strict-mode у вызывающего).
Object.freeze(SHELL_NORM_DEG);
Object.freeze(ANALYTICS_EVENTS);
module.exports = {
  BAND_MIN_PEERS,
  distributionBands,
  SHELL_NORM_DEG,
  effectiveArmor,
  penChance,
  peekaboo,
  gunVsArmor,
  tankAverage,
  tierAverage,
  checkWgPayload,
  wgFieldCheckSummary,
  ANALYTICS_EVENTS,
  ANALYTICS_QUEUE_MAX,
  ANALYTICS_TTL_MS,
  ANALYTICS_DEFAULT_HOST,
  sanitizeAnalyticsProps,
  createAnalyticsClient,
};

// ПCY25-230: наружу — обычная копия (structuredClone работает, мутация не отравляет).
Object.defineProperty(module.exports, 'BAND_FIELDS', {
  enumerable: true,
  get: () => BAND_FIELDS.map((f) => Object.assign({}, f)),
});
// ПDJ4-230: наружу — глубокая копия, delete в экспорте не выключает схему.
Object.defineProperty(module.exports, 'WG_FIELD_SCHEMAS', {
  enumerable: true,
  get: () => JSON.parse(JSON.stringify(WG_FIELD_SCHEMAS)),
});
