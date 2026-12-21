'use strict';
// av-gate232.cjs — вердикты гейта репутации (ремонт класса «гейт
// обещает шаг, который сам не проверяет», контроль качества
// 21 Dec 2026 23:13 CET). Чистые функции + CLI, fail-closed:
// нет входа / битый вход / пустой скан = FAIL, не PASS.
// CLI:
//   node tools/av-gate232.cjs vt <vt.json> [nowEpoch]
//   node tools/av-gate232.cjs submission <setupId> <portableId>
//   node tools/av-gate232.cjs defender <clean|skip|detect|missing> [причина пропуска]
//   node tools/av-gate232.cjs channel <evidence.json> <version> <setupSha256> <portableSha256> <repairSha256>
//   node tools/av-gate232.cjs publish <evidence.json> <version> <setupFile> <portableFile> <repairFile>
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
  for (const key of VT_CATEGORIES) {
    if (typeof stats[key] !== 'number' || !Number.isFinite(stats[key]) || stats[key] < 0) {
      problems.push(`категория ${key} отсутствует или не число`);
    }
  }
  if (
    stats['type-unsupported'] !== undefined &&
    (typeof stats['type-unsupported'] !== 'number' || stats['type-unsupported'] < 0)
  ) {
    problems.push('категория type-unsupported не число');
  }
  if (problems.length) return { ok: false, problems };
  // Пустой скан: ни один движок не дал чистого вердикта — это не
  // доказательство чистоты, а отсутствие доказательства.
  const clean = stats.harmless + stats.undetected;
  const total = VT_CATEGORIES.reduce((sum, key) => sum + stats[key], 0);
  if (total <= 0 || clean <= 0) {
    problems.push(`пустой скан VirusTotal: всего движков ${total}, чистых вердиктов ${clean}`);
  }
  for (const key of VT_BLOCKING) {
    if (stats[key] > 0) problems.push(`VirusTotal ${key}=${stats[key]}`);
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

// Отправка в Microsoft покрывает каждый файл поименно: Setup и
// Portable — разные файлы с разными хэшами, репутация одного не
// покрывает другой.
function submissionVerdict(setupId, portableId) {
  const problems = [
    submissionIdProblem('Setup', setupId),
    submissionIdProblem('Portable', portableId),
  ].filter(Boolean);
  return { ok: problems.length === 0, problems };
}

// Defender: вердикт clean — проход; skip — только с поименной
// причиной (она пишется в evidence и сводку); всё остальное — FAIL.
function defenderVerdict(verdict, skipReason) {
  const v = String(verdict || '')
    .trim()
    .toLowerCase();
  if (v === 'clean') return { ok: true, problems: [], verdict: v };
  if (v === 'skip') {
    const reason = String(skipReason || '').trim();
    if (reason.length < 8) {
      return {
        ok: false,
        problems: ['пропуск сканирования Defender без поименной причины'],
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
function channelVerdict(evidence, version, hashes) {
  const problems = [];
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
      evidence.files?.setup?.submissionId,
      evidence.files?.portable?.submissionId,
    ).problems,
  );
  problems.push(
    ...defenderVerdict(evidence.defender?.verdict, evidence.defender?.skipReason).problems,
  );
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
    code = printVerdict('Microsoft submission', submissionVerdict(args[0], args[1]));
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
  } else {
    console.error('usage: av-gate232.cjs vt|submission|defender|channel|publish ...');
  }
  process.exit(code);
}

module.exports = { vtVerdict, submissionVerdict, defenderVerdict, channelVerdict, publishVerdict };
