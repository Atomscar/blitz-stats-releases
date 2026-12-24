'use strict';
process.env.MS_SETUP_DETERMINED_AT = new Date().toISOString();
process.env.MS_PORTABLE_DETERMINED_AT = new Date().toISOString();
process.env.MS_SETUP_SUBMITTED_AT = new Date(Date.now() - 3600000).toISOString(); // П23SA234
process.env.MS_PORTABLE_SUBMITTED_AT = new Date(Date.now() - 3600000).toISOString();
// Детектор класса «гейт обещает шаг, который сам не проверяет»
// (контроль качества 21 Dec 2026 23:13 CET + остатки вечера:
// подтверждённые тайм-ауты, дата скана в будущем, пустой скан,
// Portable без отправки, канал без зелёного гейта той же версии).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  vtVerdict,
  submissionVerdict,
  defenderVerdict,
  channelVerdict,
  VT_MIN_CLEAN_ENGINES,
  VT_MAX_ENGINES,
} = require('./av-gate232.cjs');

// 15:59 CET: ID отправки — UUID портала Microsoft; фикстуры в том
// же формате, не короткая заглушка. Настоящий ID Portable 2.3.2 из
// дерева (publish-channel-232-owner-override.yml) — пробой ниже.
const MS_SETUP_ID = '3f8a1c2e-4b5d-4e6f-8a7b-9c0d1e2f3a4b';
const MS_PORTABLE_ID = '7b2e9d41-5c6a-4f38-9d2e-1a4b6c8e0f52';
const MS_REAL_ID = 'ceead783-00be-4834-91db-054e652a6718';

const NOW = 1797888000;
function vt(stats, date = NOW - 3600) {
  return {
    data: {
      attributes: {
        sha256: 'a'.repeat(64),
        last_analysis_date: date,
        last_analysis_stats: {
          malicious: 0,
          suspicious: 0,
          timeout: 0,
          'confirmed-timeout': 0,
          failure: 0,
          undetected: 60,
          harmless: 5,
          ...stats,
        },
      },
    },
  };
}

test('VirusTotal: чистый свежий скан зелёный', () => {
  assert.equal(vtVerdict(vt({}), NOW).ok, true);
});

test('VirusTotal: подтверждённые тайм-ауты красные', () => {
  const v = vtVerdict(vt({ 'confirmed-timeout': 5 }), NOW);
  assert.equal(v.ok, false);
  assert.match(v.problems.join(' '), /confirmed-timeout=5/);
});

test('VirusTotal: дата скана в будущем красная', () => {
  const v = vtVerdict(vt({}, NOW + 10 * 365 * 24 * 3600), NOW);
  assert.equal(v.ok, false);
  assert.match(v.problems.join(' '), /в будущем/);
});

test('VirusTotal: пустой скан красный, старый скан красный, битая статистика красная', () => {
  assert.equal(vtVerdict(vt({ undetected: 0, harmless: 0 }), NOW).ok, false);
  assert.equal(vtVerdict(vt({}, NOW - 31 * 24 * 3600), NOW).ok, false);
  const broken = vt({});
  delete broken.data.attributes.last_analysis_stats['confirmed-timeout'];
  assert.equal(vtVerdict(broken, NOW).ok, false);
  assert.equal(vtVerdict(null, NOW).ok, false);
});

// 13:54 CET: дробное число движков зеленило гейт — undetected 0,5
// давал чистый счёт 0,5 и ok. Категории целые; с 17:47 CET один
// целый чистый движок тоже не зеленит — нужен поименный минимум.
test('VirusTotal: дробная статистика красная поименно, целый скан зелёный', () => {
  const frac = vtVerdict(vt({ undetected: 0.5, harmless: 0 }), NOW);
  assert.equal(frac.ok, false);
  assert.match(frac.problems.join(' '), /категория undetected .* не целое/);
  const fracBlocking = vtVerdict(vt({ malicious: 0.5 }), NOW);
  assert.equal(fracBlocking.ok, false);
  assert.match(fracBlocking.problems.join(' '), /категория malicious .* не целое/);
  const fracUnsupported = vtVerdict(vt({ 'type-unsupported': 1.5 }), NOW);
  assert.equal(fracUnsupported.ok, false);
  assert.match(fracUnsupported.problems.join(' '), /type-unsupported не целое/);
  assert.equal(vtVerdict(vt({ undetected: 1, harmless: 0 }), NOW).ok, false);
  assert.equal(vtVerdict(vt({}), NOW).ok, true);
});

// 17:47 CET seeded: один чистый движок при 69 type-unsupported
// зеленил гейт при общем счёте 1. Теперь минимум чистых движков
// поименно обязателен, type-unsupported виден в общем числе,
// граница минимума проверена с обеих сторон, обычный скан зелёный.
test('VirusTotal: тонкий скан 1 чистый + 69 type-unsupported красный поименно', () => {
  assert.equal(VT_MIN_CLEAN_ENGINES, 40);
  const seeded = vtVerdict(vt({ undetected: 1, harmless: 0, 'type-unsupported': 69 }), NOW);
  assert.equal(seeded.ok, false);
  assert.equal(seeded.clean, 1);
  assert.equal(seeded.total, 70);
  assert.equal(seeded.unsupported, 69);
  assert.match(seeded.problems.join(' '), /тонкий скан VirusTotal: чистых вердиктов 1/);
  assert.match(seeded.problems.join(' '), /минимум 40 чистых движков/);
  assert.match(seeded.problems.join(' '), /всего движков 70 \(type-unsupported 69\)/);
  const belowMin = vtVerdict(vt({ undetected: VT_MIN_CLEAN_ENGINES - 1, harmless: 0 }), NOW);
  assert.equal(belowMin.ok, false);
  assert.match(belowMin.problems.join(' '), /тонкий скан/);
  const atMin = vtVerdict(vt({ undetected: VT_MIN_CLEAN_ENGINES, harmless: 0 }), NOW);
  assert.equal(atMin.ok, true);
  assert.equal(vtVerdict(vt({ 'type-unsupported': 5 }), NOW).ok, true);
  assert.equal(vtVerdict(vt({ 'type-unsupported': 5 }), NOW).total, 70);
});

test('Microsoft submission: без идентификатора красный, Portable поименно', () => {
  assert.equal(submissionVerdict('', '', 'clean', 'clean').ok, false);
  const onlySetup = submissionVerdict(MS_SETUP_ID, '', 'clean', 'clean');
  assert.equal(onlySetup.ok, false);
  assert.match(onlySetup.problems.join(' '), /Portable/);
  assert.equal(submissionVerdict('__________', MS_PORTABLE_ID, 'clean', 'clean').ok, false);
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID, 'clean', 'clean').ok, true);
  // 02:37 CET: один ID на Setup и Portable — одна отправка, красный.
  const same = submissionVerdict(MS_SETUP_ID, MS_SETUP_ID, 'clean', 'clean');
  assert.equal(same.ok, false);
  assert.match(same.problems.join(' '), /одинаковые/);
  assert.equal(
    submissionVerdict(MS_SETUP_ID, MS_SETUP_ID.toUpperCase(), 'clean', 'clean').ok,
    false,
  );
});

// 09:53 CET: квитанция отправки результатом не является — без
// чистого результата Microsoft по каждому файлу гейт красный.
test('Microsoft результат: нет, pending и detect красные поименно, clean зелёный', () => {
  const noResult = submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID);
  assert.equal(noResult.ok, false);
  assert.match(noResult.problems.join(' '), /нет результата Microsoft для Setup/);
  assert.match(noResult.problems.join(' '), /нет результата Microsoft для Portable/);
  const pending = submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID, 'pending', 'clean');
  assert.equal(pending.ok, false);
  assert.match(pending.problems.join(' '), /Setup ещё не получен \(pending\)/);
  assert.match(pending.problems.join(' '), /не провал владельца/);
  const detect = submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID, 'clean', 'detect');
  assert.equal(detect.ok, false);
  assert.match(detect.problems.join(' '), /Portable: детект/);
  const freeText = submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID, 'всё чисто, честно', 'clean');
  assert.equal(freeText.ok, false);
  assert.match(freeText.problems.join(' '), /не из закрытого списка/);
});

test('Defender: clean зелёный, skip только с поименной причиной', () => {
  assert.equal(defenderVerdict('clean').ok, true);
  assert.equal(defenderVerdict('skip', '').ok, false);
  assert.equal(defenderVerdict('skip', 'mpcmdrun-missing-on-runner').ok, true);
  // 02:37 CET: произвольный текст причиной пропуска не является.
  const arbitrary = defenderVerdict('skip', 'MpCmdRun отсутствует на раннере, честно');
  assert.equal(arbitrary.ok, false);
  assert.match(arbitrary.problems.join(' '), /allowlist/);
  assert.equal(defenderVerdict('skip', 'потому что так надо').ok, false);
  assert.equal(defenderVerdict('detect').ok, false);
  assert.equal(defenderVerdict('missing').ok, false);
  assert.equal(defenderVerdict('').ok, false);
});

const HASHES = { setup: 'a'.repeat(64), portable: 'b'.repeat(64), repair: 'c'.repeat(64) };
// 02:37 CET: evidence несёт вердикт VirusTotal, статистику, дату
// скана и привязку к SHA-256 по каждому файлу поименно.
function vtEvidence(sha256, date = Math.floor(Date.now() / 1000) - 3600) {
  return {
    verdict: 'clean',
    sha256,
    lastAnalysisDate: date,
    stats: {
      malicious: 0,
      suspicious: 0,
      timeout: 0,
      'confirmed-timeout': 0,
      failure: 0,
      undetected: 60,
      harmless: 5,
    },
  };
}
function boundDefender(extra) {
  return {
    verdict: 'clean',
    version: '2.3.2',
    scannedAt: new Date().toISOString(),
    files: {
      setup: { sha256: HASHES.setup },
      portable: { sha256: HASHES.portable },
      repair: { sha256: HASHES.repair },
    },
    ...(extra || {}),
  };
}
function evidence() {
  return {
    version: '2.3.2',
    builtAt: new Date().toISOString(),
    files: {
      setup: {
        sha256: HASHES.setup,
        microsoft: {
          submissionId: MS_SETUP_ID,
          result: 'clean',
          sha256: HASHES.setup,
          determinedAt: new Date().toISOString(),
          submittedAt: new Date(Date.now() - 3600000).toISOString(),
        },
        virustotal: vtEvidence(HASHES.setup),
      },
      portable: {
        sha256: HASHES.portable,
        microsoft: {
          submissionId: MS_PORTABLE_ID,
          result: 'clean',
          sha256: HASHES.portable,
          determinedAt: new Date().toISOString(),
          submittedAt: new Date(Date.now() - 3600000).toISOString(),
        },
        virustotal: vtEvidence(HASHES.portable),
      },
      repair: { sha256: HASHES.repair, virustotal: vtEvidence(HASHES.repair) },
    },
    defender: boundDefender(),
  };
}

test('канал: evidence той же версии и хэшей зелёный, чужой красный', () => {
  assert.equal(channelVerdict(evidence(), '2.3.2', HASHES).ok, true);
  assert.equal(channelVerdict(evidence(), '2.3.3', HASHES).ok, false);
  const wrongHash = evidence();
  wrongHash.files.portable.sha256 = 'd'.repeat(64);
  assert.equal(channelVerdict(wrongHash, '2.3.2', HASHES).ok, false);
  const unboundDefender = evidence();
  unboundDefender.defender = { verdict: 'clean' };
  assert.equal(channelVerdict(unboundDefender, '2.3.2', HASHES).ok, false);
  const noSubmission = evidence();
  delete noSubmission.files.portable.microsoft.submissionId;
  assert.equal(channelVerdict(noSubmission, '2.3.2', HASHES).ok, false);
  // 09:53 CET: evidence без результата Microsoft красный поименно,
  // pending — ожидание, detect — стоп, чужая привязка SHA красная.
  const noMsResult = evidence();
  delete noMsResult.files.setup.microsoft.result;
  delete noMsResult.files.portable.microsoft.result;
  const noMsV = channelVerdict(noMsResult, '2.3.2', HASHES);
  assert.equal(noMsV.ok, false);
  assert.match(noMsV.problems.join(' '), /нет результата Microsoft для Setup/);
  assert.match(noMsV.problems.join(' '), /нет результата Microsoft для Portable/);
  const pendingMs = evidence();
  pendingMs.files.portable.microsoft.result = 'pending';
  const pendingV = channelVerdict(pendingMs, '2.3.2', HASHES);
  assert.equal(pendingV.ok, false);
  assert.match(pendingV.problems.join(' '), /Portable ещё не получен/);
  const detectMs = evidence();
  detectMs.files.setup.microsoft.result = 'detect';
  assert.match(channelVerdict(detectMs, '2.3.2', HASHES).problems.join(' '), /Setup: детект/);
  const wrongMsSha = evidence();
  wrongMsSha.files.setup.microsoft.sha256 = HASHES.portable;
  const wrongMsV = channelVerdict(wrongMsSha, '2.3.2', HASHES);
  assert.equal(wrongMsV.ok, false);
  assert.match(wrongMsV.problems.join(' '), /результат Microsoft для setup не привязан/);
  assert.equal(channelVerdict(null, '2.3.2', HASHES).ok, false);
});

