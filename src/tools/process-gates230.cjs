// process-gates230.cjs — ППРОЦ1/6/8, ПSKILL6/9 (2.3.0).
// Процессные гейты кодом, а не обещаниями в документах: каждый
// красный результат = стоп, SKIP (exit 3) не зелёный и не PASS.
// Чистые функции тестируются tools/process-gates230.test.cjs;
// CLI-режимы: --check-tree (конфиги дерева), --stryker-break
// <mutation.json> (ночной замер -> break), --change-size (stdin:
// список файлов диффа), --libyears <registry.json> (даты из
// реестра; нет дат = красный, не выдуманный ноль).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const CI = require('./process-ci230.cjs');
const { resolveMinTests } = require('./test-count-floor230.cjs');

const DAY = 86400000;

function isDate(s) {
  // ПDH1849D16-ZGY08: строгая ISO-дата с календарём — '2036-02-30' и
  // 'Dec 10 2026' не даты (Date.parse их перекатывает/принимает).
  if (typeof s !== 'string') return false;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      s.trim(),
    );
  if (!m) return false;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3])
    return false;
  if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 60))) return false;
  return Number.isFinite(Date.parse(s));
}

// --- ППРОЦ8: Libyears + EOL -------------------------------------
// deps: [{name, currentDate, latestDate, eol}] — даты релизов
// текущей и последней версии и дата конца поддержки. Libyears =
// сумма (latest-current) в годах: сколько суммарно отстаём.
function libyears(deps, opts) {
  const o = opts || {};
  const now = o.now === undefined ? Date.now() : o.now;
  const budget = o.budgetYears === undefined ? 5 : o.budgetYears;
  const failures = [];
  if (!Array.isArray(deps) || deps.length === 0) {
    return {
      ok: false,
      totalYears: null,
      failures: ['реестр зависимостей пуст — аудит не доказан'],
    };
  }
  let total = 0;
  const ahead = [];
  for (const d of deps) {
    if (!d?.name || !isDate(d.currentDate) || !isDate(d.latestDate)) {
      failures.push(String(d?.name) + ': нет дат current/latest — libyears не считается');
      continue;
    }
    const lag = (Date.parse(d.latestDate) - Date.parse(d.currentDate)) / (365.25 * DAY);
    // Пин впереди dist-tags.latest (next-канал, замер 13 Dec 2026:
    // builder-util-runtime 9.7.1 при latest 9.7.0) — отставание 0,
    // а не «реестр бит»: версия существует, отставать не от чего.
    if (lag < 0) ahead.push(d.name);
    else total += lag;
    if (d.eol !== null && d.eol !== undefined) {
      if (!isDate(d.eol)) failures.push(d.name + ': eol не дата');
      else if (Date.parse(d.eol) <= now) failures.push(d.name + ': EOL прошёл (' + d.eol + ')');
      else if (Date.parse(d.eol) - now < 90 * DAY)
        failures.push(d.name + ': EOL через <90 дней (' + d.eol + ') — план миграции сейчас');
    }
  }
  total = Math.round(total * 100) / 100;
  if (total > budget) failures.push('libyears ' + total + ' > бюджета ' + budget);
  return { ok: failures.length === 0, totalYears: total, ahead, failures };
}

// ПDH1849D16-ZGY07: известный текст тестов exe (tools/*.test.*) и срез
// комментариев — имя только в комментарии существующим не считается.
let knownTestsCacheQ = null;
function knownTestTextQ() {
  if (knownTestsCacheQ != null) return knownTestsCacheQ;
  const parts = [];
  let names = [];
  try {
    names = fs.readdirSync(__dirname);
  } catch {
    names = [];
  }
  for (const name of names) {
    if (!/\.test\./.test(name)) continue;
    parts.push(name);
    try {
      parts.push(fs.readFileSync(path.join(__dirname, name), 'utf8'));
    } catch {
      parts.push('/* unreadable */');
    }
  }
  knownTestsCacheQ = parts.join('\n');
  return knownTestsCacheQ;
}
function stripCommentsQ(text) {
  const s = String(text || '');
  let out = '';
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const n = s[i + 1] || '';
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n;
        i++;
      } else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i++;
      out += ' ';
      continue;
    }
    out += c;
  }
  return out;
}

