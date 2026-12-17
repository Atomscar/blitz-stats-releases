// process-ci230.cjs — волна A15 (2.3.0): связка процессных гейтов
// с CI, чтобы ПSKILL6/ППРОЦ1/6/8 не жили только в lefthook и
// документах. Чистые функции + checkTreeExtra (вызывает
// process-gates230 checkTree) + CLI ночного заполнения libyears
// из публичного реестра npm (бесплатно, без ключей и секретов).
// SKIP/пусто/неизвестно здесь никогда не зелёное.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DAY = 86400000;

function readIf(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (_e) {
    return null;
  }
}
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

// --- ПSKILL6: синхронизация gate/all с вердиктом -----------------
// needs: [a, b] итоговой джобы обязан совпадать с EXPECTED_JOBS
// вердикта; дрейф в любую сторону = красный, а не тихий пропуск.
function parseNeeds(yaml) {
  const m = String(yaml || '').match(/^\s+needs:\s*\[([^\]]*)\]/m);
  if (!m) return null;
  return m[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
function parseExpected(verdictSrc) {
  const m = String(verdictSrc || '').match(/EXPECTED_JOBS\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
function gateAllSync(yaml, verdictSrc, label) {
  const failures = [];
  const needs = parseNeeds(yaml);
  const expected = parseExpected(verdictSrc);
  if (!needs || needs.length === 0) failures.push(label + ': needs итоговой джобы не найден');
  if (!expected || expected.length === 0)
    failures.push(label + ': EXPECTED_JOBS вердикта не найден');
  if (needs && expected) {
    const a = [...needs].sort();
    const b = [...expected].sort();
    if (JSON.stringify(a) !== JSON.stringify(b))
      failures.push(
        label + ': needs [' + needs.join(',') + '] != EXPECTED_JOBS [' + expected.join(',') + ']',
      );
    if (new Set(needs).size !== needs.length) failures.push(label + ': дубли в needs');
  }
  if (!/merge_group:/.test(yaml || '')) failures.push(label + ': нет merge_group');
  if (/^\s+paths(-ignore)?:/m.test(yaml || ''))
    failures.push(label + ': paths-фильтр обходит required check');
  if (!/if:\s*always\(\)/.test(yaml || ''))
    failures.push(label + ': итоговая джоба без if: always() — skipped спрячется');
  if (/continue-on-error:\s*true/.test(yaml || ''))
    failures.push(label + ': continue-on-error в gate/all — false-green');
  if (!/name:\s*gate\/all/.test(yaml || '')) failures.push(label + ': нет стабильного имени');
  return failures;
}
// Reusable-гейт обязан принимать workflow_call, иначе gate/all
// в CI упадёт/пропустится, а локально всё «зелёное».
function reusableFailures(yaml, label) {
  return /^\s+workflow_call:/m.test(yaml || '')
    ? []
    : [label + ': нет workflow_call — gate/all не сможет вызвать гейт'];
}

// --- ППРОЦ8: change-size из git diff --numstat -------------------
// Строки "added\tdeleted\tpath"; бинарные "-\t-\tpath" считаются
// файлом без строк, но не теряются.
function parseNumstat(text) {
  const files = [];
  let added = 0;
  let deleted = 0;
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const a = Number(parts[0]);
    const d = Number(parts[1]);
    if (Number.isFinite(a)) added += a;
    if (Number.isFinite(d)) deleted += d;
    files.push(parts.slice(2).join('\t'));
  }
  return { files, added, deleted };
}

// --- ППРОЦ1: CSP inline-ратчет -----------------------------------
// unsafe-inline в enforcing допустим только пока инлайн реально
// есть и не растёт выше baseline; инлайн убрали — unsafe-inline
// обязан уйти из политики, иначе красный.
function cspInline(html) {
  const text = String(html || '');
  const scripts = [...text.matchAll(/<script\b([^>]*)>/gi)];
  const inlineScripts = scripts.filter(
    (s) => !/\bsrc\s*=/i.test(s[1]) && !/ld\+json/i.test(s[1]),
  ).length; // П25CQ-PZ06 JSON-LD не исполняется
  // П25DB-RG03: обработчики считаются только в разметке вне
  // script-блоков: const onVis = внутри скрипта — не on*= атрибут,
  // иначе ратчет ложно красный и гейт значений тонет в шуме.
  const markup = text.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  const handlers = [...markup.matchAll(/\son[a-z]+\s*=/gi)].length;
  return { inlineScripts, handlers, total: inlineScripts + handlers };
}
function cspRatchet(headers, html, baseline) {
  const failures = [];
  const counts = cspInline(html);
  const enforcing = String(headers || '')
    .split('\n')
    .filter((l) => /^\s*Content-Security-Policy:/.test(l));
  const main = enforcing.find((l) => /script-src 'self'/.test(l)) || '';
  if (!main) failures.push('CSP: главная enforcing-политика script-src self не найдена');
  if (/unsafe-eval/.test(main)) failures.push('CSP: unsafe-eval запрещён');
  if (!baseline || !Number.isFinite(baseline.inlineTotalMax))
    failures.push('CSP: нет baseline inlineTotalMax — ратчет не доказан');
  else if (counts.total > baseline.inlineTotalMax)
    failures.push('CSP: инлайн вырос ' + counts.total + ' > baseline ' + baseline.inlineTotalMax);
  const hasUnsafeInline = /script-src[^;]*'unsafe-inline'/.test(main);
  if (counts.total === 0 && hasUnsafeInline)
    failures.push('CSP: инлайна нет, а unsafe-inline остался — убрать из enforcing');
  // П25CQ-PZ06: inline-скрипты покрыты sha256-хэшами (проверка значений —
  // tools/csp-hash230.cjs), обработчики on*= хэшем не покрываются.
  const hashCount = (main.match(/'sha256-/g) || []).length;
  if (counts.handlers > 0 && !hasUnsafeInline)
    failures.push('CSP: inline-обработчики есть, unsafe-inline нет — enforcing сломает страницу');
  if (counts.inlineScripts > 0 && !hasUnsafeInline && hashCount < counts.inlineScripts)
    failures.push(
      'CSP: inline-скриптов ' +
        counts.inlineScripts +
        ', sha256-хэшей ' +
        hashCount +
        ' — пересчёт node tools/csp-hash230.cjs --write',
    );
  const strict = String(headers || '')
    .split('\n')
    .find((l) => /Content-Security-Policy-Report-Only:/.test(l) && /script-src 'self'/.test(l));
  // DH0224D17: строгий enforcing без script unsafe-inline — путь снятия
  // уже пройден (П26EE-UH04 дубли Report-Only убраны), Report-Only не нужна.
  const enforcingStrict = main && !/script-src[^;]*'unsafe-inline'/.test(main);
  if (
    counts.total > 0 &&
    !enforcingStrict &&
    (!strict || /script-src[^;]*'unsafe-inline'/.test(strict))
  )
    failures.push('CSP: нет строгой Report-Only без unsafe-inline (путь снятия)');
  return { ok: failures.length === 0, counts, failures };
}

// --- ППРОЦ8: libyears из реестра npm -----------------------------
// npmDoc: ответ registry.npmjs.org/<pkg> (поле time: версия->дата,
// dist-tags.latest). Даты не выдумываются: нет версии в time =
// красный, а не подстановка сегодняшней даты. EOL npm не даёт —
// поле eol реестра сохраняется как есть (ручной/ночной аудит).
function libyearsFromNpm(registry, npmDocs) {
  const failures = [];
  if (!registry || !Array.isArray(registry.deps) || registry.deps.length === 0)
    return { ok: false, registry: null, failures: ['реестр зависимостей пуст'] };
  const deps = registry.deps.map((d) => {
    const doc = npmDocs ? npmDocs[d.name] : null;
    const current = String(d.version || '').replace(/^[\^~]/, '');
    const latest = doc?.['dist-tags']?.latest;
    const currentDate = doc?.time?.[current];
    const latestDate = latest ? doc?.time?.[latest] : null;
    if (!isDate(currentDate) || !isDate(latestDate)) {
      failures.push(d.name + ': нет дат current/latest в реестре npm — libyears не считается');
      return { ...d };
    }
    return {
      ...d,
      currentDate: currentDate.slice(0, 10),
      latestDate: latestDate.slice(0, 10),
      latestVersion: latest,
    };
  });
  return {
    ok: failures.length === 0,
    registry: { ...registry, deps, filledAt: new Date().toISOString().slice(0, 10) },
    failures,
  };
}

// --- ППРОЦ6/8: PRR, naive-user, bus-drill, support-review --------
// Честный статус вместо вакуума: пустой support/rounds допустим
// только с датой ревью и явной пометкой «не выполнен», а не как
// молчаливое «всё хорошо».
function registriesExtra(reg, opts) {
  const failures = [];
  const now = opts?.now === undefined ? Date.now() : opts.now;
  if (!reg || typeof reg !== 'object') return ['process-registries230: нет реестра'];
  if (!isDate(reg.reviewedAt)) failures.push('реестры: нет reviewedAt — ревью не доказано');
  else if (Date.parse(reg.reviewedAt) > now + DAY)
    failures.push('реестры: reviewedAt из будущего — опечатка в годе не отключает гейт свежести'); // ПDH1849D16-ZGY08
  else if (now - Date.parse(reg.reviewedAt) > 45 * DAY)
    failures.push('реестры: reviewedAt старше 45 дней — support/bus/PRR ревью просрочено');
  if (!Array.isArray(reg.prr) || reg.prr.length === 0) failures.push('PRR: нет пунктов');
  for (const item of reg.prr || []) {
    if (!item?.id || !item.owner || !item.gateRef)
      failures.push('PRR пункт без id/owner/gateRef: ' + String(item?.id));
  }
  const naive = reg.naiveUser;
  if (!naive || !Array.isArray(naive.rounds)) failures.push('naive-user: нет реестра раундов');
  else if (naive.rounds.length === 0 && !/не выполнен/.test(String(naive.status || '')))
    failures.push('naive-user: раундов нет, но статус не называет это невыполненным');
  for (const round of naive?.rounds || []) {
    if (!isDate(round.date) || !round.facilitator || !Array.isArray(round.findings))
      failures.push('naive-user раунд без даты/ведущего/находок');
  }
  const drill = reg.busDrill;
  if (!drill) failures.push('bus-factor: нет статуса drill');
  else if (!isDate(drill.lastDrill) && !/не выполнен/.test(String(drill.status || '')))
    failures.push('bus-factor drill: даты нет, но статус не называет drill невыполненным');
  const sb = reg.strykerBreak;
  if (!sb || typeof sb.pending !== 'boolean')
    failures.push('Stryker break: нет явного статуса pending в реестре');
  return failures;
}

// --- П28MV28DH-MV01/MV06: engines против lock и пинов Node -------
// engine-strict=true: npm ci отказывает, если текущий Node вне
// engines любого пакета lock. Пин релиза 22.14.0 при @babel
// ^22.18.0 и web engines >=22 при lighthouse >=22.19 — один класс:
// объявленный минимум и точные пины обязаны удовлетворять ВСЕМ
// диапазонам lock, иначе сборка красная только в CI/у разработчика.
function parseVer(s) {
  const m = String(s || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
}
function cmpVer(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}
function satisfiesNodeRange(range, ver) {
  const text = String(range || '').trim();
  if (!text || text === '*') return true;
  return text.split('||').some((part) =>
    part
      .replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .every((tok) => {
        const m = tok.match(
          /^(>=|<=|>|<|=|\^|~)?v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/,
        );
        if (!m) return false;
        const op = m[1] || '';
        const raw = [m[2], m[3], m[4]];
        const wild = raw.findIndex((x) => x === undefined || /[xX*]/.test(x));
        const base = raw.map((x) => (x === undefined || /[xX*]/.test(x) ? 0 : Number(x)));
        if (op === '^' || op === '~') {
          if (cmpVer(ver, base) < 0) return false;
          const ceil =
            op === '^' && base[0] === 0 && base[1] === 0
              ? [0, 0, base[2] + 1] // ПDH1849D16-ZGY05 ^0.0.5 — только ровно 0.0.5
              : op === '~' || base[0] === 0
                ? [base[0], base[1] + 1, 0]
                : [base[0] + 1, 0, 0];
          return cmpVer(ver, ceil) < 0;
        }
        if (!op || op === '=') {
          if (wild === -1) return cmpVer(ver, base) === 0;
          if (wild === 0) return true;
          const ceil = wild === 1 ? [base[0] + 1, 0, 0] : [base[0], base[1] + 1, 0];
          return cmpVer(ver, base) >= 0 && cmpVer(ver, ceil) < 0;
        }
        const c = cmpVer(ver, base);
        return op === '>=' ? c >= 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c < 0;
      }),
  );
}
function enginesFailuresFor(label, root, pkgDir, workflowRoot) {
  const failures = [];
  const pkg = JSON.parse(readIf(path.join(pkgDir, 'package.json')) || 'null');
  const lock = JSON.parse(readIf(path.join(pkgDir, 'package-lock.json')) || 'null');
  if (!pkg || !lock?.packages) return [label + ': package.json/package-lock.json не читаются'];
  const declared = String(pkg.engines?.node || '');
  const floor = parseVer(declared);
  if (!declared || !floor) return [label + ': engines.node не объявлен'];
  const lockRoot = lock.packages['']?.engines?.node;
  if (lockRoot !== declared)
    failures.push(label + ': lock engines.node ' + lockRoot + ' != package.json ' + declared);
  const ranges = [];
  for (const [p, meta] of Object.entries(lock.packages)) {
    const r = meta?.engines?.node;
    if (p && r) ranges.push([p, r]);
  }
  const checkVer = (what, ver) => {
    if (!satisfiesNodeRange(declared, ver))
      failures.push(label + ': ' + what + ' ' + ver.join('.') + ' вне engines ' + declared);
    for (const [p, r] of ranges)
      if (!satisfiesNodeRange(r, ver))
        failures.push(
          label + ': ' + what + ' ' + ver.join('.') + ' вне engines ' + p + ' (' + r + ')',
        );
  };
  checkVer('минимум engines', floor);
  const nvmrc = parseVer(readIf(path.join(pkgDir, '.nvmrc')) || readIf(path.join(root, '.nvmrc')));
  if (nvmrc) checkVer('.nvmrc', nvmrc);
  const wfDir = path.join(workflowRoot, '.github', 'workflows');
  let wfFiles = [];
  try {
    wfFiles = fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml'));
  } catch (e) {
    failures.push(label + ': workflows не читаются: ' + String(e?.message || e));
  }
  for (const f of wfFiles) {
    const text = readIf(path.join(wfDir, f)) || '';
    // ПDH1849D16-ZGY05: любой node-version обязан быть точным пином
    // x.y.z — мажорный "24" плавает и engines не доказывает.
    for (const m of text.matchAll(/node-version:\s*["']?([^\s"'#]+)["']?/g)) {
      if (/^\d+\.\d+\.\d+$/.test(m[1])) checkVer(f + ' node-version', parseVer(m[1]));
      else failures.push(label + ': ' + f + ' node-version "' + m[1] + '" — не точный пин x.y.z');
    }
  }
  return failures;
}
function enginesFailures(exeRoot, app, webRoot) {
  const failures = enginesFailuresFor('exe', exeRoot, path.join(exeRoot, app), exeRoot);
  if (webRoot) failures.push(...enginesFailuresFor('web', webRoot, webRoot, webRoot));
  return failures;
}

// --- расширение checkTree ----------------------------------------

// Layout дерева: exe-v2 — приложение в src-build/, releases-репо — в src/.
// Один и тот же инструмент обязан работать в обоих, иначе gate/all process
// красный по построению в releases-layout (блокер фазы 16 поименно).
function appDirName(root) {
  if (fs.existsSync(path.join(root, 'src-build', 'package.json'))) return 'src-build';
  if (fs.existsSync(path.join(root, 'src', 'package.json'))) return 'src';
  return 'src-build';
}

function checkTreeExtra(exeRoot, webRoot) {
  const app = appDirName(exeRoot);
  const failures = [];
  const need = (cond, msg) => {
    if (!cond) failures.push(msg);
  };
  const wf = (root, name) => readIf(path.join(root, '.github', 'workflows', name)) || '';
  // ПSKILL6 exe: синхронизация + process-гейт внутри gate/all.
  const gateAll = wf(exeRoot, 'gate-all.yml');
  const verdict = readIf(path.join(exeRoot, app, 'tools', 'gate-all-verdict.cjs')) || '';
  failures.push(...gateAllSync(gateAll, verdict, 'exe gate/all'));
  need(
    /process-gates230\.cjs --check-tree/.test(gateAll),
    'exe gate/all: process-гейт не подключён к CI (только lefthook = false-green)',
  );
  need(/--change-size/.test(gateAll), 'exe gate/all: change-size риск не подключён');
  need(/lefthook validate/.test(gateAll), 'exe gate/all: lefthook validate не подключён');
  for (const name of [
    'unit-tests.yml',
    'security.yml',
    'semgrep.yml',
    'workflow-hardening.yml',
    'fuses-readback.yml',
    'mutation.yml',
    'buyer-audit.yml', // П25CR-QE09 все члены gate/all
    'code-quality.yml',
  ]) {
    failures.push(...reusableFailures(wf(exeRoot, name), 'exe ' + name));
  }
  // ППРОЦ1: lefthook реально — staged-пути от корня, без обхода.
  const lefthook = readIf(path.join(exeRoot, 'lefthook.yml')) || '';
  need(
    !/cd (src-build|src) && \.\/node_modules\/\.bin\/biome check \{staged_files\}/.test(lefthook),
    'lefthook: biome staged_files из каталога приложения — пути от корня не сойдутся',
  );
  need(!/--no-verify|LEFTHOOK=0|skip:\s*true/.test(lefthook), 'lefthook: обход хуков в конфиге');
  // ППРОЦ1: Stryker break — null только с pending-статусом и
  // красным ночным гейтом; число — в диапазоне и pending снят.
  const strykerCfg = JSON.parse(
    readIf(path.join(exeRoot, app, 'tools', 'stryker.config.json')) || '{}',
  );
  const brk = strykerCfg.thresholds?.break;
  const registries = JSON.parse(
    readIf(path.join(exeRoot, app, 'tools', 'process-registries230.json')) || 'null',
  );
  failures.push(...registriesExtra(registries, {}));
  if (brk === null) {
    need(
      registries?.strykerBreak?.pending === true,
      'Stryker break=null без pending-статуса в реестре',
    );
    need(
      /break=null после ночного замера/.test(wf(exeRoot, 'mutation.yml')),
      'mutation.yml: ночной замер с break=null не красный',
    );
  } else {
    need(
      Number.isFinite(brk) && brk >= 0 && brk <= 100,
      'Stryker break не число 0..100: ' + String(brk),
    );
    need(
      registries?.strykerBreak?.pending === false,
      'Stryker break поставлен, а pending в реестре не снят',
    );
  }
  need(
    !/npx -y @stryker/.test(JSON.stringify(strykerCfg)),
    'stryker.config: запуск через npx -y, а не из devDeps',
  );
  // ППРОЦ8: ночной libyears реально запланирован, без пуша.
  const nightly = wf(exeRoot, 'process-nightly.yml');
  need(/schedule:/.test(nightly), 'process-nightly: нет schedule (libyears не заполнится)');
  need(/--fill-libyears/.test(nightly), 'process-nightly: нет заполнения дат libyears');
  need(/--libyears/.test(nightly), 'process-nightly: libyears не гейтит после заполнения');
  need(!/git push|contents: write/.test(nightly), 'process-nightly: пуш/запись запрещены');
  // ППРОЦ8: test-health подключён к unit-джобе.
  need(
    /--test-health/.test(wf(exeRoot, 'unit-tests.yml')),
    'unit-tests: test-suite health не подключён к TAP прогона',
  );
  // Web: свой gate/all синхронизирован, process-джоба и CSP-ратчет.
  if (webRoot) {
    const webGate = wf(webRoot, 'gate-all.yml');
    const webVerdict = readIf(path.join(webRoot, 'tools', 'gate-all-verdict.cjs')) || '';
    failures.push(...gateAllSync(webGate, webVerdict, 'web gate/all'));
    need(/process-web230\.cjs/.test(webGate), 'web gate/all: process/CSP-гейт не подключён к CI');
    const reusableWeb = [
      'ci-web.yml',
      'security.yml',
      'semgrep.yml',
      'workflow-hardening.yml',
      'gitleaks.yml',
      'perf.yml', // ПDH1849D16-ZGY04 все члены web gate/all
      'playwright.yml',
      'supply-chain.yml',
    ];
    // ПDH1849D16-ZGY04: список не отстаёт — члены выводятся из gate-all.
    for (const m of webGate.matchAll(/uses:\s*\.\/\.github\/workflows\/([\w.-]+\.yml)/g))
      if (!reusableWeb.includes(m[1])) reusableWeb.push(m[1]);
    for (const name of reusableWeb) {
      failures.push(...reusableFailures(wf(webRoot, name), 'web ' + name));
    }
    const baseline = JSON.parse(
      readIf(path.join(webRoot, 'tools', 'csp-inline-baseline230.json')) || 'null',
    );
    const ratchet = cspRatchet(
      readIf(path.join(webRoot, '_headers')) || '',
      readIf(path.join(webRoot, 'index.html')) || '',
      baseline,
    );
    for (const f of ratchet.failures) failures.push('web ' + f);
    // П25DB-RG03: значения хэшей web _headers, не только количество.
    try {
      const webCspHash = require(path.join(webRoot, 'tools', 'csp-hash230.cjs')); // csp-hash230 require значений web
      for (const f of webCspHash.processHeaders(readIf(path.join(webRoot, '_headers')) || '', false)
        .failures)
        failures.push('web CSP hash: ' + f);
    } catch (e) {
      failures.push(
        'web CSP hash: проверка значений недоступна: ' + String(e && e.message ? e.message : e),
      );
    }
  }
  // П28MV28DH-MV01/MV06: engines/пины Node против всех диапазонов lock.
  failures.push(...enginesFailures(exeRoot, app, webRoot));
  if (webRoot) {
    // П28MV28DH-MV04: кэш vercel-зеркала равен _headers (не только CSP).
    try {
      const webCspHash = require(path.join(webRoot, 'tools', 'csp-hash230.cjs'));
      for (const f of webCspHash.processVercel(
        readIf(path.join(webRoot, 'vercel.json')) || '',
        false,
        readIf(path.join(webRoot, '_headers')) || '',
      ).failures)
        failures.push('web vercel: ' + f);
    } catch (e) {
      failures.push(
        'web vercel: проверка зеркала недоступна: ' + String(e && e.message ? e.message : e),
      );
    }
    // П28MV28DH-MV05: husky-хуки исполняемы, иначе git молча их не зовёт.
    if (process.platform !== 'win32') {
      const huskyDir = path.join(webRoot, '.husky');
      let hooks = [];
      try {
        hooks = fs.readdirSync(huskyDir).filter((f) => !f.startsWith('_'));
      } catch (e) {
        failures.push('web .husky не читается: ' + String(e?.message || e));
      }
      if (!hooks.length) failures.push('web .husky: хуков нет — проверка слепа');
      for (const h of hooks)
        need(
          (fs.statSync(path.join(huskyDir, h)).mode & 0o111) !== 0,
          'web .husky/' + h + ' не исполняемый — git его не запустит',
        );
    }
  }
  // П25DB-RG03: значения хэшей exe renderer в process-гейте CI.
  try {
    const exeCspHash = require(path.join(exeRoot, app, 'tools', 'csp-hash230.cjs')); // csp-hash230 require значений exe
    for (const f of ['renderer/index.html', 'renderer/toast.html']) {
      const html = readIf(path.join(exeRoot, app, f));
      if (html == null || !exeCspHash.processHtml(html, false).ok)
        failures.push(
          'exe CSP hash: устаревший хэш ' + f + ' — node tools/csp-hash230.cjs --write',
        );
    }
  } catch (e) {
    failures.push(
      'exe CSP hash: проверка значений недоступна: ' + String(e && e.message ? e.message : e),
    );
  }
  return failures;
}

// --- CLI: ночное заполнение libyears -----------------------------
async function fillLibyearsCli(registryPath, outPath) {
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  const docs = {};
  for (const dep of registry.deps) {
    const url = 'https://registry.npmjs.org/' + encodeURIComponent(dep.name);
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(dep.name + ': реестр npm HTTP ' + res.status);
    docs[dep.name] = await res.json();
  }
  const r = libyearsFromNpm(registry, docs);
  if (!r.ok) {
    console.error('[process-ci] FAIL:\n' + r.failures.join('\n'));
    process.exit(1);
  }
  fs.writeFileSync(outPath, JSON.stringify(r.registry, null, 2) + '\n');
  console.log('[process-ci] libyears даты заполнены: ' + outPath);
}

if (require.main === module) {
  const mode = process.argv[2];
  if (mode === '--fill-libyears') {
    fillLibyearsCli(process.argv[3], process.argv[4]).catch((e) => {
      console.error('[process-ci] FAIL: ' + String(e?.message || e));
      process.exit(1);
    });
  } else {
    console.error('usage: process-ci230.cjs --fill-libyears <registry.json> <out.json>');
    process.exit(2);
  }
}

module.exports = {
  isDate,
  readIf,
  parseNeeds,
  parseExpected,
  gateAllSync,
  reusableFailures,
  parseNumstat,
  cspInline,
  cspRatchet,
  libyearsFromNpm,
  registriesExtra,
  satisfiesNodeRange,
  enginesFailures,
  checkTreeExtra,
  appDirName,
};
