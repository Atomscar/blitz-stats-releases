// Blitz Stats — тесты пакета П3 (раздел А3 2.2.8): п.44/45/47/48/49/50.
// Свежие данные с дефолтами первой фазой; сеть и ключи не нужны —
// фикстуры ответов WG и инъекция send у аналитики.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const A3 = requireHere('../section-a3.js');
const TankSpecs = requireHere('../renderer/tank-specs.js');
const Averages = requireHere('../blitzkit-averages.json');

function fakeSpecs() {
  const tanks = {};
  for (let i = 0; i < 10; i++) {
    // hp 1000..1900 шаг 100, reload 10..1 (меньше = лучше)
    tanks[100 + i] = [1000 + i * 100, 50, 250, 300, 200, 10 - i, 1800, 0, 1, 0, 10, 0];
  }
  tanks[999] = [500, 40, 200, 100, 100, 5, 1200, 0, 1, 0, 5, 0]; // другой уровень
  return { tanks: tanks };
}

test('п.47 полосы: медиана ~50%, крайние танки у краёв, чужой уровень не в полосе', () => {
  const mid = A3.distributionBands(fakeSpecs(), 104); // hp 1400, 5-й из 10
  assert.equal(mid.peersTotal, 10);
  const hp = mid.bands.find((b) => b.key === 'hp');
  assert.equal(hp.min, 1000);
  assert.equal(hp.max, 1900);
  assert.equal(hp.p50, 1450);
  assert.ok(hp.percentile >= 40 && hp.percentile <= 55);
  assert.ok(hp.markerPct > 40 && hp.markerPct < 50);
  const top = A3.distributionBands(fakeSpecs(), 109);
  assert.equal(top.bands.find((b) => b.key === 'hp').markerPct, 100);
  // перезарядка: у танка 109 reload=1 (лучший) — процентиль высокий
  assert.ok(top.bands.find((b) => b.key === 'reload').percentile >= 90);
  assert.equal(A3.distributionBands(fakeSpecs(), 999), null); // <8 танков уровня
  assert.equal(A3.distributionBands(null, 1), null);
});

test('п.47 полосы на реальных ТТХ: ИС-7 (7169) среди 10 уровня', () => {
  const r = A3.distributionBands(TankSpecs, 7169);
  assert.ok(r, 'полосы есть');
  assert.equal(r.tier, 10);
  assert.ok(r.peersTotal >= 50);
  for (const b of r.bands) {
    if (b.value == null) continue;
    assert.ok(b.markerPct >= 0 && b.markerPct <= 100, b.key);
    assert.ok(b.p25 <= b.p50 && b.p50 <= b.p75, b.key);
  }
});

test('п.48 шанс пробития: формулы, рикошет, нормализация, честность', () => {
  // pen 200 против 200 брони в лоб: ролл 150..250, шанс ровно 50%
  assert.equal(A3.penChance({ penetration: 200, armor: 200 }).chancePct, 50);
  // броня ниже минимального ролла — 100%, выше максимального — 0%
  assert.equal(A3.penChance({ penetration: 200, armor: 140 }).chancePct, 100);
  assert.equal(A3.penChance({ penetration: 200, armor: 260 }).chancePct, 0);
  // угол снижает шанс; ББ нормализует 5°, кумулятивный — нет
  const ap30 = A3.penChance({ penetration: 200, armor: 150, angleDeg: 30, shell: 'ap' });
  const heat30 = A3.penChance({ penetration: 200, armor: 150, angleDeg: 30, shell: 'heat' });
  assert.ok(ap30.chancePct > heat30.chancePct);
  assert.ok(ap30.effectiveArmor > 150);
  // рикошет от 70° для ББ, кумулятивный не рикошетит по этому правилу
  assert.equal(A3.penChance({ penetration: 300, armor: 50, angleDeg: 75 }).chancePct, 0);
  assert.equal(A3.penChance({ penetration: 300, armor: 50, angleDeg: 75 }).ricochet, true);
  assert.ok(
    A3.penChance({ penetration: 300, armor: 50, angleDeg: 75, shell: 'heat' }).chancePct > 0,
  );
  assert.equal(A3.penChance({ penetration: null, armor: 100 }), null);
  assert.equal(A3.penChance({ penetration: 200, armor: null }), null);
});

test('п.48 пикабу: выстрелы в окне, время убийства, барабан честно', () => {
  const p = A3.peekaboo({ damage: 460, reload: 12.4, dpm: 2226, windowSec: 10, targetHp: 2550 });
  assert.equal(p.shotsInWindow, 1);
  assert.equal(p.burstInWindow, 460);
  assert.equal(p.secondsToKill, 62); // 6 выстрелов, 5 перезарядок по 12,4 с
  const fast = A3.peekaboo({ damage: 200, reload: 4, windowSec: 10 });
  assert.equal(fast.shotsInWindow, 3);
  assert.equal(fast.dpm, 3000);
  const drum = A3.peekaboo({ damage: 310, reload: null, dpm: 2468, targetHp: 2468 });
  assert.equal(drum.shotsInWindow, null);
  assert.equal(drum.secondsToKill, 60);
  assert.match(drum.note, /клип не выдумываем/);
  assert.equal(A3.peekaboo({}), null);
});

