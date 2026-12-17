// Blitz Stats — тесты ИИ-самопроверки (2.2.7): проверка данных,
// аномалии, DOM-пробник, пакет/объяснение диагноза.
// Запуск: node --test tools/self-check.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const SelfCheck = requireHere('../self-check.js');
const Diag = requireHere('../diagnostics.js');

function goodCareer() {
  return {
    totalBattles: 39071,
    regularBattles: 29209,
    ratedBattles: 6893,
    ratedWins: 4200,
    tournamentBattles: 2969,
    wins: 18095,
    losses: 11114,
    deaths: 16059,
    winrate: 61.95,
    avgDamage: 1841,
    damageDealt: 53770000,
    damageReceived: 33000000,
    damageRatio: 1.63,
    hits: 8400,
    shots: 10000,
    hitRate: 84,
    survival: 45.02,
    frags: 30000,
    fragsPerBattle: 1.03,
    spotted: 33300,
    avgSpotted: 1.14,
    xp: 22700000,
    avgXp: 777,
    ratedWinrate: 60.93,
    ratedDamageDealt: 12000000,
    ratedAvgDamage: 1741,
  };
}

test('данные: честная карьера проходит без нарушений', () => {
  const r = SelfCheck.validateStats({
    career: goodCareer(),
    session: { battles: 12, wins: 8, damage: 24000, winrate: 66.67, avgDamage: 2000 },
    snapshots: [
      { date: '2026-12-10', regularBattles: 29200, wins: 18090, damageDealt: 53750000 },
      { date: '2026-12-11', regularBattles: 29209, wins: 18095, damageDealt: 53770000 },
    ],
  });
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.equal(r.sanitized.career.winrate, 61.95);
});

test('данные: невозможные значения ловятся и не попадают на экран', () => {
  const career = goodCareer();
  career.winrate = 122.62;
  career.wins = career.regularBattles + 10;
  career.hitRate = 155;
  career.hits = 20000;
  const r = SelfCheck.validateStats({ career });
  assert.equal(r.ok, false);
  const codes = r.violations.map((v) => v.code);
  assert.ok(codes.includes('bad-percent'));
  assert.ok(codes.includes('part-over-whole'));
  assert.equal(r.sanitized.career.wins, null);
  assert.equal(r.sanitized.career.winrate, null);
  assert.equal(r.sanitized.career.hitRate, null);
});

test('данные: производные пересчитываются и сверяются между экранами', () => {
  const career = goodCareer();
  career.winrate = 50;
  career.avgDamage = 999;
  const r = SelfCheck.validateStats({
    career,
    session: { battles: 999999, wins: 1, damage: 10, winrate: 0, avgDamage: 0 },
    dynamics: {
      week: {
        hasData: true,
        battles: 100,
        wins: 70,
        damage: 200000,
        winrate: 70,
        avgDamage: 2000,
        winrateDelta: 99,
        avgDamageDelta: 999,
      },
    },
  });
  assert.equal(r.sanitized.career.winrate, 61.95);
  assert.equal(r.sanitized.career.avgDamage, 1841);
  assert.equal(r.sanitized.session.battles, null);
  assert.equal(r.sanitized.session.winrate, null);
  assert.equal(r.sanitized.dynamics.week.winrateDelta, 8.05);
  assert.equal(r.sanitized.dynamics.week.avgDamageDelta, 159);
  assert.ok(r.violations.some((v) => v.code === 'derived-mismatch'));
  assert.ok(r.violations.some((v) => v.code === 'block-over-career'));
});

test('данные: убывающий накопительный счётчик снимков — нарушение', () => {
  const r = SelfCheck.validateStats({
    career: goodCareer(),
    snapshots: [
      { date: '2026-12-10', regularBattles: 29209, wins: 18095, damageDealt: 53770000 },
      { date: '2026-12-11', regularBattles: 29100, wins: 18000, damageDealt: 53000000 },
    ],
  });
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.code === 'counter-decreased'));
});

