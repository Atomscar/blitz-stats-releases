// phase24-frontAZ.test.cjs — фаза 24 фронт AZ (DH1739 LY/LZ/MA):
// попап/виджет, ИИ-валидаторы и шлюз, установщик/OTA/журнал.
// Значения известные; seeded negative внутри (сломанная форма
// обязана отличаться от исправной тем же детектором).
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const EXE = path.join(__dirname, '..');
const WEB = path.join(EXE, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

test('LY01-LY04: очередь фокуса как mouseleave, close снимает фокус, main перевзводит очередь, ручная позиция виджета', () => {
  const toast = read(path.join(EXE, 'renderer/toast.html'));
  const focusout = toast.slice(toast.indexOf("addEventListener('focusout'"));
  assert.ok(/pendingShowAt && Date\.now\(\) - pendingShowAt > 60000/.test(focusout));
  assert.ok(/queueTimer = setTimeout/.test(focusout));
  assert.ok(/wasFocused/.test(toast) && /battleToastHover\(false, 'focus'\)/.test(toast));
  const main = read(path.join(EXE, 'main.js'));
  const hover = main.slice(
    main.indexOf("ipcMain.handle('battle-toast-hover'"),
    main.indexOf("ipcMain.handle('open-session-tab'"),
  );
  assert.ok(/toastQueueTimer\s*=\s*setTimeout\(flushToastQueue/.test(hover));
  const WidgetUx = require(path.join(EXE, 'widget-ux230.js'));
  const displays = [
    {
      id: 1,
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    },
    {
      id: 2,
      workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
    },
  ];
  const clampNearest = (pos, w, h, ds) => {
    for (const d of ds) {
      const wa = d.workArea;
      if (
        pos.x >= wa.x &&
        pos.y >= wa.y &&
        pos.x + w <= wa.x + wa.width &&
        pos.y + h <= wa.y + wa.height
      )
        return { x: pos.x, y: pos.y };
    }
    const wa = ds[0].workArea;
    return {
      x: Math.min(Math.max(pos.x, wa.x), wa.x + wa.width - w),
      y: Math.min(Math.max(pos.y, wa.y), wa.y + wa.height - h),
    };
  };
  const run = (bounds, pref) => {
    const moves = [];
    WidgetUx.ensureWidgetVisible({
      screen: { getAllDisplays: () => displays },
      widgetWin: { isDestroyed: () => false, getBounds: () => bounds },
      state: { id: '2' },
      posByDisplay: { 2: { x: 2000, y: 10 } },
      prefDisplayId: pref,
      clampNearest,
      moveProgrammatic: (x, y) => moves.push([x, y]),
      setPos() {},
      save() {},
      reason: 'unit',
      note() {},
      log() {},
    });
    return moves;
  };
  // Ручная позиция на оставшемся мониторе не отменяется возвратом.
  assert.deepEqual(run({ x: 100, y: 100, width: 480, height: 256 }, ''), []);
  // Seeded/контроль: не тронутый виджет (pref=вытеснивший) восстанавливается.
  assert.deepEqual(run({ x: 1440, y: 10, width: 480, height: 256 }, '2'), [[2000, 10]]);
});

test('LZ01-LZ12: качественные утверждения, цель по темпу, шлюз и цепочки', () => {
  const Guard = require(path.join(EXE, 'advice-guard230.js'));
  const Pm = require(path.join(EXE, 'pm228.js'));
  const facts = {
    event: 'battle',
    lastWin: true,
    lastDamage: 2500,
    sessionBattles: 10,
    sessionWins: 6,
    sessionLosses: 3,
    sessionDraws: 1,
    sessionWinrate: 60,
    sessionAvgDamage: 2000,
    sessionSurvival: 50,
    sessionAccuracy: 80,
    careerWinrate: 61.95,
    careerAvgDamage: 1841,
    careerBattles: 39071,
    winStreak: 2,
    lossStreak: 0,
    tankName: 'E 75',
    tankTier: 9,
    tankAvgDamage: 2100,
    tankBattles: 500,
    targetDamage: 2200,
    pace: 2000,
    baseline: 1841,
    lang: 'ru',
    knownTankNames: ['E 75'],
  };
  const adv = (t) => Guard.validateAdvice(t, facts).ok;
  assert.equal(adv('Сессия 10 боёв, винрейт 60%: ты ни разу не выжил.'), false);
  assert.equal(adv('Сессия 10 боёв, винрейт 60%: поражений больше, чем побед.'), false);
  assert.equal(
    adv('Сессия 10 боёв, винрейт 60%: урон 2000 — это вдвое выше карьерного 1841.'),
    false,
  );
  assert.equal(adv('Сессия 10 боёв, винрейт 60%: танк X уровня, цель 2200.'), false);
  assert.equal(
    adv('Сессия 10 боёв, винрейт 60%: цель 2200 — на 500 выше среднего урона сессии.'),
    false,
  );
  assert.equal(
    adv('Сессия 10 боёв, винрейт 60%: цель 2200 при среднем уроне 2000.'), // Ф31: сущность из фактов
    true,
  );
  assert.equal(adv('Сессия 10 боёв, винрейт 60%: цель 2200, держи вторую линию.'), true);
  const prompt =
    'Сессия: боёв 10, побед 6, поражений 3, ничьих 1, винрейт 60%, средний урон 2000, ' +
    'выживаемость 50%, точность 80%. Карьера: боёв 39071, винрейт 61,95%, средний урон 1841. ' +
    'Последний бой: победа, урон 2500.';
  const pad =
    ' Разбор опирается на сессию из 10 боёв с 6 победами, винрейтом 60% и средним уроном 2000 ' +
    'при карьерных 61,95% и 1841, поэтому следующий шаг — держать вторую линию и темп сессии.';
  const lng = (t) => Pm.validateAiLongText(t, prompt, 'ru').ok;
  assert.equal(
    lng('Урон падает каждый бой сессии, тренд однозначно вниз, нужна пауза.' + pad),
    false,
  );
  assert.equal(lng('Ничьих в сессии больше, чем побед, игра слишком осторожная.' + pad), false);
  assert.equal(lng('Каждый второй выстрел сессии уходил мимо, точность надо чинить.' + pad), false);
  assert.equal(lng('Цель на следующий бой — урон 1500, этого достаточно для темпа.' + pad), false);
  assert.equal(lng('Цель на следующий бой — урон 30000, держи этот уровень.' + pad), false);
  assert.equal(lng('Как языковая модель, я советую паузу и вторую линию.' + pad), false);
  assert.equal(lng(pad.trim()), true);
  const main = read(path.join(EXE, 'main.js'));
  const gw = main.slice(
    main.indexOf('async function askGatewayLong'),
    main.indexOf('// Full dossier'),
  );
  assert.ok(gw.indexOf('r.status === 429') > gw.indexOf('let body = null'));
  assert.ok(/typeof body\.advice === 'string'/.test(gw));
  assert.ok(/part\.thought !== true/.test(main));
  assert.ok(/Ollama: битый JSON/.test(main));
  const web = read(path.join(WEB, 'web-blitz.js'));
  assert.ok(/d && d\.error/.test(web));
  const online = web.slice(
    web.indexOf('async function askOnlineAi(prompt, key, type, deadlineAt)'),
    web.indexOf('async function getAiAnalysis'),
  );
  assert.ok(/ownerOk\(\) \? askPollinations/.test(online));
  assert.ok(/ownerOk\(\) \? askGatewayWeb/.test(online));
});

test('MA01-MA12: exit установщика, журнал, staging-паритет, web latest.yml', () => {
  const main = read(path.join(EXE, 'main.js'));
  const exitAt = main.indexOf("child.on('exit', (code, signal)"); // Ф31: установщик
  const handler = main.slice(exitAt, exitAt + 2200);
  assert.ok(/child\.on\('exit', \(code, signal\)/.test(handler));
  assert.ok(!/if \(installerQuitTimer\) \{[^}]*installLaunched = false/.test(handler));
  assert.ok(/installerQuitCancelled/.test(main));
  const Core = require(path.join(EXE, 'update-attempts-core230.js'));
  const Attempts = require(path.join(EXE, 'update-attempts230.js'));
  const base = {
    attemptId: 'attempt1234',
    startedAt: 1000,
    updatedAt: 2000,
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
    events: [],
  };
  for (const outcome of ['failed', 'cancelled', 'in-progress']) {
    const a = Core.normalizeAttempt({ ...base, outcome, phase: 'completed', installKind: 'full' });
    assert.ok(!(a.phase === 'completed' && a.installKind === 'full'));
  }
  const pub = Core.publicAttempt({
    ...base,
    outcome: 'in-progress',
    phase: 'installer-launched',
    percent: 55,
    events: [{ at: 1500, phase: 'installer-launched', percent: 55 }],
  });
  assert.equal(pub.percent, null);
  assert.equal(pub.events[0].percent, null);
  assert.equal(
    Core.publicAttempt({ ...base, outcome: 'in-progress', phase: 'downloading', percent: 42 })
      .percent,
    42,
  );
  let t = 1000000;
  const j = Attempts.createJournal({ now: () => t });
  j.start({ fromVersion: '2.2.9', toVersion: '2.3.0', phase: 'installer-launched' });
  t += 1000;
  j.start({ fromVersion: '2.2.9', toVersion: '2.3.1', phase: 'checking' });
  const r = Attempts.createRecorder({
    journal: j,
    installDir: '/nonexistent-az',
    currentVersion: '2.3.0',
  });
  r.classify({ ok: true, bad: [] }, false);
  assert.notEqual(j.attempts()[0].outcome, 'in-progress');
  assert.equal(j.attempts()[1].phase, 'checking');
  const Ota = require(path.join(EXE, 'ota-max230.js'));
  assert.equal(
    Ota.stagingFromYmlText('{files: [{stagingPercentage: 0}], version: 2.3.0}').kind,
    'absent',
  );
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: *a\nx: &a 0').kind, 'invalid');
  assert.equal(Ota.stagingFromYmlText('x: &a 0 # стоп\nstagingPercentage: *a').pct, 0);
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: 5\n  0\nversion: 2.3.0').kind, 'invalid');
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: !!str 50').kind, 'invalid');
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: !foo 50').kind, 'invalid');
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: 50').pct, 50);
  assert.equal(Ota.downloadErrorRetryable(new Error('HTTP 503 signature check upstream')), true);
  assert.ok(!Ota.sanitizeReason('password hunter2secret failed').includes('hunter2secret'));
  const web = read(path.join(WEB, 'web-blitz.js'));
  assert.ok(/channelAssetVersionMatchesWeb\(s\.pcRelease\.downloadUrl/.test(web));
  assert.ok(
    /match\(\/\^\\d\+/.test(web) || /2\.3\.0-preview/.test(web) || /pcRelease\.version/.test(web),
  );
});