test('workflow гейта: шаги Defender, submission и хэш файла в логе на месте', () => {
  const wf = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    'utf8',
  );
  assert.match(wf, /MpCmdRun/);
  assert.match(wf, /runs-on: windows-/);
  assert.match(wf, /submission_id_setup/);
  assert.match(wf, /submission_id_portable/);
  // 09:53 CET: результат Microsoft обязателен входом по каждому файлу.
  assert.match(wf, /microsoft_result_setup/);
  assert.match(wf, /microsoft_result_portable/);
  assert.match(wf, /av-gate232\.cjs submission/);
  assert.match(wf, /av-gate232\.cjs vt/);
  assert.match(wf, /extracted-repair/);
  // Лог цикла VirusTotal называет хэш проверяемого файла, не установщика.
  assert.doesNotMatch(wf, /sha256=\$\{SHA256\}/);
  assert.match(wf, /sha256=\$\{HASH\}/);
});

// Ремонт 22 Dec 2026 (контроль качества 00:07 CET): evidence гейта
// обязано потребляться на КАЖДОМ пути публикации канала, а не
// только внутри самого гейта. Ручной путь — publish одним входом,
// хэши от самих файлов; workflow stable и beta — шаг гейта до
// коммита канала; версия в AGENTS.md не дрейфует от package.json.
const os = require('node:os');
const crypto = require('node:crypto');
const { publishVerdict } = require('./av-gate232.cjs');

test('publish: evidence по самим файлам зелёный, без evidence и с чужим файлом красный', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-publish-'));
  const files = {};
  const ev = evidence();
  for (const name of ['setup', 'portable', 'repair']) {
    files[name] = path.join(dir, name + '.bin');
    fs.writeFileSync(files[name], 'bytes-' + name);
    ev.files[name].sha256 = crypto
      .createHash('sha256')
      .update(fs.readFileSync(files[name]))
      .digest('hex');
    ev.files[name].virustotal.sha256 = ev.files[name].sha256;
    if (ev.files[name].microsoft) ev.files[name].microsoft.sha256 = ev.files[name].sha256;
    ev.defender.files[name].sha256 = ev.files[name].sha256; // П23DF234
  }
  assert.equal(publishVerdict(ev, '2.3.2', files).ok, true);
  assert.equal(publishVerdict(null, '2.3.2', files).ok, false);
  assert.equal(publishVerdict(ev, '2.3.3', files).ok, false);
  fs.writeFileSync(files.portable, 'подменённые байты');
  const swapped = publishVerdict(ev, '2.3.2', files);
  assert.equal(swapped.ok, false);
  assert.match(swapped.problems.join(' '), /portable/);
  const missing = publishVerdict(ev, '2.3.2', { ...files, repair: path.join(dir, 'нет.zip') });
  assert.equal(missing.ok, false);
  assert.match(missing.problems.join(' '), /repair/);
});

