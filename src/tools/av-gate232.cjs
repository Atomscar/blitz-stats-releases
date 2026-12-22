'use strict';
// av-gate232.cjs — вердикты гейта репутации (ремонт класса «гейт
// обещает шаг, который сам не проверяет», контроль качества
// 21 Dec 2026 23:13 CET). Чистые функции + CLI, fail-closed:
// нет входа / битый вход / пустой скан = FAIL, не PASS.
// CLI:
//   node tools/av-gate232.cjs vt <vt.json> [nowEpoch]
//   node tools/av-gate232.cjs submission <setupId> <portableId> <setupResult> <portableResult>
//   node tools/av-gate232.cjs defender <clean|skip|detect|missing> [причина пропуска]
//   node tools/av-gate232.cjs channel <evidence.json> <version> <setupSha256> <portableSha256> <repairSha256>
//   node tools/av-gate232.cjs publish <evidence.json> <version> <setupFile> <portableFile> <repairFile>
//   node tools/av-gate232.cjs evidence <gateEvidenceDir> <version> <setupId> <portableId> <setupResult> <portableResult> <out.json>
//   node tools/av-gate232.cjs hashes <sha256.txt> <version>
//   node tools/av-gate232.cjs channel-list <evidence.json> <version> <sha256.txt>
// Контроль качества 22 Dec 2026 02:37 CET (P2 до канала): evidence
// обязано нести вердикт VirusTotal и дату скана по КАЖДОМУ файлу
// (setup/portable/repair) со свежестью, ID отправок Setup и Portable
// обязаны различаться поименно, пропуск Defender — только код из
// allowlist DEFENDER_SKIP_REASONS, не произвольный текст.
// Контроль качества 22 Dec 2026 09:53 CET (P2 до канала): гейт
// проверял квитанцию отправки в Microsoft, а не результат.
// Результат Microsoft по Setup и Portable поименно обязателен из
// закрытого списка clean|detect|pending и несётся в evidence
// рядом с ID и привязкой к SHA-256 файла; pending — честное
// ожидание ответа Microsoft, не провал владельца, но канал до
// чистого результата по обоим файлам не переключается, детект —
// стоп до разбора.
// Контроль качества 22 Dec 2026 12:15 CET (P3): сборка evidence
// не требовала разных SHA-256 у Setup, Portable и ремонтного
// архива, а сверка хэша ответа VirusTotal была условной — проба с
// одним хэшем на три файла и ответом без собственного sha256
// собрала evidence «в порядке». Теперь одинаковые хэши любых двух
// файлов и ответ VirusTotal без собственного sha256 или с
// несовпадающим отклоняются поименно и в сборке, и в проверке
// канала (publish идёт через неё же).
// Контроль качества 22 Dec 2026 13:05 CET (P3): список хэшей
// читался по номерам строк, имена файлов в строках игнорировались
// — переставленные строки Setup и Portable собирали зелёное
// evidence, где ID и результат Microsoft Setup лежали на хэше
// Portable и наоборот, а проверка канала теми же номерами строк
// расхождения не видела. Теперь каждая строка обязана называть
// ожидаемый файл поименно на своём месте: перестановка, чужое
// имя, дубль и пропуск красные поименно в сборке и в проверке.
// publish — ручной путь публикации канала: хэши считаются от самих
// публикуемых файлов, а не берутся у вызывающего (иначе evidence
// сверялось бы само с собой). Без зелёного evidence той же версии и
// тех же файлов — exit 1, канал руками не переключать.
const fs = require('node:fs');
const crypto = require('node:crypto');

const VT_CATEGORIES = [
  'malicious',
  'suspicious',
  'timeout',
  'confirmed-timeout',
  'failure',
  'undetected',
  'harmless',
];
const VT_BLOCKING = ['malicious', 'suspicious', 'timeout', 'confirmed-timeout', 'failure'];
const VT_MAX_AGE_SEC = 30 * 24 * 3600;
const VT_CLOCK_SKEW_SEC = 300;