function snapshotSeries(days, battlesForDay) {
  const out = [];
  let battles = 10000;
  let wins = 6000;
  let damage = 18000000;
  const start = Date.UTC(2026, 10, 1);
  for (let i = 0; i <= days; i += 1) {
    out.push({
      date: new Date(start + i * 86400000).toISOString().slice(0, 10),
      regularBattles: battles,
      wins,
      damageDealt: damage,
    });
    const b = battlesForDay(i);
    battles += b;
    wins += Math.round(b * 0.6);
    damage += b * 1800;
  }
  return out;
}

test('аномалии: норма не флажится, синтетический выброс ловится', () => {
  const normal = SelfCheck.detectAnomalies(snapshotSeries(35, (i) => 18 + (i % 5)));
  assert.equal(normal.ok, true, JSON.stringify(normal.anomalies));
  const spike = SelfCheck.detectAnomalies(
    snapshotSeries(35, (i) => (i === 34 ? 400 : 18 + (i % 5))),
  );
  assert.equal(spike.ok, false);
  assert.ok(
    spike.anomalies.some((a) => a.code === 'robust-outlier' && a.metric === 'battlesPerDay'),
  );
});

test('аномалии: невозможный ноль — пропуск, а не данные', () => {
  const list = snapshotSeries(35, () => 20);
  list[list.length - 1] = {
    date: list[list.length - 1].date,
    regularBattles: 0,
    wins: 0,
    damageDealt: 0,
  };
  const r = SelfCheck.detectAnomalies(list);
  assert.ok(r.anomalies.some((a) => a.code === 'impossible-zero'));
});

test('DOM-пробник: искусственное наложение, обрезка, цель и контраст ловятся', () => {
  const r = SelfCheck.analyzeLayout([
    {
      scope: 'widget',
      elements: [
        {
          label: 'div.w-item',
          tag: 'div',
          parentKey: 'strip',
          position: 'static',
          x: 0,
          y: 0,
          width: 120,
          height: 40,
          hasText: true,
          scrollWidth: 120,
          clientWidth: 120,
          color: 'rgb(255,255,255)',
          background: 'rgb(10,16,24)',
          fontSize: 16,
          fontWeight: 700,
        },
        {
          label: 'div.w-item',
          tag: 'div',
          parentKey: 'strip',
          position: 'static',
          x: 60,
          y: 0,
          width: 120,
          height: 40,
          hasText: true,
          scrollWidth: 180,
          clientWidth: 120,
          overflowX: 'hidden',
          whiteSpace: 'nowrap',
          color: 'rgb(120,120,120)',
          background: 'rgb(110,110,110)',
          fontSize: 13,
          fontWeight: 400,
        },
        {
          label: 'button#tiny',
          tag: 'button',
          parentKey: 'strip',
          position: 'static',
          x: 220,
          y: 0,
          width: 18,
          height: 18,
          interactive: true,
          hasText: true,
          scrollWidth: 18,
          clientWidth: 18,
          color: 'rgb(255,255,255)',
          background: 'rgb(10,16,24)',
          fontSize: 12,
          fontWeight: 700,
        },
      ],
    },
  ]);
  assert.equal(r.status, 'fail');
  assert.equal(r.counts.overlaps, 1);
  assert.equal(r.counts.clippedSevere, 1);
  assert.equal(r.counts.smallTargets, 1);
  assert.equal(r.counts.lowContrast, 1);
});

test('DOM-пробник: чистая раскладка зелёная, абсолютный бейдж не считается наложением', () => {
  const r = SelfCheck.analyzeLayout([
    {
      scope: 'main',
      elements: [
        {
          label: 'div.card',
          tag: 'div',
          parentKey: 'root',
          position: 'relative',
          x: 0,
          y: 0,
          width: 200,
          height: 80,
          hasText: true,
          scrollWidth: 200,
          clientWidth: 200,
          color: 'rgb(240,244,248)',
          background: 'rgb(16,24,36)',
          fontSize: 15,
          fontWeight: 400,
        },
        {
          label: 'span.badge',
          tag: 'span',
          parentKey: 'root',
          position: 'absolute',
          x: 160,
          y: 8,
          width: 32,
          height: 20,
          hasText: true,
          scrollWidth: 32,
          clientWidth: 32,
          color: 'rgb(255,255,255)',
          background: 'rgb(180,80,0)',
          fontSize: 12,
          fontWeight: 800,
        },
      ],
    },
  ]);
  assert.equal(r.status, 'ok', JSON.stringify(r));
});