test('все пути публикации канала потребляют evidence до коммита', () => {
  const root = path.join(__dirname, '..', '..');
  const read = (rel) => {
    const p = path.join(root, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  };
  // Ручной путь назван в плане публикации одним входом publish.
  const plan = read('OTA-GITHUB-PLAN.md');
  assert.ok(plan, 'OTA-GITHUB-PLAN.md отсутствует: ручной путь публикации не проверен');
  assert.match(plan, /av-gate232\.cjs publish/);
  // Workflow-пути репозитория канала: шаг гейта раньше коммита канала.
  // 23 Dec 2026 12:34 CET: молчаливый пропуск отсутствующего workflow
  // давал зелень без проверки. В раскладке репозитория канала (нет
  // src-build) оба workflow обязаны лежать поименно; в дереве
  // приложения их нет по построению, там пути сторожит детектор ниже
  // по фактически лежащим workflow.
  const repoLayout = !fs.existsSync(path.join(root, 'src-build'));
  for (const [rel, commitMark] of [
    ['.github/workflows/build-release.yml', 'Commit latest.yml to main'],
    ['.github/workflows/beta-channel.yml', 'Опубликовать только beta-файлы'],
  ]) {
    const wf = read(rel);
    if (!wf) {
      assert.ok(!repoLayout, rel + ': workflow публикации канала отсутствует в репозитории канала');
      continue;
    }
    const gateAt = wf.indexOf('av-gate232.cjs channel');
    const commitAt = wf.indexOf(commitMark);
    assert.ok(gateAt >= 0, rel + ': нет шага потребления evidence');
    assert.ok(commitAt > gateAt, rel + ': гейт должен стоять до коммита канала');
    assert.match(wf, /av-gate-evidence-final/);
  }
});

test('версия в AGENTS.md совпадает с package.json дерева', () => {
  const root = path.join(__dirname, '..', '..');
  const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  const pkgRel = fs.existsSync(path.join(root, 'src-build', 'package.json'))
    ? 'src-build/package.json'
    : 'src/package.json';
  const version = JSON.parse(fs.readFileSync(path.join(root, pkgRel), 'utf8')).version;
  assert.match(agents, new RegExp('сейчас ' + version.replace(/\./g, '\\.')));
});

test('02:37 CET синтетическая проба: одинаковый ID + произвольный пропуск + нет VirusTotal = красный поименно', () => {
  const ev = evidence();
  ev.files.portable.microsoft.submissionId = ev.files.setup.microsoft.submissionId;
  ev.defender = { verdict: 'skip', skipReason: 'пропустим, всё и так чисто' };
  for (const name of ['setup', 'portable', 'repair']) delete ev.files[name].virustotal;
  const v = channelVerdict(ev, '2.3.2', HASHES);
  assert.equal(v.ok, false);
  const text = v.problems.join('\n');
  assert.match(text, /одинаковые/);
  assert.match(text, /allowlist/);
  assert.match(text, /без вердикта VirusTotal для setup/);
  assert.match(text, /без вердикта VirusTotal для portable/);
  assert.match(text, /без вердикта VirusTotal для repair/);
});

test('02:37 CET evidence VirusTotal: дата, свежесть, привязка и статистика обязательны', () => {
  const now = Math.floor(Date.now() / 1000);
  const stale = evidence();
  stale.files.setup.virustotal.lastAnalysisDate = now - 31 * 24 * 3600;
  assert.equal(channelVerdict(stale, '2.3.2', HASHES).ok, false);
  const future = evidence();
  future.files.portable.virustotal.lastAnalysisDate = now + 10 * 24 * 3600;
  assert.equal(channelVerdict(future, '2.3.2', HASHES).ok, false);
  const noDate = evidence();
  delete noDate.files.repair.virustotal.lastAnalysisDate;
  const noDateV = channelVerdict(noDate, '2.3.2', HASHES);
  assert.equal(noDateV.ok, false);
  assert.match(noDateV.problems.join(' '), /repair.*нет даты скана/);
  const wrongSha = evidence();
  wrongSha.files.setup.virustotal.sha256 = HASHES.portable;
  assert.equal(channelVerdict(wrongSha, '2.3.2', HASHES).ok, false);
  const malicious = evidence();
  malicious.files.portable.virustotal.stats.malicious = 1;
  assert.equal(channelVerdict(malicious, '2.3.2', HASHES).ok, false);
  const notClean = evidence();
  notClean.files.repair.virustotal.verdict = 'unknown';
  assert.equal(channelVerdict(notClean, '2.3.2', HASHES).ok, false);
  const emptyScan = evidence();
  emptyScan.files.setup.virustotal.stats.undetected = 0;
  emptyScan.files.setup.virustotal.stats.harmless = 0;
  assert.equal(channelVerdict(emptyScan, '2.3.2', HASHES).ok, false);
});

test('П22AV232: симуляция полного пути гейта — сборка evidence и проверка канала зелёные', () => {
  const { buildEvidence, buildEvidenceFromDir } = require('./av-gate232.cjs');
  const now = Math.floor(Date.now() / 1000);
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input = {
    version: '2.3.2',
    hashes: HASHES,
    vtPayloads: {
      setup: payload(HASHES.setup),
      portable: payload(HASHES.portable),
      repair: payload(HASHES.repair),
    },
    defender: boundDefender(),
    setupId: MS_SETUP_ID,
    portableId: MS_PORTABLE_ID,
    setupResult: 'clean',
    setupDeterminedAt: new Date().toISOString(),
    setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableResult: 'clean',
    portableDeterminedAt: new Date().toISOString(),
  };
  const built = buildEvidence(input, now);
  assert.equal(built.ok, true, built.problems.join('; '));
  for (const name of ['setup', 'portable', 'repair']) {
    assert.equal(built.evidence.files[name].virustotal.verdict, 'clean');
    assert.equal(built.evidence.files[name].virustotal.sha256, HASHES[name]);
    assert.equal(built.evidence.files[name].virustotal.lastAnalysisDate, now - 3600);
    assert.equal(built.evidence.files[name].virustotal.stats.undetected, 60);
  }
  assert.equal(channelVerdict(built.evidence, '2.3.2', HASHES, now).ok, true);
  assert.equal(built.evidence.files.setup.microsoft.result, 'clean');
  assert.equal(built.evidence.files.setup.microsoft.sha256, HASHES.setup);
  assert.equal(built.evidence.files.portable.microsoft.result, 'clean');
  assert.equal(built.evidence.files.portable.microsoft.sha256, HASHES.portable);
  // 09:53 CET seeded: без результата, pending и detect сборка красная.
  const noMs = buildEvidence({ ...input, setupResult: undefined, portableResult: undefined }, now);
  assert.equal(noMs.ok, false);
  assert.match(noMs.problems.join(' '), /нет результата Microsoft для Setup/);
  assert.equal(noMs.evidence, null);
  const pendingMs = buildEvidence({ ...input, portableResult: 'pending' }, now);
  assert.equal(pendingMs.ok, false);
  assert.match(pendingMs.problems.join(' '), /Portable ещё не получен/);
  const detectMs = buildEvidence({ ...input, setupResult: 'detect' }, now);
  assert.equal(detectMs.ok, false);
  assert.match(detectMs.problems.join(' '), /Setup: детект/);
  // Тот же путь через каталог артефактов workflow.
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-gate-evidence-'));
  try {
    fs.mkdirSync(path.join(dir, 'av-gate'));
    fs.writeFileSync(
      path.join(dir, 'av-gate', 'sha256.txt'),
      [
        HASHES.setup + '  av-gate/BlitzStats-Setup-2.3.2.exe',
        HASHES.portable + '  av-gate/BlitzStats-Portable-2.3.2.exe',
        HASHES.repair + '  av-gate/BlitzStats-Repair-2.3.2.zip',
      ].join('\n') + '\n',
    );
    for (const name of ['setup', 'portable', 'repair']) {
      fs.writeFileSync(
        path.join(dir, 'vt-' + HASHES[name] + '.json'),
        JSON.stringify(payload(HASHES[name])),
      );
    }
    fs.writeFileSync(path.join(dir, 'defender.json'), JSON.stringify(boundDefender()));
    const fromDir = buildEvidenceFromDir(
      dir,
      '2.3.2',
      MS_SETUP_ID,
      MS_PORTABLE_ID,
      'clean',
      'clean',
      now,
    );
    assert.equal(fromDir.ok, true, fromDir.problems.join('; '));
    assert.equal(channelVerdict(fromDir.evidence, '2.3.2', HASHES, now).ok, true);
    // Seeded: ответ VirusTotal убран — сборка красная поименно.
    fs.rmSync(path.join(dir, 'vt-' + HASHES.repair + '.json'));
    const seeded = buildEvidenceFromDir(
      dir,
      '2.3.2',
      MS_SETUP_ID,
      MS_PORTABLE_ID,
      'clean',
      'clean',
      now,
    );
    assert.equal(seeded.ok, false);
    assert.match(seeded.problems.join(' '), /нет ответа VirusTotal для repair/);
    assert.equal(seeded.evidence, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Seeded в памяти: без вердиктов, чужой SHA, свободная причина Defender.
  const noVt = buildEvidence({ ...input, vtPayloads: {} }, now);
  assert.equal(noVt.ok, false);
  assert.match(noVt.problems.join(' '), /нет ответа VirusTotal для setup/);
  assert.match(noVt.problems.join(' '), /нет ответа VirusTotal для portable/);
  assert.match(noVt.problems.join(' '), /нет ответа VirusTotal для repair/);
  const wrongSha = buildEvidence(
    { ...input, vtPayloads: { ...input.vtPayloads, setup: payload(HASHES.portable) } },
    now,
  );
  assert.equal(wrongSha.ok, false);
  assert.match(wrongSha.problems.join(' '), /другой SHA-256/);
  const freeReason = buildEvidence(
    {
      ...input,
      defender: boundDefender({ verdict: 'skip', skipReason: 'defender was busy today' }),
    },
    now,
  );
  assert.equal(freeReason.ok, false);
  assert.match(freeReason.problems.join(' '), /не из allowlist/);
  const codeReason = buildEvidence(
    {
      ...input,
      defender: boundDefender({ verdict: 'skip', skipReason: 'mpcmdrun-missing-on-runner' }),
    },
    now,
  );
  assert.equal(codeReason.ok, true, codeReason.problems.join('; '));
});

test('П22AV232: workflow собирает evidence инструментом, пропуск Defender только кодами', () => {
  const wf = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    'utf8',
  );
  assert.match(wf, /av-gate232\.cjs evidence gate-evidence/);
  assert.doesNotMatch(wf, /node -e "/, 'inline-сборка evidence вернулась в workflow');
  assert.match(wf, /type: choice/);
  for (const code of [
    'mpcmdrun-missing-on-runner',
    'defender-service-disabled-by-policy',
    'defender-unavailable-on-runner-image',
  ]) {
    assert.ok(wf.includes('- ' + code), 'нет кода пропуска ' + code);
  }
  assert.doesNotMatch(wf, /Поименная причина пропуска сканирования Defender \(пусто/);
  // 09:53 CET: результат Microsoft только закрытым списком clean/detect/pending.
  for (const value of ['clean', 'detect', 'pending']) {
    assert.ok(wf.includes('- ' + value), 'нет значения результата Microsoft ' + value);
  }
  assert.match(wf, /MICROSOFT_RESULT_SETUP/);
  assert.match(wf, /MICROSOFT_RESULT_PORTABLE/);
});

// Ремонт 22 Dec 2026 10:36 CET: инструмент гейта исполняется из
// главной ветки с ремонтами, а не из тега выпущенной версии (тег
// стоит до ремонтов: сборка evidence и результат Microsoft
// доремонтному инструменту неизвестны). Checkout тега допустим
// только отдельным путём release-src для SBOM, инструмент оттуда
// не запускается. Файлы релиза скачиваются из релиза тега.
function gateCheckoutProblems(wf) {
  const problems = [];
  const blocks = wf.split(/(?=^\s*- (?:name:|uses:))/m);
  const checkouts = blocks.filter((b) => b.includes('actions/checkout@'));
  const toolCheckouts = checkouts.filter((b) => /ref:\s*main\s*$/m.test(b));
  if (toolCheckouts.length < 2) {
    problems.push(
      'инструмент гейта: checkout из главной ветки (ref: main) нужен в обеих задачах, найдено ' +
        toolCheckouts.length,
    );
  }
  for (const block of checkouts) {
    if (
      /ref:\s*v\$\{\{\s*inputs\.version\s*\}\}/.test(block) &&
      !/path:\s*release-src\s*$/m.test(block)
    ) {
      problems.push(
        'checkout тега версии без отдельного пути release-src: инструмент взялся бы из тега до ремонта',
      );
    }
  }
  if (/release-src\/[^\s]*av-gate232\.cjs/.test(wf)) {
    problems.push('инструмент гейта запускается из release-src (тег), а не из главной ветки');
  }
  if (!/gh release download "v/.test(wf)) {
    problems.push('файлы релиза не скачиваются из релиза тега поименно');
  }
  return problems;
}

test('10:36 CET: инструмент гейта из главной ветки, тег только для SBOM и файлов релиза', () => {
  const wf = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    'utf8',
  );
  assert.deepEqual(gateCheckoutProblems(wf), []);
  // Seeded: вернуть checkout инструмента на тег версии — красный поименно.
  const seededTag = wf.replace(
    '\n          ref: main\n',
    '\n          ref: v$' + '{{ inputs.version }}\n',
  );
  assert.match(
    gateCheckoutProblems(seededTag).join(' '),
    /checkout тега версии без отдельного пути release-src/,
  );
  // Seeded: убрать отдельный путь у checkout тега — красный поименно.
  const seededPath = wf.replace('          path: release-src\n', '');
  assert.match(
    gateCheckoutProblems(seededPath).join(' '),
    /checkout тега версии без отдельного пути release-src/,
  );
  // Seeded: запустить инструмент из тега — красный поименно.
  const seededTool = wf
    .replace(
      'node src/tools/av-gate232.cjs evidence',
      'node release-src/src/tools/av-gate232.cjs evidence',
    )
    .replace(
      'node src-build/tools/av-gate232.cjs evidence',
      'node release-src/src-build/tools/av-gate232.cjs evidence',
    );
  assert.match(gateCheckoutProblems(seededTool).join(' '), /запускается из release-src/);
});

// Контроль качества 22 Dec 2026 12:15 CET (P3): доказательство
// гейта привязано утверждением, а не проверкой — один хэш на три
// файла и ответ VirusTotal без собственного sha256 собирали
// evidence «в порядке». Обе пробы красные поименно, зелень только
// с тремя разными хэшами и поименными хэшами в ответах.
test('12:15 CET: одинаковые хэши трёх файлов и ответ без sha256 красные поименно', () => {
  const { buildEvidence } = require('./av-gate232.cjs');
  const now = Math.floor(Date.now() / 1000);
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input = {
    version: '2.3.2',
    hashes: HASHES,
    vtPayloads: {
      setup: payload(HASHES.setup),
      portable: payload(HASHES.portable),
      repair: payload(HASHES.repair),
    },
    defender: boundDefender(),
    setupId: MS_SETUP_ID,
    portableId: MS_PORTABLE_ID,
    setupResult: 'clean',
    setupDeterminedAt: new Date().toISOString(),
    setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableResult: 'clean',
    portableDeterminedAt: new Date().toISOString(),
  };
  assert.equal(buildEvidence(input, now).ok, true);
  // Seeded 1: проба контроля — один хэш на три файла, ответы без
  // собственного sha256 и без идентификатора объекта.
  const same = HASHES.setup;
  const bare = () => {
    const p = vt({}, now - 3600);
    delete p.data.attributes.sha256;
    return p;
  };
  const probe = buildEvidence(
    {
      ...input,
      hashes: { setup: same, portable: same, repair: same },
      vtPayloads: { setup: bare(), portable: bare(), repair: bare() },
    },
    now,
  );
  assert.equal(probe.ok, false);
  assert.equal(probe.evidence, null);
  const probeText = probe.problems.join('\n');
  assert.match(probeText, /SHA-256 файлов setup и portable одинаковые/);
  assert.match(probeText, /SHA-256 файлов setup и repair одинаковые/);
  assert.match(probeText, /SHA-256 файлов portable и repair одинаковые/);
  assert.match(probeText, /ответ VirusTotal для setup без собственного sha256/);
  assert.match(probeText, /ответ VirusTotal для portable без собственного sha256/);
  assert.match(probeText, /ответ VirusTotal для repair без собственного sha256/);
  // Seeded 2: совпадение только одной пары при честных ответах.
  const pair = buildEvidence(
    {
      ...input,
      hashes: { ...HASHES, repair: HASHES.portable },
      vtPayloads: { ...input.vtPayloads, repair: payload(HASHES.portable) },
    },
    now,
  );
  assert.equal(pair.ok, false);
  assert.match(pair.problems.join(' '), /SHA-256 файлов portable и repair одинаковые/);
  // Seeded 3: разные хэши, но ответ одного файла без sha256;
  // идентификатор объекта чужой при честном sha256 — тоже красный.
  const noSha = buildEvidence(
    { ...input, vtPayloads: { ...input.vtPayloads, portable: bare() } },
    now,
  );
  assert.equal(noSha.ok, false);
  assert.match(noSha.problems.join(' '), /ответ VirusTotal для portable без собственного sha256/);
  const wrongIdPayload = payload(HASHES.setup);
  wrongIdPayload.data.id = HASHES.portable;
  const wrongId = buildEvidence(
    { ...input, vtPayloads: { ...input.vtPayloads, setup: wrongIdPayload } },
    now,
  );
  assert.equal(wrongId.ok, false);
  assert.match(wrongId.problems.join(' '), /идентификатор объекта VirusTotal для setup/);
  // Проверка канала тем же классом: evidence с одинаковыми хэшами
  // публикуемых файлов красное, vtVerdict без sha256 красный.
  const sameHashes = { setup: same, portable: same, repair: HASHES.repair };
  const channelSame = channelVerdict(evidence(), '2.3.2', sameHashes, now);
  assert.equal(channelSame.ok, false);
  assert.match(channelSame.problems.join(' '), /SHA-256 файлов setup и portable одинаковые/);
  const vtNoSha = vt({}, now - 3600);
  delete vtNoSha.data.attributes.sha256;
  const vtV = vtVerdict(vtNoSha, now);
  assert.equal(vtV.ok, false);
  assert.match(vtV.problems.join(' '), /без собственного sha256/);
});

// Контроль качества 22 Dec 2026 13:05 CET (P3): список хэшей
// читался по номерам строк без имён файлов — переставленные
// строки Setup и Portable собирали зелёное evidence с чужими
// ID Microsoft на чужих байтах. Теперь имя файла в каждой
// строке сверяется поименно в сборке и в проверке канала.
test('13:05 CET: переставленные строки хэшей красные поименно, честный список зелёный', () => {
  const { buildEvidenceFromDir, parseHashList } = require('./av-gate232.cjs');
  const now = Math.floor(Date.now() / 1000);
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const line = {
    setup: HASHES.setup + '  av-gate/BlitzStats-Setup-2.3.2.exe',
    portable: HASHES.portable + '  av-gate/BlitzStats-Portable-2.3.2.exe',
    repair: HASHES.repair + '  av-gate/BlitzStats-Repair-2.3.2.zip',
  };
  const honest = parseHashList([line.setup, line.portable, line.repair].join('\n'), '2.3.2');
  assert.equal(honest.ok, true, honest.problems.join('; '));
  assert.deepEqual(honest.hashes, HASHES);
  // Seeded: проба контроля — Portable первой строкой, Setup второй.
  const swapped = parseHashList([line.portable, line.setup, line.repair].join('\n'), '2.3.2');
  assert.equal(swapped.ok, false);
  const swappedText = swapped.problems.join('\n');
  assert.match(swappedText, /строка 1 называет BlitzStats-Portable-2\.3\.2\.exe/);
  assert.match(swappedText, /ожидался BlitzStats-Setup-2\.3\.2\.exe/);
  assert.match(swappedText, /перестановка строк/);
  // Seeded: чужое имя, дубль, пропуск и чужая версия красные поименно.
  const alien = parseHashList(
    [line.setup, HASHES.portable + '  av-gate/BlitzStats-Setup-2.3.2.exe.bak', line.repair].join(
      '\n',
    ),
    '2.3.2',
  );
  assert.equal(alien.ok, false);
  assert.match(alien.problems.join(' '), /чужой файл/);
  const dup = parseHashList([line.setup, line.setup, line.repair].join('\n'), '2.3.2');
  assert.equal(dup.ok, false);
  assert.match(dup.problems.join(' '), /назван дважды|перестановка строк/);
  const missing = parseHashList([line.setup, line.portable].join('\n'), '2.3.2');
  assert.equal(missing.ok, false);
  assert.match(missing.problems.join(' '), /BlitzStats-Repair-2\.3\.2\.zip/);
  const wrongVersion = parseHashList([line.setup, line.portable, line.repair].join('\n'), '2.3.3');
  assert.equal(wrongVersion.ok, false);
  // Сборка evidence из каталога с переставленными строками красная,
  // evidence не пишется, ID Microsoft на чужие байты не ложатся.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-gate-swapped-'));
  try {
    fs.mkdirSync(path.join(dir, 'av-gate'));
    for (const name of ['setup', 'portable', 'repair']) {
      fs.writeFileSync(
        path.join(dir, 'vt-' + HASHES[name] + '.json'),
        JSON.stringify(payload(HASHES[name])),
      );
    }
    fs.writeFileSync(path.join(dir, 'defender.json'), JSON.stringify(boundDefender()));
    fs.writeFileSync(
      path.join(dir, 'av-gate', 'sha256.txt'),
      [line.portable, line.setup, line.repair].join('\n') + '\n',
    );
    const seeded = buildEvidenceFromDir(
      dir,
      '2.3.2',
      MS_SETUP_ID,
      MS_PORTABLE_ID,
      'clean',
      'clean',
      now,
    );
    assert.equal(seeded.ok, false);
    assert.equal(seeded.evidence, null);
    assert.match(seeded.problems.join(' '), /перестановка строк/);
    fs.writeFileSync(
      path.join(dir, 'av-gate', 'sha256.txt'),
      [line.setup, line.portable, line.repair].join('\n') + '\n',
    );
    const built = buildEvidenceFromDir(
      dir,
      '2.3.2',
      MS_SETUP_ID,
      MS_PORTABLE_ID,
      'clean',
      'clean',
      now,
    );
    assert.equal(built.ok, true, built.problems.join('; '));
    assert.equal(built.evidence.files.setup.microsoft.sha256, HASHES.setup);
    assert.equal(built.evidence.files.portable.microsoft.sha256, HASHES.portable);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Workflow не берёт хэши номерами строк: только инструментом по именам.
  const wf = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    'utf8',
  );
  assert.doesNotMatch(wf, /sed -n '[123]p'[^\n]*sha256\.txt/);
  assert.match(wf, /av-gate232\.cjs hashes av-gate\/sha256\.txt/);
  assert.match(wf, /av-gate232\.cjs channel-list av-gate-evidence\.json/);
});

// Контроль качества 22 Dec 2026 15:59 CET (P3): заглушки вместо
// ID отправки зеленили гейт. Теперь настоящий формат — UUID
// портала Microsoft; каждая заглушка красная поименно в обеих
// позициях и на всех путях (submission, evidence, канал), а
// настоящий ID из дерева остаётся зелёным.
test('15:59 CET: заглушки ID Microsoft красные поименно, настоящий UUID зелёный', () => {
  const placeholders = [
    'TODO',
    'test',
    '1234',
    'abcd',
    'none',
    'null',
    'xxxx',
    '----',
    '___a',
    '__________',
    'SUB-12345',
    'ceead78300be483491db054e652a6718',
    'ceead783-00be-4834-91db',
    'ceead783-00be-4834-91db-054e652a671g',
    '{ceead783-00be-4834-91db-054e652a6718}',
  ];
  for (const bad of placeholders) {
    const asSetup = submissionVerdict(bad, MS_PORTABLE_ID, 'clean', 'clean');
    assert.equal(asSetup.ok, false, 'Setup заглушка прошла: ' + bad);
    assert.match(asSetup.problems.join(' '), /Setup/);
    assert.ok(asSetup.problems.join(' ').includes(bad), 'не названа поименно: ' + bad);
    assert.match(asSetup.problems.join(' '), /UUID 8-4-4-4-12/);
    const asPortable = submissionVerdict(MS_SETUP_ID, bad, 'clean', 'clean');
    assert.equal(asPortable.ok, false, 'Portable заглушка прошла: ' + bad);
    assert.match(asPortable.problems.join(' '), /Portable/);
    assert.ok(asPortable.problems.join(' ').includes(bad), 'не названа поименно: ' + bad);
  }
  // Однотипные UUID правильной формы — тоже заглушки поименно.
  // Nil с 16:49 CET назван каноническим примером, остальные однотипные.
  for (const [bad, named] of [
    ['00000000-0000-0000-0000-000000000000', /канонический пример/],
    ['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', /однотипный/],
    ['11111111-1111-1111-1111-111111111111', /однотипный/],
    ['abababab-abab-abab-abab-abababababab', /однотипный/],
  ]) {
    const v = submissionVerdict(bad, MS_PORTABLE_ID, 'clean', 'clean');
    assert.equal(v.ok, false, 'однотипный UUID прошёл: ' + bad);
    assert.match(v.problems.join(' '), named);
    assert.ok(v.problems.join(' ').includes(bad));
  }
  // Настоящий ID из дерева и пара UUID-фикстур зелёные, регистр не важен.
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_REAL_ID, 'clean', 'clean', '2.3.2').ok, true); // П23KP234 известный ID зелёный только за свою версию и вид
  assert.equal(
    submissionVerdict(MS_SETUP_ID, MS_REAL_ID.toUpperCase(), 'clean', 'clean', '2.3.2').ok,
    true,
  );
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_REAL_ID, 'clean', 'clean', '2.3.4').ok, false);
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID, 'clean', 'clean').ok, true);
  // Sweep путей: та же заглушка красная в evidence канала и в сборке.
  const evSetup = evidence();
  evSetup.files.setup.microsoft.submissionId = 'TODO';
  const channelSetup = channelVerdict(evSetup, '2.3.2', HASHES);
  assert.equal(channelSetup.ok, false);
  assert.match(channelSetup.problems.join(' '), /Setup «TODO»/);
  const evPortable = evidence();
  evPortable.files.portable.microsoft.submissionId = 'xxxx';
  const channelPortable = channelVerdict(evPortable, '2.3.2', HASHES);
  assert.equal(channelPortable.ok, false);
  assert.match(channelPortable.problems.join(' '), /Portable «xxxx»/);
  const { buildEvidence } = require('./av-gate232.cjs');
  const now = Math.floor(Date.now() / 1000);
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input = {
    version: '2.3.2',
    hashes: HASHES,
    vtPayloads: {
      setup: payload(HASHES.setup),
      portable: payload(HASHES.portable),
      repair: payload(HASHES.repair),
    },
    defender: boundDefender(),
    setupId: MS_SETUP_ID,
    portableId: MS_PORTABLE_ID,
    setupResult: 'clean',
    setupDeterminedAt: new Date().toISOString(),
    setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableResult: 'clean',
    portableDeterminedAt: new Date().toISOString(),
  };
  assert.equal(buildEvidence(input, now).ok, true);
  for (const [field, bad, label] of [
    ['setupId', '1234', /Setup «1234»/],
    ['portableId', '----', /Portable «----»/],
  ]) {
    const seeded = buildEvidence({ ...input, [field]: bad }, now);
    assert.equal(seeded.ok, false, 'сборка evidence пропустила ' + bad);
    assert.equal(seeded.evidence, null);
    assert.match(seeded.problems.join(' '), label);
  }
});

