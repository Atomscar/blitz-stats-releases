// newmethods230.test.cjs — новые методы поиска дефектов (приказ
// владельца 08:51 CET 13 Dec 2026: «может ещё как-то искать дефекты?»).
// Классы, которых не было в docs/queue/гейтах до этого пакета:
//  1) Trojan Source (CVE-2021-42574): bidi/невидимые управляющие
//     символы в поставляемом исходнике;
//  2) WCAG 2.3.1 flashing: бесконечные/чередующиеся анимации быстрее
//     3 вспышек/с (<334 мс) в renderer CSS/HTML;
//  3) WCAG 2.2 (2.5.8) target size: явный размер кнопочных контролов
//     меньше 24x24 CSS px (декоративные точки/иконки внутри кнопок —
//     явный allowlist из двух селекторов, не молчаливый пропуск);
//  4) ресурсное истощение pickle-парсера реплеев: memo/nested/declared-
//     length бомбы обязаны отклоняться быстро, не вешать импорт;
//  5) CVD-симуляция (Machado et al. 2009) режима для дальтоников:
//     пара победа/поражение и ВСЕ пары полос шкалы винрейта
//     (70+/60+/50+/40+/<40, обе схемы) обязаны держать CIE76 dE>=10
//     при normal/protanopia/deuteranopia/tritanopia. Гейт полос
//     добавлен пакетом LM-230 вместе с фиксом цветов (было: light
//     50+ vs <40 dE=2.3 deuteranopia, dark 6.6).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.join(__dirname, '..');

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|cjs|html|css|json)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('newmethods: Trojan Source — нет bidi/невидимых управляющих символов в исходнике', () => {
  // U+200D (ZWJ) не запрещён: легитимен между emoji-графемами.
  const bad = /[\u202A-\u202E\u2066-\u2069\u200B-\u200C\u200E-\u200F\u061C\u180E\u00AD]/;
  const hits = [];
  const files = walk(APP_ROOT, []);
  assert.ok(files.length > 100, 'сканер обязан видеть дерево, файлов: ' + files.length);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const m = bad.exec(text);
    if (m) {
      const line = text.slice(0, m.index).split('\n').length;
      hits.push(
        path.relative(APP_ROOT, file) +
          ':' +
          line +
          ' U+' +
          m[0].codePointAt(0).toString(16).toUpperCase(),
      );
    }
  }
  assert.deepEqual(hits, []);
});

function rendererCss() {
  const dir = path.join(APP_ROOT, 'renderer');
  let css = '';
  for (const name of fs.readdirSync(dir)) {
    if (/\.(css|html)$/.test(name)) css += fs.readFileSync(path.join(dir, name), 'utf8') + '\n';
  }
  return css;
}

test('newmethods: WCAG 2.3.1 — нет бесконечных анимаций быстрее 3 вспышек/с', () => {
  const css = rendererCss();
  const decls = [...css.matchAll(/animation\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(decls.length > 10, 'анимации обязаны находиться, найдено: ' + decls.length);
  const fast = decls.filter((decl) => {
    const m = /([\d.]+)(ms|s)\b/.exec(decl);
    if (!m) return false;
    const ms = m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]);
    return ms < 334 && /infinite|alternate/.test(decl);
  });
  assert.deepEqual(fast, []);
});

test('newmethods: WCAG 2.2 target size — кнопочные контролы не меньше 24px явно', () => {
  const css = rendererCss();
  // Ф31: .mastery-unknown — декоративный span-знак внутри строки/кнопки, не контрол (П23BC-ES07).
  const decorative = ['.w-chip-dot', '.mastery-ic', '.mastery-unknown'];
  const small = [];
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/button|btn|toggle|chip|icon|close|tab/i.test(selector)) continue;
    if (decorative.some((d) => selector.includes(d))) continue;
    const pick = (re) => {
      const m = re.exec(body);
      return m ? Number(m[1]) : null;
    };
    const width = pick(/min-width\s*:\s*([\d.]+)px/) ?? pick(/\bwidth\s*:\s*([\d.]+)px/);
    const height = pick(/min-height\s*:\s*([\d.]+)px/) ?? pick(/\bheight\s*:\s*([\d.]+)px/);
    if ((width != null && width < 24) || (height != null && height < 24)) {
      small.push(selector.trim().slice(0, 90) + ' => ' + width + 'x' + height);
    }
  }
  assert.deepEqual([...new Set(small)], []);
});