test('объяснение: пакет очищен, без времени/UUID/личных данных', () => {
  const pkg = SelfCheck.buildDiagnosticPackage({
    version: '2.2.7',
    platform: 'win32',
    arch: 'x64',
    scrubText: (t) => Diag.scrubText(t, ['FAKE-KEY-123456']),
    checks: [
      {
        id: 'wg-api',
        title: 'Wargaming API',
        status: 'fail',
        detail:
          '2026-12-12T00:44:00Z ключ FAKE-KEY-123456 путь C:\\Users\\TestPlayer\\app ' +
          '11111111-2222-3333-4444-555555555555 player@example.com',
        checkedAt: '2026-12-12T00:44:00Z',
      },
    ],
  });
  const text = JSON.stringify(pkg);
  for (const secret of [
    'FAKE-KEY-123456',
    'TestPlayer',
    '11111111-2222',
    'player@example.com',
    'checkedAt',
  ]) {
    assert.ok(!text.includes(secret), 'утёк секрет: ' + secret);
  }
  assert.equal(pkg.problemsTotal, 1);
  assert.match(SelfCheck.diagnosticSignature(pkg), /^[0-9a-f]{64}$/);
});

test('объяснение: локальный fallback честный, схема ответа шлюза валидируется', () => {
  const pkg = SelfCheck.buildDiagnosticPackage({
    version: '2.2.7',
    platform: 'win32',
    arch: 'x64',
    checks: [
      { id: 'wg-api', title: 'Wargaming API', status: 'fail', detail: 'Ключ неверный.' },
      { id: 'ui', title: 'Кнопки и вкладки', status: 'ok', detail: 'Кнопок: 42.' },
    ],
  });
  const local = SelfCheck.localExplanation(pkg);
  assert.equal(local.severity, 'critical');
  assert.match(local.summary, /1 из 2/);
  assert.ok(local.steps.some((s) => s.includes('Проверить ключ')));

  const good = SelfCheck.parseExplanation(
    JSON.stringify({
      summary: 'Одна проверка из 2 не пройдена: Wargaming отклонил ключ.',
      likelyCauses: ['Ключ введён неверно или отозван.'],
      steps: ['Откройте настройки и нажмите «Проверить ключ».'],
      severity: 'critical',
    }),
  );
  assert.equal(good.ok, true, JSON.stringify(good));
  const bad = SelfCheck.parseExplanation('{"summary":"коротко"}');
  assert.equal(bad.ok, false);
  const unsafe = SelfCheck.parseExplanation(
    JSON.stringify({
      summary: 'Одна проверка из 2 не пройдена, нужна чистка.',
      likelyCauses: ['Битый кэш.'],
      steps: ['Удалите папку приложения и пришлите ключ разработчику.'],
      severity: 'warn',
    }),
  );
  assert.equal(unsafe.ok, false);
});

test('2.2.9 ПСЕЛФ: residual — производные без базы и невозможные блоки', () => {
  let r = SelfCheck.validateStats({
    career: {
      regularBattles: 0,
      deaths: 0,
      survival: 99,
      damageDealt: 100,
      damageReceived: 0,
      damageRatio: 999,
      frags: 10,
      destructionRatio: 777,
      shots: 0,
      hits: 0,
      accuracy: 88,
    },
  });
  assert.equal(r.sanitized.career.survival, null);
  assert.equal(r.sanitized.career.damageRatio, null);
  assert.equal(r.sanitized.career.destructionRatio, null);
  assert.equal(r.sanitized.career.accuracy, null);
  assert.equal(
    SelfCheck.validateStats({ session: { battles: 10, wins: 8, losses: 8, winrate: 80 } }).ok,
    false,
  );
  assert.equal(
    SelfCheck.validateStats({ topTanks: [{ battles: 10, wins: 8, losses: 8, winrate: 80 }] }).ok,
    false,
  );
  assert.equal(
    SelfCheck.validateStats({
      career: { totalBattles: 120, regularBattles: 100, ratedBattles: 50, tournamentBattles: 10 },
    }).ok,
    false,
  );
  assert.equal(
    SelfCheck.validateStats({
      career: { regularBattles: 100, wins: 60, battles365: 500, wins365: 400, winrate365: 80 },
    }).ok,
    false,
  );
  const arrCareer = [];
  r = SelfCheck.validateStats({ career: arrCareer });
  assert.equal(r.sanitized.career, null);
  assert.equal(Object.keys(arrCareer).length, 0);
  assert.equal(SelfCheck.validateStats({ career: 'мусор' }).sanitized.career, null);
  assert.equal(SelfCheck.validateStats({ topTanks: { winrate: 200 } }).sanitized.topTanks, null);
  r = SelfCheck.validateStats({
    dynamics: { week: { battles: 0, wins: 0, periodWinrate: 95, winrateDelta: 50 } },
  });
  assert.equal(r.sanitized.dynamics.week.periodWinrate, null);
  assert.equal(r.sanitized.dynamics.week.winrateDelta, null);
  r = SelfCheck.validateStats({
    dynamics: { periods: [{ available: false, battles: 10, wins: 20, winrate: 200 }] },
  });
  assert.equal(r.sanitized.dynamics.periods[0].winrate, null);
});

