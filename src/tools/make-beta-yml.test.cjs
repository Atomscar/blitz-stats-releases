// I/CW P0-230: make-beta-yml — sha512 строгий (64 байта base64) и
// совпадающий в files[] и сверху; живой канал не трогаем, только
// генератор на фикстурах. AAA=/отсутствие sha — отказ, не beta.yml.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeBetaYml } = require('./make-beta-yml.cjs');

const SHA = Buffer.alloc(64, 1).toString('base64');
const SHA2 = Buffer.alloc(64, 2).toString('base64');
const yml = (filesSha, topSha) =>
  'version: 2.3.0\nfiles:\n' +
  '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe\n' +
  (filesSha == null ? '' : '    sha512: ' + filesSha + '\n') +
  '    size: 140000000\n    blockMapSize: 1000\n' +
  'path: BlitzStats-Setup-2.3.0.exe\n' +
  (topSha == null ? '' : 'sha512: ' + topSha + '\n') +
  'releaseNotes: "• заметки"\n';

test('make-beta: строгий совпадающий sha512 files[]/top — beta собирается', () => {
  // П27FF-VX01: sha512/size/blockMapSize — только beta-установщика
  // (betaMeta), stable не наследуются.
  const out = makeBetaYml(yml(SHA, SHA), '2.3.1-beta.1', '2026-12-13T00:00:00.000Z', {
    sha512: SHA2,
    size: 150000000,
    blockMapSize: 2000,
  });
  assert.match(out, /^version: 2\.3\.1-beta\.1$/m);
  assert.ok(out.includes('BlitzStats-Setup-2.3.1-beta.1.exe'));
  assert.ok(!out.includes('Setup-2.3.0.exe'));
  assert.equal((out.match(/^sha512:/gm) || []).length, 1);
  assert.ok(out.includes(SHA2) && !out.includes(SHA));
  assert.ok(out.includes('size: 150000000') && out.includes('blockMapSize: 2000'));
  const bare = makeBetaYml(yml(SHA, SHA), '2.3.1-beta.1', '2026-12-13T00:00:00.000Z');
  assert.ok(!bare.includes(SHA) && !bare.includes('size:') && !bare.includes('blockMapSize:'));
});

test('make-beta: AAA= / нет sha / расхождение files[] vs top — отказ', () => {
  // П23BD234 (QC 21:49): длинная дробь и +48ч отклоняются генератором.
  assert.throws(
    () => makeBetaYml(yml(SHA, SHA), '2.3.1-beta.1', '2026-12-13T00:00:00.1234Z'),
    /releaseDate/,
  );
  assert.throws(
    () =>
      makeBetaYml(
        yml(SHA, SHA),
        '2.3.1-beta.1',
        new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      ),
    /дальше суток/,
  );
  assert.throws(() => makeBetaYml(yml('AAA=', 'AAA='), '2.3.1-beta.1'), /sha512/);
  assert.throws(() => makeBetaYml(yml(null, null), '2.3.1-beta.1'), /sha512/);
  assert.throws(() => makeBetaYml(yml(SHA, SHA2), '2.3.1-beta.1'), /sha512/);
  assert.throws(() => makeBetaYml(yml(SHA.slice(0, 86) + 'AB', SHA), '2.3.1-beta.1'), /sha512/);
});
