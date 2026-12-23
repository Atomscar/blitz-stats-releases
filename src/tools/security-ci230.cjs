'use strict';
// security-ci230.cjs — вердикты домена A-security-CI (2.3.0):
// ПСЕК8 (Scorecard weekly / Harden-Runner audit релизных workflow /
// poutine nightly), ПСЕК10 (ScanCode по vendor+assets, OpenVEX,
// привязанный к SBOM), ПSKILL6 (gate/all: merge_group, без paths,
// skipped не зелёный), ПSKILL9 (attestation verify с пином signer
// workflow и predicate до канала), ПСЕК4 (TruffleHog пин+checksum
// nightly и перед каналом, распаковка asar/NSIS перед сканом).
// Чистые функции + CLI; SKIP нет: нет входа/битый вход = FAIL.
// CLI:
//   node tools/security-ci230.cjs scancode <scancode.json>
//   node tools/security-ci230.cjs openvex <.github/openvex.json> [sbom.cdx.json]
//   node tools/security-ci230.cjs ci-runtime <корень репозитория>
const fs = require('node:fs');
const path = require('node:path');

// --- ПСЕК10: ScanCode ---
// Copyleft-токен в выражении: gpl/agpl, но не lgpl. Выражение вида
// "lgpl-2.1 AND gpl-3.0" обязано падать (старый inline-чек с
// условием "нет lgpl" его пропускал). Пустой скан = FAIL, не PASS.
function isCopyleftExpression(expr) {
  const tokens = String(expr || '')
    .toLowerCase()
    .split(/[^a-z0-9.+-]+/)
    .filter(Boolean);
  return tokens.some((t) => /^(a?gpl)(-|$)/.test(t) || t === 'gpl' || t === 'agpl');
}
// Фаза 32, решение владельца 17 Dec 2026: whitelist ровно одного
// файла и выражения. src-build/assets/offline/README.md — собственная
// опись офлайн-ассетов; ScanCode прочитал раздел «Лицензии и
// атрибуция»: код BlitzKit (AGPL-3.0) не копировался, взяты только
// данные/картинки; CC BY-SA 3.0 — лицензия текста вики. Атрибуция:
// THIRD-PARTY-NOTICES.md и assets/ATTRIBUTION.md. Любой другой файл
// или выражение, scan_errors и пустой скан остаются FAIL.
const SCANCODE_WHITELIST = [
  {
    pathSuffix: 'src-build/assets/offline/README.md',
    tokens: ['agpl-3.0', 'agpl-3.0-plus', 'cc-by-sa-3.0'],
  },
];
function isScancodeWhitelisted(filePath, expr) {
  const p = String(filePath || '')
    .split('\\')
    .join('/');
  const tokens = new Set(
    String(expr || '')
      .toLowerCase()
      .split(/[^a-z0-9.+-]+/)
      .filter((t) => t && t !== 'and' && t !== 'or' && t !== 'with'),
  );
  return SCANCODE_WHITELIST.some(
    (w) =>
      p.endsWith(w.pathSuffix) &&
      tokens.size === w.tokens.length &&
      w.tokens.every((t) => tokens.has(t)),
  );
}
function scancodeVerdict(data) {
  const problems = [];
  const files = data && Array.isArray(data.files) ? data.files : null;
  if (!files) return { ok: false, problems: ['scancode: нет массива files в отчёте'] };
  if (!files.length) problems.push('scancode: 0 файлов — скан пуст, SKIP не зелёный');
  // ФF-230: ошибки скана (header/files) и 0 выражений при файлах —
  // не PASS: инструмент мог не прочитать ничего. SPDX-поля — те же
  // выражения, copyleft в них не прячется за именем поля.
  if (Array.isArray(data.errors) && data.errors.length)
    problems.push('scancode: ошибки в заголовке отчёта: ' + data.errors.length);
  let expressions = 0;
  for (const raw of files) {
    const f = raw && typeof raw === 'object' ? raw : {};
    if (Array.isArray(f.scan_errors) && f.scan_errors.length)
      problems.push('scancode: scan_errors в ' + (f.path || '(без пути)'));
    const rawExprs = []
      .concat(f.license_expressions || [])
      .concat(f.detected_license_expression ? [f.detected_license_expression] : [])
      .concat(f.license_expression_spdx ? [f.license_expression_spdx] : [])
      .concat(f.detected_license_expression_spdx ? [f.detected_license_expression_spdx] : []);
    // Фронт C: SPDX-поле — зеркало того же выражения (AGPL-3.0-only/
    // or-later против agpl-3.0/agpl-3.0-plus), не вторая находка:
    // дедуп по нормализованной форме, FAIL остаётся честным (1 файл).
    const seenExpr = new Set();
    const exprs = rawExprs.filter((e) => {
      const norm = String(e || '')
        .toLowerCase()
        .replace(/(a?gpl-3\.0)-(only|or-later|plus)/g, '$1')
        .replace(/[()]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .sort()
        .join(' ');
      if (seenExpr.has(norm)) return false;
      seenExpr.add(norm);
      return true;
    });
    for (const e of exprs) {
      expressions++;
      if (isCopyleftExpression(e) && !isScancodeWhitelisted(f.path, e)) {
        problems.push('scancode: copyleft ' + e + ' в ' + (f.path || '(без пути)'));
      }
    }
  }
  if (files.length && expressions === 0)
    problems.push('scancode: 0 лицензионных выражений — скан ничего не доказал');
  return { ok: problems.length === 0, problems, files: files.length, expressions };
}

// --- ПСЕК10: OpenVEX, привязанный к SBOM ---
const VEX_STATUSES = ['not_affected', 'affected', 'fixed', 'under_investigation'];
function normPurl(p) {
  return String(p || '').replace(/%40/gi, '@');
}
function openvexVerdict(vex, sbom, now) {
  const problems = [];
  const at = now || new Date();
  if (!vex || typeof vex !== 'object') return { ok: false, problems: ['openvex: не объект'] };
  if (!String(vex['@context'] || '').includes('openvex')) {
    problems.push('openvex: нет @context openvex');
  }
  if (!vex.author) problems.push('openvex: нет author');
  const ts = Date.parse(vex.timestamp || '');
  if (!Number.isFinite(ts)) problems.push('openvex: битый timestamp');
  else if (ts > at.getTime() + 86400000) problems.push('openvex: timestamp из будущего');
  if (!Number.isInteger(vex.version) || vex.version < 1) {
    problems.push('openvex: version должен быть целым >= 1');
  }
  if (!Array.isArray(vex.statements)) {
    problems.push('openvex: statements должен быть массивом (пустой допустим)');
    return { ok: false, problems };
  }
  const sbomPurls = new Set((sbom?.components || []).map((c) => normPurl(c.purl)).filter(Boolean));
  for (const st of vex.statements) {
    const vuln = (st.vulnerability && (st.vulnerability.name || st.vulnerability['@id'])) || '';
    if (!vuln) problems.push('openvex: statement без vulnerability.name/@id');
    if (!VEX_STATUSES.includes(st.status)) {
      problems.push('openvex: ' + vuln + ' — статус вне OpenVEX: ' + String(st.status));
    }
    if (st.status === 'affected' && !st.action_statement) {
      problems.push('openvex: ' + vuln + ' affected без action_statement');
    }
    if (st.status === 'not_affected' && !st.justification && !st.impact_statement) {
      problems.push('openvex: ' + vuln + ' not_affected без justification/impact_statement');
    }
    const review = /Срок пересмотра:\s*(\d{4}-\d{2}-\d{2})/.exec(st.action_statement || '');
    if (st.status === 'affected') {
      if (!review) problems.push('openvex: ' + vuln + ' без срока пересмотра');
      else if (Date.parse(review[1]) < at.getTime()) {
        problems.push('openvex: ' + vuln + ' срок пересмотра истёк ' + review[1]);
      }
    }
    const products = Array.isArray(st.products) ? st.products : [];
    if (!products.length) problems.push('openvex: ' + vuln + ' без products');
    for (const p of products) {
      const id = normPurl(p?.['@id']);
      if (!id.startsWith('pkg:')) problems.push('openvex: ' + vuln + ' product не purl: ' + id);
      // Привязка к SBOM: заявление о пакете, которого в SBOM нет,
      // протухло (версия уехала) — красный, а не декоративный VEX.
      else if (sbom && !sbomPurls.has(id)) {
        problems.push('openvex: ' + id + ' нет в SBOM — заявление протухло');
      }
    }
  }
  return { ok: problems.length === 0, problems, statements: vex.statements.length };
}

// --- ПСЕК4/8, ПSKILL6/9: конфиг workflow ---
function hasShaPin(text, action) {
  return new RegExp(action.replace('/', '\\/') + '@[0-9a-f]{40}').test(text);
}
function ciRuntimeVerdict(wf) {
  // wf: { 'gate-all.yml': text, ... }
  const problems = [];
  const get = (name) => wf[name] || '';
  const extra = get('security-extra-nightly.yml');
  const av = get('av-release-gate.yml');
  const buyer = get('buyer-audit.yml');
  const gate = get('gate-all.yml');
  // ПСЕК8: Scorecard именно weekly (не на каждом nightly/PR).
  if (!hasShaPin(extra, 'ossf/scorecard-action')) problems.push('ПСЕК8: нет Scorecard SHA-пина');
  if (!/github\.event\.schedule == '23 5 \* \* 1'/.test(extra)) {
    problems.push('ПСЕК8: Scorecard не ограничен weekly cron');
  }
  // ПСЕК8: poutine nightly (schedule/dispatch, не PR с write-токеном).
  if (!hasShaPin(extra, 'boostsecurityio/poutine-action')) {
    problems.push('ПСЕК8: нет poutine SHA-пина');
  }
  if (!/poutine:[\s\S]*?if: github\.event_name == 'schedule'/.test(extra)) {
    problems.push('ПСЕК8: poutine не ограничен schedule/dispatch');
  }
  // ПСЕК8: Harden-Runner audit в релизных workflow.
  for (const [name, text] of [
    ['av-release-gate.yml', av],
    ['buyer-audit.yml', buyer],
  ]) {
    if (!hasShaPin(text, 'step-security/harden-runner')) {
      problems.push('ПСЕК8: нет Harden-Runner SHA-пина в ' + name);
    }
    if (!/egress-policy:\s*audit/.test(text)) {
      problems.push('ПСЕК8: Harden-Runner не audit в ' + name);
    }
  }
  // ПСЕК4: TruffleHog пин версии + checksum, nightly и перед каналом,
  // скан распакованного содержимого (asar / NSIS), не только блоба.
  for (const [name, text] of [
    ['security-extra-nightly.yml', extra],
    ['av-release-gate.yml', av],
  ]) {
    if (!/trufflehog\/releases\/download\/v\d+\.\d+\.\d+\//.test(text)) {
      problems.push('ПСЕК4: TruffleHog без пина версии в ' + name);
    }
    if (!/sha256sum --check/.test(text)) {
      problems.push('ПСЕК4: TruffleHog без проверки checksum в ' + name);
    }
    if (!/--no-verification --fail/.test(text)) {
      problems.push('ПСЕК4: TruffleHog не fail-closed без верификации в ' + name);
    }
  }
  if (!/asar extract/.test(extra)) problems.push('ПСЕК4: nightly не распаковывает asar');
  if (!/7z x/.test(av)) problems.push('ПСЕК4: перед каналом NSIS не распаковывается (7z x)');
  // ПСЕК10: ScanCode по assets И vendor, вердикт этим инструментом.
  if (!/scancode[^\n]*(src-build|src)\/assets[^\n]*(src-build|src)\/tools\/vendor/.test(extra)) {
    problems.push('ПСЕК10: ScanCode не покрывает assets+vendor');
  }
  if (!/security-ci230\.cjs scancode/.test(extra)) {
    problems.push('ПСЕК10: вердикт ScanCode не через security-ci230');
  }
  // ПSKILL6: gate/all merge_group, без paths, вердикт-скрипт, always().
  if (!/merge_group:/.test(gate)) problems.push('ПSKILL6: gate/all без merge_group');
  if (/^\s+paths(-ignore)?:/m.test(gate)) {
    problems.push('ПSKILL6: у gate/all есть paths-фильтр (обход гейта)');
  }
  if (!/gate-all-verdict\.cjs/.test(gate) || !/if: always\(\)/.test(gate)) {
    problems.push('ПSKILL6: gate/all без always()+verdict (skipped пройдёт)');
  }
  // ПSKILL9: verify с пином signer workflow, predicate provenance и
  // SBOM, self-hosted запрещены; битая аттестация = красный шаг.
  if (!/gh attestation verify/.test(av)) problems.push('ПSKILL9: нет gh attestation verify');
  if (!/--signer-workflow/.test(av)) problems.push('ПSKILL9: verify без --signer-workflow');
  if (!/--predicate-type "https:\/\/slsa\.dev\/provenance\/v1"/.test(av)) {
    problems.push('ПSKILL9: verify provenance без predicate-type');
  }
  if (!/--predicate-type "https:\/\/cyclonedx\.org\/bom"/.test(av)) {
    problems.push('ПSKILL9: verify SBOM без predicate-type cyclonedx');
  }
  if (!/--deny-self-hosted-runners/.test(av)) {
    problems.push('ПSKILL9: verify без --deny-self-hosted-runners');
  }
  if (!/security-ci230\.cjs openvex/.test(av)) {
    problems.push('ПСЕК10: OpenVEX не проверяется против SBOM перед каналом');
  }
  return { ok: problems.length === 0, problems };
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function main(argv) {
  const cmd = argv[2];
  let verdict;
  if (cmd === 'scancode') {
    if (!argv[3]) throw new Error('scancode требует путь к scancode.json');
    verdict = scancodeVerdict(readJsonFile(argv[3]));
  } else if (cmd === 'openvex') {
    if (!argv[3]) throw new Error('openvex требует путь к openvex.json');
    verdict = openvexVerdict(readJsonFile(argv[3]), argv[4] ? readJsonFile(argv[4]) : null);
  } else if (cmd === 'ci-runtime') {
    const dir = path.join(path.resolve(argv[3] || '.'), '.github', 'workflows');
    const wf = {};
    for (const f of fs
      .readdirSync(dir)
      .filter((n) => /\.ya?ml$/.test(n) /* П23WF234 оба расширения */)) {
      wf[f] = fs.readFileSync(path.join(dir, f), 'utf8');
    }
    verdict = ciRuntimeVerdict(wf);
  } else {
    console.error('usage: security-ci230.cjs scancode|openvex|ci-runtime ...');
    process.exitCode = 2;
    return;
  }
  for (const p of verdict.problems) console.log('FAIL ' + p);
  console.log(
    'security-ci230 ' + cmd + ': ' + (verdict.ok ? 'PASS' : 'FAIL ' + verdict.problems.length),
  );
  if (!verdict.ok) process.exitCode = 1;
}
if (require.main === module) {
  try {
    main(process.argv);
  } catch (err) {
    console.error('[security-ci230] FAIL: ' + err.message);
    process.exitCode = 1;
  }
}
module.exports = {
  isCopyleftExpression,
  isScancodeWhitelisted,
  scancodeVerdict,
  openvexVerdict,
  ciRuntimeVerdict,
};