test('п.49 среднее по уровню: взвешенное, дельта, честный период', () => {
  const specs = fakeSpecs();
  const data = {};
  for (let i = 0; i < 10; i++) {
    data[100 + i] = { mu: { b: 100, d: 100 * (1000 + i * 100), w: 50, s: 40, f: 100, x: 70000 } };
  }
  const avg = { time: '2026-07-31T16:35:23.622Z', data: data };
  const r = A3.tierAverage(specs, avg, 109); // урон 1900 против среднего 1450
  assert.equal(r.level.avgDamage, 1450);
  assert.equal(r.tank.avgDamage, 1900);
  assert.equal(r.delta.avgDamage, 450);
  assert.equal(r.level.winrate, 50);
  assert.equal(r.sourceDate, '2026-07-31');
  assert.match(r.note, /не «за 3 месяца»/);
  assert.equal(A3.tierAverage(specs, avg, 999), null);
  const real = A3.tierAverage(TankSpecs, Averages, 7169);
  assert.ok(real && real.tanks >= 50 && real.level.avgDamage > 0);
});

const ACCOUNT_OK = {
  status: 'ok',
  data: {
    42: {
      nickname: 'Player',
      last_battle_time: 1765000000,
      updated_at: 1765000000,
      statistics: {
        all: {
          battles: 100,
          wins: 60,
          damage_dealt: 180000,
          survived_battles: 45,
          xp: 70000,
          shots: 1000,
          hits: 830,
          frags: 110,
        },
        rating: { battles: 10, wins: 6 },
      },
    },
  },
};

test('п.50 сторож полей: ок, пропажа критичного=fail, необязательного=warn, тип', () => {
  assert.equal(A3.checkWgPayload('account/info', ACCOUNT_OK, 42).status, 'ok');
  const noBattles = JSON.parse(JSON.stringify(ACCOUNT_OK));
  delete noBattles.data[42].statistics.all.battles;
  const fail = A3.checkWgPayload('account/info', noBattles, 42);
  assert.equal(fail.status, 'fail');
  assert.deepEqual(fail.issues[0], {
    path: 'statistics.all.battles',
    kind: 'missing',
    severity: 'critical',
  });
  // сигнатура стабильна для того же слома и меняется для другого
  assert.equal(fail.signature, A3.checkWgPayload('account/info', noBattles, 42).signature);
  const noXp = JSON.parse(JSON.stringify(ACCOUNT_OK));
  delete noXp.data[42].statistics.all.xp;
  const warn = A3.checkWgPayload('account/info', noXp, 42);
  assert.equal(warn.status, 'warn');
  assert.notEqual(warn.signature, fail.signature);
  const typed = JSON.parse(JSON.stringify(ACCOUNT_OK));
  typed.data[42].statistics.all.wins = '60';
  const typeIssue = A3.checkWgPayload('account/info', typed, 42);
  assert.equal(typeIssue.status, 'fail');
  assert.equal(typeIssue.issues[0].kind, 'type');
  // ответ-ошибка WG и пустой список танков — не судим
  assert.equal(
    A3.checkWgPayload('account/info', { status: 'error', error: { code: 407 } }, 42).status,
    'skip',
  );
  assert.equal(
    A3.checkWgPayload('tanks/stats', { status: 'ok', data: { 42: [] } }, 42).status,
    'skip',
  );
  const tanks = {
    status: 'ok',
    data: {
      42: [
        {
          tank_id: 7169,
          mark_of_mastery: 4,
          all: {
            battles: 10,
            wins: 6,
            damage_dealt: 20000,
            survived_battles: 5,
            xp: 7000,
            shots: 100,
            hits: 80,
          },
        },
      ],
    },
  };
  assert.equal(A3.checkWgPayload('tanks/stats', tanks, 42).status, 'ok');
  const summary = A3.wgFieldCheckSummary([fail, warn]);
  assert.equal(summary.status, 'fail');
  assert.match(summary.detail, /statistics\.all\.battles пропало/);
  assert.equal(A3.wgFieldCheckSummary([]), null);
});