function vtVerdict(payload, nowEpoch) {
  const problems = [];
  const attrs = payload?.data?.attributes;
  const stats = attrs?.last_analysis_stats;
  if (!stats || typeof stats !== 'object') {
    return { ok: false, problems: ['нет last_analysis_stats'] };
  }
  // 13:54 CET: движки считаются целыми — дробная категория
  // (undetected 0,5) зеленила гейт чистым счётом в полдвижка.
  for (const key of VT_CATEGORIES) {
    if (!Number.isInteger(stats[key]) || stats[key] < 0) {
      problems.push(`категория ${key} отсутствует или не целое неотрицательное число движков`);
    }
  }
  if (
    stats['type-unsupported'] !== undefined &&
    (!Number.isInteger(stats['type-unsupported']) || stats['type-unsupported'] < 0)
  ) {
    problems.push('категория type-unsupported не целое неотрицательное число движков');
  }
  if (problems.length) return { ok: false, problems };
  // Пустой скан: ни один движок не дал чистого вердикта — это не
  // доказательство чистоты, а отсутствие доказательства.
  const clean = stats.harmless + stats.undetected;
  const total = VT_CATEGORIES.reduce((sum, key) => sum + stats[key], 0);
  if (total < 1 || clean < 1) {
    problems.push(`пустой скан VirusTotal: всего движков ${total}, чистых вердиктов ${clean}`);
  }
  for (const key of VT_BLOCKING) {
    if (stats[key] > 0) problems.push(`VirusTotal ${key}=${stats[key]}`);
  }
  // 12:15 CET: ответ без собственного sha256 не доказательство —
  // вердикт обязан называть файл своим содержимым, не именем файла.
  if (!/^[0-9a-f]{64}$/i.test(String(attrs.sha256 || ''))) {
    problems.push('ответ VirusTotal без собственного sha256');
  }
  const date = attrs.last_analysis_date;
  const now = Number(nowEpoch) || Math.floor(Date.now() / 1000);
  if (typeof date !== 'number' || !Number.isFinite(date) || date <= 0) {
    problems.push('нет даты скана last_analysis_date');
  } else if (date > now + VT_CLOCK_SKEW_SEC) {
    problems.push(`дата скана в будущем: last_analysis_date=${date}, now=${now}`);
  } else if (now - date > VT_MAX_AGE_SEC) {
    problems.push(`скан старше 30 дней: last_analysis_date=${date}, now=${now}`);
  }
  return { ok: problems.length === 0, problems, clean, total };
}

function submissionIdProblem(label, value) {
  const id = String(value || '').trim();
  if (!id) return `нет идентификатора отправки в Microsoft для ${label}`;
  if (/\s/.test(id)) return `идентификатор отправки для ${label} содержит пробелы`;
  if (/^_+$/.test(id) || id.length < 4) {
    return `идентификатор отправки для ${label} похож на незаполненный шаблон`;
  }
  return null;
}

const MICROSOFT_RESULTS = ['clean', 'detect', 'pending'];
function microsoftResultProblem(label, value) {
  const result = String(value || '')
    .trim()
    .toLowerCase();
  if (!result) {
    return `нет результата Microsoft для ${label} — квитанция отправки результатом не является`;
  }
  if (result === 'pending') {
    return (
      `результат Microsoft для ${label} ещё не получен (pending) — ` +
      'это ожидание ответа Microsoft, не провал владельца; канал не переключать до чистого результата'
    );
  }
  if (result === 'detect') {
    return `Microsoft для ${label}: детект — канал не переключается до разбора`;
  }
  if (result !== 'clean') {
    return `результат Microsoft для ${label} «${result}» не из закрытого списка (${MICROSOFT_RESULTS.join(', ')})`;
  }
  return null;
}

// Отправка в Microsoft покрывает каждый файл поименно: Setup и
// Portable — разные файлы с разными хэшами, репутация одного не
// покрывает другой. ID без чистого результата Microsoft гейт не
// зеленит (09:53 CET).
function submissionVerdict(setupId, portableId, setupResult, portableResult) {
  const problems = [
    submissionIdProblem('Setup', setupId),
    submissionIdProblem('Portable', portableId),
    microsoftResultProblem('Setup', setupResult),
    microsoftResultProblem('Portable', portableResult),
  ].filter(Boolean);
  // Один ID на два разных файла = одна отправка: репутация Setup не
  // покрывает Portable, одинаковый ID поименно красный (02:37 CET).
  const a = String(setupId || '').trim();
  const b = String(portableId || '').trim();
  if (a && b && a.toLowerCase() === b.toLowerCase()) {
    problems.push(
      'идентификаторы отправки Setup и Portable одинаковые — нужны две разные отправки поименно',
    );
  }
  return { ok: problems.length === 0, problems };
}

