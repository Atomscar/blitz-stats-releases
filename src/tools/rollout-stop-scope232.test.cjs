'use strict';
/* rollout-stop-scope232.test.cjs — QC 22 Dec 2026: стоп канарейки
 * flags.json привязан к версии/сроку и не блокирует следующую версию;
 * страж папки установщика проверяет том за буквой диска (нет диска,
 * read-only, сеть, subst в профиль). Seeded-мутации обязаны краснеть.
 * Запуск: node --test tools/rollout-stop-scope232.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const A = require('../automation.js');
const NOW = Date.parse('2026-12-22T01:00:00Z');
const STOP231 = {
  currentPct: 0,
  version: '2.3.1',
  expiresAt: '2027-01-21T00:00:00Z',
  fetchedAt: '2026-12-22T00:00:00Z',
};

test('стоп 2.3.1 не гейтит 2.3.2, свою версию гейтит', () => {
  assert.equal(A.rolloutDecisionForTarget(STOP231, '2.3.1', NOW).action, 'stop');
  assert.equal(A.rolloutDecisionForTarget(STOP231, '2.3.2', NOW), null);
});

test('истёкший стоп и протухшее сохранённое состояние не гейтят', () => {
  const stop232 = { ...STOP231, version: '2.3.2' };
  assert.equal(
    A.rolloutDecisionForTarget(stop232, '2.3.2', Date.parse('2027-01-22T00:00:00Z')),
    null,
  );
  assert.equal(
    A.rolloutDecisionForTarget({ currentPct: 0, fetchedAt: '2026-12-01T00:00:00Z' }, '2.3.2', NOW)
      .action,
    'ignored',
  );
  assert.equal(
    A.rolloutDecisionForTarget(
      { currentPct: 0, version: '2.3.2', expiresAt: 'мусор' },
      '2.3.2',
      NOW,
    ),
    null,
  );
});

test('P3 QC 15:17: несуществующие даты flags не сдвигаются поименно', () => {
  // expiresAt 30 февраля раньше сдвигался в 2 марта и продлевал стоп.
  assert.equal(
    A.rolloutDecisionForTarget(
      {
        currentPct: 0,
        version: '2.3.2',
        expiresAt: '2026-02-30T00:00:00Z',
        fetchedAt: '2026-03-01T00:00:00Z',
      },
      '2.3.2',
      Date.parse('2026-03-01T12:00:00Z'),
    ),
    null,
    'несуществующий expiresAt сдвинулся и продлил стоп',
  );
  // fetchedAt с часом 24:00 — битый, а не полночь следующего дня.
  assert.equal(
    A.rolloutDecisionForTarget(
      { currentPct: 0, version: '2.3.2', fetchedAt: '2026-12-21T24:00:00Z' },
      '2.3.2',
      NOW,
    ),
    null,
    'несуществующий fetchedAt сдвинулся',
  );
  // Настоящие даты срока и штампа стоп по-прежнему держат.
  assert.equal(A.rolloutDecisionForTarget(STOP231, '2.3.1', NOW).action, 'stop');
});

test('П23ST234 свежий legacy-стоп без версии не гейтит (QC 16:34)', () => {
  const legacy = { currentPct: 0, fetchedAt: '2026-12-22T00:00:00Z' };
  assert.equal(A.rolloutDecisionForTarget(legacy, '2.3.2', NOW).action, 'ignored');
});

const FlagsChannel = require('./flags-channel230.cjs');

function assertChannelScope(flagsText, channelStop, buildRelease) {
  const flags = JSON.parse(flagsText);
  /* P2 QC 22 Dec 2026 19:50 CET: механическая проверка канала
     краснеет на документе, который валидатор дерева отвергает
     (живой flags.json старой формы: нет флагов реестра и счётчиков
     rollout — клиент молча работал на умолчаниях). */
  assert.deepEqual(
    FlagsChannel.validateFlagsChannel(flags),
    [],
    'flags.json канала не проходит валидатор дерева',
  );
  if (flags.rollout && flags.rollout.currentPct === 0) {
    assert.match(flags.rollout.version || '', /^\d+\.\d+\.\d+$/, 'стоп без машинной версии');
    assert.ok(Date.parse(flags.rollout.expiresAt) > 0, 'стоп без срока');
  }
  assert.match(channelStop, /expiresAt:new Date\(Date\.now\(\)\+30/, 'channel-stop без срока');
  assert.match(channelStop, /git add latest\.yml latest\.yml\.sig flags\.json/);
  assert.match(buildRelease, /flags-reset/, 'publish-channel без сброса flags');
  assert.match(buildRelease, /d\.rollout\.version!==v/, 'сброс не по версии');
}

