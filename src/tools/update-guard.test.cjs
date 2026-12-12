'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');

test('downloadAndInstallUpdate: in-flight guard ставится синхронно до сетевых await', () => {
  const wrapperStart = main.indexOf('async function downloadAndInstallUpdate() {');
  const innerStart = main.indexOf('async function downloadAndInstallUpdateInner() {');
  assert.ok(wrapperStart >= 0 && innerStart > wrapperStart);
  const wrapper = main.slice(wrapperStart, innerStart);
  const guardCheck = wrapper.indexOf('if (updateInstallInFlight)');
  const guardSet = wrapper.indexOf('updateInstallInFlight = true;');
  const innerCall = wrapper.indexOf('downloadAndInstallUpdateInner()');
  assert.ok(guardCheck >= 0 && guardSet > guardCheck && innerCall > guardSet);
  assert.match(wrapper, /finally \{\s+updateInstallInFlight = false;/);
  assert.doesNotMatch(wrapper, /await checkForUpdates|await verifyChannelSignature/);

  const inner = main.slice(
    innerStart,
    main.indexOf('// ---------- Windows ----------', innerStart),
  );
  assert.ok(inner.indexOf('await checkForUpdates(true)') > inner.indexOf('if (updateDownloading)'));
});

test('кнопки обновления дизейблятся и переживают перерисовку через общий флаг', () => {
  assert.match(renderer, /let updateDownloadInFlight = false;/);
  assert.equal((renderer.match(/updateDownloadInFlight\?' disabled':''/g) || []).length, 3);
  assert.equal((renderer.match(/updateDownloadInFlight=true;/g) || []).length, 3);
  assert.equal((renderer.match(/inst\.disabled=true;/g) || []).length, 2);
  assert.doesNotMatch(
    renderer,
    /inst\.onclick=async\(\)=>\{ const p=document\.getElementById\('updProg'\)/,
  );
});
