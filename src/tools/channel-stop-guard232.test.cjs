'use strict';
/* channel-stop-guard232.test.cjs — детектор P2 QC 22 Dec 2026 11:39 CET:
 * устаревший запрос остановки 2.3.1 при канале 2.3.2 не должен ничего
 * останавливать; запрос текущей версии проходит; правка файла workflow
 * раздачу не запускает. Seeded-мутации обязаны краснеть поименно.
 * Запуск: node --test tools/channel-stop-guard232.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const G = require('./channel-stop-guard232.cjs');

const LATEST_232 = 'version: 2.3.2\nstagingPercentage: 100\n';
const REQ_231 = 'version: 2.3.1\nreason: owner order 2026-12-22\n';
const REQ_232 = 'version: 2.3.2\nreason: owner order, аварийная остановка\n';

test('запрос чужой версии при канале 2.3.2 — поименный отказ', () => {
  const d = G.decideStop(REQ_231, LATEST_232);
  assert.equal(d.action, 'refuse');
  assert.match(d.message, /2\.3\.1/);
  assert.match(d.message, /2\.3\.2/);
  assert.match(d.message, /не остановлена/);
});

test('legacy-запрос 2.3.1 при канале 2.3.2 — тоже отказ, не пропуск', () => {
  const d = G.decideStop('stop rollout 2.3.1, owner order 2026-12-22\n', LATEST_232);
  assert.equal(d.action, 'refuse');
  assert.match(d.message, /2\.3\.1/);
});

test('запрос текущей версии проходит к остановке', () => {
  const d = G.decideStop(REQ_232, LATEST_232);
  assert.equal(d.action, 'stop');
  assert.match(d.message, /причина/);
});

test('исполненный запрос — поименный no-op, канал не трогаем', () => {
  const d = G.decideStop(REQ_231 + 'status: executed\n', LATEST_232);
  assert.equal(d.action, 'noop');
  assert.match(d.message, /уже исполнен/);
});

test('запрос без версии или без причины — отказ поименно', () => {
  assert.equal(G.decideStop('reason: просто так\n', LATEST_232).action, 'refuse');
  assert.match(G.decideStop('reason: просто так\n', LATEST_232).message, /нет версии/);
  assert.equal(G.decideStop('version: 2.3.2\n', LATEST_232).action, 'refuse');
  assert.match(G.decideStop('version: 2.3.2\n', LATEST_232).message, /нет причины/);
  assert.equal(G.decideStop(REQ_232, 'stagingPercentage: 100\n').action, 'refuse');
});

test('workflow: страж перед остановкой, запуска по правке workflow нет', () => {
  const wfPath = path.join(ROOT, '.github', 'workflows', 'channel-stop.yml');
  if (!fs.existsSync(wfPath)) {
    /* Настольное дерево: workflow живёт в зеркале канала. */
    return;
  }
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.match(wf, /channel-stop-guard232\.cjs/, 'workflow обязан кликать страж запроса');
  assert.doesNotMatch(
    wf,
    /paths:[\s\S]*?channel-stop\.yml/,
    'правка файла workflow не должна запускать остановку',
  );
  const guardAt = wf.indexOf('run: node src/tools/channel-stop-guard232.cjs');
  const stopAt = wf.indexOf('name: Set stagingPercentage 0');
  assert.ok(guardAt > 0 && stopAt > guardAt, 'страж обязан стоять до шага остановки');
  assert.match(wf, /if: steps\.guard\.outputs\.stop == 'true'/, 'шаги остановки гейтятся стражем');
});

test('seeded: страж без сверки версии краснеет на чужом запросе', () => {
  /* Мутация: решение без сверки версий — детектор обязан её поймать. */
  const mutated = (req, _latest) => {
    const r = G.parseStopRequest(req);
    return r.version ? { action: 'stop' } : { action: 'refuse' };
  };
  assert.equal(mutated(REQ_231, LATEST_232).action, 'stop', 'мутация пропускает чужую версию');
  assert.equal(
    G.decideStop(REQ_231, LATEST_232).action,
    'refuse',
    'настоящий страж чужую версию отклоняет',
  );
});
