'use strict';
/* П23CL234 (QC 18:54): строгий валидатор журнала изменений запускается
 * тестом и релизным workflow поименно. --release: первая запись без
 * флага невыпущенности и с настоящей ISO-датой не из будущего.
 * ПАЗ234 (QC 24 Dec 10:04): дата первой записи старше дня сборки в
 * релизном режиме красная поименно — дата, проставленная при подъёме
 * версии, не доживает до выпуска; до выпуска запись держится с
 * unreleased=true и без даты, дата ставится шагом публикации.
 * День сборки — UTC-день (releaseDate манифеста — UTC), --today
 * YYYY-MM-DD переопределяет его для проб и дня публикации. */
const fs = require('node:fs');
const path = require('node:path');

function changelogProblems(entries, opts) {
  const problems = [];
  if (!Array.isArray(entries) || !entries.length) return ['журнал изменений пуст'];
  const today =
    typeof opts?.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(opts.today)
      ? opts.today
      : new Date().toISOString().slice(0, 10);
  const seen = new Set();
  entries.forEach((e, i) => {
    if (!e || typeof e.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(e.version))
      problems.push(`запись ${i}: версия не X.Y.Z`);
    else if (seen.has(e.version)) problems.push('дубль версии журнала: ' + e.version);
    seen.add(e && e.version);
    if (
      !Array.isArray(e?.items) ||
      !e.items.length ||
      e.items.some((x) => typeof x !== 'string' || !x.trim())
    )
      problems.push(`запись ${e?.version}: пункты пусты или нестроковые`);
    const dateOk =
      typeof e?.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
      !Number.isNaN(Date.parse(e.date)) &&
      new Date(e.date).toISOString().slice(0, 10) === e.date;
    if (i === 0 && e?.unreleased === true && !opts?.release) {
      if (e.date) problems.push('невыпущенная запись с датой: ' + e.version);
    } else if (!dateOk) {
      problems.push(`запись ${e?.version}: дата не настоящий ISO-день «${e?.date}»`);
    } else if (Date.parse(e.date) > Date.now() + 864e5) {
      problems.push(`запись ${e.version}: дата из будущего ${e.date}`);
    } else if (opts?.release && i === 0 && e.date < today) {
      problems.push(
        `запись ${e.version}: дата ${e.date} старше дня сборки ${today} — ` +
          'дата выпуска ставится шагом публикации, до выпуска запись ' +
          'держится с unreleased=true и без даты',
      );
    }
    if (opts?.release && i === 0 && e?.unreleased === true)
      problems.push('релизная сборка с невыпущенной первой записью: ' + e.version);
    if (i > 0 && e?.unreleased === true)
      problems.push('невыпущенная запись не первая: ' + e.version);
  });
  return problems;
}

if (require.main === module) {
  const release = process.argv.includes('--release');
  const todayArg = process.argv.find((a) => a.startsWith('--today='));
  const today = todayArg ? todayArg.slice('--today='.length) : undefined;
  const file =
    process.argv.find((a) => a.endsWith('.json')) || path.join(__dirname, '..', 'changelog.json');
  const problems = changelogProblems(JSON.parse(fs.readFileSync(file, 'utf8')), {
    release,
    today,
  });
  if (problems.length) {
    for (const p of problems) console.error('FAIL: ' + p);
    process.exit(1);
  }
  console.log('OK: журнал изменений строгий' + (release ? ' (релизный режим)' : ''));
}

module.exports = { changelogProblems };