test('2.2.9 ПСЕЛФ: residual — снимки и аномалии без ложного зелёного', () => {
  const r = SelfCheck.validateStats({
    snapshots: [
      { regularBattles: 200, wins: 120, damageDealt: 300000 },
      { regularBattles: 100, wins: 60, damageDealt: 150000 },
    ],
  });
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.equal(
    SelfCheck.validateStats({
      snapshots: [{ regularBattles: 100.5, wins: 60.5, damageDealt: 1.5 }],
    }).ok,
    false,
  );
  let a = SelfCheck.detectAnomalies([
    { date: '2026-12-01', regularBattles: 100, wins: 60, damageDealt: 180000 },
    { date: '2026-12-02', regularBattles: 110, wins: 80, damageDealt: 198000 },
  ]);
  assert.equal(a.ok, false);
  a = SelfCheck.detectAnomalies([
    { date: '2026-12-01', regularBattles: 100, wins: 60, damageDealt: 180000 },
    { date: '2026-12-01', regularBattles: 200, wins: 120, damageDealt: 360000 },
  ]);
  assert.equal(a.ok, false);
  const many = [];
  for (let i = 0; i < 15; i++) {
    many.push({
      date: '2026-11-' + String(i + 1).padStart(2, '0'),
      regularBattles: 100 + i * 10,
      wins: 60 + i * 6,
      damageDealt: 180000 + i * 18000,
    });
  }
  assert.equal(
    SelfCheck.detectAnomalies(many, { threshold: 0, minPoints: 0, windowDays: -5 }).ok,
    true,
  );
});

test('2.2.9 ПСЕЛФ: residual — layout overlap за капом, обрезка, контраст', () => {
  const probes = [
    { scope: 'a', elements: [] },
    {
      scope: 'b',
      elements: [
        { label: 'x', x: 0, y: 0, width: 100, height: 100, position: 'static', parentKey: 'p' },
        { label: 'y', x: 10, y: 10, width: 100, height: 100, position: 'static', parentKey: 'p' },
      ],
    },
  ];
  for (let i = 0; i < 45; i++) {
    probes[0].elements.push({
      label: 'b' + i,
      x: i * 30,
      y: 0,
      width: 10,
      height: 10,
      interactive: true,
      position: 'absolute',
      parentKey: 'q',
    });
  }
  assert.equal(SelfCheck.analyzeLayout(probes).status, 'fail');
  const lay = SelfCheck.analyzeLayout([
    {
      scope: 'main',
      elements: [
        {
          label: 'panel',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          scrollHeight: 600,
          clientHeight: 100,
          scrollWidth: 200,
          clientWidth: 200,
          hasText: true,
          overflowY: 'hidden',
        },
      ],
    },
  ]);
  assert.ok(lay.counts.clipped > 0);
  assert.ok(
    Math.abs(SelfCheck.contrastRatio('rgb(100%, 0%, 0%)', 'rgb(255,255,255)') - 4.0) < 0.05,
  );
  assert.equal(SelfCheck.contrastRatio('rgb(999, -5, 0)', 'rgb(255,255,255)'), null);
});