// Defender: вердикт clean — проход; skip — только код причины из
// allowlist поименно (02:37 CET: произвольный текст причиной не
// является, иначе пропуск зеленится любой фразой); всё остальное FAIL.
const DEFENDER_SKIP_REASONS = [
  'mpcmdrun-missing-on-runner',
  'defender-service-disabled-by-policy',
  'defender-unavailable-on-runner-image',
];
function defenderVerdict(verdict, skipReason) {
  const v = String(verdict || '')
    .trim()
    .toLowerCase();
  if (v === 'clean') return { ok: true, problems: [], verdict: v };
  if (v === 'skip') {
    const reason = String(skipReason || '').trim();
    if (!DEFENDER_SKIP_REASONS.includes(reason)) {
      return {
        ok: false,
        problems: [
          'пропуск сканирования Defender: причина не из allowlist поименно (' +
            DEFENDER_SKIP_REASONS.join(', ') +
            ')',
        ],
        verdict: v,
      };
    }
    return { ok: true, problems: [], verdict: v, skipReason: reason };
  }
  return {
    ok: false,
    problems: [`Defender: вердикт «${v || 'нет'}» — канал не переключать`],
    verdict: v,
  };
}

// Механическая блокировка канала: evidence зелёного гейта обязан
// называть ту же версию и те же SHA-256 всех трёх файлов, что
// публикуются, с идентификаторами отправки и вердиктом Defender.
// Evidence VirusTotal по файлу: вердикт, статистика, дата скана и
// SHA-256, к которому вердикт привязан. Свежесть и категории — тем
// же vtVerdict, что живой гейт; отсутствие любого поля = FAIL.
function evidenceVtProblems(name, fileEvidence, expectedSha256, nowEpoch) {
  const vt = fileEvidence?.virustotal;
  if (!vt || typeof vt !== 'object') {
    return [`evidence без вердикта VirusTotal для ${name}`];
  }
  const problems = [];
  if (vt.verdict !== 'clean') {
    problems.push(`VirusTotal для ${name}: вердикт «${vt.verdict || 'нет'}», нужен clean`);
  }
  if (!vt.sha256 || vt.sha256 !== expectedSha256) {
    problems.push(`VirusTotal для ${name}: вердикт не привязан к SHA-256 публикуемого файла`);
  }
  const payload = {
    data: {
      attributes: {
        sha256: vt.sha256,
        last_analysis_date: vt.lastAnalysisDate,
        last_analysis_stats: vt.stats,
      },
    },
  };
  for (const problem of vtVerdict(payload, nowEpoch).problems) {
    problems.push(`VirusTotal для ${name}: ${problem}`);
  }
  return problems;
}

// Три файла релиза — три разных набора байтов: одинаковый SHA-256
// у любых двух означает, что evidence называет разные файлы при
// одних байтах, репутация одного не покрывает другой (12:15 CET).
function distinctHashProblems(hashes) {
  const problems = [];
  const pairs = [
    ['setup', 'portable'],
    ['setup', 'repair'],
    ['portable', 'repair'],
  ];
  for (const [a, b] of pairs) {
    const ha = String(hashes?.[a] || '').toLowerCase();
    const hb = String(hashes?.[b] || '').toLowerCase();
    if (ha && hb && ha === hb) {
      problems.push(`SHA-256 файлов ${a} и ${b} одинаковые — нужны три разных файла поименно`);
    }
  }
  return problems;
}

