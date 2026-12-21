'use strict';
// Детектор класса «гейт обещает шаг, который сам не проверяет»
// (контроль качества 21 Dec 2026 23:13 CET + остатки вечера:
// подтверждённые тайм-ауты, дата скана в будущем, пустой скан,
// Portable без отправки, канал без зелёного гейта той же версии).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { vtVerdict, submissionVerdict, defenderVerdict, channelVerdict } = require('./av-gate232.cjs');

const NOW = 1797888000;
function vt(stats, date = NOW - 3600) {
  return {
    data: {
      attributes: {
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

test('Microsoft submission: без идентификатора красный, Portable поименно', () => {
  assert.equal(submissionVerdict('', '').ok, false);
  const onlySetup = submissionVerdict('SUB-12345', '');
  assert.equal(onlySetup.ok, false);
  assert.match(onlySetup.problems.join(' '), /Portable/);
  assert.equal(submissionVerdict('__________').ok, false);
  assert.equal(submissionVerdict('SUB-12345', 'SUB-12346').ok, true);
});

test('Defender: clean зелёный, skip только с поименной причиной', () => {
  assert.equal(defenderVerdict('clean').ok, true);
  assert.equal(defenderVerdict('skip', '').ok, false);
  assert.equal(defenderVerdict('skip', 'MpCmdRun отсутствует на раннере').ok, true);
  assert.equal(defenderVerdict('detect').ok, false);
  assert.equal(defenderVerdict('missing').ok, false);
  assert.equal(defenderVerdict('').ok, false);
});

const HASHES = { setup: 'a'.repeat(64), portable: 'b'.repeat(64), repair: 'c'.repeat(64) };
function evidence() {
  return {
    version: '2.3.2',
    files: {
      setup: { sha256: HASHES.setup, submissionId: 'SUB-12345' },
      portable: { sha256: HASHES.portable, submissionId: 'SUB-12346' },
      repair: { sha256: HASHES.repair },
    },
    defender: { verdict: 'clean' },
  };
}

test('канал: evidence той же версии и хэшей зелёный, чужой красный', () => {
  assert.equal(channelVerdict(evidence(), '2.3.2', HASHES).ok, true);
  assert.equal(channelVerdict(evidence(), '2.3.3', HASHES).ok, false);
  const wrongHash = evidence();
  wrongHash.files.portable.sha256 = 'd'.repeat(64);
  assert.equal(channelVerdict(wrongHash, '2.3.2', HASHES).ok, false);
  const noSubmission = evidence();
  delete noSubmission.files.portable.submissionId;
  assert.equal(channelVerdict(noSubmission, '2.3.2', HASHES).ok, false);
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
  assert.match(wf, /av-gate232\.cjs submission/);
  assert.match(wf, /av-gate232\.cjs vt/);
  assert.match(wf, /extracted-repair/);
  // Лог цикла VirusTotal называет хэш проверяемого файла, не установщика.
  assert.doesNotMatch(wf, /sha256=\$\{SHA256\}/);
  assert.match(wf, /sha256=\$\{HASH\}/);
});
