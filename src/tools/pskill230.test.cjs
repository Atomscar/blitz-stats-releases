// pskill230.test.cjs — ПSKILL2/3/4/5/6-230 (волна 1, useful-finds
// №823–827): NSIS mutex 183, fuses readback, ast-grep skipped=FAIL,
// Stryker diff/nightly, gate/all без false-green. Синтетика/моки;
// живой Windows/CI — отдельные workflow (fuses-readback, mutation,
// gate-all), здесь проверяется логика и что workflow её зовут.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

// --- ПSKILL2: NSIS mutex ---
test('ПSKILL2: installer.nsi — CreateMutexW, аборт только по 183, install+uninstall', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM installer.nsi сохранён');
  const nsi = buf.toString('utf8');
  assert.ok(nsi.includes('kernel32::CreateMutexW(p 0, i 0, w "$InstallerMutexName") p .r1 ?e'));
  assert.ok(!nsi.includes('CreateMutexA'), 'Unicode-сборка: не CreateMutexA');
  assert.match(
    nsi,
    /\$\{If\} \$InstallerMutexTrusted == 1[\s\S]{0,400}SetErrorLevel 2\s*\n\s*Abort/,
  );
  // П22MX232: ERROR_ACCESS_DENIED — чужой DACL захваченного имени,
  // ведёт к запасному имени, а не к аборту already-running.
  assert.match(nsi, /\$\{ElseIf\} \$0 == 5[\s\S]{0,300}fv_mutex_squatted/);
  const onInit = nsi.indexOf('Function .onInit');
  const macroCall = nsi.indexOf('!insertmacro AcquireInstallerMutex', onInit);
  assert.ok(
    onInit > 0 && macroCall > onInit && macroCall - onInit < 80,
    'mutex — первое в .onInit',
  );
  // mutex — первое в un.onInit; дальше MUI_UNGETLANGUAGE (ПEF-TOPA).
  assert.match(
    nsi,
    /Function un\.onInit\s*\n\s*!insertmacro AcquireInstallerMutex\n[\s\S]{0,300}?!insertmacro MUI_UNGETLANGUAGE\s*\nFunctionEnd/,
  );
  assert.equal((nsi.match(/!insertmacro AcquireInstallerMutex/g) || []).length, 2);
});

// --- ПSKILL5: fuses readback ---
test('ПSKILL5: fuseMismatches — совпадение, откат, мусорный байт, пустой провод', () => {
  const { fuseMismatches, FUSES } = require('./set-fuses.js');
  const good = {};
  for (const [k, v] of Object.entries(FUSES)) good[k] = v ? 0x31 : 0x30;
  assert.deepEqual(fuseMismatches(good), []);
  const rolled = { ...good, 0: 0x31 }; // RunAsNode обратно включён
  assert.match(fuseMismatches(rolled).join(' '), /RunAsNode/);
  assert.ok(fuseMismatches({ ...good, 5: 0x00 }).length > 0, 'неизвестный байт — mismatch');
  assert.ok(fuseMismatches({}).length > 0, 'пустой провод — mismatch');
  assert.ok(fuseMismatches(null).length > 0);
  // @electron/fuses 2.1.3 / Electron 45: провод из 9 fuse + version.
  // WasmTrapHandlers (8) явно включён (wasm-OCR), version='1' — не fuse,
  // чужая версия и неизвестный включённый индекс — mismatch.
  assert.equal(FUSES[8], true, 'WasmTrapHandlers явно true');
  // Фаза 48 (buyer #36/#37): GrantFileProtocolExtraPrivileges (7)
  // обязан быть true — false в Electron 45 даёт ERR_FILE_NOT_FOUND
  // на существующий renderer/index.html внутри app.asar.
  assert.equal(FUSES[7], true, 'GrantFileProtocolExtraPrivileges явно true (фаза 48)');
  assert.equal(FUSES[3], false, 'EnableNodeCliInspectArguments не ослаблен');
  assert.deepEqual(fuseMismatches({ ...good, version: '1' }), []);
  assert.ok(fuseMismatches({ ...good, version: '2' }).length > 0, 'чужая версия провода');
  assert.ok(fuseMismatches({ ...good, 9: 0x31 }).length > 0, 'неизвестный включённый fuse');
  const pkg = JSON.parse(read(path.join(SRC, 'package.json')));
  assert.equal(pkg.devDependencies['@electron/fuses'], '2.1.3');
  assert.equal(pkg.devDependencies['javascript-obfuscator'], '5.12.0');
});

