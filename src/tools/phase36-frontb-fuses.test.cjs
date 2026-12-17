// Фаза 36 фронт B: regression-proof класса gate/all #18 —
// fuses-readback красный на Build (npm run build тянул весь gates,
// структурно красный в CI-зеркале), buyer-audit smoke красный на
// Fuses readback (set-fuses без npm ci = MODULE_NOT_FOUND
// @electron/fuses), biome format корневых конфигов от CRLF-checkout
// на Windows без .gitattributes.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..');
const WF = path.join(REPO, '.github', 'workflows');
const readWf = (name) => fs.readFileSync(path.join(WF, name), 'utf8');

// Грубое деление workflow на job-блоки: заголовки job — два пробела
// под jobs:. Нужна проверка «в том же job», а не «где-то в файле»:
// npm ci в build-job buyer-audit не спасает smoke-job.
function jobsOf(text) {
  const jobs = {};
  let current = null;
  let inJobs = false;
  for (const line of text.split('\n')) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      current = m[1];
      jobs[current] = [];
      continue;
    }
    if (current) jobs[current].push(line);
  }
  for (const k of Object.keys(jobs)) jobs[k] = jobs[k].join('\n');
  return jobs;
}

test('B36-1: fuses-readback собирает напрямую, без полного gates', () => {
  const wf = readWf('fuses-readback.yml');
  assert.ok(!/run: npm run build\b/.test(wf), 'npm run build тянет gates в fuses-job');
  assert.ok(wf.includes('electron-builder --win --dir --x64'));
  assert.ok(wf.includes('node tools/pack-asar.js'));
  assert.ok(wf.includes('set-fuses.js --verify'));
});

test('B36-2: каждый job с set-fuses --verify ставит зависимости до него', () => {
  for (const name of fs.readdirSync(WF).filter((f) => f.endsWith('.yml'))) {
    for (const [job, body] of Object.entries(jobsOf(readWf(name)))) {
      const verifyAt = body.indexOf('set-fuses.js --verify');
      if (verifyAt < 0) continue;
      const ciAt = body.indexOf('npm ci');
      assert.ok(
        ciAt >= 0 && ciAt < verifyAt,
        name + ' job ' + job + ': set-fuses --verify без npm ci в том же job',
      );
    }
  }
});

test('B36-3: каждый job с npm run build (gates) ставит предпосылки gates', () => {
  for (const name of fs.readdirSync(WF).filter((f) => f.endsWith('.yml'))) {
    for (const [job, body] of Object.entries(jobsOf(readWf(name)))) {
      if (!/run: npm run build\s*$/m.test(body)) continue;
      assert.ok(
        body.includes('install-gate-tools.cjs'),
        name + ' job ' + job + ': gates без actionlint/gitleaks = FAIL',
      );
      assert.ok(
        body.includes('BLITZ_PLAYWRIGHT_CORE'),
        name + ' job ' + job + ': gates e2e без playwright-core = SKIP = красный',
      );
    }
  }
});

test('B36-4: .gitattributes фиксирует LF против CRLF-checkout на Windows', () => {
  const ga = fs.readFileSync(path.join(REPO, '.gitattributes'), 'utf8');
  assert.ok(/^\* text=auto eol=lf$/m.test(ga));
});