// Контроль качества 22 Dec 2026 16:49 CET (P3): канонический
// пример UUID из документации, пара-счётчик с последней цифрой,
// нулевые версия и вариант и последовательные UUID зеленили
// гейт. Все пробы красные поименно, настоящий ID из дерева
// (Portable 2.3.2) зелёный в обеих позициях.
test('16:49 CET: канонические примеры, версия/вариант и пары-счётчики красные поименно', () => {
  const canonical = [
    '123e4567-e89b-12d3-a456-426614174000',
    '550e8400-e29b-41d4-a716-446655440000',
    '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
    '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
    '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
    '00000000-0000-0000-0000-000000000000',
    'ffffffff-ffff-ffff-ffff-ffffffffffff',
    '11111111-2222-3333-4444-555555555555',
    '12345678-1234-1234-1234-123456789abc',
    'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
  ];
  for (const bad of canonical) {
    for (const [setup, portable, label] of [
      [bad, MS_PORTABLE_ID, /Setup/],
      [MS_SETUP_ID, bad, /Portable/],
      [bad.toUpperCase(), MS_PORTABLE_ID, /Setup/],
    ]) {
      const v = submissionVerdict(setup, portable, 'clean', 'clean');
      assert.equal(v.ok, false, 'канонический пример прошёл: ' + setup + ' / ' + portable);
      assert.match(v.problems.join(' '), /канонический пример UUID из документации/);
      assert.match(v.problems.join(' '), label);
    }
  }
  // Проба контроля поименно: пример и та же пара с последней
  // цифрой счётчика — красная и как пример, и как пара-счётчик.
  const probe = submissionVerdict(
    '123e4567-e89b-12d3-a456-426614174000',
    '123e4567-e89b-12d3-a456-426614174001',
    'clean',
    'clean',
  );
  assert.equal(probe.ok, false);
  assert.match(probe.problems.join('\n'), /канонический пример/);
  assert.match(probe.problems.join('\n'), /пара-счётчик/);
  // Недопустимые версия и вариант поименно, нулевые в том числе.
  for (const [bad, named] of [
    ['12345678-1234-0234-8234-123456789abc', /версия UUID «0» недопустима/],
    ['3f8a1c2e-4b5d-9e6f-8a7b-9c0d1e2f3a4b', /версия UUID «9» недопустима/],
    ['3f8a1c2e-4b5d-fe6f-8a7b-9c0d1e2f3a4b', /версия UUID «f» недопустима/],
    ['3f8a1c2e-4b5d-4e6f-0a7b-9c0d1e2f3a4b', /вариант UUID «0» недопустим/],
    ['3f8a1c2e-4b5d-4e6f-ca7b-9c0d1e2f3a4b', /вариант UUID «c» недопустим/],
    ['3f8a1c2e-4b5d-4e6f-4a7b-9c0d1e2f3a4b', /вариант UUID «4» недопустим/],
  ]) {
    const v = submissionVerdict(bad, MS_PORTABLE_ID, 'clean', 'clean');
    assert.equal(v.ok, false, 'недопустимая версия/вариант прошли: ' + bad);
    assert.match(v.problems.join(' '), named);
    assert.ok(v.problems.join(' ').includes(bad));
  }
  // Последовательные значения счётчика в правильной форме.
  for (const bad of [
    '00000000-0000-4000-8000-000000000001',
    '01234567-89ab-4cde-8f01-23456789abcd',
    'fedcba98-7654-4321-8fed-cba987654321',
  ]) {
    const v = submissionVerdict(bad, MS_PORTABLE_ID, 'clean', 'clean');
    assert.equal(v.ok, false, 'последовательный UUID прошёл: ' + bad);
    assert.match(v.problems.join(' '), /последовательный|версия UUID/);
  }
  const counterPair = submissionVerdict(
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
    'clean',
    'clean',
  );
  assert.equal(counterPair.ok, false);
  assert.match(counterPair.problems.join('\n'), /пара-счётчик/);
  // Пара-счётчик изолированно: соседнее значение само по себе
  // зелёное с чужим ID, а в паре с исходным красное поименно.
  const neighbour = MS_SETUP_ID.slice(0, -1) + 'c';
  assert.equal(submissionVerdict(neighbour, MS_PORTABLE_ID, 'clean', 'clean').ok, true);
  const pair = submissionVerdict(MS_SETUP_ID, neighbour, 'clean', 'clean');
  assert.equal(pair.ok, false);
  assert.match(pair.problems.join(' '), /пара-счётчик/);
  // Соседи через перенос счётчика и общий префикс с чужим хвостом.
  const carryA = '3f8a1c2e-4b5d-4e6f-8a7b-9c0d1e2f3aff';
  const carryB = '3f8a1c2e-4b5d-4e6f-8a7b-9c0d1e2f3b00';
  assert.equal(submissionVerdict(carryB, MS_PORTABLE_ID, 'clean', 'clean').ok, true);
  assert.match(
    submissionVerdict(carryA, carryB, 'clean', 'clean').problems.join(' '),
    /пара-счётчик/,
  );
  const prefixTwin = '3f8a1c2e-4b5d-4e6f-8a7b-111122223333';
  assert.match(
    submissionVerdict(MS_SETUP_ID, prefixTwin, 'clean', 'clean').problems.join(' '),
    /пара-счётчик/,
  );
  // Настоящий ID из дерева зелёный в обеих позициях, фикстуры тоже.
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_REAL_ID, 'clean', 'clean', '2.3.2').ok, true); // П23KP234 известный ID зелёный только за свою версию и вид
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_REAL_ID, 'clean', 'clean', '2.3.2').ok, true);
  assert.equal(submissionVerdict(MS_SETUP_ID, MS_PORTABLE_ID, 'clean', 'clean').ok, true);
  // Sweep путей: канонический пример в evidence канала и
  // пара-счётчик в сборке evidence красные тем же валидатором.
  const ev = evidence();
  ev.files.setup.microsoft.submissionId = '550e8400-e29b-41d4-a716-446655440000';
  const channel = channelVerdict(ev, '2.3.2', HASHES);
  assert.equal(channel.ok, false);
  assert.match(channel.problems.join(' '), /Setup .*канонический пример/);
  const { buildEvidence } = require('./av-gate232.cjs');
  const now = Math.floor(Date.now() / 1000);
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input = {
    version: '2.3.2',
    hashes: HASHES,
    vtPayloads: {
      setup: payload(HASHES.setup),
      portable: payload(HASHES.portable),
      repair: payload(HASHES.repair),
    },
    defender: boundDefender(),
    setupId: MS_SETUP_ID,
    portableId: neighbour,
    setupResult: 'clean',
    setupDeterminedAt: new Date().toISOString(),
    setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableResult: 'clean',
    portableDeterminedAt: new Date().toISOString(),
  };
  const seeded = buildEvidence(input, now);
  assert.equal(seeded.ok, false);
  assert.equal(seeded.evidence, null);
  assert.match(seeded.problems.join(' '), /пара-счётчик/);
  assert.equal(buildEvidence({ ...input, portableId: MS_PORTABLE_ID }, now).ok, true);
});

