'use strict';
/*
 * flags-channel230.cjs — С14 (2.3.0): канальный flags.json одним
 * инструментом: feature flags (kill-switch реестр automation-release)
 * + состояние канарейки (rollout) + авто-откат по телеметрии.
 *
 * Что уже было в приложении: parseFeatureFlags/evaluateFlag
 * (stability-core), rolloutDecision ступеней 1/10/50/100 с hold при
 * нет/битых данных (automation-release, ПА2), гейт скачивания и
 * установки при stop и safe-mode авто-откат сырых фич (main.js).
 * Чего не было: самого flags.json в канале и инструмента, который
 * собирает его из реестра и применяет решение канарейки (advance /
 * hold / stop=откат ступени + kill сырых фич) без ручной правки JSON.
 *
 * Этот инструмент НЕ публикует файл: запись только в --out локально.
 * Публикация в канал, подпись latest.yml со stagingPercentage и
 * приёмник телеметрии — остаток владельца/пуша, здесь не делается.
 *
 * Использование:
 *   node tools/flags-channel230.cjs [--telemetry t.json] [--out flags.json]
 *     [--pct 100] [--version 2.3.3] [--reason '...'] [--expires-at ISO]
 * Договор документа один на инструмент, валидатор и клиент: флаги
 * реестра поименно, пять счётчиков rollout, привязка rollout к
 * version/expiresAt/reason; остановка 0% без полной привязки не
 * собирается и не валидируется (P2 QC 22 Dec 2026 19:50 CET).
 * Телеметрия: {currentPct, newCrashClusterInstalls, updateAttempts,
 *   updateErrors, hoursAtStage, reportingInstalls} — поля rolloutDecision.
 * Без телеметрии: базовый flags.json из реестра, rollout currentPct=1
 * (первая ступень), счётчики нулевые — приложение по ним держит hold,
 * а не advance (нет данных ≠ здоровая ступень).
 */
const fs = require('node:fs');
const Automation = require('../automation-release.js');
const Stability = require('../stability.js');
const { strictChannelDateMs } = require('../ota-monotonic232.js');

// Сырые фичи, которые авто-откат глушит при stop канарейки: те же,
// что safe-mode после краш-лупа, но только включённые по умолчанию —
// выключенные и так выключены, писать их false не вредно и явно.
const ROLLBACK_KILLED_FLAGS = Automation.SAFE_MODE_DISABLED_FLAGS.slice();

/* DH1829D16-ZGO01/ZGO02: один канон rollout канала — ступень только
   0 или ROLLOUT_STAGES, счётчики как validCount/validHours решения
   канарейки, ошибок не больше попыток. */
function validChannelCount(v) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1e9;
}
function validChannelHours(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e6;
}
function rolloutProblems(rollout) {
  const problems = [];
  if (!rollout || typeof rollout !== 'object' || Array.isArray(rollout)) {
    return ['rollout канала — не объект'];
  }
  if (rollout.currentPct !== 0 && !Automation.ROLLOUT_STAGES.includes(rollout.currentPct)) {
    problems.push('rollout.currentPct вне ступеней 0/1/10/50/100: ' + String(rollout.currentPct));
  }
  for (const k of [
    'newCrashClusterInstalls',
    'updateAttempts',
    'updateErrors',
    'reportingInstalls',
  ]) {
    if (!validChannelCount(rollout[k]))
      problems.push('rollout.' + k + ' — не счётчик: ' + String(rollout[k]));
  }
  if (!validChannelHours(rollout.hoursAtStage)) {
    problems.push('rollout.hoursAtStage — не часы: ' + String(rollout.hoursAtStage));
  }
  if (
    validChannelCount(rollout.updateAttempts) &&
    validChannelCount(rollout.updateErrors) &&
    rollout.updateErrors > rollout.updateAttempts
  ) {
    problems.push('rollout.updateErrors больше updateAttempts');
  }
  /* P2 QC 22 Dec 2026 19:50 CET: привязка rollout к версии/сроку/
     причине — часть договора документа, а не необязательный декор.
     Клиент (rolloutDecisionForTarget) не гейтит чужую версию и
     истёкший стоп только по этим полям; инструмент их молча
     выбрасывал, и собранная им остановка закрывала следующую версию
     бессрочно. Поля валидируются поименно, остановка (0%) без
     полной привязки — проблема, а не legacy-форма. */
  if (
    rollout.version != null &&
    !(typeof rollout.version === 'string' && /^\d+\.\d+\.\d+$/.test(rollout.version))
  ) {
    problems.push('rollout.version — не версия X.Y.Z: ' + String(rollout.version));
  }
  if (rollout.expiresAt != null && strictChannelDateMs(rollout.expiresAt) == null) {
    problems.push('rollout.expiresAt — не строгая дата канала: ' + String(rollout.expiresAt));
  }
  if (
    rollout.reason != null &&
    !(typeof rollout.reason === 'string' && rollout.reason.trim() && rollout.reason.length <= 1000)
  ) {
    problems.push('rollout.reason — не непустая строка до 1000 символов');
  }
  if (rollout.currentPct === 0) {
    for (const k of ['version', 'expiresAt', 'reason']) {
      if (rollout[k] == null) problems.push('остановка rollout без привязки: нет rollout.' + k);
    }
  }
  return problems;
}

