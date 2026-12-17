// П10+П11 2.3.0 (п.159,161,162,176,140,145): известные значения.
const test = require('node:test');
const assert = require('node:assert');
const SS = require('../session-state.js');
const A13 = require('../section-a13.js');
const Ocr = require('../ocr-scout.js');
const Fp = require('../fingerprint.js');
const Trial = require('../trial-state-machine.js');
const Lic = require('../server-license-v2.js');

const DAY = 24 * 60 * 60 * 1000;

test('159: редакция — только сплошной чёрный, геометрия и превью известны', () => {
  const plan = SS.redactionPlan(
    { width: 1920, height: 1080 },
    [{ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }],
    {
      previewWidth: 480,
    },
  );
  assert.strictEqual(plan.ok, true);
  assert.strictEqual(plan.fill, '#000000');
  assert.deepStrictEqual(plan.rectsPx, [{ x: 192, y: 108, w: 384, h: 108 }]);
  assert.deepStrictEqual(plan.preview.rectsPx, [{ x: 48, y: 27, w: 96, h: 27 }]);
  assert.strictEqual(plan.coverageRatio, 0.02);
  // blur/pixelate не существует как стиль — отказ, а не тихая замена.
  assert.strictEqual(
    SS.redactionPlan({ width: 100, height: 100 }, [], { style: 'blur' }).ok,
    false,
  );
  // Углы в обратном порядке + выход за кадр обрезается; вырожденный — rejected.
  const p2 = SS.redactionPlan({ width: 1000, height: 500 }, [
    { x1: 1.2, y1: 0.5, x2: 0.8, y2: 0 },
    { x: 0.5, y: 0.5, w: 0.0001, h: 0.5 },
  ]);
  assert.deepStrictEqual(p2.rectsPx, [{ x: 800, y: 0, w: 200, h: 250 }]);
  assert.strictEqual(p2.rejected, 1);
  // Реэкспорт через section-a13 — тот же план.
  assert.strictEqual(A13.redactionPlan, SS.redactionPlan);
});

test('159: пиксели под прямоугольником — чёрные непрозрачные, вход цел', () => {
  const data = new Uint8ClampedArray(4 * 2 * 4).fill(200);
  const out = SS.applyBlackRectsToRgba(data, 4, 2, [{ x: 1, y: 0, w: 2, h: 1 }]);
  assert.deepStrictEqual(Array.from(out.slice(4, 12)), [0, 0, 0, 255, 0, 0, 0, 255]);
  assert.strictEqual(out[0], 200);
  assert.strictEqual(data[4], 200); // оригинал не мутирован
  assert.strictEqual(SS.applyBlackRectsToRgba(data, 4, 2, null).length, 32);
  assert.strictEqual(SS.applyBlackRectsToRgba(new Uint8ClampedArray(4), 4, 2, []), null);
});

test('161: ROI только 0–1, letterbox отсчитывается от картинки', () => {
  assert.strictEqual(Ocr.validateRelativeRoi({ x: 0.02, y: 0.18, w: 0.44, h: 0.09 }).ok, true);
  assert.strictEqual(
    Ocr.validateRelativeRoi({ x: 0.8, y: 0, w: 0.3, h: 0.5 }).reason,
    'roi-overflows-frame',
  );
  assert.strictEqual(Ocr.validateRelativeRoi({ x: 192, y: 0, w: 100, h: 50 }).ok, false); // пиксели — нет
  assert.strictEqual(
    Ocr.validateRelativeRoi({ x: 0, y: 0, w: 0.001, h: 0.5 }).reason,
    'roi-too-small',
  );
  // 1920×1200 (16:10) под 16:9: полосы по 60 px сверху/снизу.
  assert.deepStrictEqual(Ocr.contentRect(1920, 1200), {
    x: 0,
    y: 60,
    w: 1920,
    h: 1080,
    letterbox: 'letterbox',
    barPx: 60,
  });
  assert.deepStrictEqual(Ocr.roiToPixels({ x: 0.5, y: 0, w: 0.5, h: 1 }, 1920, 1200), {
    x: 960,
    y: 60,
    w: 960,
    h: 1080,
  });
  // Pillarbox 2560×1080: картинка 1920 по центру, бары по 320.
  assert.strictEqual(Ocr.contentRect(2560, 1080).x, 320);
  const a = Ocr.validateFrameAspect(1920, 1080);
  assert.strictEqual(a.ok, true);
  assert.strictEqual(a.matchesExpected, true);
  assert.strictEqual(a.letterbox, 'none');
  assert.strictEqual(Ocr.validateFrameAspect(1080, 1920).ok, false); // портрет — не окно игры
  // Относительный ростер: первая строка слева известна точно.
  const rel = Ocr.rosterGeometryRelative(false);
  assert.strictEqual(rel.length, 7);
  assert.strictEqual(rel[0].left.x, 0.02);
  assert.strictEqual(rel[0].left.y, 0.18);
  assert.ok(Math.abs(rel[6].left.y + rel[6].left.h - 0.82) < 1e-9);
  for (const row of rel) {
    assert.strictEqual(Ocr.validateRelativeRoi(row.left).ok, true);
    assert.strictEqual(Ocr.validateRelativeRoi(row.right).ok, true);
  }
});