test('канал: flags несёт версию/срок, публикация сбрасывает чужой стоп', (t) => {
  if (!fs.existsSync(path.join(ROOT, 'flags.json'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-release-2.2.4)');
    return;
  }
  const flags = fs.readFileSync(path.join(ROOT, 'flags.json'), 'utf8');
  const channelStop = fs.readFileSync(
    path.join(ROOT, '.github/workflows/channel-stop.yml'),
    'utf8',
  );
  const buildRelease = fs.readFileSync(
    path.join(ROOT, '.github/workflows/build-release.yml'),
    'utf8',
  );
  assertChannelScope(flags, channelStop, buildRelease);
  // Seeded: legacy flags без версии/срока — красный.
  const legacy = JSON.stringify({ version: 1, flags: {}, rollout: { currentPct: 0 } });
  assert.throws(() => assertChannelScope(legacy, channelStop, buildRelease));
  // Seeded P2 19:50: живая старая форма открытия (flags пуст, нет
  // счётчиков) — красная у механической проверки поименно.
  const liveOld = JSON.stringify({
    version: 1,
    flags: {},
    rollout: { currentPct: 100, version: '2.3.2', reason: 'канал открыт по приказу владельца' },
  });
  assert.throws(() => assertChannelScope(liveOld, channelStop, buildRelease));
  // Seeded: publish без сброса flags — красный.
  assert.throws(() =>
    assertChannelScope(flags, channelStop, buildRelease.replace('flags-reset', 'flags')),
  );
});

function assertDriveGuard(installer) {
  const safe = installer.slice(
    installer.indexOf('Function IsSafeInstDir'),
    installer.indexOf('Function IsSafeInstDirStructural'),
  );
  for (const needle of [
    'GetDriveTypeW',
    '"drive-not-found"',
    '"network-drive"',
    '"drive-read-only"',
    'QueryDosDeviceW',
    '"subst-unresolved"',
    'GetVolumeInformationW',
    '524288',
  ]) {
    assert.ok(safe.includes(needle), 'в страже нет ' + needle);
  }
  // Проверки тома — до запрета поддерева профиля (subst раскрыт раньше).
  assert.ok(
    safe.indexOf('QueryDosDeviceW') < safe.indexOf('"profile-subtree"'),
    'subst раскрывается после запрета профиля',
  );
  assert.ok(
    safe.indexOf('GetDriveTypeW') < safe.indexOf('"profile-subtree"'),
    'тип диска проверяется после запрета профиля',
  );
  // Тексты отказа и страницы называют диски на трёх языках.
  for (const lang of ['LANG_RUSSIAN', 'LANG_ENGLISH', 'LANG_UKRAINIAN']) {
    const safeLine = new RegExp(`LangString MsgSafeDir \\$\\{${lang}\\} "([^"]*)"`).exec(installer);
    assert.ok(safeLine && /subst/.test(safeLine[1]), 'MsgSafeDir ' + lang + ' без subst');
    const topLine = new RegExp(`LangString MsgDirTop \\$\\{${lang}\\} "([^"]*)"`).exec(installer);
    assert.ok(topLine && /subst/.test(topLine[1]), 'MsgDirTop ' + lang + ' без subst');
  }
}

test('страж папки: том за буквой диска, subst до запрета профиля', () => {
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  assertDriveGuard(installer);
  // Seeded: убрать проверку типа диска — красный.
  assert.throws(() => assertDriveGuard(installer.replace('GetDriveTypeW', 'GetDriveTypeX')));
  // Seeded: убрать раскрытие subst — красный.
  assert.throws(() => assertDriveGuard(installer.replace('QueryDosDeviceW', 'QueryDosDeviceX')));
});

test('П23ST234 непривязанная остановка не гейтит ни одну версию поименно', () => {
  for (const state of [
    { currentPct: 0 },
    { currentPct: 0, version: 'latest', expiresAt: '2027-01-21T00:00:00Z' },
    { currentPct: 0, expiresAt: '2027-01-21T00:00:00Z' },
  ]) {
    const d = A.rolloutDecisionForTarget(state, '2.3.4', NOW);
    assert.notEqual(d && d.action, 'stop', JSON.stringify(state));
    assert.ok(d.reasons[0].includes('без валидной привязки'), 'причина названа поименно');
  }
  assert.equal(
    A.rolloutDecisionForTarget({ currentPct: 0, version: '2.3.4' }, '2.3.4', NOW),
    null,
    'своя версия без срока не гейтит',
  );
});
