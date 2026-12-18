// phase23-frontAW.test.cjs — ремонт DZ/EA/EB DH0946 (фаза 23, фронт AW).
// Реальный модуль freshness230 + статика деревьев поименно; seeded
// negative: старые формулы/разметка обязаны НЕ проходить критерии.
// SEEDED=1 — демонстрационный красный прогон (возвращённый старый дефект).
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeHtml = read(path.join(SRC, 'renderer/index.html'));
const exeMain = read(path.join(SRC, 'main.js'));
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const Fresh = require('../freshness230.js');
const SEEDED = process.env.SEEDED === '1';
const now = Date.parse('2026-12-14T09:46:00');

test('EB02/EB03 freshness: нет данных, пауза, stale-успех', () => {
  const auto = Fresh.freshnessView({ now, lastGoodDataAt: null, refreshIntervalMs: 5000 });
  assert.equal(auto.kind, 'no-data');
  assert.ok(auto.bannerText);
  const manual = Fresh.freshnessView({ now, lastGoodDataAt: null, refreshIntervalMs: 0 });
  assert.equal(manual.needsManual, true);
  const paused = Fresh.freshnessView({
    now,
    lastGoodDataAt: now - 1000,
    refreshIntervalMs: 5000,
    autoPausedUntil: now + 30000,
  });
  assert.equal(paused.kind, 'paused');
  assert.match(paused.statusText, /паузе/);
  assert.equal(
    Fresh.pollTickAction({ ok: true, stale: true }, { now, intervalMs: 5000, failureCount: 2 })
      .clear,
    false,
  );
  assert.equal(Fresh.pollTickAction({ ok: true }, { now, intervalMs: 5000 }).clear, true);
  // Контроли K01/K02/K03 целы.
  assert.equal(
    Fresh.freshnessView({
      now,
      lastGoodDataAt: now - 5000,
      serverUpdatedAt: now - 3600000,
      refreshIntervalMs: 5000,
    }).kind,
    'server-waiting',
  );
  assert.equal(
    Fresh.freshnessView({ now, lastGoodDataAt: now - 3600000, refreshIntervalMs: 0 }).kind,
    'manual-stale',
  );
});

test('DZ анимации: view-anim, кэш графика, окно вспышки, reduced-motion', () => {
  assert.ok((webHtml.match(/remove\('view-anim'\)/g) || []).length >= 2);
  assert.match(
    exeHtml,
    /cached\.html\.split\('class="chart-line"'\)\.join\('class="chart-line chart-done"'\)/, // Ф31: все линии, не первая
  );
  assert.match(webHtml, /let deltaFlashUntil = 0/);
  assert.match(webHtml, /Date\.now\(\) < deltaFlashUntil/);
  assert.match(exeHtml, /function closeModalAnimated[\s\S]{0,300}prefers-reduced-motion/);
  assert.match(webHtml, /data-bgfx-explicit/);
  assert.match(webHtml, /documentElement\.classList\.toggle\('anim-paused'/);
  assert.match(webHtml, /val\._flashTimer/);
  assert.doesNotMatch(webHtml, /\.card:hover\{transform:translateY/);
  const btn = [...exeHtml.matchAll(/\.btn\{transition:([^}]*)\}/g)].map((m) => m[1]);
  assert.match(btn[btn.length - 1], /transform/);
});

test('EA фокус/модалки: стек, ключ открывателя, inert, IME, кнопки web', () => {
  assert.match(webHtml, /settingsOpen=false; wnOpen=true/);
  assert.ok(webHtml.indexOf('id="settingsModal"') < webHtml.indexOf('id="wnModal"'));
  assert.match(exeHtml, /__blitzA4Close/);
  assert.match(exeHtml, /modalFocusByKeyExe\(targetKey\)/);
  assert.match(webHtml, /modalFocusByKey\(targetKey\)/);
  assert.match(webHtml, /#bgFx,\.to-top,\.skip-link,[\s\S]{0,200}#toastRoot/); // Ф31: печатный список шире
  assert.match(webHtml, /\.pc-banner,\.seofoot,\.legalfoot\{display:none!important\}/);
  assert.match(exeHtml, /#a4Invite/);
  assert.match(read(path.join(SRC, 'renderer/keyboard230-view.js')), /pdConfirm/);
  assert.match(read(path.join(SRC, 'renderer/section-a4-ui.js')), /isComposing/);
  assert.match(webHtml, /querySelector\('\.wn-overlay\.wn-closing'\)/);
  assert.match(webHtml, /<button type="button" id="diagDot"/);
  assert.match(webHtml, /id="btnImportBundleWeb"/);
  assert.match(webHtml, /\.w-spark:focus-visible\{outline:2px solid var\(--accent/); // Ф31: видимый фокус спарклайна (П27IF-YV09)
  assert.match(read(path.join(SRC, 'renderer/widget-panel230.js')), /id="wViewEn-/);
});

test('EB кэш: in-flight наград, топ после успеха, achMeta TTL, averages force, sanitize', () => {
  assert.match(exeMain, /myGen !== refreshGen \|\| accGen !== accountGen/);
  assert.match(webJs, /achievementsInFlight/);
  assert.match(webJs, /lastAchievementsErrorAt/);
  assert.doesNotMatch(webJs, /lastTopTanksFetchAt = bsWd\(\);\s*\n\s*const topGen/);
  assert.match(webJs, /ACH_META_TTL_MS/);
  assert.match(exeMain, /ACH_META_TTL_MS/);
  assert.match(webJs, /averagesForceQueued/);
  assert.match(exeMain, /averagesForceQueued/);
  assert.match(webJs, /AVERAGES_BUNDLED_TTL_MS/);
  assert.doesNotMatch(webJs, /if \(averagesLoading\) return averagesLoading;\n {2}averagesLoading/);
  assert.match(webJs, /\.slice\(0, 1000\); \/\/ П23AW-EB08/);
  assert.match(webJs, /st\.achMeta = null;/);
  assert.match(webJs, /next\.tanksUpdatedAt !== cur\.tanksUpdatedAt/);
});

test('seeded negative: старые дефекты критериям не проходят', () => {
  const oldChart = 'if (cached && cached.sig === sig) return cached.html;';
  assert.doesNotMatch(oldChart, /chart-done/);
  const oldDiag = '<span id="diagDot" style="cursor:pointer">●</span>';
  assert.doesNotMatch(oldDiag, /<button type="button" id="diagDot"/);
  const oldAvg = 'if (averagesLoading) return averagesLoading;';
  assert.doesNotMatch(oldAvg, /averagesForceQueued/);
  if (SEEDED) assert.equal(autoKindSeeded(), 'ok'); // демонстрация красного
  function autoKindSeeded() {
    return Fresh.freshnessView({ now, lastGoodDataAt: null, refreshIntervalMs: 5000 }).kind;
  }
});
