// П23DS234 (QC 01:39): отложенный старт озвучки сообщает итог вызывающему.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
test('П23DS234 onstart отложенной озвучки подключён с обеих сторон', () => {
  const speech = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'speech.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(speech.includes('opts.onstart(started234)'), 'модуль не сообщает старт');
  assert.ok(html.includes('onstart: (r2)'), 'вызывающий не обновляет статус');
});
