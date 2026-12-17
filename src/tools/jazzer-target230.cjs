// jazzer-target230.cjs — ПФАЗЗ1-230 спайк Jazzer.js (OSS архивирован,
// пин @jazzer.js/core 2.2.0, в зависимости приложения НЕ добавляется:
// ставится только в ночной CI/локально, см. docs/fuzz230.md).
// Цель: IPC-валидация + pickle-парсер реплеев под семантическими
// оракулами fuzz-oracles230. Запуск (где установлен jazzer):
//   npx jazzer tools/jazzer-target230.cjs tools/fuzz-corpus230 -- -max_total_time=60
// Без jazzer файл просто экспортирует fuzz() для обычного теста.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Oracles = require('./fuzz-oracles230.cjs');
const IpcValidate = require('../ipc-validate.js');
const Pickle = require('../replay-pickle230.js');

function loadDictionary() {
  const file = path.join(__dirname, 'fuzz-corpus230', 'dictionary.txt');
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function fuzz(data) {
  const before = Oracles.snapshotPrototype();
  const text = Buffer.from(data).toString('utf8');
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    void e;
    parsed = text;
  }
  const channels = Object.keys(IpcValidate.IPC_SPECS);
  const channel =
    parsed && typeof parsed === 'object' && channels.includes(parsed.channel)
      ? parsed.channel
      : channels[0];
  let result = null;
  let errorText = '';
  try {
    result = IpcValidate.validateIpcPayload(channel, parsed && parsed.args ? parsed.args : parsed);
  } catch (e) {
    errorText = e && e.message ? e.message : String(e);
  }
  try {
    Pickle.parsePickleTuple(new Uint8Array(data));
  } catch (e) {
    errorText += ' ' + (e && e.message ? e.message : String(e));
  }
  const violations = Oracles.checkAll(result, errorText, { prototypeBefore: before });
  if (violations.length > 0) {
    throw new Error('semantic-oracle: ' + violations.join(','));
  }
}

module.exports = { fuzz, loadDictionary };