test('162: ротация — неделя по умолчанию, кап, pinned, удалить все', () => {
  const now = Date.UTC(2026, 11, 12); // Ф31: отравленный now у эпохи продукт заменяет настоящими часами (ID11-230)
  const files = [
    { name: 'fresh.png', at: now - DAY, sizeBytes: 10 },
    { name: 'week.png', at: now - 7 * DAY, sizeBytes: 10 },
    { name: 'old.png', at: now - 8 * DAY, sizeBytes: 10 },
    { name: 'pinned-old.png', at: now - 30 * DAY, sizeBytes: 10, pinned: true },
    { name: 'no-time.png', sizeBytes: 10 },
  ];
  const plan = SS.screenshotRotationPlan(files, now);
  assert.deepStrictEqual(
    plan.remove.map((r) => [r.file.name, r.reason]),
    [['old.png', 'expired']],
  );
  assert.strictEqual(plan.retentionDays, 7);
  assert.strictEqual(plan.keep.find((k) => k.file.name === 'no-time.png').reason, 'unknown-age');
  assert.strictEqual(plan.keep.find((k) => k.file.name === 'pinned-old.png').reason, 'pinned');
  // Кап по количеству: остаются 2 свежих.
  const capped = SS.screenshotRotationPlan(files.slice(0, 3), now, {
    maxCount: 2,
    retentionDays: 365,
  });
  assert.deepStrictEqual(
    capped.remove.map((r) => r.reason),
    ['over-count'],
  );
  // Кап по объёму; единственный файл больше капа не удаляется.
  const bytes = SS.screenshotRotationPlan(
    [
      { name: 'a.png', at: now, sizeBytes: 60 },
      { name: 'b.png', at: now - DAY, sizeBytes: 60 },
    ],
    now,
    { maxBytes: 100 },
  );
  assert.deepStrictEqual(
    bytes.remove.map((r) => [r.file.name, r.reason]),
    [['b.png', 'over-bytes']],
  );
  const single = SS.screenshotRotationPlan([{ name: 'big.png', at: now, sizeBytes: 999 }], now, {
    maxBytes: 100,
  });
  assert.strictEqual(single.remove.length, 0);
  // Удалить все — только с подтверждением, pinned тоже.
  assert.strictEqual(SS.screenshotDeleteAllPlan(files).ok, false);
  const all = SS.screenshotDeleteAllPlan(files, { confirmed: true });
  assert.strictEqual(all.count, 5);
  assert.ok(all.remove.every((r) => r.reason === 'delete-all'));
});

