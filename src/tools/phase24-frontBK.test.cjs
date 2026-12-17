// Фаза 24, фронт BK (DH1849 NF/NG/NH): unit на известных значениях.
// Свежие входы, отличные от proof-фикстур; дефолты без переключателей.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const Popup = require(path.join(SRC, 'popup-card.js'));
const Advice = require(path.join(SRC, 'advice-quality.js'));
const AdviceFacts = require(path.join(SRC, 'advice-facts230.js'));
const Consensus = require(path.join(SRC, 'ocr-consensus230.js'));
const SessionState = require(path.join(SRC, 'session-state.js'));
const Core2 = require(path.join(SRC, 'main-core2-230.js'));
const Diag = require(path.join(SRC, 'diagnostics.js'));
const DiagCore7 = require(path.join(SRC, 'diagnostics-core7.js'));
const Live = require(path.join(SRC, 'live-diag230.js'));
const UA = require(path.join(SRC, 'update-attempts230.js'));

test('NF01 откат урона при честном приросте побед — танк не утверждается', () => {
  assert.equal(
    Popup.identifyBattleTank(
      { 7: { battles: 20, wins: 10, damage: 40000 } },
      { 7: { battles: 21, wins: 11, damage: 39000 } },
    ),
    null,
  );
  const ok = Popup.identifyBattleTank(
    { 7: { battles: 20, wins: 10, damage: 40000 } },
    { 7: { battles: 21, wins: 10, damage: 41500 } },
  );
  assert.equal(ok.tankId, 7);
});

test('NF02/NF03 серия и пилюля на границах', () => {
  assert.equal(
    Popup.battleStreak([
      { battles: 1, wins: 1, win: true },
      { battles: 1, wins: -1, win: true },
    ]),
    null,
  );
  assert.equal(Popup.vsAveragePills({ frags: 7 }, { frags: 7 }).frags, 0);
  assert.equal(Popup.vsAveragePills({ frags: 8 }, { frags: 1 }).frags, 7); // Ф31: кап фрагов 14
});

test('NF04 процентная уверенность OCR: 90 — high, 150 — не максимум', () => {
  assert.equal(
    Consensus.consensusField([
      { value: 5, confidence: 90, engine: 'a' },
      { value: 5, confidence: 85, engine: 'b' },
    ]).confidence, // Ф31: high — два именованных источника
    'high',
  );
  assert.notEqual(
    Consensus.consensusField([
      { value: 5, confidence: 150, engine: 'a' },
      { value: 5, confidence: 150, engine: 'b' },
    ]).confidence,
    'high',
  );
});

test('NF05 coherentFacts выводит победы из поражений и ничьих', () => {
  const f = AdviceFacts.coherentFacts({
    sessionBattles: 8,
    sessionLosses: 5,
    sessionDraws: 1,
    sessionAvgDamage: 1200,
  });
  assert.equal(f.sessionWins, 2);
  assert.equal(f.sessionWinrate, 25);
});

test('NF06/NF07 направление от карьеры и голое поражение', () => {
  const facts = Advice.adviceFacts({
    lastBattle: { win: true, damage: 3000 },
    session: { battles: 10, wins: 6, avgDamage: 1800 },
    career: { winrate: 55, avgDamage: 1500, regularBattles: 900 },
  });
  assert.equal(
    Advice.validateAdvice('Винрейт карьеры 55% выше сессии 60% — пауза.', facts).ok,
    false,
  );
  assert.equal(Advice.validateAdvice('Поражение с уроном 3000 — пауза.', facts).ok, false);
  assert.equal(Advice.validateAdvice('Победа с уроном 3000 — держи темп.', facts).ok, true);
});

