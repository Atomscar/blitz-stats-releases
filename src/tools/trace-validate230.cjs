// trace-validate230.cjs — ПФАЗЗ7-230 (2.3.0): trace-validation.
// JS-зеркало Quint/Alloy модели лицензии/store (tools/models230/):
// генерирует трассы переходов той же машины состояний и валидирует
// каждую трассу по инвариантам модели; чужие трассы (из логов/
// тестов) валидируются тем же validateTrace. Нарушение инварианта
// в сгенерированной трассе = расхождение кода и модели.
'use strict';
const Oracles = require('./fuzz-oracles230.cjs');

const INITIAL = Object.freeze({
  keyState: 'Fresh',
  seats: 0,
  trial: 'NoTrial',
  storeVersion: 1,
  activations: 0,
});

const TRANSITIONS = {
  activate: {
    guard: (s) => s.keyState === 'Fresh',
    apply: (s) => ({ ...s, keyState: 'Active', seats: 1, activations: s.activations + 1 }),
  },
  // Как в Quint: второй seat при seats<1 недостижим (инвариант
  // seats<=1), но действие обязано быть в зеркале — паритет с
  // моделью проверяет тест, расхождение действий = красный.
  activateSecondSeat: {
    guard: (s) => s.keyState === 'Active' && s.seats < 1,
    apply: (s) => ({ ...s, seats: s.seats + 1, activations: s.activations + 1 }),
  },
  deactivate: {
    guard: (s) => s.keyState === 'Active' && s.seats > 0,
    apply: (s) => ({ ...s, keyState: 'Fresh', seats: s.seats - 1 }),
  },
  revoke: {
    guard: () => true,
    apply: (s) => ({ ...s, keyState: 'Revoked', seats: 0 }),
  },
  startTrial: {
    guard: (s) => s.trial === 'NoTrial',
    apply: (s) => ({ ...s, trial: 'TrialRunning' }),
  },
  expireTrial: {
    guard: (s) => s.trial === 'TrialRunning',
    apply: (s) => ({ ...s, trial: 'TrialExpired' }),
  },
  migrate: {
    guard: (s) => s.storeVersion < 3,
    apply: (s) => ({ ...s, storeVersion: s.storeVersion + 1 }),
  },
};

function checkState(s) {
  const bad = [];
  if (!(s.seats >= 0 && s.seats <= 1)) bad.push('seats-out-of-bounds');
  if (s.keyState === 'Revoked' && s.seats !== 0) bad.push('revoked-with-seat');
  if (s.keyState === 'Fresh' && s.seats !== 0) bad.push('fresh-with-seat');
  if (s.keyState === 'Active' && s.seats !== 1) bad.push('active-without-single-seat');
  if (!(s.storeVersion >= 1 && s.storeVersion <= 3)) bad.push('store-version-out-of-bounds');
  if (!(s.activations >= 0)) bad.push('activations-negative');
  return bad;
}

function checkTransition(a, b) {
  const bad = [];
  if (b.storeVersion < a.storeVersion) bad.push('store-version-rollback');
  if (a.keyState === 'Revoked' && b.keyState !== 'Revoked') bad.push('revoked-resurrected');
  if (a.trial === 'TrialExpired' && b.trial !== 'TrialExpired') bad.push('trial-restarted');
  if (a.trial === 'TrialRunning' && b.trial === 'NoTrial') bad.push('trial-vanished');
  return bad;
}

// Трасса: [{action, state}, ...], первое состояние — INITIAL.
function validateTrace(trace) {
  const bad = [];
  let prev = null;
  for (const step of trace) {
    bad.push(...checkState(step.state));
    if (prev) {
      bad.push(...checkTransition(prev, step.state));
      // Trace-validation по-настоящему: действие переигрывается по
      // модели — guard обязан держаться, а записанное состояние
      // обязано совпасть с результатом перехода. Трасса с легальными
      // состояниями, но нелегальным действием, красная.
      const t = TRANSITIONS[step.action];
      if (!t) bad.push('unknown-action:' + String(step.action));
      else if (!t.guard(prev)) bad.push('illegal-action:' + step.action);
      else {
        const expected = t.apply(prev);
        for (const k of Object.keys(INITIAL)) {
          if (expected[k] !== step.state[k]) bad.push('state-mismatch:' + step.action + ':' + k);
        }
      }
    } else if (step.action !== 'init') {
      bad.push('trace-without-init');
    }
    prev = step.state;
  }
  if (!trace.length) bad.push('empty-trace');
  return [...new Set(bad)];
}