/* Известные поля rollout канала: неизвестное поле на входе сборки —
   опечатка автора, а не молча выброшенное поле (тот же класс P2). */
const ROLLOUT_FIELDS = new Set([
  'currentPct',
  'newCrashClusterInstalls',
  'updateAttempts',
  'updateErrors',
  'hoursAtStage',
  'reportingInstalls',
  'version',
  'expiresAt',
  'reason',
]);

function baseFlags() {
  const flags = {};
  for (const f of Automation.FEATURE_FLAG_REGISTRY) {
    flags[f.name] = { enabled: f.defaultOn === true, rollout: null };
  }
  return flags;
}

// Собрать канальный документ. overrides: {имя: bool|{enabled,rollout}}
// только для имён из реестра — чужое имя в канале = опечатка автора,
// инструмент падает, а не публикует мёртвый флаг.
function buildFlagsChannel(input) {
  const src = input && typeof input === 'object' ? input : {};
  const flags = baseFlags();
  const overrides = src.flags && typeof src.flags === 'object' ? src.flags : {};
  for (const name of Object.keys(overrides)) {
    if (!Object.hasOwn(flags, name)) {
      throw new Error('флаг вне реестра FEATURE_FLAG_REGISTRY: ' + name);
    }
    const v = overrides[name];
    // Битый rollout парсер приложения fail-closed превращает в kill
    // фичи молча — автор канала обязан увидеть ошибку здесь, а не
    // выключенную дельту у всех пользователей.
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      v.rollout != null &&
      !(
        typeof v.rollout === 'number' &&
        Number.isFinite(v.rollout) &&
        v.rollout >= 0 &&
        v.rollout <= 100
      )
    ) {
      throw new Error('rollout флага ' + name + ' вне 0..100: ' + String(v.rollout));
    }
    /* DH1829D16-ZGO03: мусорный enabled — опечатка автора, как битый
       rollout выше, а не молча выключенная фича у всех. */
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('enabled' in v && typeof v.enabled !== 'boolean') {
        throw new Error('enabled флага ' + name + ' — не boolean: ' + String(v.enabled));
      }
      flags[name] = { enabled: v.enabled === true, rollout: v.rollout == null ? null : v.rollout };
    } else if (typeof v === 'boolean') {
      flags[name] = { enabled: v, rollout: null };
    } else {
      throw new Error('enabled флага ' + name + ' — не boolean: ' + String(v));
    }
  }
  if (src.rollout != null && (typeof src.rollout !== 'object' || Array.isArray(src.rollout))) {
    throw new Error('rollout канала — не объект: ' + String(src.rollout)); /* DH1829D16-ZGO01 */
  }
  for (const k of Object.keys(src)) {
    if (!['version', 'flags', 'rollout'].includes(k)) {
      throw new Error('неизвестное поле документа flags.json: ' + k);
    }
  }
  if (src.version != null && src.version !== 1) {
    throw new Error('version документа flags.json — не 1: ' + String(src.version));
  }
  const rolloutIn = src.rollout && typeof src.rollout === 'object' ? src.rollout : {};
  for (const k of Object.keys(rolloutIn)) {
    if (!ROLLOUT_FIELDS.has(k)) throw new Error('неизвестное поле rollout канала: ' + k);
  }
  const rollout = {
    currentPct: rolloutIn.currentPct == null ? Automation.ROLLOUT_STAGES[0] : rolloutIn.currentPct,
    newCrashClusterInstalls: rolloutIn.newCrashClusterInstalls ?? 0,
    updateAttempts: rolloutIn.updateAttempts ?? 0,
    updateErrors: rolloutIn.updateErrors ?? 0,
    hoursAtStage: rolloutIn.hoursAtStage ?? 0,
    reportingInstalls: rolloutIn.reportingInstalls ?? 0,
  };
  /* Привязка к версии/сроку/причине сохраняется дословно (P2 QC
     19:50): без неё клиент гейтит чужую версию бессрочно. */
  for (const k of ['version', 'expiresAt', 'reason']) {
    if (rolloutIn[k] != null) rollout[k] = rolloutIn[k];
  }
  const doc = { version: 1, flags, rollout };
  const problems = validateFlagsChannel(doc);
  if (problems.length) throw new Error('flags.json невалиден: ' + problems.join('; '));
  return doc;
}