test('2.2.9 ПСЕЛФ: residual — пакет, AI-фильтр, история и квесты', () => {
  const scrub = (s) => s.replace(/SECRET/g, '[x]');
  let pkg = SelfCheck.buildDiagnosticPackage({
    version: 'SECRET',
    checks: [{ id: 'SECRET-id', title: 't', status: 'FAIL', detail: 'd' }],
    scrubText: scrub,
  });
  assert.ok(!JSON.stringify(pkg).includes('SECRET'));
  assert.equal(pkg.problemsTotal, 1);
  pkg = SelfCheck.buildDiagnosticPackage({
    checks: Array.from({ length: 500 }, (_, i) => ({
      id: 'c' + i,
      title: 't',
      status: 'fail',
      detail: 'x'.repeat(400),
    })),
  });
  assert.ok(JSON.stringify(pkg).length < 20000);
  assert.equal(pkg.checksTotal, 500);
  assert.doesNotThrow(() =>
    JSON.parse(SelfCheck.explainPrompt(pkg)[0].content.split(':\n').slice(1).join(':\n')),
  );
  const expl = (step) =>
    SelfCheck.validateExplanation({
      summary: 'Найдено проблем: 1 из 10 проверок приложения.',
      likelyCauses: ['причина одна'],
      steps: [step],
      severity: 'warn',
    });
  assert.equal(expl('Нужно удалить файлы приложения вручную.').ok, false);
  assert.equal(expl('Delete the app files and reinstall.').ok, false);
  assert.equal(expl('Отправьте ключ разработчику для проверки.').ok, false);
  assert.equal(expl('Скачайте фикс с evil-fix.example прямо сейчас.').ok, false);
  assert.equal(
    SelfCheck.sanitizeHistoryChart({
      days: [{ date: 'не-дата', battles: 10, wins: 5.5, avgDamage: 1000 }],
    }).days.length,
    0,
  );
  let q = SelfCheck.sanitizeQuests([{ target: 10, progress: 50, percent: 500 }]);
  assert.ok(q[0].progress <= q[0].target && q[0].percent <= 100);
  q = SelfCheck.sanitizeQuests([{ target: 10, progress: 0, unlockedAt: '2999-01-01' }]);
  assert.equal(q[0].done, false);
});

test('KV-230: аномалии без боёв, layout strict/scrub, career/session residual', () => {
  assert.equal(
    SelfCheck.detectAnomalies([{ date: '2026-12-01', wins: 999, damage: 999999 }]).ok,
    false,
  );
  const lay = SelfCheck.analyzeLayout([
    {
      scope: 's token=FAKESECRET1',
      elements: [
        {
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          position: 'STATIC',
          parentKey: 'p',
          label: 'btn token=FAKESECRET1',
          interactive: true,
          disabled: 'false',
        },
        {
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          position: 'STATIC',
          parentKey: 'p',
          label: 'b',
        },
      ],
    },
  ]);
  assert.equal(lay.counts.smallTargets, 1);
  assert.equal(lay.counts.overlaps, 1);
  assert.ok(!JSON.stringify(lay).includes('FAKESECRET1'));
  assert.equal(SelfCheck.contrastRatio('rgb(0x10,0,0)', 'rgb(0,0,0)'), null);
  const r = SelfCheck.validateStats({
    career: { battles: 10, wins: 999, losses: 999, apiMaxFrags: 999, survived: 10.5 },
    session: { battles: 10, wins: 5, contradiction: 'false', startedAt: NaN },
    dynamics: {
      today: {
        hasData: false,
        battles: 100,
        wins: 10,
        damage: 1000,
        winrate: 99,
        avgDamage: 9999,
        fromDate: '2099-01-01',
        toDate: '2020-01-01',
      },
    },
  });
  assert.equal(r.sanitized.career.wins, null);
  assert.equal(r.sanitized.career.apiMaxFrags, null);
  assert.equal(r.sanitized.career.survived, null);
  assert.equal(r.sanitized.session.contradiction, null);
  assert.equal(r.sanitized.session.startedAt, null);
  assert.equal(r.sanitized.dynamics.today.winrate, 10);
  assert.equal(r.sanitized.dynamics.today.avgDamage, 10);
  assert.equal(r.sanitized.dynamics.today.fromDate, null);
});