test('176: автомат сессии — гистерезис, шум и прыжки не дёргают экран', () => {
  let s = SS.createSessionState(0);
  const step = (screen, at, confidence) => {
    s = SS.stepSession(s, {
      screen: screen,
      at: at,
      confidence: confidence == null ? 0.8 : confidence,
    });
    return s.state;
  };
  assert.strictEqual(step('hangar', 1), 'unknown'); // одно наблюдение — ещё не ангар
  assert.strictEqual(step('hangar', 2), 'hangar');
  assert.strictEqual(step('battle', 3), 'hangar'); // шумный кадр боя в ангаре
  assert.strictEqual(step('loading', 4), 'hangar');
  assert.strictEqual(step('loading', 5), 'loading');
  assert.strictEqual(step('countdown', 6), 'loading');
  assert.strictEqual(step('countdown', 7), 'countdown');
  assert.strictEqual(step('battle', 8, 0.95), 'battle'); // уверенный сигнал — сразу
  assert.strictEqual(s.battleStartedAt, 8);
  assert.strictEqual(step('dead', 9), 'battle');
  assert.strictEqual(step('dead', 10), 'dead');
  assert.strictEqual(step('results', 11), 'dead');
  assert.strictEqual(step('results', 12), 'results');
  assert.deepStrictEqual(
    s.transitions.map((t) => t.to),
    ['hangar', 'loading', 'countdown', 'battle', 'dead', 'results'],
  );
  // Слабые кадры: 2 — состояние держится, 3-й — честный unknown.
  assert.strictEqual(step(null, 13, 0.2), 'results');
  assert.strictEqual(step(null, 14, 0.2), 'results');
  assert.strictEqual(step(null, 15, 0.2), 'unknown');
  // Устаревшее наблюдение игнорируется.
  const before = s;
  s = SS.stepSession(s, { screen: 'hangar', at: 10, confidence: 0.99 });
  assert.strictEqual(s.state, before.state);
  assert.strictEqual(s.ignored, 'stale-observation');
  // Неразрешённый прыжок hangar->dead требует 4 подтверждений.
  let j = SS.createSessionState(0);
  j = SS.stepSession(j, { screen: 'hangar', at: 1, confidence: 0.95 });
  for (let i = 0; i < 3; i++) j = SS.stepSession(j, { screen: 'dead', at: 2 + i, confidence: 0.8 });
  assert.strictEqual(j.state, 'hangar');
  j = SS.stepSession(j, { screen: 'dead', at: 5, confidence: 0.8 });
  assert.strictEqual(j.state, 'dead');
});

test('140: weighted drift — известные веса, скорость, advisory', () => {
  const hx = (c) => c.repeat(64); // CS38: сырые не-хэши не дают stable
  const base = { components: { board: hx('a'), disk: hx('b'), uuid: hx('c'), fallback: null } };
  const same = Fp.weightedDrift(base, base, [], 0);
  assert.strictEqual(same.score, 1);
  assert.strictEqual(same.level, 'stable');
  // Замена диска: вес 0.35 из 1.0 -> score 0.65, тот же ПК по 2-of-3.
  const disk = Fp.weightedDrift(
    base,
    { components: { board: hx('a'), disk: hx('d'), uuid: hx('c') } },
    [],
    0,
  );
  assert.strictEqual(disk.score, 0.65);
  assert.strictEqual(disk.drift, 0.35);
  assert.deepStrictEqual(disk.changed, ['disk']);
  assert.strictEqual(disk.level, 'watch');
  assert.strictEqual(disk.match, true);
  assert.strictEqual(disk.advisory, true);
  // Плата+диск заменены: score 0.25, 2-of-3 не проходит.
  const two = Fp.weightedDrift(
    base,
    { components: { board: hx('e'), disk: hx('f'), uuid: hx('c') } },
    [],
    0,
  );
  assert.strictEqual(two.score, 0.25);
  assert.strictEqual(two.level, 'rebind-likely');
  assert.strictEqual(two.match, false);
  // Нет сравнимых — score null, а не 0/1.
  assert.strictEqual(Fp.weightedDrift({}, {}, [], 0).score, null);
  // История: дубли подряд не пишутся; скорость 3 смены за 30 дней = 3/30д.
  const T0 = Date.UTC(2026, 0, 1); // epoch 0 — невалидная метка истории
  const H = (s) => s.repeat(32); // история хранит только SHA-256 хэши (64 hex)
  const hbase = { components: { board: H('a1'), disk: H('b2'), uuid: H('c3'), fallback: null } };
  let hist = [];
  hist = Fp.appendFingerprintHistory(hist, hbase, T0);
  hist = Fp.appendFingerprintHistory(hist, hbase, T0 + DAY);
  assert.strictEqual(hist.length, 1);
  hist = Fp.appendFingerprintHistory(
    hist,
    { components: { board: H('a1'), disk: H('d4'), uuid: H('c3') } },
    T0 + 10 * DAY,
  );
  hist = Fp.appendFingerprintHistory(
    hist,
    { components: { board: H('a1'), disk: H('e5'), uuid: H('f6') } },
    T0 + 30 * DAY,
  );
  const vel = Fp.driftVelocity(hist, T0 + 30 * DAY);
  assert.strictEqual(vel.events, 3);
  // Ф31: скорость — по переходам, не по компонентам: один апгрейд = одно
  // событие скорости (DH0106D17-ZLN56); переходов 2, rapid нет.
  assert.strictEqual(vel.changesPer30Days, 2);
  assert.strictEqual(vel.rapid, false);
  assert.strictEqual(Fp.driftVelocity([], 0).changesPer30Days, null);
});

