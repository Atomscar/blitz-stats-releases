// pextai230.cjs — ПEXTAI1/2/5-230 (2.3.0): механические гейты,
// которых не хватало поверх существующих пакетов (дубли не делаем):
//  ПEXTAI1 приоритизация ПАКЕТОВ по тяжести/риску покупателя
//    (p7-prioritize приоритизирует тесты по диффу — другое);
//  ПEXTAI2 обязательное доказательство ПК владельца + buyer-аудита
//    exe как required-шаги go/no-go (без них вердикт красный);
//  ПEXTAI5 кольца Ring0(ПК владельца) -> staging -> 100%:
//    последовательное продвижение, стоп-критерии, план отката,
//    канал переключается последним шагом.
// ПEXTAI3 (perf-бюджеты) и ПEXTAI4 (ИИ-мониторинг) уже закрыты
// perf-budgets230.js / ai-monitoring230.js — здесь не дублируются,
// их проверяет proof test-pextai-230.js.
// Чистые функции: ничего не публикует, канал не трогает.
'use strict';

// ---------- ПEXTAI1: приоритизация пакетов ----------
// Риск покупателя по категории: установка/OTA/секреты/лицензия/цифры
// первыми (критерий очереди), косметика последней. Неизвестная
// категория — середина, не ноль: невидимость хуже среднего риска.
const CATEGORY_RISK = Object.freeze({
  install: 100,
  ota: 100,
  secrets: 100,
  license: 95,
  numbers: 95,
  crash: 90,
  data: 85,
  security: 85,
  session: 70,
  widget: 60,
  ui: 40,
  cosmetics: 20,
  docs: 10,
});
const SEVERITY_WEIGHT = Object.freeze({ P0: 1000, P1: 600, P2: 300, P3: 100 });

// Ключевые слова категории из id/названия пакета, если category нет.
const CATEGORY_HINTS = [
  [/install|установ|installer|uninstall/i, 'install'],
  [/ota|канал|update|обновлен/i, 'ota'],
  [/secret|секрет|token|ключ|scrub|утеч/i, 'secrets'],
  [/licen|лиценз|trial|триал|hwid/i, 'license'],
  [/цифр|статистик|wn8|winrate|винрейт|accuracy/i, 'numbers'],
  [/crash|краш|падени/i, 'crash'],
];

function categoryOf(pkg) {
  if (pkg && typeof pkg.category === 'string' && pkg.category in CATEGORY_RISK) {
    return pkg.category;
  }
  const text = String((pkg && (pkg.id || '')) + ' ' + (pkg && (pkg.title || '')));
  for (const [re, cat] of CATEGORY_HINTS) {
    if (re.test(text)) return cat;
  }
  return 'unknown';
}

// score пакета: тяжесть доминирует, красный фронт добавляет,
// риск покупателя упорядочивает внутри тяжести. Детерминированно:
// равный score -> id по алфавиту (стабильный порядок очереди).
function packageScore(pkg) {
  if (!pkg || typeof pkg.id !== 'string' || !pkg.id) return null;
  const sev = SEVERITY_WEIGHT[String(pkg.severity || '').toUpperCase()] || 0;
  const cat = categoryOf(pkg);
  const risk = cat === 'unknown' ? 50 : CATEGORY_RISK[cat];
  const red = pkg.red === true || (Number.isFinite(pkg.fail) && pkg.fail > 0) ? 150 : 0;
  return { id: pkg.id, category: cat, score: sev + red + risk, red: red > 0 };
}

