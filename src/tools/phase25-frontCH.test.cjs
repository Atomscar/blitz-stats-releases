// Фаза 25, фронт CH: глубокий анализ DH2126 OY/OZ/PA (17 дефектов,
// P1 — OZ01). Свежий store с дефолтами без переключателей (урок
// 2.2.6); входы отличны от proof-фикстур, seeded negative краснеет.
// Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const GW = path.join(SRC, '..', '..', 'blitz-stats-ai-gateway', 'src');
const read = (p) => fs.readFileSync(p, 'utf8');

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}

test('свежий store с дефолтами: ИИ выключен, тема premium-ядро цело', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.aiEnabled, false);
  assert.strictEqual(fresh.settings.language, 'ru');
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('updateInstallFailed: false'));
});

test('parse-гейт inline exe+web+companion, seeded грабли красны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('OZ01 P1: резерв шлюза при других пропорциях, быстрый провал возвращает пул', async () => {
  const AiMax = require(path.join(SRC, 'ai-max230.js'));
  const hang = (id, timeoutMs) => ({
    id,
    timeoutMs,
    run: (t) =>
      new Promise((_, rej) =>
        setTimeout(() => {
          const e = new Error('timeout');
          e.reason = 'timeout';
          rej(e);
        }, t),
      ),
  });
  let budget = 0;
  const r = await AiMax.runChain(
    [
      hang('ollama', 400),
      hang('deepseek', 300),
      {
        id: 'gateway',
        timeoutMs: 300,
        run: async (t) => {
          budget = t;
          return 'совет';
        },
      },
    ],
    { deadlineMs: 800 },
  );
  assert.strictEqual(r.provider, 'gateway');
  assert.ok(budget >= 250, 'бюджет шлюза ' + budget);
  // Шлюз пропущен по кулдауну — резерв не держится, ранний шаг полон.
  let earlyBudget = 0;
  const r2 = await AiMax.runChain(
    [
      {
        id: 'gemini',
        timeoutMs: 500,
        run: async (t) => {
          earlyBudget = t;
          return 'ответ';
        },
      },
      { id: 'gateway', timeoutMs: 300, skipReason: 'cooldown', run: async () => 'x' },
    ],
    { deadlineMs: 800 },
  );
  assert.strictEqual(r2.provider, 'gemini');
  assert.strictEqual(earlyBudget, 500);
});

test('OZ03/OZ04: сводка шлюза не зелёная при пустых breakers, старом провайдере, исчерпании', () => {
  const AiMax = require(path.join(SRC, 'ai-max230.js'));
  const full = {
    ok: true,
    limits: { perHwidPerDay: 60, perIpPerDay: 200 },
    neuronsLimit: 10000,
    neuronsExhausted: false,
    neuronsRemainingBand: '1000-4999',
    pollinations: { enabled: true, dailyLimit: 500 },
    breakers: {
      'workers-ai-70b': { open: false },
      'workers-ai-gptoss-20b': { open: false },
      pollinations: { open: false },
    },
    lastProvider: { name: 'workers-ai-70b', at: new Date().toISOString() },
  };
  assert.strictEqual(AiMax.gatewayDiagSummary(full, true).status, 'ok');
  assert.ok(AiMax.gatewayDiagSummary(full, true).detail.includes('осталось 1000-4999'));
  const partial = JSON.parse(JSON.stringify(full));
  partial.breakers = { pollinations: { open: false } };
  assert.notStrictEqual(AiMax.gatewayDiagSummary(partial, true).status, 'ok');
  const stale = JSON.parse(JSON.stringify(full));
  stale.lastProvider.at = new Date(Date.now() - 30 * 86400000).toISOString();
  assert.notStrictEqual(AiMax.gatewayDiagSummary(stale, true).status, 'ok');
  const exhausted = JSON.parse(JSON.stringify(full));
  exhausted.ok = false;
  exhausted.neuronsExhausted = true;
  exhausted.neuronsRemainingBand = '0';
  const sum = AiMax.gatewayDiagSummary(exhausted, true);
  assert.notStrictEqual(sum.status, 'ok');
  assert.ok(sum.detail.includes('исчерпан'));
});

test('OZ04: статус шлюза при исчерпании не ok, остаток полосой', async () => {
  const { status } = await import('file://' + path.join(GW, 'gateway.js'));
  const day = new Date().toISOString().slice(0, 10);
  const meta = new Map([[`neurons:${day}`, '10000']]);
  const store = {
    getMeta: async (k) => (meta.has(k) ? meta.get(k) : null),
    getMetaJson: async () => null,
  };
  const st = await status(store);
  assert.strictEqual(st.ok, false);
  assert.strictEqual(st.reason, 'neurons_exhausted');
  assert.strictEqual(st.neuronsRemainingBand, '0');
  const idx = read(path.join(GW, 'index.js'));
  assert.ok(idx.includes('neuronsRemainingBand: st.neuronsRemainingBand'));
  assert.ok(!idx.includes('neuronsToday: st.neuronsToday'), 'точный счётчик наружу не отдаётся');
});