// Контроль качества 23 Dec 2026 05:38 CET (P3): хэши доказательства
// в верхнем регистре ложно краснили ручной путь восемью проблемами,
// аргумент канала в верхнем регистре — тремя, хотя байты те же.
// Регистр записи хэша не файл: все сравнения инструмента поименно
// нормализуют регистр, вердикт в любом регистре равен нижнему.
test('05:38 CET: регистр хэшей гейта не меняет вердикт поименно на всех путях', () => {
  const { buildEvidence, parseHashList } = require('./av-gate232.cjs');
  const upper = (h) => h.toUpperCase();
  const upperHashes = {
    setup: upper(HASHES.setup),
    portable: upper(HASHES.portable),
    repair: upper(HASHES.repair),
  };
  // Проба контроля: всё доказательство в верхнем регистре.
  const evUpper = evidence();
  for (const name of ['setup', 'portable', 'repair']) {
    evUpper.files[name].sha256 = upper(evUpper.files[name].sha256);
    evUpper.files[name].virustotal.sha256 = upper(evUpper.files[name].virustotal.sha256);
    if (evUpper.files[name].microsoft) {
      evUpper.files[name].microsoft.sha256 = upper(evUpper.files[name].microsoft.sha256);
    }
  }
  const vUpper = channelVerdict(evUpper, '2.3.2', HASHES);
  assert.equal(vUpper.ok, true, vUpper.problems.join('; '));
  // Обратная проба: аргументы канала в верхнем регистре.
  const vArgs = channelVerdict(evidence(), '2.3.2', upperHashes);
  assert.equal(vArgs.ok, true, vArgs.problems.join('; '));
  // Смешанный регистр по одному полю поименно.
  for (const mutate of [
    (ev) => {
      ev.files.setup.sha256 = upper(ev.files.setup.sha256);
    },
    (ev) => {
      ev.files.portable.microsoft.sha256 = upper(ev.files.portable.microsoft.sha256);
    },
    (ev) => {
      ev.files.repair.virustotal.sha256 = upper(ev.files.repair.virustotal.sha256);
    },
  ]) {
    const ev = evidence();
    mutate(ev);
    assert.equal(channelVerdict(ev, '2.3.2', HASHES).ok, true);
  }
  // Сборка evidence: входные хэши и ответы VirusTotal в верхнем
  // регистре собираются, в evidence хэши канонически нижние.
  const now = Math.floor(Date.now() / 1000);
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = upper(hash);
    p.data.attributes.sha256 = upper(hash);
    return p;
  };
  const built = buildEvidence(
    {
      version: '2.3.2',
      hashes: upperHashes,
      vtPayloads: {
        setup: payload(HASHES.setup),
        portable: payload(HASHES.portable),
        repair: payload(HASHES.repair),
      },
      defender: boundDefender(),
      setupId: MS_SETUP_ID,
      portableId: MS_PORTABLE_ID,
      setupResult: 'clean',
      setupDeterminedAt: new Date().toISOString(),
      setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
      portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
      portableResult: 'clean',
      portableDeterminedAt: new Date().toISOString(),
    },
    now,
  );
  assert.equal(built.ok, true, built.problems.join('; '));
  for (const name of ['setup', 'portable', 'repair']) {
    assert.equal(built.evidence.files[name].sha256, HASHES[name]);
    assert.equal(built.evidence.files[name].virustotal.sha256, HASHES[name]);
  }
  assert.equal(built.evidence.files.setup.microsoft.sha256, HASHES.setup);
  assert.equal(built.evidence.files.portable.microsoft.sha256, HASHES.portable);
  // Список хэшей уже нормализовал регистр — сторожим поименно.
  const parsed = parseHashList(
    [
      upper(HASHES.setup) + '  BlitzStats-Setup-2.3.2.exe',
      upper(HASHES.portable) + '  BlitzStats-Portable-2.3.2.exe',
      upper(HASHES.repair) + '  BlitzStats-Repair-2.3.2.zip',
    ].join('\n'),
    '2.3.2',
  );
  assert.equal(parsed.ok, true, parsed.problems.join('; '));
  assert.deepEqual(parsed.hashes, HASHES);
  // Чужой хэш в верхнем регистре по-прежнему красный поименно.
  const alien = evidence();
  alien.files.setup.sha256 = 'D'.repeat(64);
  const alienV = channelVerdict(alien, '2.3.2', HASHES);
  assert.equal(alienV.ok, false);
  assert.match(alienV.problems.join(' '), /SHA-256 setup в evidence не совпадает/);
  // Одинаковые хэши в разном регистре — по-прежнему одна пара байтов.
  const sameV = channelVerdict(evidence(), '2.3.2', {
    setup: HASHES.setup,
    portable: upper(HASHES.setup),
    repair: HASHES.repair,
  });
  assert.equal(sameV.ok, false);
  assert.match(sameV.problems.join(' '), /SHA-256 файлов setup и portable одинаковые/);
});

// Контроль качества 23 Dec 2026 12:34 CET: одноразовые workflow
// пропуска гейта для 2.3.2 и 2.3.3 остались ручными кнопками
// понижения живого канала без evidence и без защиты от понижения;
// прецедент уже был — повторный запуск пропуска 2.3.2 вернул канал
// с 2.3.3 на 2.3.2. Одноразовый пропуск после исполнения удаляется
// поименно, а любой workflow, двигающий канал (коммит latest.yml
// или продвижение релиза в Latest), обязан потреблять evidence
// гейта репутации. Единственное исключение — channel-stop.yml: он
// только ставит stagingPercentage: 0, Latest не продвигает и версию
// канала не меняет. Будущий пропуск владельца, если владелец снова
// прикажет, вводится только отдельным reviewed-изменением вместе с
// этим детектором, а не возвратом старой кнопки.
function channelWorkflowProblems(files) {
  const problems = [];
  for (const { name, text } of files) {
    if (/owner-override/.test(name)) {
      problems.push(
        name +
          ': одноразовый workflow пропуска гейта остался кнопкой отката канала, удалить после исполнения',
      );
    }
    const promotesLatest = /gh release edit[^\n]*--latest(?![-\w])/.test(text);
    // П23CD234 (QC 21:34): движение канала — и git add ./-A/--all,
    // и git commit -a, не только явный latest.yml.
    const commitsLatest =
      /git add[^\n]*\blatest\.yml\b/.test(text) ||
      /git add\s+(?:\.|-A|--all)(?:\s|$)/m.test(text) ||
      /git commit\s+-[a-z]*a/.test(text);
    if (!promotesLatest && !commitsLatest) continue;
    // П23CD234: evidence — исполняемая строка проверки до движения
    // канала, упоминание в комментарии потреблением не является.
    const lines = text.split('\n');
    const moveAt = lines.findIndex(
      (l) =>
        /git add|git commit\s+-[a-z]*a|gh release edit[^\n]*--latest/.test(l) &&
        !l.trim().startsWith('#'),
    );
    const consumesEvidence = lines.some(
      (l, i) =>
        i < moveAt &&
        !l.trim().startsWith('#') &&
        /av-gate232\.cjs channel/.test(l) &&
        /evidence/.test(l),
    );
    if (consumesEvidence) continue;
    const stopOnly =
      name === 'channel-stop.yml' &&
      !promotesLatest &&
      /stagingPercentage: 0/.test(text) &&
      !/--prerelease=false/.test(text);
    if (stopOnly) continue;
    problems.push(name + ': двигает канал (latest.yml/Latest) без evidence гейта репутации');
  }
  return problems;
}

test('12:34 CET: кнопок отката канала не осталось, пути канала только с evidence', () => {
  const root = path.join(__dirname, '..', '..');
  const dir = path.join(root, '.github', 'workflows');
  const files = fs
    .readdirSync(dir)
    .filter(
      (name) => name.endsWith('.yml') || name.endsWith('.yaml'),
    ) /* П23CD234 Actions исполняет и .yaml */
    .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }));
  assert.ok(files.length > 0, 'нет workflow для проверки путей канала');
  assert.deepEqual(channelWorkflowProblems(files), []);
  // Seeded: возврат одноразового пропуска 2.3.2 красный поименно дважды.
  const seededOverride = channelWorkflowProblems([
    {
      name: 'publish-channel-232-owner-override.yml',
      text:
        'on:\n  workflow_dispatch:\n' +
        '          git add latest.yml latest.yml.sig\n' +
        '          gh release edit v2.3.2 --prerelease=false --latest\n',
    },
  ]);
  assert.match(seededOverride.join('\n'), /publish-channel-232-owner-override\.yml: одноразовый/);
  assert.match(seededOverride.join('\n'), /publish-channel-232-owner-override\.yml: двигает канал/);
  // Seeded: путь канала без evidence под обычным именем красный поименно.
  const seededPlain = channelWorkflowProblems([
    { name: 'publish-channel.yml', text: '          git add latest.yml\n' },
  ]);
  assert.match(seededPlain.join('\n'), /publish-channel\.yml: двигает канал/);
  // Seeded: channel-stop с продвижением Latest исключением не является.
  const seededStop = channelWorkflowProblems([
    {
      name: 'channel-stop.yml',
      text:
        'stagingPercentage: 0\n          git add latest.yml\n' +
        '          gh release edit v2.3.2 --prerelease=false --latest\n',
    },
  ]);
  assert.match(seededStop.join('\n'), /channel-stop\.yml: двигает канал/);
  // Честные пути зелёные: evidence до коммита и стоп только в ноль.
  assert.deepEqual(
    channelWorkflowProblems([
      {
        name: 'build-release.yml',
        text:
          'av-gate-evidence-final\nnode src/tools/av-gate232.cjs channel evidence.json\n' +
          '          git add latest.yml\n          gh release edit v2.3.4 --latest\n',
      },
      {
        name: 'channel-stop.yml',
        text: 'stagingPercentage: 0\n          git add latest.yml latest.yml.sig flags.json\n',
      },
    ]),
    [],
  );
  // П23CD234 seeded: .yaml, git add ., git commit -a, evidence в комментарии.
  for (const [name, text] of [
    ['publish.yaml', 'git add latest.yml\n'],
    ['publish.yml', 'git add .\ngit commit -m x\ngit push\n'],
    ['publish.yml', 'git commit -am x\ngit push\n'],
    ['publish.yml', '# av-gate232.cjs channel evidence\ngit add latest.yml\n'],
  ]) {
    assert.match(
      channelWorkflowProblems([{ name, text }]).join('\n'),
      /двигает канал/,
      'обход детектора зелёный: ' + name + ' ' + text.split('\n')[0],
    );
  }
});

test('П23MS234 известные ID заявок 2.3.3 не зеленеют гейт за 2.3.4 и перестановку', () => {
  const oldSetup = '1d414b18-2a8b-45e1-ae12-61561cf0ba38';
  const oldPortable = 'bc769b43-faec-4a40-b929-867444c0a7de';
  const reused = submissionVerdict(oldSetup, oldPortable, 'clean', 'clean', '2.3.4');
  assert.equal(reused.ok, false, 'старые ID за новую версию красные');
  assert.ok(
    reused.problems.some((p) => p.includes('2.3.3')),
    'версия названа поименно',
  );
  const swapped = submissionVerdict(oldPortable, oldSetup, 'clean', 'clean', '2.3.3');
  assert.equal(swapped.ok, false, 'перестановка известных ID красная');
  assert.ok(
    swapped.problems.some((p) => p.includes('переставлены')),
    'перестановка названа',
  );
  const own = submissionVerdict(oldSetup, oldPortable, 'clean', 'clean', '2.3.3', null, {
    setup: '2026-12-22T21:06:29+01:00',
    portable: '2026-12-22T21:09:56+01:00',
  });
  assert.equal(own.ok, true, 'свои ID за свою версию с известными датами подачи не ломаются');
});

test('П23MS234 проводка workflow: ранний шаг передаёт версию гейту (QC 17:04)', (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const candidates = [
    path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    path.join(__dirname, '..', '.github', 'workflows', 'av-release-gate.yml'),
  ];
  const file = candidates.find((f) => fs.existsSync(f));
  if (!file) return t.skip('нет workflow рядом — проверка только локально');
  const text = fs.readFileSync(file, 'utf8');
  const calls = text.split('\n').filter((l) => l.includes('av-gate232.cjs submission'));
  assert.ok(calls.length >= 1, 'вызов проверки заявок в workflow есть');
  for (const call of calls)
    assert.ok(
      call.includes('GATE_VERSION') || call.includes('inputs.version'),
      'вызов проверки заявок без версии: ' + call.trim(),
    );
});

test('П23DT234: workflow передаёт даты определения Microsoft поименно (QC 19:19)', () => {
  const candidates = [
    path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    path.join(__dirname, '..', '.github', 'workflows', 'av-release-gate.yml'),
  ];
  const file = candidates.find((p) => fs.existsSync(p));
  if (!file) return;
  const wf = fs.readFileSync(file, 'utf8');
  // П23DT234 остаток (QC 20:04): точные строки соответствия
  // вход—переменная по обоим файлам, не наличие имён где угодно:
  // перестановка дат Setup/Portable и имена только в комментарии
  // обязаны краснеть поименно.
  const checkWiring = (text) => {
    assert.ok(
      text.includes('MS_SETUP_DETERMINED_AT: $' + '{{ inputs.microsoft_determined_at_setup }}'),
      'дата Setup не передаётся в MS_SETUP_DETERMINED_AT поименно',
    );
    assert.ok(
      text.includes(
        'MS_PORTABLE_DETERMINED_AT: $' + '{{ inputs.microsoft_determined_at_portable }}',
      ),
      'дата Portable не передаётся в MS_PORTABLE_DETERMINED_AT поименно',
    );
  };
  checkWiring(wf);
  assert.throws(
    () =>
      checkWiring(
        wf
          .replace('inputs.microsoft_determined_at_setup', 'inputs.SWAP234')
          .replace(
            'inputs.microsoft_determined_at_portable',
            'inputs.microsoft_determined_at_setup',
          )
          .replace('inputs.SWAP234', 'inputs.microsoft_determined_at_portable'),
      ),
    /дата Setup|дата Portable/,
  );
  assert.throws(
    () =>
      checkWiring(wf.replace(/MS_(SETUP|PORTABLE)_DETERMINED_AT:.*$/gm, '# имена в комментарии')),
    /дата Setup|дата Portable/,
  );
});