test('ПSKILL5: verifyFuses — мок провода, NSIS-отказ, нет exe; CLI --verify красный', async () => {
  const { verifyFuses, FUSES } = require('./set-fuses.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pskill-fuses-'));
  const exe = path.join(dir, 'Blitz Stats.exe');
  fs.writeFileSync(exe, Buffer.from('MZ fake electron'));
  const good = {};
  for (const [k, v] of Object.entries(FUSES)) good[k] = v ? 0x31 : 0x30;
  const ok = await verifyFuses(exe, async () => good);
  assert.equal(ok.ok, true);
  await assert.rejects(
    () => verifyFuses(exe, async () => ({ ...good, 5: 0x30 })),
    /OnlyLoadAppFromAsar/,
  );
  const nsis = path.join(dir, 'Setup.exe');
  fs.writeFileSync(nsis, Buffer.from('MZ NullsoftInst payload'));
  await assert.rejects(() => verifyFuses(nsis, async () => good), /NSIS/);
  await assert.rejects(() => verifyFuses(path.join(dir, 'nope.exe')), /не найден/);
  const cli = spawnSync(process.execPath, [path.join(__dirname, 'set-fuses.js'), '--verify', exe], {
    encoding: 'utf8',
  });
  assert.notEqual(cli.status, 0, 'CLI --verify на фейковом exe не зелёный');
  const wf = read(path.join(ROOT, '.github', 'workflows', 'fuses-readback.yml'));
  assert.ok(wf.includes('windows-latest') && wf.includes('set-fuses.js --verify'));
});

// --- ПSKILL4: ast-grep skipped = FAIL ---
test('ПSKILL4: parseInspect — skipped файл/правило/отсутствие entity красные', () => {
  const Scan = require('./pstat230-scan.cjs');
  const rules = Scan.astGrepRuleIds();
  assert.deepEqual(rules, [
    'blitz-empty-catch',
    'blitz-eval',
    'blitz-innerhtml-without-esc',
    'blitz-new-function',
  ]);
  const head = rules.map((id) => 'sg: entity|rule|' + id + ': finalSeverity=Error').join('\n');
  const tail =
    '\nsg: summary|file: scannedFileCount=2,skippedFileCount=0' +
    '\nsg: summary|rule: effectiveRuleCount=4,skippedRuleCount=0\n';
  const good =
    head +
    '\nsg: entity|file|a.js: language=JavaScript,appliedRuleCount=4' +
    '\nsg: entity|file|b.js: language=JavaScript,appliedRuleCount=4' +
    tail;
  assert.deepEqual(Scan.parseInspect(good, ['a.js', 'b.js'], rules), []);
  const skipped = good.replace(
    'sg: entity|file|b.js: language=JavaScript,appliedRuleCount=4',
    'sg: entity|file|b.js: skipped=invalidUtf8',
  );
  assert.match(
    Scan.parseInspect(skipped, ['a.js', 'b.js'], rules).join(' '),
    /пропустил файл b\.js/,
  );
  assert.match(
    Scan.parseInspect(good, ['a.js', 'c.js'], rules).join(' '),
    /не сканировался: c\.js/,
  );
  assert.ok(Scan.parseInspect('', ['a.js'], rules).length > 0, 'пустой inspect — не доказано');
  const ruleSkipped = good.replace('skippedRuleCount=0', 'skippedRuleCount=1');
  assert.match(
    Scan.parseInspect(ruleSkipped, ['a.js', 'b.js'], rules).join(' '),
    /skippedRuleCount=1/,
  );
});

test('ПSKILL4: require-engines и Number() ratchet-счётчик', () => {
  const Scan = require('./pstat230-scan.cjs');
  const missing = Scan.runEngines({ semgrep: null, astGrep: null }, { require: ['ast-grep'] });
  assert.match(missing.join(' '), /ast-grep обязателен/);
  assert.deepEqual(
    Scan.runEngines({ semgrep: null, astGrep: null }, {}),
    [],
    'без require — прежний честный SKIP',
  );
  assert.match(
    Scan.runEngines({ semgrep: null, astGrep: null }, { require: ['nope'] }).join(' '),
    /неизвестный движок/,
  );
  const c = Scan.countText(
    'const a = Number(x); const b = Number.isFinite(y); const d = strictNum(z);',
  );
  assert.equal(c.numberCall, 1);
  const baseline = JSON.parse(read(path.join(__dirname, 'pstat230', 'baseline.json')));
  assert.ok(Number.isFinite(baseline.totals.numberCall), 'numberCall в baseline (ratchet)');
  for (const id of Scan.astGrepRuleIds()) {
    const t = read(path.join(__dirname, 'pstat230', 'ast-grep', 'rule-tests', id + '-test.yml'));
    assert.ok(t.includes('id: ' + id) && t.includes('valid:') && t.includes('invalid:'));
  }
  assert.ok(
    read(path.join(__dirname, 'pstat230', 'ast-grep', 'sgconfig.yml')).includes('testConfigs'),
  );
});