test('OZ05: противоречивые факты в карантине, честные целы', () => {
  const Q = require(path.join(SRC, 'advice-quality.js'));
  const bad = Q.adviceFacts({
    session: { battles: 8, wins: 7, losses: 7, avgDamage: 4000, damage: 800 },
    career: { battles: 5, winrate: 97, avgDamage: 900 },
    lastBattle: { win: false, damage: 1200 },
  });
  assert.strictEqual(bad.careerBattles, null);
  assert.strictEqual(bad.careerWinrate, null);
  assert.strictEqual(bad.sessionWins, null);
  assert.strictEqual(bad.sessionDamageTotal, null);
  assert.strictEqual(bad.strong, false);
  const good = Q.adviceFacts({
    session: { battles: 8, wins: 5, losses: 3, avgDamage: 2100, damage: 16800 },
    career: { battles: 5000, winrate: 58.4, avgDamage: 1900 },
    lastBattle: { win: true, damage: 2600 },
  });
  assert.strictEqual(good.careerBattles, 5000);
  assert.strictEqual(good.sessionDamageTotal, 16800);
  assert.strictEqual(good.sessionWins, 5);
});

test('OY01/OY03/OY05: ранний exit одним исходом, watchdog 25 с, adopt гейтится', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('exitedEarly: true'));
  // 2.3.1: errorCode стал тернарным (installer-uac-cancelled при отмене
  // UAC в PowerShell-fallback), литерал eacces-antivirus остался веткой.
  assert.ok(main.indexOf('launched.exitedEarly') < main.indexOf("'eacces-antivirus'"));
  assert.ok(main.includes('}, 25000); // П25CH-OY03'));
  const adopt = main.slice(main.indexOf('async function adoptPendingInstallerCache'));
  assert.ok(
    /updateDownloading \|\| updateInstallInFlight \|\| installLaunched/.test(adopt.slice(0, 900)),
  );
});

test('OY02: установщик смотрит оба рабочих стола, per-user под условием', () => {
  const nsi = read(path.join(SRC, '..', 'installer.nsi'));
  const snap = nsi.slice(nsi.indexOf('StrCpy $PrevDesktopShortcut 0'));
  assert.ok(snap.slice(0, 600).includes('SetShellVarContext current'));
  assert.ok(nsi.includes('$' + '{If} $DesktopShortcut == 1'));
});

test('OY04: канал web с BOM разбирается, тело капится потоком', async () => {
  const dl = await import('file://' + path.join(WEB, 'functions', 'api', 'download.js'));
  const yml =
    'version: 2.2.9\nfiles:\n  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.9/BlitzStats-Setup-2.2.9.exe\n';
  assert.ok(dl.channelSetupUrl('﻿' + yml));
  assert.strictEqual(dl.channelSetupUrl(yml.replace('2.2.9.exe', '9.9.9.exe')), null);
  const src = read(path.join(WEB, 'functions', 'api', 'download.js'));
  assert.ok(src.includes('getReader') && src.includes('content-length'));
  assert.ok(!src.includes('channelSetupUrl(await res.text())'));
});

test('OZ02/OZ06: пауза p6 персистится в main, pending со сроком и текущим боем', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(/gatewayRetry: \{[\s\S]{0,700}setStoreField\('aiGatewayRetryUntil'/.test(main));
  assert.ok(main.includes('pendingExpiresAt'));
  assert.ok(main.includes('String(store.lastBattle.id) !== String(lastBattle.id)'));
});

test('PA01-PA06: превью, зум-гард, звук, сброс, подпись, модалка', () => {
  const exe = read(path.join(SRC, 'renderer', 'index.html'));
  const web = read(path.join(WEB, 'index.html'));
  for (const html of [exe, web]) {
    assert.ok(
      html.includes('function themePreviewHtml(theme, uiTheme, accent, colorblind, scheme)'),
    );
    assert.ok(html.includes('!t.dataset.uiZoomBtn'));
    assert.ok(html.includes('id="btnMute"') && html.includes('hdr.sound')); // Ф31: имя через i18n
    assert.ok(!/id="btnMute"[^>]*Включить звук/.test(html));
  }
  const pd = require(path.join(SRC, 'renderer', 'pd228.js'));
  const loss = pd.CONFIRMATIONS['reset-widget-settings'].loss;
  assert.ok(/иконки/.test(loss) && /tilt-free/.test(loss) && /авто-фаза/.test(loss));
  assert.ok(web.includes('иконки, tilt-free, авто-фаза'));
  const panel = read(path.join(SRC, 'renderer', 'widget-panel230.js'));
  assert.ok(panel.includes('затемнение картинки'));
  assert.ok(web.includes('затемнение картинки'));
  const modalRules = web.match(/\.wn-modal\{[^}]*max-height:[^}]*\}/g) || [];
  assert.ok(modalRules.length > 0 && modalRules.every((r) => r.includes('var(--ui-zoom')));
  assert.ok(web.includes('.pd-dialog{max-height:calc((100dvh - 28px) / var(--ui-zoom,1))}'));
});