function channelVerdict(evidence, version, hashes, nowEpoch) {
  const problems = [...distinctHashProblems(hashes)];
  if (!evidence || typeof evidence !== 'object') {
    return { ok: false, problems: ['нет evidence гейта репутации'] };
  }
  if (evidence.version !== version) {
    problems.push(
      `evidence гейта за версию ${evidence.version || 'нет'}, канал публикует ${version}`,
    );
  }
  for (const name of ['setup', 'portable', 'repair']) {
    const got = evidence.files?.[name]?.sha256;
    if (!got || got !== hashes[name]) {
      problems.push(`SHA-256 ${name} в evidence не совпадает с публикуемым файлом`);
    }
  }
  problems.push(
    ...submissionVerdict(
      evidence.files?.setup?.microsoft?.submissionId,
      evidence.files?.portable?.microsoft?.submissionId,
      evidence.files?.setup?.microsoft?.result,
      evidence.files?.portable?.microsoft?.result,
    ).problems,
  );
  for (const name of ['setup', 'portable']) {
    const msSha = evidence.files?.[name]?.microsoft?.sha256;
    if (!msSha || msSha !== hashes[name]) {
      problems.push(`результат Microsoft для ${name} не привязан к SHA-256 публикуемого файла`);
    }
  }
  problems.push(
    ...defenderVerdict(evidence.defender?.verdict, evidence.defender?.skipReason).problems,
  );
  for (const name of ['setup', 'portable', 'repair']) {
    problems.push(...evidenceVtProblems(name, evidence.files?.[name], hashes[name], nowEpoch));
  }
  return { ok: problems.length === 0, problems };
}

// Ручная публикация канала одним входом: evidence + версия + три
// публикуемых файла. Отсутствующий файл — FAIL поименно, не пропуск.
function publishVerdict(evidence, version, files) {
  const hashes = {};
  const problems = [];
  for (const name of ['setup', 'portable', 'repair']) {
    try {
      hashes[name] = crypto.createHash('sha256').update(fs.readFileSync(files[name])).digest('hex');
    } catch {
      problems.push(`публикуемый файл ${name} не читается: ${files[name] || 'нет пути'}`);
    }
  }
  if (problems.length) return { ok: false, problems };
  return channelVerdict(evidence, version, hashes);
}

// Сборка evidence итоговым заданием workflow (П22AV232, контроль
// качества 22 Dec 2026 09:13 CET): вердикты VirusTotal по каждому
// из трёх файлов кладутся в evidence из скачанных ответов службы
// тем же кодом, что проверяет тест, — не inline-копией в workflow.
// Нет vt-<hash>.json, вердикт не чистый, дата/статистика битые или
// ответ не про этот SHA-256 = сборка красная поименно, evidence
// не пишется. Пропуск Defender — только allowlist-код.
function buildEvidence(input, nowEpoch) {
  const problems = [...distinctHashProblems(input?.hashes)];
  const names = ['setup', 'portable', 'repair'];
  const files = {};
  for (const name of names) {
    const hash = input?.hashes?.[name];
    if (!/^[0-9a-f]{64}$/.test(String(hash || ''))) {
      problems.push(`сборка evidence: нет SHA-256 файла ${name}`);
      continue;
    }
    const payload = input?.vtPayloads?.[name];
    if (!payload || typeof payload !== 'object') {
      problems.push(`сборка evidence: нет ответа VirusTotal для ${name} (vt-${hash}.json)`);
      continue;
    }
    const attrs = payload.data?.attributes || {};
    // 12:15 CET: собственный sha256 ответа обязателен, не условен —
    // без него вердикт привязан к файлу только именем vt-<hash>.json.
    const payloadSha = String(attrs.sha256 || '').toLowerCase();
    if (!payloadSha) {
      problems.push(
        `сборка evidence: ответ VirusTotal для ${name} без собственного sha256 — вердикт не привязан к файлу`,
      );
      continue;
    }
    if (payloadSha !== hash) {
      problems.push(`сборка evidence: ответ VirusTotal для ${name} про другой SHA-256`);
      continue;
    }
    const payloadId = String(payload.data?.id || '').toLowerCase();
    if (payloadId && payloadId !== hash) {
      problems.push(
        `сборка evidence: идентификатор объекта VirusTotal для ${name} про другой SHA-256`,
      );
      continue;
    }
    const verdict = vtVerdict(payload, nowEpoch);
    if (!verdict.ok) {
      for (const problem of verdict.problems) {
        problems.push(`сборка evidence: VirusTotal для ${name}: ${problem}`);
      }
      continue;
    }
    files[name] = {
      sha256: hash,
      virustotal: {
        verdict: 'clean',
        sha256: hash,
        lastAnalysisDate: attrs.last_analysis_date,
        stats: attrs.last_analysis_stats,
      },
    };
  }
  problems.push(
    ...submissionVerdict(
      input?.setupId,
      input?.portableId,
      input?.setupResult,
      input?.portableResult,
    ).problems,
  );
  problems.push(...defenderVerdict(input?.defender?.verdict, input?.defender?.skipReason).problems);
  if (problems.length) return { ok: false, problems, evidence: null };
  files.setup.microsoft = {
    submissionId: String(input.setupId).trim(),
    result: String(input.setupResult).trim().toLowerCase(),
    sha256: input.hashes.setup,
  };
  files.portable.microsoft = {
    submissionId: String(input.portableId).trim(),
    result: String(input.portableResult).trim().toLowerCase(),
    sha256: input.hashes.portable,
  };
  const evidence = { version: input.version, files, defender: input.defender };
  const check = channelVerdict(evidence, input.version, input.hashes, nowEpoch);
  if (!check.ok) return { ok: false, problems: check.problems, evidence: null };
  return { ok: true, problems: [], evidence };
}