// --- ПSKILL3: Stryker diff / nightly ---
test('ПSKILL3: scopedMutate только изменённые из скоупа; отчёт без мутантов красный', () => {
  const S = require('./stryker-diff.cjs');
  const mutate = ['stability.js', 'trend.js', 'integrity.js'];
  assert.deepEqual(S.scopedMutate(['src-build/trend.js', 'README.md'], mutate), ['trend.js']);
  assert.deepEqual(S.scopedMutate(['stability.js'], mutate), ['stability.js']);
  assert.deepEqual(S.scopedMutate(['src-build/main.js'], mutate), []);
  assert.equal(S.reportVerdict(null, null).ok, false);
  assert.equal(S.reportVerdict({ files: {} }, null).ok, false);
  const rep = { files: { 'a.js': { mutants: [{ status: 'Killed' }, { status: 'Survived' }] } } };
  assert.equal(S.reportVerdict(rep, null).score, 50);
  assert.equal(S.reportVerdict(rep, 85).ok, false, 'break гейтит, когда включён');
  const cfg = JSON.parse(read(path.join(__dirname, 'stryker.config.json')));
  assert.equal(cfg.incremental, true);
  // Ф57-M: mutate cwd-относительно; ../ из src-build даёт 0 файлов (ложный dry-run).
  assert.ok(
    cfg.mutate.every((m) => !m.startsWith('../')),
    'mutate без ../: ' + cfg.mutate.join(','),
  );
  assert.ok(cfg.reporters.includes('json'));
  const wf = read(path.join(ROOT, '.github', 'workflows', 'mutation.yml'));
  assert.ok(wf.includes('--incremental --force --mutate'), 'PR diff-only scoped force');
  assert.ok(wf.includes('cron:'), 'ночной полный sweep');
  assert.ok(wf.includes('--check-report'), 'отчёт проверяется, 0 мутантов не зелёный');
  // Ф57-M: Stryker 10.x — configFile позиционный аргумент, флага --configFile нет (gate/all #102).
  assert.ok(
    !wf.includes('--configFile'),
    'mutation.yml: --configFile не существует в Stryker 10.x',
  );
  assert.ok(wf.includes('stryker run tools/stryker.config.json'), 'конфиг позиционным аргументом');
});

// --- ПSKILL6: gate/all ---
test('ПSKILL6: verdict — только все success зелёные', () => {
  const G = require('./gate-all-verdict.cjs');
  const all = Object.fromEntries(G.EXPECTED_JOBS.map((j) => [j, { result: 'success' }]));
  assert.equal(G.verdict(all).ok, true);
  for (const bad of ['skipped', 'cancelled', 'failure', '', 'SUCCESS', undefined]) {
    const needs = { ...all, unit: { result: bad } };
    assert.equal(G.verdict(needs).ok, false, 'result=' + String(bad) + ' не зелёный');
  }
  assert.equal(G.verdict({}).ok, false, 'пустой needs не зелёный');
  assert.equal(G.verdict(null).ok, false);
  const missing = { ...all };
  delete missing.semgrep;
  assert.equal(G.verdict(missing).ok, false, 'отсутствующий гейт не зелёный');
  assert.equal(
    G.verdict({ ...all, extra: { result: 'success' } }).ok,
    false,
    'дрейф workflow красный',
  );
});

test('ПSKILL6: gate-all.yml — merge_group, без paths, needs = EXPECTED_JOBS, reusable', () => {
  const G = require('./gate-all-verdict.cjs');
  const wf = read(path.join(ROOT, '.github', 'workflows', 'gate-all.yml'));
  assert.ok(wf.includes('merge_group:'));
  assert.ok(!/^\s+paths:/m.test(wf), 'path-filter не обходит gate/all');
  assert.ok(wf.includes('if: always()'));
  assert.ok(wf.includes('name: gate/all'));
  for (const job of G.EXPECTED_JOBS) {
    assert.ok(new RegExp('^  ' + job + ':', 'm').test(wf), 'джоба ' + job + ' в gate-all.yml');
  }
  const needs = wf
    .match(/needs: \[([^\]]+)\]/)[1]
    .split(',')
    .map((s) => s.trim())
    .sort();
  assert.deepEqual(needs, [...G.EXPECTED_JOBS].sort());
  for (const f of ['unit-tests.yml', 'security.yml', 'semgrep.yml', 'workflow-hardening.yml']) {
    assert.ok(
      read(path.join(ROOT, '.github', 'workflows', f)).includes('workflow_call:'),
      f + ' reusable',
    );
  }
  assert.ok(wf.includes('PSTAT230_REQUIRE_ENGINES: ast-grep'), 'ast-grep в CI обязателен, не SKIP');
});