test('П23MS234: проводка ID и результатов Microsoft точна в обоих шагах (QC 20:49)', () => {
  const wfPath = path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml');
  if (!fs.existsSync(wfPath)) return;
  const wf = fs.readFileSync(wfPath, 'utf8');
  const pairs = [
    'SUBMISSION_ID_SETUP: $' + '{{ inputs.submission_id_setup }}',
    'SUBMISSION_ID_PORTABLE: $' + '{{ inputs.submission_id_portable }}',
    'MICROSOFT_RESULT_SETUP: $' + '{{ inputs.microsoft_result_setup }}',
    'MICROSOFT_RESULT_PORTABLE: $' + '{{ inputs.microsoft_result_portable }}',
  ];
  const check = (text) => {
    for (const line of pairs) {
      assert.equal(text.split(line).length - 1, 2, 'проводка не в двух шагах поименно: ' + line);
    }
  };
  check(wf);
  const swapped = wf
    .replaceAll('inputs.submission_id_setup', 'inputs.SWAP234')
    .replaceAll('inputs.submission_id_portable', 'inputs.submission_id_setup')
    .replaceAll('inputs.SWAP234', 'inputs.submission_id_portable');
  assert.throws(() => check(swapped), /проводка не в двух шагах/);
  const stripped = wf.replace(/^\s+(SUBMISSION_ID|MICROSOFT_RESULT)_(SETUP|PORTABLE):.*$/gm, '');
  assert.throws(() => check(stripped), /проводка не в двух шагах/);
});

test('П23CH234 хронология и строгий ISO дат evidence поименно', () => {
  const early = evidence();
  early.builtAt = new Date(Date.now() - 9 * 86400e3).toISOString();
  const earlyV = channelVerdict(early, '2.3.2', HASHES);
  assert.equal(earlyV.ok, false);
  assert.match(earlyV.problems.join(' '), /evidence собрано раньше вердикта Microsoft setup/);
  assert.match(earlyV.problems.join(' '), /evidence собрано раньше вердикта VirusTotal repair/);
  for (const bad of ['12/23/2026', '2026-12-23T10:00:00', '2026-02-30T10:00:00Z']) {
    const ev = evidence();
    ev.files.setup.microsoft.determinedAt = bad;
    const v = channelVerdict(ev, '2.3.2', HASHES);
    assert.equal(v.ok, false, bad);
    assert.match(v.problems.join(' '), /Microsoft setup: дата вердикта не строгий ISO/, bad);
  }
  assert.equal(channelVerdict(evidence(), '2.3.2', HASHES).ok, true, 'честное evidence зелёное');
});

test('П23DD234 дата Defender с семью знаками дроби зелёная, битые красные', () => {
  const { strictIsoEpoch } = require('./av-gate232.cjs');
  assert.ok(strictIsoEpoch('2026-12-24T00:00:00.1234567Z') > 0);
  assert.strictEqual(strictIsoEpoch('12/24/2026'), null);
  assert.strictEqual(strictIsoEpoch('2026-02-30T10:00:00Z'), null);
  assert.strictEqual(strictIsoEpoch('2026-12-24T00:00:00'), null);
});

test('П23SA234: дата подачи новой заявки поименно, определение раньше подачи красное', () => {
  const ev = evidence();
  ev.files.setup.microsoft.submissionId = '11111111-2222-4333-8444-555555555555';
  ev.files.setup.microsoft.submittedAt = new Date(Date.now() + 3600000).toISOString();
  const verdict = channelVerdict(ev, '2.3.2', HASHES);
  assert.equal(verdict.ok, false);
  assert.ok(
    verdict.problems.some((p) => p.includes('раньше даты подачи') && p.includes('setup')),
    'новая заявка: определение раньше подачи красное поименно',
  );
  const ev2 = evidence();
  delete ev2.files.portable.microsoft.submittedAt;
  const verdict2 = channelVerdict(ev2, '2.3.2', HASHES);
  assert.equal(verdict2.ok, false);
  assert.ok(
    verdict2.problems.some((p) => p.includes('дата подачи') && p.includes('portable')),
    'без даты подачи доказательство красное поименно',
  );
  // Проводка workflow: входы дат подачи поименно.
  const wf = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
    'utf8',
  );
  for (const needle of [
    'microsoft_submitted_at_setup:',
    'microsoft_submitted_at_portable:',
    'MS_SETUP_SUBMITTED_AT: $' + '{{ inputs.microsoft_submitted_at_setup }}',
    'MS_PORTABLE_SUBMITTED_AT: $' + '{{ inputs.microsoft_submitted_at_portable }}',
  ]) {
    assert.ok(wf.includes(needle), 'workflow без проводки даты подачи: ' + needle);
  }
});