// Имена файлов релиза поименно: хэш привязывается к файлу его
// именем в строке списка, а не номером строки (13:05 CET).
function expectedHashFiles(version) {
  return [
    ['setup', `BlitzStats-Setup-${version}.exe`],
    ['portable', `BlitzStats-Portable-${version}.exe`],
    ['repair', `BlitzStats-Repair-${version}.zip`],
  ];
}

function parseHashList(text, version) {
  const expected = expectedHashFiles(version);
  const problems = [];
  const hashes = {};
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length !== expected.length) {
    problems.push(
      `список хэшей: строк ${lines.length}, ожидалось ${expected.length} поименно (${expected
        .map(([, file]) => file)
        .join(', ')})`,
    );
  }
  lines.forEach((line, index) => {
    const match = line.trim().match(/^([0-9a-fA-F]{64})[ \t]+\*?(.+)$/);
    if (!match) {
      problems.push(`список хэшей: строка ${index + 1} не в формате «<sha256>  <имя файла>»`);
      return;
    }
    const hash = match[1].toLowerCase();
    const file = match[2].trim().split(/[\\/]/).pop();
    const owner = expected.find(([, name]) => name === file);
    if (!owner) {
      problems.push(
        `список хэшей: строка ${index + 1} называет чужой файл ${file}, ожидались поименно ${expected
          .map(([, name]) => name)
          .join(', ')}`,
      );
      return;
    }
    const [name] = owner;
    if (hashes[name]) {
      problems.push(`список хэшей: файл ${file} назван дважды поименно`);
      return;
    }
    const [expectedName, expectedFile] = expected[index] || [];
    if (name !== expectedName) {
      problems.push(
        `список хэшей: строка ${index + 1} называет ${file}, на этом месте ожидался ${expectedFile} — перестановка строк, хэш не привязывается по номеру строки`,
      );
      return;
    }
    hashes[name] = hash;
  });
  for (const [name, file] of expected) {
    if (!hashes[name] && !problems.some((problem) => problem.includes(file))) {
      problems.push(`список хэшей: нет строки файла ${file} поименно`);
    }
  }
  return { ok: problems.length === 0, problems, hashes };
}