// Валидация тем же парсером, что читает приложение, + решение
// канарейки обязано считаться (не бросать) на документе.
function validateFlagsChannel(doc) {
  const problems = [];
  const parsed = Stability.parseFeatureFlags(JSON.stringify(doc));
  if (!parsed) {
    problems.push('parseFeatureFlags приложения отверг документ');
    return problems;
  }
  for (const f of Automation.FEATURE_FLAG_REGISTRY) {
    if (!Object.hasOwn(parsed.flags, f.name)) problems.push('нет флага реестра: ' + f.name);
  }
  /* DH1829D16-ZGO01/ZGO03: собственная валидация инструмента видит
     битый rollout и мусорный enabled, а не только парсер приложения. */
  if (doc?.flags && typeof doc.flags === 'object') {
    for (const name of Object.keys(doc.flags)) {
      const v = doc.flags[name];
      if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.enabled !== 'boolean') {
        problems.push('enabled флага ' + name + ' — не boolean');
      } else if (
        v.rollout != null &&
        !(
          typeof v.rollout === 'number' &&
          Number.isFinite(v.rollout) &&
          v.rollout >= 0 &&
          v.rollout <= 100
        )
      ) {
        problems.push('rollout флага ' + name + ' вне 0..100');
      }
    }
  } else {
    problems.push('flags канала — не объект');
  }
  problems.push(...rolloutProblems(doc?.rollout));
  try {
    Automation.rolloutDecision(doc?.rollout);
  } catch (e) {
    problems.push('rolloutDecision бросил: ' + e.message);
  }
  return problems;
}

/*
 * Применить телеметрию к канальному документу.
 * - advance: currentPct = следующая ступень, stagingPercentage та же.
 * - hold: документ без изменений (нет/битые/малые данные — ПА2).
 * - stop (авто-откат): currentPct = предыдущая ступень или 0,
 *   сырые фичи ROLLBACK_KILLED_FLAGS глушатся флагами до ручного
 *   включения, stagingPercentage = откаченная ступень.
 * - done: 100%, без изменений.
 * Возвращает {action, stagingPercentage, reasons, doc} — doc новый,
 * входной не мутируется.
 */