test('newmethods: pickle-бомбы реплея отклоняются быстро, не вешают импорт', () => {
  const { parsePickleTuple } = require('../replay-pickle230.js');
  const bombs = {};
  {
    const bytes = [0x80, 2];
    for (let i = 0; i < 100000; i++) bytes.push(0x28);
    for (let i = 0; i < 100000; i++) bytes.push(0x74);
    bytes.push(0x2e);
    bombs['nested-tuple-100k'] = Buffer.from(bytes);
  }
  {
    const payload = Buffer.alloc(100000, 0x61);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(payload.length);
    const gets = [];
    for (let i = 0; i < 100000; i++) gets.push(0x68, 0);
    bombs['memo-expand-100k'] = Buffer.concat([
      Buffer.from([0x80, 2, 0x28, 0x58]),
      len,
      payload,
      Buffer.from([0x71, 0]),
      Buffer.from(gets),
      Buffer.from([0x74, 0x2e]),
    ]);
  }
  {
    const len = Buffer.alloc(4);
    len.writeUInt32LE(0xffffffff);
    bombs['declared-4gb-string'] = Buffer.concat([
      Buffer.from([0x80, 2, 0x58]),
      len,
      Buffer.from('abc.'),
    ]);
  }
  {
    const marks = Buffer.alloc(5000000, 0x28);
    marks[0] = 0x80;
    marks[1] = 2;
    bombs['marks-5m'] = marks;
  }
  for (const [name, buf] of Object.entries(bombs)) {
    const started = Date.now();
    assert.throws(() => parsePickleTuple(buf), /bad-pickle/, name);
    assert.ok(Date.now() - started < 2000, name + ' отклонена дольше 2 с');
  }
});

// CVD-оракул LM-230: Machado et al. 2009 (severity 1.0, linear RGB)
// + CIE76 dE. Порог 10 — категориальная различимость (JND ~2.3).
const CVD_MATRICES = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toLin = (v) => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLin = (v) => {
  v = Math.max(0, Math.min(1, v));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
};
const simulate = (hex, matrix) => {
  const c = hexRgb(hex).map(toLin);
  return matrix.map((row) => fromLin(row[0] * c[0] + row[1] * c[1] + row[2] * c[2]));
};
const lab = (rgb) => {
  const [r, g, b] = rgb.map(toLin);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};
const deltaE = (a, b) => {
  const la = lab(a);
  const lb = lab(b);
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
};
test('newmethods: CVD Machado — победа/поражение дальтоник-режима не схлопываются', () => {
  const Core = require('../renderer/premium-look-core.js');
  for (const scheme of ['dark', 'light']) {
    const colors = Core.cbColors(scheme);
    for (const [vision, matrix] of Object.entries(CVD_MATRICES)) {
      const d = deltaE(simulate(colors.win, matrix), simulate(colors.loss, matrix));
      assert.ok(d >= 10, scheme + ' ' + vision + ' win/loss dE=' + d.toFixed(1) + ' < 10');
    }
  }
});

test('newmethods: CVD Machado — все пары полос шкалы дальтоник-режима dE>=10 (LM-230)', () => {
  const Core = require('../renderer/premium-look-core.js');
  const bands = [
    ['70+', 75],
    ['60+', 65],
    ['50+', 55],
    ['40+', 45],
    ['<40', 35],
  ];
  for (const scheme of ['dark', 'light']) {
    const colors = bands.map(([label, v]) => [label, Core.cbWinrate(v, scheme)]);
    for (const [label, hex] of colors) {
      assert.match(hex, /^#[0-9a-f]{6}$/i, scheme + ' ' + label + ' не hex: ' + hex);
    }
    for (const [vision, matrix] of Object.entries({ normal: null, ...CVD_MATRICES })) {
      for (let i = 0; i < colors.length; i++) {
        for (let j = i + 1; j < colors.length; j++) {
          const a = matrix ? simulate(colors[i][1], matrix) : hexRgb(colors[i][1]);
          const b = matrix ? simulate(colors[j][1], matrix) : hexRgb(colors[j][1]);
          const d = deltaE(a, b);
          assert.ok(
            d >= 10,
            scheme +
              ' ' +
              vision +
              ' ' +
              colors[i][0] +
              ' vs ' +
              colors[j][0] +
              ' dE=' +
              d.toFixed(1) +
              ' < 10',
          );
        }
      }
    }
  }
});