function buildEvidenceFromDir(
  dir,
  version,
  setupId,
  portableId,
  setupResult,
  portableResult,
  nowEpoch,
) {
  const problems = [];
  let hashes = {};
  try {
    const parsed = parseHashList(fs.readFileSync(dir + '/av-gate/sha256.txt', 'utf8'), version);
    hashes = parsed.hashes;
    problems.push(...parsed.problems.map((problem) => 'сборка evidence: ' + problem));
  } catch {
    problems.push('сборка evidence: нет gate-evidence/av-gate/sha256.txt');
  }
  const vtPayloads = {};
  for (const name of ['setup', 'portable', 'repair']) {
    try {
      vtPayloads[name] = JSON.parse(fs.readFileSync(dir + '/vt-' + hashes[name] + '.json', 'utf8'));
    } catch {
      vtPayloads[name] = null;
    }
  }
  let defender = null;
  try {
    defender = JSON.parse(fs.readFileSync(dir + '/defender.json', 'utf8'));
  } catch {
    problems.push('сборка evidence: нет defender.json');
  }
  if (problems.length) return { ok: false, problems, evidence: null };
  return buildEvidence(
    { version, hashes, vtPayloads, defender, setupId, portableId, setupResult, portableResult },
    nowEpoch,
  );
}

function printVerdict(label, verdict) {
  if (verdict.ok) {
    console.log(`${label}: OK`);
    return 0;
  }
  for (const problem of verdict.problems) console.error(`::error::${label}: ${problem}`);
  return 1;
}

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  let code = 1;
  if (cmd === 'vt') {
    let payload = null;
    try {
      payload = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      payload = null;
    }
    code = printVerdict('VirusTotal', vtVerdict(payload, args[1]));
  } else if (cmd === 'submission') {
    code = printVerdict(
      'Microsoft submission',
      submissionVerdict(args[0], args[1], args[2], args[3]),
    );
  } else if (cmd === 'defender') {
    code = printVerdict('Defender', defenderVerdict(args[0], args.slice(1).join(' ')));
  } else if (cmd === 'channel') {
    let evidence = null;
    try {
      evidence = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      evidence = null;
    }
    code = printVerdict(
      'Гейт репутации канала',
      channelVerdict(evidence, args[1], { setup: args[2], portable: args[3], repair: args[4] }),
    );
  } else if (cmd === 'publish') {
    let evidence = null;
    try {
      evidence = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      evidence = null;
    }
    code = printVerdict(
      'Публикация канала (evidence гейта репутации)',
      publishVerdict(evidence, args[1], { setup: args[2], portable: args[3], repair: args[4] }),
    );
  } else if (cmd === 'hashes') {
    let parsed = { ok: false, problems: ['нет списка хэшей'], hashes: {} };
    try {
      parsed = parseHashList(fs.readFileSync(args[0], 'utf8'), args[1]);
    } catch {
      parsed = { ok: false, problems: [`нет списка хэшей ${args[0] || ''}`], hashes: {} };
    }
    if (parsed.ok) {
      console.log([parsed.hashes.setup, parsed.hashes.portable, parsed.hashes.repair].join(' '));
      code = 0;
    } else {
      code = printVerdict('Список хэшей гейта репутации', parsed);
    }
  } else if (cmd === 'channel-list') {
    let evidence = null;
    try {
      evidence = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      evidence = null;
    }
    let parsed = { ok: false, problems: ['нет списка хэшей'], hashes: {} };
    try {
      parsed = parseHashList(fs.readFileSync(args[2], 'utf8'), args[1]);
    } catch {
      parsed = { ok: false, problems: [`нет списка хэшей ${args[2] || ''}`], hashes: {} };
    }
    code = printVerdict(
      'Гейт репутации канала',
      parsed.ok
        ? channelVerdict(evidence, args[1], parsed.hashes)
        : { ok: false, problems: parsed.problems },
    );
  } else if (cmd === 'evidence') {
    const built = buildEvidenceFromDir(args[0], args[1], args[2], args[3], args[4], args[5]);
    if (built.ok && args[6]) {
      fs.writeFileSync(args[6], JSON.stringify(built.evidence, null, 2) + '\n');
      console.log(JSON.stringify(built.evidence, null, 2));
    }
    code = printVerdict('Сборка evidence гейта репутации', built);
  } else {
    console.error(
      'usage: av-gate232.cjs vt|submission|defender|channel|channel-list|hashes|publish|evidence ...',
    );
  }
  process.exit(code);
}

module.exports = {
  vtVerdict,
  submissionVerdict,
  defenderVerdict,
  channelVerdict,
  publishVerdict,
  buildEvidence,
  buildEvidenceFromDir,
  parseHashList,
  DEFENDER_SKIP_REASONS,
  MICROSOFT_RESULTS,
};