// --- ППРОЦ8: test-suite health ----------------------------------
// retries=0: flaky не маскируется; карантин <=7 дней с владельцем.
function testSuiteHealth(stats, opts) {
  const o = opts || {};
  const now = o.now === undefined ? Date.now() : o.now;
  const failures = [];
  if (!stats || typeof stats !== 'object') return { ok: false, failures: ['нет статистики сьюта'] };
  for (const k of ['total', 'failed', 'flaky']) {
    if (!Number.isFinite(stats[k]) || stats[k] < 0) failures.push(k + ' не число >= 0');
  }
  if (stats.total === 0) failures.push('сьют пуст — зелёный не доказан');
  // Нижняя граница числа тестов — тот же ratchet, что у parseUnitTap
  // (test-count-baseline230.json): потеря части набора красная и
  // здесь, и в CI (--test-health), не только пустой набор.
  const minTests = resolveMinTests(o);
  if (Number.isFinite(stats.total) && stats.total > 0 && stats.total < minTests)
    failures.push(
      'тестов ' +
        stats.total +
        ' ниже нижней границы ' +
        minTests +
        ' — потеря части набора; граница снижается только поименно в tools/test-count-baseline230.json',
    );
  if (stats.failed > 0) failures.push('failed=' + stats.failed);
  if (stats.flaky > 0) failures.push('flaky=' + stats.flaky + ' при retries=0 — карантин или фикс');
  if (Number.isFinite(stats.durationMs) && Number.isFinite(o.durationBudgetMs)) {
    if (stats.durationMs > o.durationBudgetMs)
      failures.push('длительность ' + stats.durationMs + ' > бюджета ' + o.durationBudgetMs);
  }
  // ПDH1849D16-ZGY07: карантин exe строгий, как web DF4/HO — мёртвое
  // имя, пробельный владелец, дубль и старт в будущем красные.
  if (stats.quarantine != null && !Array.isArray(stats.quarantine))
    failures.push('карантин не массив');
  const seenQ = new Set();
  for (const q of Array.isArray(stats.quarantine) ? stats.quarantine : []) {
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      failures.push('карантин: запись не объект');
      continue;
    }
    const testName = typeof q.test === 'string' ? q.test.trim() : '';
    const owner = typeof q.owner === 'string' ? q.owner.trim() : '';
    if (!testName) failures.push('карантин без имени теста');
    if (!owner) failures.push('карантин без владельца: ' + String(q.test));
    if (testName && seenQ.has(testName)) failures.push('карантин: дубль записи ' + testName);
    if (testName) seenQ.add(testName);
    if (testName) {
      const hay = stripCommentsQ(typeof o.knownText === 'string' ? o.knownText : knownTestTextQ());
      const esc = testName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!new RegExp('(?<![\\w-])' + esc + '(?![\\w-])').test(hay))
        failures.push('карантин: такого теста нет в репозитории (мёртвый карантин): ' + testName);
    }
    if (!isDate(q.quarantinedAt) || !isDate(q.expires)) {
      failures.push('карантин без дат: ' + String(q.test));
      continue;
    }
    if (Date.parse(q.quarantinedAt) > now)
      failures.push('карантин: quarantinedAt в будущем: ' + testName);
    if (Date.parse(q.expires) <= Date.parse(q.quarantinedAt))
      failures.push('карантин: expires не позже quarantinedAt: ' + testName);
    if (Date.parse(q.expires) - Date.parse(q.quarantinedAt) > 7 * DAY)
      failures.push('карантин >7 дней: ' + String(q.test));
    if (Date.parse(q.expires) <= now) failures.push('карантин просрочен: ' + String(q.test));
  }
  return { ok: failures.length === 0, failures };
}

