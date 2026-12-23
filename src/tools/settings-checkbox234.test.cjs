'use strict';
/* П23CB234 (QC 19:39): цепочка каждой галочки настроек «элемент —
 * обработчик — ключ состояния — потребитель» сторожем не закреплена:
 * снятие обработчика, ключа или потребителя пройдёт зелёным, как
 * скрытый вид сессии по танкам в 2.2.6. Сторож: все 23 галочки
 * поименно, у каждой второе вхождение в интерфейсе (обработчик),
 * ключ поименно, потребитель ключа вне тестов и в главном процессе. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const BOXES = {
  inAiEnabled: 'aiEnabled',
  inOllama: 'ollama',
  inBetaChannel: 'betaChannel',
  inNotifyAfterBattle: 'notifyAfterBattle',
  inNotifyUpdate: 'notifyUpdate',
  inPopupModel: 'popupModel',
  inPopupAdvice: 'popupAdvice',
  inOcrResultPopup: 'ocrResultPopup',
  inReplayWatch: 'replayWatch',
  inAutoDetectGame: 'autoDetectGame',
  inAutoSessionOnGameLaunch: 'autoSessionOnGameLaunch',
  inDiscordEnabled: 'discordEnabled',
  inSpeechEnabled: 'speechEnabled',
  inConfetti: 'confetti',
  inSoundQuietHours: 'soundQuietHours',
  inAgeConfirmed: 'ageConfirmed',
  inDiagnosticsEnabled: 'diagnosticsEnabled',
  inErrorReporting: 'errorReporting',
  inCrashDumpConsent: 'crashDumpConsent',
  inAnalyticsOptIn: 'analyticsOptIn',
  inUpdateDeferGame: 'updateDeferDuringGame',
  inUpdateMetered: 'updateMeteredConnection',
  inGpuSafeMode: 'gpuSafeMode',
};

function prodFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!['node_modules', 'dist', '.tools'].includes(e.name)) walk(path.join(dir, e.name));
      } else if (
        /\.(js|html)$/.test(e.name) &&
        !e.name.includes('.min.') &&
        !e.name.includes('.test.')
      )
        out.push(path.join(dir, e.name));
    }
  };
  walk(ROOT);
  return out;
}

function check(html, texts) {
  const found = [...html.matchAll(/type="checkbox" id="(in[A-Za-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    [...found].sort(),
    Object.keys(BOXES).sort(),
    'набор галочек настроек разошёлся со списком сторожа поименно',
  );
  for (const [id, key] of Object.entries(BOXES)) {
    const occurrences = (html.match(new RegExp('\\b' + id + '\\b', 'g')) || []).length;
    assert.ok(occurrences >= 2, 'галочка без обработчика поименно: ' + id);
    const word = new RegExp('\\b' + key + '\\b');
    const consumers = texts.filter(([, text]) => word.test(text)).map(([file]) => file);
    assert.ok(
      consumers.length >= 3,
      'ключ галочки без потребителей поименно: ' + id + ' -> ' + key,
    );
    assert.ok(
      consumers.some((f) => path.dirname(f) === ROOT),
      'ключ галочки вне главного процесса поименно: ' + id + ' -> ' + key,
    );
  }
  return found.length;
}

test('П23CB234: все 23 галочки настроек с обработчиком, ключом и потребителем', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  const texts = prodFiles().map((f) => [f, fs.readFileSync(f, 'utf8')]);
  assert.equal(check(html, texts), 23);
  // Seeded: снятый обработчик, снятый потребитель и новая галочка
  // вне списка краснеют поименно.
  assert.throws(
    () => check(html.replaceAll('inConfetti', 'inConfettiX'), texts),
    /набор галочек|без обработчика/,
  );
  const oneOccurrence = html.replace(/inConfetti/g, (m, off) =>
    off === html.indexOf('inConfetti') ? m : 'inConfettiGone',
  );
  assert.throws(() => check(oneOccurrence, texts), /галочка без обработчика поименно: inConfetti/);
  const noKey = texts.map(([f, t]) => [f, t.replace(/\bgpuSafeMode\b/g, 'gpuSafeModeGone')]);
  assert.throws(() => check(html, noKey), /inGpuSafeMode/);
  assert.throws(
    () => check(html + '<input type="checkbox" id="inNewThing">', texts),
    /набор галочек/,
  );
});