function prioritizePackages(packages) {
  const scored = [];
  const invalid = [];
  for (const pkg of Array.isArray(packages) ? packages : []) {
    const s = packageScore(pkg);
    if (s) scored.push(s);
    else invalid.push(pkg && pkg.id ? String(pkg.id) : '(без id)');
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  // Пакет без id не теряется молча: он в invalid, очередь обязана
  // его починить, а не считать несуществующим.
  return { order: scored, invalid };
}

// ---------- ПEXTAI2: доказательство ПК владельца / buyer-аудита ----------
// Шаг зелёный только при доказательстве, привязанном к этой версии
// (и коммиту, если известен), свежем и без открытых критичных.
// Нет/устарело/чужая версия = SKIP required -> goNoGo даёт NO-GO.
// Доказательство из будущего или с противоречием = FAIL (ложная
// зелёность хуже отсутствия).
const EVIDENCE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function evidenceStep(name, evidence, expect, nowMs) {
  const step = (status, reason) => ({ name, status, required: true, ms: 0, reason });
  if (!evidence || typeof evidence !== 'object') {
    return step('SKIP', 'нет доказательства: ' + name);
  }
  const at = Date.parse(evidence.at || '');
  if (!Number.isFinite(at)) return step('FAIL', 'доказательство без валидной даты');
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (at > now + 5 * 60 * 1000) return step('FAIL', 'доказательство из будущего');
  if (now - at > EVIDENCE_MAX_AGE_MS) return step('SKIP', 'доказательство устарело (>7 дней)');
  if (expect && expect.version && evidence.version !== expect.version) {
    return step('SKIP', 'доказательство другой версии: ' + String(evidence.version));
  }
  if (expect && expect.commit && evidence.commit && evidence.commit !== expect.commit) {
    return step('SKIP', 'доказательство другого коммита');
  }
  if (evidence.pass !== true) return step('FAIL', 'доказательство не pass');
  const critical = Number(evidence.openCritical);
  if (!Number.isFinite(critical) || critical < 0) {
    return step('FAIL', 'openCritical не число: зелёность недоказуема');
  }
  if (critical > 0) return step('FAIL', 'открытых критичных на ПК: ' + critical);
  return step('OK', 'доказательство свежее, версия совпадает, критичных 0');
}

function ownerPcStep(evidence, expect, nowMs) {
  return evidenceStep('ПК владельца Ring0 (ПEXTAI2)', evidence, expect, nowMs);
}
function buyerAuditStep(evidence, expect, nowMs) {
  return evidenceStep('buyer-аудит упакованного exe (ПEXTAI2)', evidence, expect, nowMs);
}

// ---------- ПEXTAI5: кольца, стоп-критерии, откат ----------
// Порядок колец фиксирован; пропуск кольца запрещён механически.
const RINGS = Object.freeze([
  Object.freeze({ id: 'ring0-owner', stagingPercentage: 0, label: 'Ring0 ПК владельца' }),
  Object.freeze({ id: 'staging', stagingPercentage: 10, label: 'staging 10%' }),
  Object.freeze({ id: 'full', stagingPercentage: 100, label: '100%' }),
]);
// Стоп-критерии кольца: превышение любого = стоп + откат.
const STOP_LIMITS = Object.freeze({
  maxErrorRate: 0.02, // доля сессий с ошибкой
  maxCrashRate: 0.005,
  maxOpenCritical: 0,
  minSamples: 20, // меньше выборки — не «зелёно», а «нет данных»
});

function ringIndex(id) {
  return RINGS.findIndex((r) => r.id === id);
}

// Вердикт кольца по метрикам: ok / stop / insufficient-data.
// Нет данных никогда не ok (ложная зелёность запрещена).
function ringVerdict(metrics, limits) {
  const lim = Object.assign({}, STOP_LIMITS, limits || {});
  const m = metrics && typeof metrics === 'object' ? metrics : {};
  const samples = Number(m.samples);
  if (!Number.isFinite(samples) || samples < lim.minSamples) {
    return { verdict: 'insufficient-data', reasons: ['выборка < ' + lim.minSamples] };
  }
  const reasons = [];
  for (const [key, limit] of [
    ['errorRate', lim.maxErrorRate],
    ['crashRate', lim.maxCrashRate],
  ]) {
    const v = Number(m[key]);
    if (!Number.isFinite(v) || v < 0) reasons.push(key + ' не число');
    else if (v > limit) reasons.push(key + ' ' + v + ' > ' + limit);
  }
  const critical = Number(m.openCritical);
  if (!Number.isFinite(critical) || critical > lim.maxOpenCritical) {
    reasons.push('openCritical ' + String(m.openCritical) + ' > ' + lim.maxOpenCritical);
  }
  return reasons.length ? { verdict: 'stop', reasons } : { verdict: 'ok', reasons: [] };
}

// Можно ли продвинуться с текущего кольца на следующее.
// Требования: ровно следующее кольцо, вердикт текущего ok,
// аттестация+SBOM проверены (до любого кольца шире Ring0),
// доказательство ПК владельца зелёное для выхода из Ring0.
function promotionGate(state) {
  const s = state && typeof state === 'object' ? state : {};
  const from = ringIndex(s.currentRing);
  const to = ringIndex(s.targetRing);
  const reasons = [];
  if (from < 0) reasons.push('неизвестное текущее кольцо: ' + String(s.currentRing));
  if (to < 0) reasons.push('неизвестное целевое кольцо: ' + String(s.targetRing));
  if (from >= 0 && to >= 0 && to !== from + 1) {
    reasons.push('пропуск/откат кольца запрещён: ' + s.currentRing + ' -> ' + s.targetRing);
  }
  const verdict = ringVerdict(s.metrics, s.limits);
  if (verdict.verdict !== 'ok') {
    reasons.push('кольцо не зелёное: ' + verdict.verdict + ' (' + verdict.reasons.join('; ') + ')');
  }
  if (to > 0 && s.attestationVerified !== true) {
    reasons.push('аттестация/SBOM не проверены до расширения кольца');
  }
  if (from === 0 && s.ownerPcOk !== true) {
    reasons.push('нет зелёного доказательства ПК владельца (Ring0)');
  }
  return { allowed: reasons.length === 0, reasons, ringVerdict: verdict };
}

// План продвижения: канал переключается ПОСЛЕДНИМ шагом, после
// всех проверок; план — данные, исполнение вручную/CI.
function promotionPlan(state) {
  const gate = promotionGate(state);
  const target = RINGS[ringIndex(state && state.targetRing)] || null;
  if (!gate.allowed || !target) return { allowed: false, reasons: gate.reasons, steps: [] };
  return {
    allowed: true,
    reasons: [],
    steps: [
      'verify-attestation-sbom',
      'verify-release-assets',
      'set-stagingPercentage=' + target.stagingPercentage,
      'switch-channel-last',
    ],
    targetRing: target.id,
    stagingPercentage: target.stagingPercentage,
  };
}

function parseVersion(v) {
  const m = String(v || '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

// План отката при стоп-критерии: сначала остановить расширение
// (staging 0), канал на предыдущую версию — последним шагом.
// Откат на ту же/более новую версию запрещён (это не откат).
function rollbackPlan(currentVersion, previousVersion) {
  const cmp = compareVersions(previousVersion, currentVersion);
  if (cmp === null) {
    return { allowed: false, reasons: ['версии не semver X.Y.Z'], steps: [] };
  }
  if (cmp >= 0) {
    return {
      allowed: false,
      reasons: ['предыдущая версия не ниже текущей: ' + previousVersion + ' !< ' + currentVersion],
      steps: [],
    };
  }
  return {
    allowed: true,
    reasons: [],
    fromVersion: currentVersion,
    toVersion: previousVersion,
    steps: [
      'set-stagingPercentage=0',
      'verify-previous-assets-attestation',
      'point-channel-to-' + previousVersion + '-last',
      'announce-rollback',
    ],
  };
}

// Синтетический сценарий целиком: стоп на staging -> откат.
function stopAndRollback(state, currentVersion, previousVersion) {
  const verdict = ringVerdict(state && state.metrics, state && state.limits);
  if (verdict.verdict !== 'stop') {
    return { action: 'none', verdict, rollback: null };
  }
  return {
    action: 'rollback',
    verdict,
    rollback: rollbackPlan(currentVersion, previousVersion),
  };
}

module.exports = {
  CATEGORY_RISK,
  SEVERITY_WEIGHT,
  EVIDENCE_MAX_AGE_MS,
  RINGS,
  STOP_LIMITS,
  categoryOf,
  packageScore,
  prioritizePackages,
  evidenceStep,
  ownerPcStep,
  buyerAuditStep,
  ringVerdict,
  promotionGate,
  promotionPlan,
  rollbackPlan,
  stopAndRollback,
  compareVersions,
};