test('145: JSON-контракт доступа — неопределённость не даёт Pro', () => {
  const now = Date.UTC(2026, 11, 12);
  const free = Trial.buildAccessContract({ now: now });
  assert.deepStrictEqual(
    [free.version, free.state, free.proAllowed, free.certainty],
    [1, 'free', false, 'confirmed'],
  );
  const trial = Trial.evaluateTrial({
    now: now,
    token: { validSignature: true, issuedAt: now - DAY, endsAt: now + 2 * DAY },
    serverAnswer: null,
  });
  const tc = Trial.buildAccessContract({ trial: trial, now: now });
  assert.deepStrictEqual(
    [tc.state, tc.proAllowed, tc.certainty],
    ['trial_active', true, 'offline'],
  );
  // Сеть упала, токена нет: unknown + uncertain + без Pro.
  const net = Trial.buildAccessContract({
    trial: Trial.evaluateTrial({ now: now, serverAnswer: { ok: false, reason: 'rate_limited' } }),
    now: now,
  });
  assert.deepStrictEqual(
    [net.state, net.proAllowed, net.certainty],
    ['unknown', false, 'uncertain'],
  );
  // Поддельный объект триала с proAllowed:true при истёкшем сроке не проходит.
  const forged = Trial.buildAccessContract({
    trial: { state: 'TRIAL_EXPIRED', proAllowed: true, daysLeft: 99 },
    now: now,
  });
  assert.strictEqual(forged.proAllowed, false);
  // Лицензия: сервер подтвердил — Pro; офлайн-токен — grace; сеть — нет.
  const lic = Lic.accessContractFromLicense(
    { source: 'server', pro: true, daysLeft: 30 },
    null,
    now,
  );
  assert.deepStrictEqual([lic.state, lic.proAllowed], ['license_active', true]);
  // Ф31: офлайн-grace требует известного остатка; без daysLeft — unknown (П28NW28-NW03).
  const grace = Lic.accessContractFromLicense(
    { source: 'offline_token', pro: true, daysLeft: 10 },
    null,
    now,
  );
  assert.deepStrictEqual([grace.state, grace.certainty], ['license_offline_grace', 'offline']);
  const down = Lic.accessContractFromLicense(
    { pro: null, reason: 'server_unreachable' },
    null,
    now,
  );
  assert.deepStrictEqual([down.state, down.proAllowed], ['unknown', false]);
  // Жёсткий отказ лицензии перекрывает активный триал.
  const revoked = Lic.accessContractFromLicense({ pro: false, reason: 'revoked' }, trial, now);
  assert.deepStrictEqual([revoked.state, revoked.proAllowed], ['license_revoked', false]);
  // Неопределённая лицензия активный триал не перекрывает.
  const uncertainLic = Lic.accessContractFromLicense(
    { pro: null, reason: 'server_unreachable' },
    trial,
    now,
  );
  assert.deepStrictEqual([uncertainLic.state, uncertainLic.proAllowed], ['trial_active', true]);
  // Валидация + JSON roundtrip каждого контракта.
  for (const c of [free, tc, net, lic, grace, down, revoked]) {
    assert.strictEqual(Trial.validateAccessContract(c).ok, true, JSON.stringify(c));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(c)), c);
  }
  assert.strictEqual(
    Trial.validateAccessContract(Object.assign({}, free, { proAllowed: true })).ok,
    false,
  );
  assert.strictEqual(
    Trial.validateAccessContract(Object.assign({}, lic, { certainty: 'uncertain' })).ok,
    false,
  );
});