// --- ППРОЦ8: change-size risk scoring ---------------------------
// Большой дифф = риск: >400 строк или >20 файлов — резать пакет;
// правка горячих файлов (main.js, workflow, _headers) добавляет риск.
const HOT = [/main\.js$/, /\.github\/workflows\//, /_headers$/, /package-lock\.json$/];
function changeSizeRisk(change) {
  const c = change || {};
  const files = Array.isArray(c.files) ? c.files : [];
  const added = Number.isFinite(c.added) ? c.added : 0;
  const deleted = Number.isFinite(c.deleted) ? c.deleted : 0;
  const lines = added + deleted;
  const hot = files.filter((f) => HOT.some((re) => re.test(String(f))));
  let score = 0;
  if (lines > 100) score += 1;
  if (lines > 400) score += 2;
  if (lines > 1000) score += 2;
  if (files.length > 10) score += 1;
  if (files.length > 20) score += 2;
  score += Math.min(3, hot.length);
  const level = score >= 6 ? 'high' : score >= 3 ? 'medium' : 'low';
  return {
    ok: level !== 'high',
    score,
    level,
    hotFiles: hot,
    failures:
      level === 'high'
        ? [
            'change-size risk high (score ' +
              score +
              ', строк ' +
              lines +
              ', файлов ' +
              files.length +
              ') — резать пакет',
          ]
        : [],
  };
}

// --- ППРОЦ8: support mining -------------------------------------
// Каждое обращение категоризировано и с владельцем; класс с >=3
// обращениями обязан иметь гейт/фикс (gateRef), иначе красный.
function supportMining(entries) {
  const failures = [];
  const byCategory = {};
  if (!Array.isArray(entries))
    return { ok: false, byCategory, failures: ['нет реестра обращений'] };
  for (const e of entries) {
    if (!e?.category || !e.owner) {
      failures.push('обращение без категории/владельца: ' + String(e?.id));
      continue;
    }
    byCategory[e.category] = byCategory[e.category] || { count: 0, gateRef: null };
    byCategory[e.category].count += 1;
    if (e.gateRef) byCategory[e.category].gateRef = e.gateRef;
  }
  for (const [cat, v] of Object.entries(byCategory)) {
    if (v.count >= 3 && !v.gateRef)
      failures.push(
        'класс «' + cat + '» x' + v.count + ' без гейта/фикса — повторяется, а не закрыт',
      );
  }
  return { ok: failures.length === 0, byCategory, failures };
}

// --- ППРОЦ8: bus-factor drill -----------------------------------
// Критичная система с одним владельцем и без runbook = красный.
function busFactor(systems) {
  const failures = [];
  const single = [];
  if (!Array.isArray(systems) || systems.length === 0)
    return { ok: false, single, failures: ['карта систем пуста'] };
  for (const s of systems) {
    const owners = Array.isArray(s.owners) ? s.owners.filter(Boolean) : [];
    if (owners.length <= 1) single.push(s.name);
    if (s.critical && owners.length <= 1 && !s.runbook)
      failures.push(s.name + ': критичная, владелец один, runbook нет');
    if (owners.length === 0) failures.push(s.name + ': владельца нет вообще');
  }
  return { ok: failures.length === 0, single, failures };
}

// --- ППРОЦ6: host-impact бюджет виджета --------------------------
// Виджет живёт поверх игры: лимиты на опрос, idle-CPU и память —
// цели замера на Windows (владелец), здесь гейт формы и потолков:
// бюджет нельзя ослабить правкой JSON без красного теста.
const HOST_IMPACT_CEILING = Object.freeze({
  pollMsMin: 1000,
  idleCpuPercentMax: 1,
  widgetMemoryMbMax: 150,
  updateMsMax: 16,
});
function hostImpact(budget) {
  const failures = [];
  if (!budget || typeof budget !== 'object')
    return { ok: false, failures: ['нет host-impact бюджета'] };
  if (!(budget.pollMsMin >= HOST_IMPACT_CEILING.pollMsMin))
    failures.push(
      'pollMsMin ' +
        budget.pollMsMin +
        ' < ' +
        HOST_IMPACT_CEILING.pollMsMin +
        ' — виджет долбит хост',
    );
  if (!(budget.idleCpuPercentMax <= HOST_IMPACT_CEILING.idleCpuPercentMax))
    failures.push('idleCpuPercentMax выше потолка ' + HOST_IMPACT_CEILING.idleCpuPercentMax + '%');
  if (!(budget.widgetMemoryMbMax <= HOST_IMPACT_CEILING.widgetMemoryMbMax))
    failures.push(
      'widgetMemoryMbMax выше потолка ' + HOST_IMPACT_CEILING.widgetMemoryMbMax + ' МБ',
    );
  if (!(budget.updateMsMax <= HOST_IMPACT_CEILING.updateMsMax))
    failures.push('updateMsMax выше кадра ' + HOST_IMPACT_CEILING.updateMsMax + ' мс');
  if (!budget.measuredOn)
    failures.push('нет measuredOn — бюджет без замера не доказан (цель != замер)');
  // measured=true только с датой замера; measured=false обязан честно
  // называть замер невыполненным — «цель» нельзя выдать за замер.
  if (budget.measured === true && !/\d{4}-\d{2}-\d{2}/.test(String(budget.measuredOn || '')))
    failures.push('measured=true без даты замера в measuredOn');
  if (budget.measured === false && !/не выполнен/.test(String(budget.measuredOn || '')))
    failures.push('measured=false, но measuredOn не называет замер невыполненным');
  return { ok: failures.length === 0, failures };
}

// --- ППРОЦ1: Stryker break из ночного замера ---------------------
// mutation.json (Stryker json reporter): score = killed /
// (killed+survived+timeout+noCoverage). Break ставится ТОЛЬКО по
// замеру: floor(score)-5, и никогда выше измеренного.
function strykerScore(report) {
  let killed = 0;
  let total = 0;
  const files = report?.files ? Object.values(report.files) : [];
  for (const f of files) {
    for (const m of f.mutants || []) {
      if (m.status === 'Ignored') continue;
      total += 1;
      if (m.status === 'Killed' || m.status === 'Timeout') killed += 1;
    }
  }
  if (total === 0)
    return { ok: false, score: null, total: 0, failures: ['0 мутантов — замер не доказан'] };
  return { ok: true, score: Math.round((10000 * killed) / total) / 100, total, failures: [] };
}
function proposedBreak(report) {
  const s = strykerScore(report);
  if (!s.ok) return s;
  return {
    ok: true,
    score: s.score,
    total: s.total,
    break: Math.max(0, Math.floor(s.score) - 5),
    failures: [],
  };
}

// --- проверка дерева (конфиги гейтов на месте) -------------------
function readIf(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (_e) {
    return null;
  }
}

// Layout дерева: exe-v2 — приложение в src-build/, releases-репо — в src/.
// Один и тот же инструмент обязан работать в обоих, иначе gate/all process
// красный по построению в releases-layout (блокер фазы 16 поименно).
function appDirName(root) {
  if (fs.existsSync(path.join(root, 'src-build', 'package.json'))) return 'src-build';
  if (fs.existsSync(path.join(root, 'src', 'package.json'))) return 'src';
  return 'src-build';
}

function checkTree(exeRoot, webRoot) {
  const app = appDirName(exeRoot);
  const failures = [];
  const need = (cond, msg) => {
    if (!cond) failures.push(msg);
  };
  const pkg = JSON.parse(readIf(path.join(exeRoot, app, 'package.json')) || '{}');
  const dev = pkg.devDependencies || {};
  // ППРОЦ1: движки в devDeps запинены точно, не npx/global.
  for (const dep of ['@ast-grep/cli', '@stryker-mutator/core', 'lefthook']) {
    need(/^\d+\.\d+\.\d+$/.test(dev[dep] || ''), dep + ' не запинен точно в devDependencies');
  }
  const lock = readIf(path.join(exeRoot, app, 'package-lock.json')) || '';
  for (const dep of ['@ast-grep/cli', '@stryker-mutator/core', 'lefthook']) {
    need(lock.includes('"node_modules/' + dep + '"'), dep + ' нет в package-lock (lock-drift)');
  }
  const lefthook = readIf(path.join(exeRoot, 'lefthook.yml')) || '';
  need(
    /pre-commit:/.test(lefthook) && /pre-push:/.test(lefthook),
    'lefthook.yml: нет pre-commit/pre-push',
  );
  need(!/skip:\s*true/.test(lefthook), 'lefthook.yml: skip:true — хук декоративный');
  const mutation = readIf(path.join(exeRoot, '.github', 'workflows', 'mutation.yml')) || '';
  need(!/npx -y @stryker/.test(mutation), 'mutation.yml: Stryker через npx -y, а не из devDeps');
  need(
    /node_modules\/\.bin\/stryker/.test(mutation),
    'mutation.yml: нет локального stryker из devDeps',
  );
  const gateAll = readIf(path.join(exeRoot, '.github', 'workflows', 'gate-all.yml')) || '';
  need(/merge_group:/.test(gateAll), 'exe gate-all: нет merge_group');
  need(
    !/npm install -g @ast-grep/.test(gateAll),
    'exe gate-all: ast-grep глобально, а не из devDeps',
  );
  // ПSKILL9: аттестации + verify до канала, fail-closed.
  const av = readIf(path.join(exeRoot, '.github', 'workflows', 'av-release-gate.yml')) || '';
  need(/attest-build-provenance@/.test(av), 'av-release-gate: нет provenance-аттестации');
  need(/attest-sbom@/.test(av), 'av-release-gate: нет SBOM-аттестации');
  need(/gh attestation verify/.test(av), 'av-release-gate: нет gh attestation verify до канала');
  need(/attestations: write/.test(av), 'av-release-gate: нет permissions attestations: write');
  const verifyAt = av.indexOf('gh attestation verify');
  need(
    verifyAt > av.indexOf('attest-sbom@'),
    'av-release-gate: verify раньше аттестации — порядок бит',
  );
  // ПSKILL6 web: свой gate/all с merge_group и вердиктом.
  if (webRoot) {
    const webGate = readIf(path.join(webRoot, '.github', 'workflows', 'gate-all.yml')) || '';
    need(/name: gate\/all/.test(webGate), 'web gate-all.yml: нет стабильного имени gate/all');
    need(/merge_group:/.test(webGate), 'web gate-all.yml: нет merge_group');
    need(!/^\s+paths:/m.test(webGate), 'web gate-all.yml: paths-фильтр обходит required check');
    need(/gate-all-verdict\.cjs/.test(webGate), 'web gate-all.yml: нет вердикта skipped!=зелёный');
    // ППРОЦ1 CSP: главная enforcing, строгая политика — Report-Only.
    const headers = readIf(path.join(webRoot, '_headers')) || '';
    const enforcing = headers.match(/^\s*Content-Security-Policy:.*script-src 'self'.*$/m);
    need(!!enforcing, '_headers: главная CSP не enforcing');
    // DH0224D17: строгий enforcing без script unsafe-inline равен пути
    // снятия (П26EE-UH04); Report-Only дубль не требуется.
    need(
      /Content-Security-Policy-Report-Only:.*script-src 'self' https:/.test(headers) ||
        (enforcing && !/script-src[^;]*'unsafe-inline'/.test(enforcing[0])),
      '_headers: нет строгой Report-Only без unsafe-inline (путь снятия unsafe-inline)',
    );
    need(
      !headers.split('\n').some((l) => /Content-Security-Policy/.test(l) && /unsafe-eval/.test(l)),
      '_headers: unsafe-eval в CSP запрещён',
    );
    // retries=0 + карантин.
    const pwRaw = readIf(path.join(webRoot, 'tests', 'e2e', 'playwright.config.js')) || '';
    // П25CR-QE08: комментарии не доказывают retries=0.
    const pw = pwRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    need(/retries:\s*0\b/.test(pw) && !/retries:\s*[1-9]/.test(pw), 'playwright: retries не 0');
    need(
      /failOnFlakyTests:\s*true/.test(pw) && !/failOnFlakyTests:\s*false/.test(pw),
      'playwright: failOnFlakyTests не true',
    );
  }
  // ППРОЦ6: runbooks/PRR + host-impact бюджет.
  const runbooks = readIf(path.join(exeRoot, app, 'docs', 'runbooks-230.md')) || '';
  for (const topic of [
    'PRR',
    'OTA',
    'аттестац',
    'gate/all',
    'naive-user',
    'bus-factor',
    'support mining',
  ]) {
    need(
      runbooks.toLowerCase().includes(topic.toLowerCase()),
      'runbooks-230.md: нет темы «' + topic + '»',
    );
  }
  const budgets = JSON.parse(readIf(path.join(exeRoot, app, 'tools', 'budgets.json')) || '{}');
  const hi = hostImpact(budgets.hostImpact);
  for (const f of hi.failures) failures.push('budgets.json hostImpact: ' + f);
  // ППРОЦ1 Lefthook реально: бинарь из devDeps на месте, не только yml.
  need(
    fs.existsSync(path.join(exeRoot, app, 'node_modules', '.bin', 'lefthook')) ||
      fs.existsSync(path.join(exeRoot, app, 'node_modules', '.bin', 'lefthook.cmd')),
    'lefthook бинарь отсутствует в node_modules/.bin (npm ci не выполнен — хук не реален)',
  );
  // ППРОЦ1 карантин flaky: реестр существует, записи валидны и не просрочены.
  const quarantine = JSON.parse(
    readIf(path.join(exeRoot, app, 'tools', 'flaky-quarantine230.json')) || 'null',
  );
  need(!!quarantine && Array.isArray(quarantine.quarantine), 'нет реестра карантина flaky');
  if (quarantine && Array.isArray(quarantine.quarantine)) {
    const health = testSuiteHealth(
      { total: 1, failed: 0, flaky: 0, quarantine: quarantine.quarantine },
      { minTests: 0, minTestsReason: 'checkTree проверяет только реестр карантина, не набор' },
    );
    for (const f of health.failures) failures.push('flaky-quarantine230: ' + f);
  }
  // ППРОЦ8 Libyears/EOL: реестр прямых зависимостей без дрейфа от
  // package.json; даты либо все заполнены (тогда libyears гейтит),
  // либо честно null (ночной аудит), частичное заполнение — красный.
  const registry = JSON.parse(
    readIf(path.join(exeRoot, app, 'tools', 'deps-registry230.json')) || 'null',
  );
  need(!!registry && Array.isArray(registry.deps), 'нет реестра зависимостей deps-registry230');
  if (registry && Array.isArray(registry.deps)) {
    const direct = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const regNames = registry.deps.map((d) => d.name).sort();
    need(
      JSON.stringify(regNames) === JSON.stringify(Object.keys(direct).sort()),
      'deps-registry230: имена расходятся с прямыми зависимостями package.json (дрейф реестра)',
    );
    for (const d of registry.deps) {
      need(
        direct[d.name] === d.version,
        'deps-registry230: версия ' +
          d.name +
          ' ' +
          d.version +
          ' != package.json ' +
          direct[d.name],
      );
    }
    const dated = registry.deps.filter((d) => d.currentDate || d.latestDate);
    need(
      dated.length === 0 || dated.length === registry.deps.length,
      'deps-registry230: даты заполнены частично (' +
        dated.length +
        '/' +
        registry.deps.length +
        ')',
    );
    if (dated.length === registry.deps.length && registry.deps.length > 0) {
      const ly = libyears(registry.deps, { budgetYears: registry.budgetYears });
      for (const f of ly.failures) failures.push('libyears: ' + f);
    }
  }
  // ППРОЦ8 support mining + bus-factor: реестры гейтятся, не только функции.
  const registries = JSON.parse(
    readIf(path.join(exeRoot, app, 'tools', 'process-registries230.json')) || 'null',
  );
  need(!!registries, 'нет process-registries230 (support/bus-factor)');
  if (registries) {
    for (const f of busFactor(registries.systems).failures) failures.push('bus-factor: ' + f);
    for (const f of supportMining(registries.support).failures)
      failures.push('support-mining: ' + f);
  }
  for (const f of CI.checkTreeExtra(exeRoot, webRoot)) failures.push(f);
  return { ok: failures.length === 0, failures };
}

function main(argv) {
  const mode = argv[2];
  if (mode === '--check-tree') {
    const exeRoot = path.resolve(__dirname, '..', '..');
    const webRoot = path.resolve(exeRoot, '..', 'blitz-stats-web');
    const r = checkTree(exeRoot, fs.existsSync(webRoot) ? webRoot : null);
    if (!r.ok) {
      console.error('[process-gates] FAIL:\n' + r.failures.join('\n'));
      process.exit(1);
    }
    console.log('[process-gates] OK: конфиги ППРОЦ1/6/8, ПSKILL6/9 на месте');
    return;
  }
  if (mode === '--stryker-break') {
    const file = argv[3];
    const raw = file ? readIf(file) : null;
    if (!raw) {
      console.error(
        '[process-gates] SKIP: нет mutation.json — ночной замер не выполнен, break не ставится',
      );
      process.exit(3);
    }
    const r = proposedBreak(JSON.parse(raw));
    if (!r.ok) {
      console.error('[process-gates] FAIL: ' + r.failures.join('; '));
      process.exit(1);
    }
    console.log(
      '[process-gates] замер: score=' +
        r.score +
        '% мутантов=' +
        r.total +
        ' -> break=' +
        r.break +
        ' (поставить в stryker.config.json, дальше только вверх)',
    );
    return;
  }
  if (mode === '--libyears') {
    const raw = argv[3] ? readIf(argv[3]) : null;
    if (!raw) {
      console.error('[process-gates] SKIP: нет реестра дат зависимостей — libyears не доказан');
      process.exit(3);
    }
    const reg = JSON.parse(raw);
    const r = libyears(reg.deps, { budgetYears: reg.budgetYears });
    if (r.ok) console.log('[process-gates] libyears=' + r.totalYears);
    if (!r.ok) {
      console.error('[process-gates] FAIL:\n' + r.failures.join('\n'));
      process.exit(1);
    }
    return;
  }
  if (mode === '--change-size') {
    // stdin: git diff --numstat; --warn-only для push в main
    // (уже слито: риск виден, но не блокирует задним числом).
    const warnOnly = argv.includes('--warn-only');
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => {
      input += c;
    });
    process.stdin.on('end', () => {
      const r = changeSizeRisk(CI.parseNumstat(input));
      console.log(
        '[process-gates] change-size level=' +
          r.level +
          ' score=' +
          r.score +
          ' hot=' +
          (r.hotFiles.join(',') || 'нет'),
      );
      if (!r.ok && !warnOnly) {
        console.error('[process-gates] FAIL: ' + r.failures.join('; '));
        process.exit(1);
      }
    });
    return;
  }
  if (mode === '--test-health') {
    // TAP-файл прогона: total/failed из сводки, flaky при
    // retries=0 не маскируется (падение = failed), карантин —
    // из реестра. Нет сводки = красный, не выдуманный ноль.
    const tap = argv[3] ? readIf(argv[3]) : null;
    if (!tap) {
      console.error('[process-gates] SKIP: нет TAP прогона — test health не доказан');
      process.exit(3);
    }
    const num = (k) => {
      const m = [...tap.matchAll(new RegExp('^# ' + k + ' (\\d+)$', 'gm'))].pop();
      return m ? Number(m[1]) : null;
    };
    const quarantine = JSON.parse(
      readIf(path.join(__dirname, 'flaky-quarantine230.json')) || '{"quarantine":[]}',
    );
    const r = testSuiteHealth({
      total: num('tests'),
      failed: num('fail'),
      flaky: 0,
      quarantine: quarantine.quarantine,
    });
    if (!r.ok) {
      console.error('[process-gates] FAIL test-health:\n' + r.failures.join('\n'));
      process.exit(1);
    }
    console.log('[process-gates] test-health OK: total=' + num('tests') + ' failed=0 retries=0');
    return;
  }
  console.error(
    'usage: process-gates230.cjs --check-tree | --stryker-break <mutation.json> | --libyears <registry.json> | --change-size [--warn-only] | --test-health <unit.tap>',
  );
  process.exit(2);
}

// Экспорты до main: process-ci230.cjs лениво требует isDate обратно (цикл),
// при запуске как main модуль ещё не дошёл бы до module.exports (234, gate/all).
module.exports = {
  isDate,
  libyears,
  testSuiteHealth,
  changeSizeRisk,
  supportMining,
  busFactor,
  hostImpact,
  strykerScore,
  proposedBreak,
  checkTree,
  appDirName,
  HOST_IMPACT_CEILING,
};

if (require.main === module) main(process.argv);