test('п.44 аналитика: по умолчанию молчание, без ключа молчание, opt-in шлёт batch', async () => {
  const sent = [];
  const send = async (url, body) => {
    sent.push({ url: url, body: body });
    return true;
  };
  // дефолт: выключено
  const off = A3.createAnalyticsClient({ enabled: false, projectKey: 'phc_x', send: send });
  assert.equal(off.track('app_opened'), false);
  assert.equal(off.queued(), 0);
  // включено, но ключа нет — полное молчание
  const noKey = A3.createAnalyticsClient({ enabled: true, projectKey: '', send: send });
  assert.equal(noKey.track('app_opened'), false);
  assert.deepEqual(await noKey.flush(), { sent: 0, queued: 0 });
  assert.equal(sent.length, 0);
  // opt-in + ключ: событие, чистка свойств, batch-формат
  const on = A3.createAnalyticsClient({
    enabled: true,
    projectKey: 'phc_test',
    distinctId: '123e4567-e89b-12d3-a456-426614174000', // только UUID, иначе anonymous
    appVersion: '2.2.8',
    send: send,
  });
  assert.equal(on.track('app_opened', { nickname: 'Secret', tab: 'main', apiKey: 'x' }), true);
  assert.equal(on.track('not_a_real_event'), false);
  const r = await on.flush();
  assert.deepEqual(r, { sent: 1, queued: 0 });
  assert.equal(sent[0].url, 'https://eu.i.posthog.com/batch/');
  assert.equal(sent[0].body.api_key, 'phc_test');
  const ev = sent[0].body.batch[0];
  assert.equal(ev.distinct_id, '123e4567-e89b-12d3-a456-426614174000');
  assert.equal(ev.properties.tab, 'main');
  assert.equal(ev.properties.nickname, undefined);
  assert.equal(ev.properties.apiKey, undefined);
  assert.equal(A3.ANALYTICS_EVENTS.length, 10);
});

test('п.44 аналитика: офлайн-очередь переживает сбой и потолок', async () => {
  let saved = null;
  const storage = {
    load: () => saved,
    save: (q) => {
      saved = q.slice();
    },
  };
  const failing = A3.createAnalyticsClient({
    enabled: true,
    projectKey: 'k',
    distinctId: 'u',
    storage: storage,
    send: async () => false,
  });
  failing.track('tab_viewed', { tab: 'technique' });
  assert.deepEqual(await failing.flush(), { sent: 0, queued: 1 });
  assert.equal(saved.length, 1);
  // новая сессия подхватывает очередь из storage и досылает
  const okClient = A3.createAnalyticsClient({
    enabled: true,
    projectKey: 'k',
    distinctId: 'u',
    storage: storage,
    send: async () => true,
  });
  assert.equal(okClient.queued(), 1);
  assert.deepEqual(await okClient.flush(), { sent: 1, queued: 0 });
  for (let i = 0; i < A3.ANALYTICS_QUEUE_MAX + 20; i++) okClient.track('stats_refreshed');
  assert.equal(okClient.queued(), A3.ANALYTICS_QUEUE_MAX);
  okClient.clear();
  assert.equal(okClient.queued(), 0);
});

test('п.45 аудит IPC: каналы ipcMain.handle в main.js уникальны', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const channels = [...main.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(channels.length >= 80, 'каналов: ' + channels.length);
  const dup = channels.filter((c, i) => channels.indexOf(c) !== i);
  assert.deepEqual(dup, []);
  // тяжёлый OCR не грузится на старте: tesseract только внутри функции
  assert.ok(!/^const .*require\('tesseract\.js'\)/m.test(main));
  assert.match(main, /lazyRequire\('\.\/ocr-scout\.js'\)/);
});

test('ANALYTICS_EVENTS: freeze не падает, список нельзя расширить/переписать', () => {
  // Корень красного pe228: defineProperty-trap врал true, freeze падал
  // на proxy-инварианте при загрузке section-a3.js.
  assert.equal(Object.isFrozen(A3.ANALYTICS_EVENTS), true);
  assert.equal(A3.ANALYTICS_EVENTS.length, 10);
  assert.equal(A3.ANALYTICS_EVENTS[0], 'app_opened');
  assert.equal(A3.ANALYTICS_EVENTS.push('evil_event'), 10);
  assert.equal(A3.ANALYTICS_EVENTS.length, 10);
  assert.equal(A3.ANALYTICS_EVENTS.includes('evil_event'), false);
  assert.deepEqual(A3.ANALYTICS_EVENTS.slice(0, 2), ['app_opened', 'tab_viewed']);
});

test('группа A 2.3.0: CY23/HX07 peekaboo сатурация с нотой, не молча', () => {
  const huge = A3.peekaboo({ damage: 100, reload: 10, windowSec: 1e308, targetHp: 1e308 });
  assert.ok(huge && Number.isFinite(huge.shotsInWindow) && huge.shotsInWindow <= 100000);
  assert.ok(Number.isFinite(huge.burstInWindow) && Number.isFinite(huge.secondsToKill));
  assert.match(huge.note, /нижняя граница/);
  const big = A3.peekaboo({ damage: 100, reload: 10, targetHp: 1e12, windowSec: 10 });
  assert.ok(big === null || big.secondsToKill > 1e9);
});