function generateTrace(rng, length) {
  const names = Object.keys(TRANSITIONS);
  let state = { ...INITIAL };
  const trace = [{ action: 'init', state: { ...state } }];
  for (let i = 0; i < length; i++) {
    const name = names[Math.floor(rng() * names.length)];
    const t = TRANSITIONS[name];
    if (!t.guard(state)) continue;
    state = t.apply(state);
    trace.push({ action: name, state: { ...state } });
  }
  return trace;
}

// A15: исчерпывающий BFS по достижимым состояниям (не выборка трасс).
// activations абстрагируется капом 2 (монотонный счётчик: инварианты
// от точного значения не зависят, переход капа детерминирован).
// Доказывает: инвариант во всех достижимых состояниях, Revoked и
// TrialExpired поглощающие, storeVersion не откатывается и растёт
// не больше чем на 1, Active ровно с одним seat.
function exhaustiveProof() {
  const cap = (s) => ({ ...s, activations: Math.min(s.activations, 2) });
  const key = (s) => [s.keyState, s.seats, s.trial, s.storeVersion, s.activations].join('|');
  const seen = new Map([[key(cap(INITIAL)), cap(INITIAL)]]);
  const queue = [cap(INITIAL)];
  let edges = 0;
  const bad = [];
  while (queue.length) {
    const state = queue.shift();
    bad.push(...checkState(state));
    for (const [name, t] of Object.entries(TRANSITIONS)) {
      if (!t.guard(state)) continue;
      edges += 1;
      const next = cap(t.apply(state));
      bad.push(...checkTransition(state, next));
      if (next.storeVersion > state.storeVersion + 1) bad.push('store-version-jump:' + name);
      if (state.keyState === 'Revoked' && next.keyState !== 'Revoked')
        bad.push('revoked-not-absorbing:' + name);
      if (state.trial === 'TrialExpired' && next.trial !== 'TrialExpired')
        bad.push('trial-expired-not-absorbing:' + name);
      if (!seen.has(key(next))) {
        seen.set(key(next), next);
        queue.push(next);
      }
    }
  }
  return {
    ok: bad.length === 0,
    bad: [...new Set(bad)],
    states: seen.size,
    edges,
  };
}

function selfTest() {
  const rng = Oracles.seededRng(2307);
  for (let i = 0; i < 500; i++) {
    const trace = generateTrace(rng, 40);
    const bad = validateTrace(trace);
    if (bad.length > 0) return { ok: false, bad, trace };
  }
  // Негативный контроль: поддельная трасса обязана ловиться.
  const forged = [
    { action: 'init', state: { ...INITIAL } },
    { action: 'revoke', state: { ...INITIAL, keyState: 'Revoked', seats: 1 } },
    { action: 'activate', state: { ...INITIAL, keyState: 'Active', seats: 1, storeVersion: 0 } },
  ];
  const exhaustive = exhaustiveProof();
  if (!exhaustive.ok) return { ok: false, bad: exhaustive.bad, trace: [] };
  const forgedBad = validateTrace(forged);
  if (forgedBad.length < 3) return { ok: false, bad: ['forged-trace-not-caught'], trace: forged };
  return { ok: true, traces: 500, forgedBad, exhaustive };
}

if (require.main === module) {
  const result = selfTest();
  if (!result.ok) {
    console.error('[trace] FAIL: ' + result.bad.join(','));
    process.exit(1);
  }
  console.log(
    '[trace] OK: 500 трасс по модели, поддельная поймана (' + result.forgedBad.join(',') + ')',
  );
}

module.exports = {
  INITIAL,
  TRANSITIONS,
  checkState,
  checkTransition,
  validateTrace,
  generateTrace,
  exhaustiveProof,
  selfTest,
};