function applyRolloutTelemetry(channel, telemetry) {
  const base = buildFlagsChannel(channel);
  const t = telemetry && typeof telemetry === 'object' ? telemetry : {};
  const state = {
    currentPct: t.currentPct == null ? base.rollout.currentPct : t.currentPct,
    newCrashClusterInstalls: t.newCrashClusterInstalls,
    updateAttempts: t.updateAttempts,
    updateErrors: t.updateErrors,
    hoursAtStage: t.hoursAtStage,
    reportingInstalls: t.reportingInstalls,
  };
  let decision = Automation.rolloutDecision(state);
  /* DH1829D16-ZGO02: hold по битой телеметрии сохраняет валидную
     ступень базового документа; битая ступень телеметрии (999) не
     превращается публикацией hold в 100, строковые/мусорные счётчики
     в канальный документ не копируются. */
  const telemetryPctOk =
    state.currentPct === 0 || Automation.ROLLOUT_STAGES.includes(state.currentPct);
  if (!telemetryPctOk && decision.action === 'stop') {
    /* П23CN234 (QC 04:51): достигнутый порог остановки битая ступень
       телеметрии до hold не понижает — откат считается от валидной
       ступени базового документа, причины порога сохраняются. */
    const basePct = base.rollout.currentPct;
    const baseIdx = Automation.ROLLOUT_STAGES.indexOf(basePct);
    decision = {
      action: 'stop',
      currentPct: basePct,
      nextPct: baseIdx > 0 ? Automation.ROLLOUT_STAGES[baseIdx - 1] : 0,
      reasons: [
        ...decision.reasons,
        'неизвестный процент rollout в телеметрии: откат от ступени канала ' + basePct + '%',
      ],
    };
  } else if (!telemetryPctOk) {
    decision = {
      action: 'hold',
      currentPct: base.rollout.currentPct,
      nextPct: base.rollout.currentPct,
      reasons: ['неизвестный процент rollout в телеметрии: ступень канала сохранена'],
    };
  } else if (decision.action === 'hold') {
    decision = { ...decision, nextPct: state.currentPct };
  }
  const cleanCount = (v) => (validChannelCount(v) ? v : 0);
  const cleanHours = (v) => (validChannelHours(v) ? v : 0);
  const doc = JSON.parse(JSON.stringify(base));
  doc.rollout = {
    currentPct: decision.nextPct,
    newCrashClusterInstalls: cleanCount(state.newCrashClusterInstalls),
    updateAttempts: cleanCount(state.updateAttempts),
    updateErrors: Math.min(cleanCount(state.updateErrors), cleanCount(state.updateAttempts)),
    hoursAtStage: decision.action === 'advance' ? 0 : cleanHours(state.hoursAtStage),
    reportingInstalls: decision.action === 'advance' ? 0 : cleanCount(state.reportingInstalls),
  };
  /* Привязка переживает применение телеметрии: из телеметрии или
     базового документа. Остановка в 0 без версии не собирается —
     валидатор ниже назовёт недостающие поля поименно (P2 QC 19:50);
     срок и причину авто-отката инструмент ставит сам, как
     channel-stop (30 дней), версию выдумать нельзя. */
  for (const k of ['version', 'expiresAt', 'reason']) {
    const v = t[k] != null ? t[k] : base.rollout[k];
    if (v != null) doc.rollout[k] = v;
  }
  if (decision.action === 'stop' && decision.nextPct === 0) {
    if (doc.rollout.expiresAt == null) {
      doc.rollout.expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    }
    if (doc.rollout.reason == null) {
      doc.rollout.reason = 'авто-откат канарейки по телеметрии (flags-channel230)';
    }
  }
  if (decision.action === 'stop') {
    for (const name of ROLLBACK_KILLED_FLAGS) {
      if (Object.hasOwn(doc.flags, name)) doc.flags[name] = { enabled: false, rollout: null };
    }
  }
  const problems = validateFlagsChannel(doc);
  if (problems.length) throw new Error('результат авто-отката невалиден: ' + problems.join('; '));
  return {
    action: decision.action,
    stagingPercentage: decision.nextPct,
    reasons: decision.reasons,
    doc,
  };
}

function main(argv) {
  const args = argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  /* --pct/--version/--reason/--expires-at: форма открытия или
     остановки канала собирается инструментом целиком (флаги реестра,
     счётчики, привязка), а не ручной правкой JSON (P2 QC 19:50). */
  const rolloutOpt = {};
  // П24PG234: --pct той же канонической формой, что манифест канала:
  // 5e1/050/+50/50.0 не принимаются числом молча.
  if (opt('--pct') != null) {
    if (!/^(0|[1-9]\d*)$/.test(opt('--pct')) || Number(opt('--pct')) > 100)
      throw new Error(
        '--pct нужно каноническое целое 0..100 (П24PG234), получено: ' + opt('--pct'),
      );
    rolloutOpt.currentPct = Number(opt('--pct'));
  }
  if (opt('--version') != null) rolloutOpt.version = opt('--version');
  if (opt('--reason') != null) rolloutOpt.reason = opt('--reason');
  if (opt('--expires-at') != null) rolloutOpt.expiresAt = opt('--expires-at');
  let result = {
    action: 'base',
    stagingPercentage: rolloutOpt.currentPct ?? Automation.ROLLOUT_STAGES[0],
    reasons: [],
  };
  let doc = buildFlagsChannel({ rollout: rolloutOpt });
  const telemetryPath = opt('--telemetry');
  if (telemetryPath) {
    const telemetry = JSON.parse(fs.readFileSync(telemetryPath, 'utf8'));
    result = applyRolloutTelemetry(doc, telemetry);
    doc = result.doc;
  }
  const out = opt('--out');
  if (out) fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
  console.log(
    JSON.stringify({
      action: result.action,
      stagingPercentage: result.stagingPercentage,
      reasons: result.reasons,
      flags: Object.keys(doc.flags).length,
      out: out || null,
      published: false,
    }),
  );
}

if (require.main === module) {
  try {
    main(process.argv);
  } catch (e) {
    console.error('[flags-channel] ОШИБКА: ' + e.message);
    process.exitCode = 1;
  }
}

module.exports = {
  ROLLBACK_KILLED_FLAGS,
  baseFlags,
  buildFlagsChannel,
  validateFlagsChannel,
  applyRolloutTelemetry,
};