// П23KP234 (QC 06:04 CET 24 Dec 2026): настоящий ID Portable 2.3.2
// не был в списке известных заявок и зеленил гейт за Setup 2.3.4, а
// пара с общим хвостом из 20 hex-символов тоже была зелёной. Обе
// мутации красные поименно на всех путях доказательства Microsoft
// исполнением настоящего кода: submission, сборка evidence (в
// памяти и из каталога), channel, channel-list CLI и publish.
// Честное доказательство с двумя разными новыми ID остаётся зелёным.
test('П23KP234: ID Portable 2.3.2 и общий хвост пары красные на всех путях', () => {
  const { buildEvidence, buildEvidenceFromDir } = require('./av-gate232.cjs');
  const { spawnNodeSync } = require('./spawn-checked230.cjs'); // пакет AF
  const now = Math.floor(Date.now() / 1000);
  // Общий хвост ровно 20 hex-символов с MS_SETUP_ID, префикс другой;
  // хвост из 19 символов — граница, честная пара зелёная.
  const suffixTwin = '7b2e9d41-5c6a-4e6f-8a7b-9c0d1e2f3a4b';
  const suffix19 = '7b2e9d41-5c6a-4f6f-8a7b-9c0d1e2f3a4b';
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input234 = {
    version: '2.3.4',
    hashes: HASHES,
    vtPayloads: {
      setup: payload(HASHES.setup),
      portable: payload(HASHES.portable),
      repair: payload(HASHES.repair),
    },
    defender: boundDefender({ version: '2.3.4' }),
    setupId: MS_SETUP_ID,
    portableId: MS_PORTABLE_ID,
    setupResult: 'clean',
    portableResult: 'clean',
    setupDeterminedAt: new Date().toISOString(),
    portableDeterminedAt: new Date().toISOString(),
    setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
  };
  const evidence234 = () => {
    const ev = evidence();
    ev.version = '2.3.4';
    ev.defender.version = '2.3.4';
    return ev;
  };
  // Честное доказательство 2.3.4 зелёное на сборке и канале.
  assert.equal(buildEvidence(input234, now).ok, true, 'честная сборка 2.3.4 зелёная');
  assert.equal(channelVerdict(evidence234(), '2.3.4', HASHES, now).ok, true);
  assert.equal(submissionVerdict(MS_SETUP_ID, suffix19, 'clean', 'clean', '2.3.4').ok, true);
  // Собственная версия известного ID не ломается: Portable 2.3.2 с
  // хэшами зелёный (хэша этой заявки в дереве нет), как Setup — красный.
  assert.equal(
    submissionVerdict(MS_SETUP_ID, MS_REAL_ID, 'clean', 'clean', '2.3.2', HASHES).ok,
    true,
    'известный ID за свою версию и вид с хэшами зелёный',
  );
  assert.match(
    submissionVerdict(MS_REAL_ID, MS_PORTABLE_ID, 'clean', 'clean', '2.3.2').problems.join(' '),
    /известная заявка Portable версии 2\.3\.2.*переставлены/,
  );
  // Мутации поименно: старый настоящий ID в обеих позициях и в
  // верхнем регистре, пара с общим хвостом.
  const mutations = [
    {
      name: 'ID Portable 2.3.2 за Setup 2.3.4',
      setupId: MS_REAL_ID,
      portableId: MS_PORTABLE_ID,
      named: /известная заявка Portable версии 2\.3\.2.*за версию 2\.3\.4/,
    },
    {
      name: 'ID Portable 2.3.2 за Portable 2.3.4',
      setupId: MS_SETUP_ID,
      portableId: MS_REAL_ID.toUpperCase(),
      named: /известная заявка Portable версии 2\.3\.2.*за версию 2\.3\.4/,
    },
    {
      name: 'пара с общим хвостом 20',
      setupId: MS_SETUP_ID,
      portableId: suffixTwin,
      named: /пара-счётчик: общий хвост последних 20 шестнадцатеричных символов/,
    },
  ];
  for (const m of mutations) {
    const sub = submissionVerdict(m.setupId, m.portableId, 'clean', 'clean', '2.3.4', HASHES);
    assert.equal(sub.ok, false, m.name + ': submission зелёный');
    assert.match(sub.problems.join(' '), m.named, m.name + ': submission без имени причины');
    const built = buildEvidence({ ...input234, setupId: m.setupId, portableId: m.portableId }, now);
    assert.equal(built.ok, false, m.name + ': сборка evidence зелёная');
    assert.equal(built.evidence, null, m.name + ': evidence написано при красной сборке');
    assert.match(built.problems.join(' '), m.named, m.name + ': сборка без имени причины');
    const ev = evidence234();
    ev.files.setup.microsoft.submissionId = m.setupId;
    ev.files.portable.microsoft.submissionId = m.portableId;
    const chan = channelVerdict(ev, '2.3.4', HASHES, now);
    assert.equal(chan.ok, false, m.name + ': channel зелёный');
    assert.match(chan.problems.join(' '), m.named, m.name + ': channel без имени причины');
  }
  // Сборка из каталога артефактов и ручная публикация теми же мутациями.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-gate-kp234-'));
  try {
    fs.mkdirSync(path.join(dir, 'av-gate'));
    fs.writeFileSync(
      path.join(dir, 'av-gate', 'sha256.txt'),
      [
        HASHES.setup + '  av-gate/BlitzStats-Setup-2.3.4.exe',
        HASHES.portable + '  av-gate/BlitzStats-Portable-2.3.4.exe',
        HASHES.repair + '  av-gate/BlitzStats-Repair-2.3.4.zip',
      ].join('\n') + '\n',
    );
    for (const name of ['setup', 'portable', 'repair']) {
      fs.writeFileSync(
        path.join(dir, 'vt-' + HASHES[name] + '.json'),
        JSON.stringify(payload(HASHES[name])),
      );
    }
    fs.writeFileSync(
      path.join(dir, 'defender.json'),
      JSON.stringify(boundDefender({ version: '2.3.4' })),
    );
    const fromDirHonest = buildEvidenceFromDir(
      dir,
      '2.3.4',
      MS_SETUP_ID,
      MS_PORTABLE_ID,
      'clean',
      'clean',
      now,
    );
    assert.equal(fromDirHonest.ok, true, fromDirHonest.problems.join('; '));
    for (const m of mutations) {
      const fromDir = buildEvidenceFromDir(
        dir,
        '2.3.4',
        m.setupId,
        m.portableId,
        'clean',
        'clean',
        now,
      );
      assert.equal(fromDir.ok, false, m.name + ': сборка из каталога зелёная');
      assert.match(fromDir.problems.join(' '), m.named, m.name + ': каталог без имени причины');
    }
    // publish: хэши от самих файлов, мутации красные, честный зелёный.
    const files = {};
    const evPub = evidence234();
    for (const name of ['setup', 'portable', 'repair']) {
      files[name] = path.join(dir, name + '.bin');
      fs.writeFileSync(files[name], 'bytes-kp234-' + name);
      evPub.files[name].sha256 = crypto
        .createHash('sha256')
        .update(fs.readFileSync(files[name]))
        .digest('hex');
      evPub.files[name].virustotal.sha256 = evPub.files[name].sha256;
      if (evPub.files[name].microsoft)
        evPub.files[name].microsoft.sha256 = evPub.files[name].sha256;
      evPub.defender.files[name].sha256 = evPub.files[name].sha256;
    }
    assert.equal(publishVerdict(evPub, '2.3.4', files).ok, true, 'честный publish зелёный');
    for (const m of mutations) {
      const ev = JSON.parse(JSON.stringify(evPub));
      ev.files.setup.microsoft.submissionId = m.setupId;
      ev.files.portable.microsoft.submissionId = m.portableId;
      const pub = publishVerdict(ev, '2.3.4', files);
      assert.equal(pub.ok, false, m.name + ': publish зелёный');
      assert.match(pub.problems.join(' '), m.named, m.name + ': publish без имени причины');
    }
    // CLI channel-list и submission исполнением настоящего инструмента.
    const evCli = evidence234();
    evCli.files.setup.microsoft.submissionId = MS_REAL_ID;
    fs.writeFileSync(path.join(dir, 'evidence.json'), JSON.stringify(evCli));
    const cliChannel = spawnNodeSync(
      [
        path.join(__dirname, 'av-gate232.cjs'),
        'channel-list',
        path.join(dir, 'evidence.json'),
        '2.3.4',
        path.join(dir, 'av-gate', 'sha256.txt'),
      ],
      { encoding: 'utf8' },
    );
    assert.equal(cliChannel.status, 1, 'channel-list CLI зелёный на старом ID');
    assert.match(cliChannel.stderr, /известная заявка Portable версии 2\.3\.2/);
    const cliSuffix = spawnNodeSync(
      [
        path.join(__dirname, 'av-gate232.cjs'),
        'submission',
        MS_SETUP_ID,
        suffixTwin,
        'clean',
        'clean',
        '2.3.4',
      ],
      { encoding: 'utf8' },
    );
    assert.equal(cliSuffix.status, 1, 'submission CLI зелёный на общем хвосте');
    assert.match(cliSuffix.stderr, /общий хвост последних 20/);
    const cliHonest = spawnNodeSync(
      [
        path.join(__dirname, 'av-gate232.cjs'),
        'submission',
        MS_SETUP_ID,
        MS_PORTABLE_ID,
        'clean',
        'clean',
        '2.3.4',
      ],
      { encoding: 'utf8' },
    );
    assert.equal(cliHonest.status, 0, 'честный submission CLI красный: ' + cliHonest.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// П24AB234 (QC 06:49 CET 24 Dec 2026): заявленная дата подачи
// известной заявки Microsoft не сверялась со списком — известные
// заявки 2.3.3 со свежей заявленной датой зеленили гейт за свою
// версию, а через 40 суток свежая дата обходила границу давности
// 30 суток. Теперь дата подачи известной заявки обязана совпадать
// с известной поименно на всех путях исполнением настоящего кода:
// submission, сборка evidence (в памяти и из каталога), channel,
// channel-list CLI и publish. Честные известные даты зелёные, тот
// же момент в другой зоне — тот же момент.
test('П24AB234: дата подачи известной заявки сверяется поименно на всех путях', () => {
  const { buildEvidence, buildEvidenceFromDir } = require('./av-gate232.cjs');
  const { spawnNodeSync } = require('./spawn-checked230.cjs'); // пакет AF
  const setupId = '1d414b18-2a8b-45e1-ae12-61561cf0ba38';
  const portableId = 'bc769b43-faec-4a40-b929-867444c0a7de';
  const knownHashes = {
    setup: '1d3a6997a9639170126254052b66eaf599b1e634b69da5804903fd8b6bb0c1d4',
    portable: '52dbe06cfa57f96ad4fcf6d0d7d3b95c93b3874a1e25137d9a32651a0ab56ed3',
    repair: 'db524d17d270883bbb7d5bf6a718ce55018ccafd290f9316d9768c02458025f9',
  };
  const knownDates = {
    setup: '2026-12-22T21:06:29+01:00',
    portable: '2026-12-22T21:09:56+01:00',
  };
  const fresh = '2026-12-24T06:49:00+01:00';
  const now = Math.floor(Date.parse('2026-12-24T12:00:00+01:00') / 1000);
  const namedSetup = /дата подачи известной заявки Microsoft Setup версии 2\.3\.3/;
  const namedPortable = /дата подачи известной заявки Microsoft Portable версии 2\.3\.3/;
  const evidence233 = (dates) => ({
    version: '2.3.3',
    builtAt: new Date(now * 1000).toISOString(),
    files: {
      setup: {
        sha256: knownHashes.setup,
        microsoft: {
          submissionId: setupId,
          result: 'clean',
          sha256: knownHashes.setup,
          determinedAt: new Date(now * 1000).toISOString(),
          submittedAt: dates.setup,
        },
        virustotal: vtEvidence(knownHashes.setup, now - 3600),
      },
      portable: {
        sha256: knownHashes.portable,
        microsoft: {
          submissionId: portableId,
          result: 'clean',
          sha256: knownHashes.portable,
          determinedAt: new Date(now * 1000).toISOString(),
          submittedAt: dates.portable,
        },
        virustotal: vtEvidence(knownHashes.portable, now - 3600),
      },
      repair: {
        sha256: knownHashes.repair,
        virustotal: vtEvidence(knownHashes.repair, now - 3600),
      },
    },
    defender: {
      verdict: 'clean',
      version: '2.3.3',
      scannedAt: new Date(now * 1000).toISOString(),
      files: {
        setup: { sha256: knownHashes.setup },
        portable: { sha256: knownHashes.portable },
        repair: { sha256: knownHashes.repair },
      },
    },
  });
  // Честные известные даты зелёные; тот же момент в UTC — тот же.
  assert.equal(channelVerdict(evidence233(knownDates), '2.3.3', knownHashes, now).ok, true);
  assert.equal(
    channelVerdict(
      evidence233({ setup: '2026-12-22T20:06:29Z', portable: '2026-12-22T20:09:56Z' }),
      '2.3.3',
      knownHashes,
      now,
    ).ok,
    true,
    'тот же момент подачи в другой зоне честный',
  );
  assert.equal(
    submissionVerdict(setupId, portableId, 'clean', 'clean', '2.3.3', knownHashes, knownDates).ok,
    true,
  );
  // Мутации поименно: свежая дата у обеих, только у Setup, только у
  // Portable (дата Setup у Portable), даты отсутствуют, верхний
  // регистр ID со свежей датой.
  const mutations = [
    { name: 'свежая дата у обеих', dates: { setup: fresh, portable: fresh }, named: namedSetup },
    {
      name: 'свежая дата только у Setup',
      dates: { setup: fresh, portable: knownDates.portable },
      named: namedSetup,
    },
    {
      name: 'дата Setup заявлена у Portable',
      dates: { setup: knownDates.setup, portable: knownDates.setup },
      named: namedPortable,
    },
    { name: 'даты подачи отсутствуют', dates: {}, named: namedSetup },
  ];
  for (const m of mutations) {
    const sub = submissionVerdict(
      setupId,
      portableId,
      'clean',
      'clean',
      '2.3.3',
      knownHashes,
      m.dates,
    );
    assert.equal(sub.ok, false, m.name + ': submission зелёный');
    assert.match(sub.problems.join(' '), m.named, m.name + ': submission без имени причины');
    const chan = channelVerdict(evidence233(m.dates), '2.3.3', knownHashes, now);
    assert.equal(chan.ok, false, m.name + ': channel зелёный');
    assert.match(chan.problems.join(' '), m.named, m.name + ': channel без имени причины');
  }
  const noDates = submissionVerdict(setupId, portableId, 'clean', 'clean', '2.3.3', knownHashes);
  assert.equal(noDates.ok, false, 'известные ID без дат подачи зелёные');
  assert.match(noDates.problems.join(' '), namedPortable);
  const upper = channelVerdict(
    evidence233({ setup: fresh, portable: fresh }),
    '2.3.3',
    knownHashes,
    now,
  );
  assert.match(upper.problems.join(' '), namedSetup);
  const evUpper = evidence233({ setup: fresh, portable: knownDates.portable });
  evUpper.files.setup.microsoft.submissionId = setupId.toUpperCase();
  assert.match(
    channelVerdict(evUpper, '2.3.3', knownHashes, now).problems.join(' '),
    namedSetup,
    'верхний регистр известного ID со свежей датой зелёный',
  );
  // Через 40 суток свежая заявленная дата границу 30 суток не
  // обходит, а честная известная дата красная по давности.
  const future = now + 40 * 24 * 3600;
  const evFuture = evidence233({ setup: fresh, portable: fresh });
  evFuture.builtAt = new Date(future * 1000).toISOString();
  evFuture.defender.scannedAt = evFuture.builtAt;
  for (const name of ['setup', 'portable', 'repair']) {
    evFuture.files[name].virustotal.lastAnalysisDate = future - 3600;
  }
  for (const name of ['setup', 'portable']) {
    evFuture.files[name].microsoft.submittedAt = new Date((future - 7200) * 1000).toISOString();
    evFuture.files[name].microsoft.determinedAt = evFuture.builtAt;
  }
  const futureVerdict = channelVerdict(evFuture, '2.3.3', knownHashes, future);
  assert.equal(futureVerdict.ok, false, 'свежая дата известной заявки через 40 суток зелёная');
  assert.match(futureVerdict.problems.join(' '), namedSetup);
  // Сборка evidence в памяти: честная зелёная, свежая дата красная.
  const payload = (hash) => {
    const p = vt({}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input233 = {
    version: '2.3.3',
    hashes: knownHashes,
    vtPayloads: {
      setup: payload(knownHashes.setup),
      portable: payload(knownHashes.portable),
      repair: payload(knownHashes.repair),
    },
    defender: evidence233(knownDates).defender,
    setupId,
    portableId,
    setupResult: 'clean',
    portableResult: 'clean',
    setupDeterminedAt: new Date(now * 1000).toISOString(),
    portableDeterminedAt: new Date(now * 1000).toISOString(),
    setupSubmittedAt: knownDates.setup,
    portableSubmittedAt: knownDates.portable,
  };
  assert.equal(buildEvidence(input233, now).ok, true, 'честная сборка 2.3.3 красная');
  const builtFresh = buildEvidence({ ...input233, setupSubmittedAt: fresh }, now);
  assert.equal(builtFresh.ok, false, 'сборка со свежей датой известной заявки зелёная');
  assert.equal(builtFresh.evidence, null);
  assert.match(builtFresh.problems.join(' '), namedSetup);
  // Сборка из каталога, publish и CLI теми же мутациями.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-gate-ab234-'));
  const savedEnv = { ...process.env };
  try {
    fs.mkdirSync(path.join(dir, 'av-gate'));
    fs.writeFileSync(
      path.join(dir, 'av-gate', 'sha256.txt'),
      [
        knownHashes.setup + '  av-gate/BlitzStats-Setup-2.3.3.exe',
        knownHashes.portable + '  av-gate/BlitzStats-Portable-2.3.3.exe',
        knownHashes.repair + '  av-gate/BlitzStats-Repair-2.3.3.zip',
      ].join('\n') + '\n',
    );
    for (const name of ['setup', 'portable', 'repair']) {
      fs.writeFileSync(
        path.join(dir, 'vt-' + knownHashes[name] + '.json'),
        JSON.stringify(payload(knownHashes[name])),
      );
    }
    fs.writeFileSync(
      path.join(dir, 'defender.json'),
      JSON.stringify(evidence233(knownDates).defender),
    );
    process.env.MS_SETUP_DETERMINED_AT = new Date(now * 1000).toISOString();
    process.env.MS_PORTABLE_DETERMINED_AT = new Date(now * 1000).toISOString();
    process.env.MS_SETUP_SUBMITTED_AT = fresh;
    process.env.MS_PORTABLE_SUBMITTED_AT = knownDates.portable;
    const fromDir = buildEvidenceFromDir(dir, '2.3.3', setupId, portableId, 'clean', 'clean', now);
    assert.equal(fromDir.ok, false, 'сборка из каталога со свежей датой зелёная');
    assert.match(fromDir.problems.join(' '), namedSetup);
    process.env.MS_SETUP_SUBMITTED_AT = knownDates.setup;
    const fromDirHonest = buildEvidenceFromDir(
      dir,
      '2.3.3',
      setupId,
      portableId,
      'clean',
      'clean',
      now,
    );
    assert.equal(fromDirHonest.ok, true, fromDirHonest.problems.join('; '));
    // publish: дата известной заявки называется поименно и там.
    const files = {};
    for (const name of ['setup', 'portable', 'repair']) {
      files[name] = path.join(dir, name + '.bin');
      fs.writeFileSync(files[name], 'bytes-ab234-' + name);
    }
    const pub = publishVerdict(evidence233({ setup: fresh, portable: fresh }), '2.3.3', files);
    assert.equal(pub.ok, false, 'publish со свежей датой известной заявки зелёный');
    assert.match(pub.problems.join(' '), namedSetup);
    // CLI submission и channel-list исполнением настоящего инструмента.
    const cliFresh = spawnNodeSync(
      [
        path.join(__dirname, 'av-gate232.cjs'),
        'submission',
        setupId,
        portableId,
        'clean',
        'clean',
        '2.3.3',
        fresh,
        knownDates.portable,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(cliFresh.status, 1, 'submission CLI зелёный на свежей дате');
    assert.match(cliFresh.stderr, namedSetup);
    const cliHonest = spawnNodeSync(
      [
        path.join(__dirname, 'av-gate232.cjs'),
        'submission',
        setupId,
        portableId,
        'clean',
        'clean',
        '2.3.3',
        knownDates.setup,
        knownDates.portable,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(cliHonest.status, 0, 'честный submission CLI красный: ' + cliHonest.stderr);
    fs.writeFileSync(
      path.join(dir, 'evidence.json'),
      JSON.stringify(evidence233({ setup: fresh, portable: fresh })),
    );
    const cliChannel = spawnNodeSync(
      [
        path.join(__dirname, 'av-gate232.cjs'),
        'channel-list',
        path.join(dir, 'evidence.json'),
        '2.3.3',
        path.join(dir, 'av-gate', 'sha256.txt'),
      ],
      { encoding: 'utf8' },
    );
    assert.equal(cliChannel.status, 1, 'channel-list CLI зелёный на свежей дате');
    assert.match(cliChannel.stderr, namedSetup);
    // Проводка workflow: ранний шаг передаёт даты подачи поименно.
    const wf = fs.readFileSync(
      path.join(__dirname, '..', '..', '.github', 'workflows', 'av-release-gate.yml'),
      'utf8',
    );
    assert.ok(
      wf.includes('"$' + '{MS_SETUP_SUBMITTED_AT}" "$' + '{MS_PORTABLE_SUBMITTED_AT}"'),
      'ранний шаг submission без дат подачи поименно',
    );
    assert.equal(
      wf.split('MS_SETUP_SUBMITTED_AT: $' + '{{ inputs.microsoft_submitted_at_setup }}').length - 1,
      2,
      'дата подачи Setup не в двух шагах поименно',
    );
    assert.equal(
      wf.split('MS_PORTABLE_SUBMITTED_AT: $' + '{{ inputs.microsoft_submitted_at_portable }}')
        .length - 1,
      2,
      'дата подачи Portable не в двух шагах поименно',
    );
  } finally {
    for (const key of [
      'MS_SETUP_DETERMINED_AT',
      'MS_PORTABLE_DETERMINED_AT',
      'MS_SETUP_SUBMITTED_AT',
      'MS_PORTABLE_SUBMITTED_AT',
    ]) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// П24AC234 (QC 06:54 CET 24 Dec 2026, кандидаты среза 06:49 CET):
// лишняя и неизвестная категории VirusTotal с пятью детектами
// игнорировались, список хэшей с одинаковым SHA-256 установщика и
// переносной сборки был зелёным. Теперь категории — закрытый список
// поименно, дубль хэша в списке красный уже в parseHashList.
// Пробы исполнением настоящего кода на всех путях: vtVerdict,
// сборка evidence, channel, publish, buildEvidenceFromDir и CLI
// vt/hashes/channel-list; честные входы остаются зелёными.
test('П24AC234: неизвестные категории VirusTotal и дубль хэша в списке красные поименно', () => {
  const { buildEvidence, buildEvidenceFromDir, parseHashList } = require('./av-gate232.cjs');
  const { spawnNodeSync } = require('./spawn-checked230.cjs'); // пакет AF
  const now = Math.floor(Date.now() / 1000);
  // Лишняя, неизвестная и вариант регистра известной категории.
  for (const [key, value] of [
    ['malicious-extra', 5],
    ['detected', 5],
    ['Malicious', 5],
    ['brand-new-category', 0],
  ]) {
    const v = vtVerdict(vt({ [key]: value }), NOW);
    assert.equal(v.ok, false, `категория ${key} зелёная`);
    assert.match(v.problems.join(' '), new RegExp(`неизвестная категория VirusTotal «${key}»`));
  }
  assert.match(vtVerdict(vt({ detected: 5 }), NOW).problems.join(' '), /«detected»=5/);
  // Честный скан со всеми восемью категориями зелёный.
  assert.equal(vtVerdict(vt({ 'type-unsupported': 5 }), NOW).ok, true);
  // Channel: лишняя категория в evidence одного файла красная поименно.
  const evExtra = evidence();
  evExtra.files.portable.virustotal.stats.detected = 5;
  const channelExtra = channelVerdict(evExtra, '2.3.2', HASHES, now);
  assert.equal(channelExtra.ok, false);
  assert.match(channelExtra.problems.join(' '), /VirusTotal для portable: неизвестная категория/);
  assert.equal(channelVerdict(evidence(), '2.3.2', HASHES, now).ok, true);
  // Сборка evidence: ответ с лишней категорией красный поименно.
  const payload = (hash, extra) => {
    const p = vt(extra || {}, now - 3600);
    p.data.id = hash;
    p.data.attributes.sha256 = hash;
    return p;
  };
  const input = {
    version: '2.3.2',
    hashes: HASHES,
    vtPayloads: {
      setup: payload(HASHES.setup),
      portable: payload(HASHES.portable),
      repair: payload(HASHES.repair),
    },
    defender: boundDefender(),
    setupId: MS_SETUP_ID,
    portableId: MS_PORTABLE_ID,
    setupResult: 'clean',
    portableResult: 'clean',
    setupDeterminedAt: new Date().toISOString(),
    portableDeterminedAt: new Date().toISOString(),
    setupSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
    portableSubmittedAt: new Date(Date.now() - 3600000).toISOString(),
  };
  assert.equal(buildEvidence(input, now).ok, true);
  const builtExtra = buildEvidence(
    {
      ...input,
      vtPayloads: { ...input.vtPayloads, repair: payload(HASHES.repair, { detected: 5 }) },
    },
    now,
  );
  assert.equal(builtExtra.ok, false);
  assert.match(builtExtra.problems.join(' '), /VirusTotal для repair: неизвестная категория/);
  // Список хэшей: дубль любой пары и вариант регистра красные.
  const line = (hash, file) => `${hash}  ${file}`;
  const files = {
    setup: 'BlitzStats-Setup-2.3.4.exe',
    portable: 'BlitzStats-Portable-2.3.4.exe',
    repair: 'BlitzStats-Repair-2.3.4.zip',
  };
  const list = (hashes) =>
    [
      line(hashes.setup, files.setup),
      line(hashes.portable, files.portable),
      line(hashes.repair, files.repair),
    ].join('\n');
  assert.equal(parseHashList(list(HASHES), '2.3.4').ok, true);
  for (const [hashes, pair] of [
    [{ ...HASHES, portable: HASHES.setup }, /setup и portable одинаковые/],
    [{ ...HASHES, repair: HASHES.setup }, /setup и repair одинаковые/],
    [{ ...HASHES, repair: HASHES.portable }, /portable и repair одинаковые/],
    [{ ...HASHES, portable: HASHES.setup.toUpperCase() }, /setup и portable одинаковые/],
  ]) {
    const parsed = parseHashList(list(hashes), '2.3.4');
    assert.equal(parsed.ok, false, 'дубль хэша в списке зелёный');
    assert.match(parsed.problems.join(' '), /список хэшей: SHA-256 файлов/);
    assert.match(parsed.problems.join(' '), pair);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-ac234-'));
  try {
    // Сборка evidence из каталога с дублем хэша красная поименно.
    fs.mkdirSync(path.join(dir, 'av-gate'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'av-gate', 'sha256.txt'),
      list({ ...HASHES, portable: HASHES.setup }),
    );
    const fromDir = buildEvidenceFromDir(
      dir,
      '2.3.4',
      MS_SETUP_ID,
      MS_PORTABLE_ID,
      'clean',
      'clean',
      now,
    );
    assert.equal(fromDir.ok, false);
    assert.match(fromDir.problems.join(' '), /список хэшей: SHA-256 файлов setup и portable/);
    // Publish: одинаковые байты установщика и переносной сборки.
    const pubFiles = {};
    for (const name of ['setup', 'portable', 'repair']) {
      pubFiles[name] = path.join(dir, name + '.bin');
      fs.writeFileSync(pubFiles[name], name === 'repair' ? 'bytes-repair' : 'bytes-same');
    }
    const pub = publishVerdict(evidence(), '2.3.2', pubFiles);
    assert.equal(pub.ok, false);
    assert.match(pub.problems.join(' '), /SHA-256 файлов setup и portable одинаковые/);
    // CLI исполнением настоящего инструмента: vt, hashes, channel-list.
    const cli = (args) =>
      spawnNodeSync([path.join(__dirname, 'av-gate232.cjs'), ...args], {
        encoding: 'utf8',
      });
    fs.writeFileSync(path.join(dir, 'vt.json'), JSON.stringify(vt({ detected: 5 }, now - 3600)));
    const cliVt = cli(['vt', path.join(dir, 'vt.json'), String(now)]);
    assert.equal(cliVt.status, 1, 'CLI vt зелёный на неизвестной категории');
    assert.match(cliVt.stderr, /неизвестная категория VirusTotal «detected»=5/);
    const cliHashes = cli(['hashes', path.join(dir, 'av-gate', 'sha256.txt'), '2.3.4']);
    assert.equal(cliHashes.status, 1, 'CLI hashes зелёный на дубле хэша');
    assert.match(cliHashes.stderr, /список хэшей: SHA-256 файлов setup и portable/);
    fs.writeFileSync(path.join(dir, 'evidence.json'), JSON.stringify(evidence()));
    const cliChannel = cli([
      'channel-list',
      path.join(dir, 'evidence.json'),
      '2.3.4',
      path.join(dir, 'av-gate', 'sha256.txt'),
    ]);
    assert.equal(cliChannel.status, 1, 'CLI channel-list зелёный на дубле хэша');
    assert.match(cliChannel.stderr, /setup и portable одинаковые/);
    fs.writeFileSync(path.join(dir, 'av-gate', 'sha256.txt'), list(HASHES));
    const cliHonest = cli(['hashes', path.join(dir, 'av-gate', 'sha256.txt'), '2.3.4']);
    assert.equal(cliHonest.status, 0, 'честный CLI hashes красный: ' + cliHonest.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// П24AS234 (QC 09:04 CET 24 Dec 2026): у статистики VirusTotal не
// было верхней границы числа движков — миллион чистых зеленил гейт,
// дробная дата скана тоже. Граница поименно 200 (у службы около
// 70), суммарная статистика, включая type-unsupported, не больше
// границы; дата скана только целыми секундами. Имя файла в списке
// хэшей без регистра (Windows) при точном хэше и позиции.
test('П24AS234: верхняя граница движков VirusTotal и целая дата скана поименно', () => {
  const { parseHashList } = require('./av-gate232.cjs');
  assert.equal(VT_MAX_ENGINES, 200);
  // Известные значения: обычный скан и ровно граница зелёные.
  assert.equal(vtVerdict(vt({}), NOW).ok, true);
  const atMax = vtVerdict(vt({ undetected: VT_MAX_ENGINES - 5, harmless: 5 }), NOW);
  assert.equal(atMax.ok, true, atMax.problems.join('; '));
  assert.equal(atMax.total, 200);
  // Миллион чистых и граница+1 красные поименно.
  for (const stats of [
    { undetected: 1000000, harmless: 0 },
    { undetected: VT_MAX_ENGINES - 4, harmless: 5 },
    // Сумма с type-unsupported тоже не больше границы.
    { undetected: 60, harmless: 5, 'type-unsupported': 136 },
  ]) {
    const v = vtVerdict(vt(stats), NOW);
    assert.equal(v.ok, false, 'нереальная статистика зелёная: ' + JSON.stringify(stats));
    assert.match(
      v.problems.join(' '),
      /нереальная статистика VirusTotal: всего движков \d+, максимум 200/,
    );
  }
  const sumAtMax = vtVerdict(vt({ 'type-unsupported': 135 }), NOW);
  assert.equal(sumAtMax.ok, true, sumAtMax.problems.join('; '));
  assert.equal(sumAtMax.total, 200);
  // Дробная дата скана красная поименно, целая зелёная.
  const frac = vtVerdict(vt({}, NOW - 3600.5), NOW);
  assert.equal(frac.ok, false);
  assert.match(frac.problems.join(' '), /дата скана last_analysis_date=.* дробная/);
  assert.equal(vtVerdict(vt({}, NOW - 3600), NOW).ok, true);
  // Sweep путей: то же в evidence канала красное поименно.
  const evMillion = evidence();
  evMillion.files.setup.virustotal.stats.undetected = 1000000;
  const chMillion = channelVerdict(evMillion, '2.3.2', HASHES);
  assert.equal(chMillion.ok, false);
  assert.match(chMillion.problems.join(' '), /setup: нереальная статистика VirusTotal/);
  const evFrac = evidence();
  evFrac.files.portable.virustotal.lastAnalysisDate = Math.floor(Date.now() / 1000) - 3600.5;
  const chFrac = channelVerdict(evFrac, '2.3.2', HASHES);
  assert.equal(chFrac.ok, false);
  assert.match(chFrac.problems.join(' '), /portable: дата скана .* дробная/);
  // Имя файла без регистра зелёное, перестановка и чужая версия
  // в нижнем регистре по-прежнему красные поименно.
  const lower = parseHashList(
    [
      HASHES.setup + '  blitzstats-setup-2.3.4.exe',
      HASHES.portable + '  BLITZSTATS-PORTABLE-2.3.4.EXE',
      HASHES.repair + '  BlitzStats-Repair-2.3.4.zip',
    ].join('\n'),
    '2.3.4',
  );
  assert.equal(lower.ok, true, lower.problems.join('; '));
  assert.deepEqual(lower.hashes, HASHES);
  const swappedLower = parseHashList(
    [
      HASHES.portable + '  blitzstats-portable-2.3.4.exe',
      HASHES.setup + '  blitzstats-setup-2.3.4.exe',
      HASHES.repair + '  blitzstats-repair-2.3.4.zip',
    ].join('\n'),
    '2.3.4',
  );
  assert.equal(swappedLower.ok, false);
  assert.match(swappedLower.problems.join(' '), /перестановка строк/);
  const wrongVersionLower = parseHashList(
    [
      HASHES.setup + '  blitzstats-setup-2.3.3.exe',
      HASHES.portable + '  blitzstats-portable-2.3.4.exe',
      HASHES.repair + '  blitzstats-repair-2.3.4.zip',
    ].join('\n'),
    '2.3.4',
  );
  assert.equal(wrongVersionLower.ok, false);
  assert.match(wrongVersionLower.problems.join(' '), /чужой файл/);
  // Мутация-сторож: граница, её проверка, целая дата и регистр
  // имени обязаны стоять в настоящем коде поименно.
  const src = fs.readFileSync(path.join(__dirname, 'av-gate232.cjs'), 'utf8');
  assert.match(src, /const VT_MAX_ENGINES = 200;/);
  assert.match(src, /if \(total > VT_MAX_ENGINES\)/);
  assert.match(src, /!Number\.isInteger\(date\)/);
  assert.match(src, /name\.toLowerCase\(\) === file\.toLowerCase\(\)/);
});
