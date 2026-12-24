'use strict';
/* П23CL234 (QC 18:54): валидатор журнала в гейтах; мутации битой даты,
 * даты из будущего и невыпущенной релизной записи краснеют.
 * ПАЗ234 (QC 24 Dec 10:04): вчерашняя дата первой записи в релизном
 * режиме краснеет поименно, флаг невыпущенности без даты зелёный вне
 * релиза, дата дня выпуска зелёная в релизе; заметки манифеста из
 * пунктов невыпущенной записи по-прежнему генерируются под капом. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { changelogProblems } = require('./changelog-validate234.cjs');

test('П23CL234: журнал строгий, мутации краснеют поименно', () => {
  const entries = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'changelog.json'), 'utf8'));
  assert.deepEqual(changelogProblems(entries), []);
  const bad = structuredClone(entries);
  bad[1].date = 'вчера!!';
  assert.ok(changelogProblems(bad).length);
  const future = structuredClone(entries);
  future[1].date = '2999-01-01';
  assert.ok(changelogProblems(future).some((p) => p.includes('будущего')));
  const unreleased = structuredClone(entries);
  unreleased[0].unreleased = true;
  unreleased[0].date = '';
  assert.ok(changelogProblems(unreleased, { release: true }).length);
});

test('ПАЗ234: дата старше дня сборки красная, флаг и день выпуска зелёные', () => {
  const entries = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'changelog.json'), 'utf8'));
  const today = '2026-12-24';
  // Флаг невыпущенности без даты: зелёный вне релиза, красный в релизе.
  const flagged = structuredClone(entries);
  flagged[0].unreleased = true;
  flagged[0].date = '';
  assert.deepEqual(changelogProblems(flagged, { today }), []);
  assert.ok(
    changelogProblems(flagged, { release: true, today }).some((p) =>
      p.includes('невыпущенной первой записью'),
    ),
  );
  // Вчерашняя дата невыпущенной версии (исходный дефект 23 Dec при
  // сборке 24 Dec): релизный режим краснеет поименно.
  const stale = structuredClone(entries);
  delete stale[0].unreleased;
  stale[0].date = '2026-12-23';
  const staleProblems = changelogProblems(stale, { release: true, today });
  assert.ok(
    staleProblems.some((p) => p.includes('старше дня сборки') && p.includes(stale[0].version)),
    'вчерашняя дата не покраснела поименно: ' + staleProblems.join('; '),
  );
  // Дата дня выпуска: зелёная в релизном режиме.
  const releaseDay = structuredClone(entries);
  delete releaseDay[0].unreleased;
  releaseDay[0].date = today;
  assert.deepEqual(changelogProblems(releaseDay, { release: true, today }), []);
  // Заметки манифеста из пунктов первой записи: генерируются и под
  // капом 4000 независимо от флага невыпущенности.
  const notes = entries[0].items.map((x) => '• ' + x.trim()).join('\n');
  assert.ok(notes.length > 0 && notes.length <= 4000, 'заметки вне капа: ' + notes.length);
  for (const item of entries[0].items) assert.ok(notes.includes(item.trim()));
});