test('NF08 кандидат несёт первое наблюдение, dead ставит старт по нему', () => {
  const t0 = Date.now() - 300000;
  let st = SessionState.createSessionState(t0);
  st = SessionState.stepSession(st, { screen: 'hangar', confidence: 0.95, at: t0 });
  st = SessionState.stepSession(st, { screen: 'loading', confidence: 0.95, at: t0 + 1000 });
  st = SessionState.stepSession(st, { screen: 'battle', confidence: 0.6, at: t0 + 2000 });
  assert.equal(st.candidateSince, t0 + 2000);
  st = SessionState.stepSession(st, { screen: 'battle', confidence: 0.6, at: t0 + 9000 });
  assert.equal(st.battleStartedAt, t0 + 2000);
  assert.equal(st.candidateSince, null);
});

test('NG04 капы карьеры exe на границе: ровно кап — факт, выше — null', () => {
  const info = {
    nickname: 'P',
    private: { battle_life_time: 36000 },
    statistics: {
      all: { battles: 10, wins: 5, xp: 100000, shots: 10000, hits: 5000, spotted: 70 },
      rating: { battles: 0 },
    },
  };
  const c = Core2.buildCareer(111, info);
  assert.equal(c.xp, 100000);
  assert.equal(c.shots, 10000);
  assert.equal(c.battleTime, 36000);
  assert.equal(c.spotted, 70);
  info.statistics.all.xp = 100001;
  assert.equal(Core2.buildCareer(111, info).xp, null);
});

test('NG05 вложенная мутация выдачи не отравляет кэш exe', async () => {
  const map = new Map();
  const fn = async () => ({ ok: true, players: [{ account_id: 1, nickname: 'Alpha' }] });
  const first = await Core2.coalesceSearch(map, fn, 'Alpha', 'eu', 'k1');
  first.players[0].nickname = 'Injected';
  const second = await Core2.coalesceSearch(map, fn, 'Alpha', 'eu', 'k1');
  assert.equal(second.players[0].nickname, 'Alpha');
});

test('NH03 маркер staging-ready при целевой версии — partial, не completed', () => {
  const j = UA.createJournal({});
  const a = j.start({ fromVersion: '2.2.9', toVersion: '2.3.0', phase: 'installer-launched' });
  const c = j.classifyFirstLaunch(a.attemptId, {
    currentVersion: '2.3.0',
    marker: {
      schemaVersion: 1,
      attemptId: a.attemptId,
      toVersion: '2.3.0',
      phase: 'staging-ready',
      exitCode: null,
    },
    integrity: { ok: true, badCount: 0, missingCount: 0, manifestMissing: false },
  });
  assert.equal(c.outcome, 'partial');
});

test('NH04/NH05 строчный ключ и короткий SID скрываются exe', () => {
  assert.ok(!Diag.scrubText('note wxyz abcd efgh ijkl end').includes('wxyz abcd'));
  assert.ok(!Diag.scrubText('user S-1-5-18 done').includes('S-1-5-18'));
});

test('NH06 exe-канал: sha у blockmap и чужой релиз — не structuralOk', () => {
  const sha = 'A'.repeat(86) + '==';
  const bad = [
    'version: 2.3.0',
    'files:',
    '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v9.9.9/Blitz-2.3.0.exe',
    '    size: 10',
    '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/Blitz-2.3.0.exe.blockmap',
    '    sha512: ' + sha,
  ].join('\n');
  assert.equal(DiagCore7.updateChannelBodyVerdict(bad).structuralOk, false);
  const good = [
    'version: 2.3.0',
    'files:',
    '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe',
    '    sha512: ' + sha,
  ].join('\n');
  assert.equal(DiagCore7.updateChannelBodyVerdict(good).structuralOk, true);
});

test('NH07 пульс: секунды checkedAt свежи, warn без даты не прячется', () => {
  const sec = Live.pulse([
    { id: 'integrity', status: 'ok', state: 'ok', checkedAt: Math.floor(Date.now() / 1000) },
  ]);
  assert.equal(sec.state, 'ok');
  const warn = Live.pulse([{ id: 'integrity', status: 'warn', state: 'warn' }]);
  assert.equal(warn.state, 'warn');
});
