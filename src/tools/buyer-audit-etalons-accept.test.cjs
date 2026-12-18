// Тесты фиксации эталонов buyer-audit (фаза 32 фронт F, фаза 55
// фронт A — эталоны по раннерам): валидация кандидата, пустой/битый
// кандидат не становится эталоном, манифест раннера поименно,
// размерное расхождение внутри раннера — FAIL поименно, набор
// скриншотов между раннерами не дрейфует.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateCandidate, crossRunnerProblems } = require('./buyer-audit-etalons-accept.cjs');
const {
  ETALON_RUNNERS,
  etalonManifestName,
  etalonManifestPath,
  diffManifest,
} = require('./screenshot-diff.cjs');

// Ф55K: aaRef-подпись кандидата (плитки 16x16, суммы нулевые —
// валидатору важны формат и длина под размеры кадра).
const aaRef1280x800 = require('node:zlib')
  .deflateSync(Buffer.alloc(Math.ceil(1280 / 16) * Math.ceil(800 / 16) * 3 * 2))
  .toString('base64');
const good = {
  'tab-main.png': {
    sha256: 'a'.repeat(64),
    maskedSha256: 'b'.repeat(64),
    aaRef: aaRef1280x800,
    masks: [],
    width: 1280,
    height: 800,
    bytes: 12345,
  },
};

test('валидный кандидат проходит', () => {
  assert.deepEqual(validateCandidate(good), []);
});
test('пустой кандидат отклоняется', () => {
  assert.ok(validateCandidate({}).length > 0);
});
test('битый sha256 и размеры отклоняются поименно', () => {
  const bad = { 'x.png': { sha256: 'zz', width: 0, height: -1, bytes: 0 } };
  assert.equal(validateCandidate(bad).length, 5); // + maskedSha256 и маски (Ф55C)
});
test('не-объект отклоняется', () => {
  assert.ok(validateCandidate(null).length > 0);
  assert.ok(validateCandidate([]).length > 0);
});

// Фаза 55: buyer #44 — 1008x689 (windows-2022) против 1008x681
// (windows-2025). Каждый раннер — свой манифест поименно.
test('Ф55: манифесты раннеров поименно и различны, неизвестный раннер — null', () => {
  assert.deepEqual(ETALON_RUNNERS, ['windows-2022', 'windows-2025']);
  assert.equal(etalonManifestName('windows-2022'), 'buyer-audit-etalons-windows-2022.json');
  assert.equal(etalonManifestName('windows-2025'), 'buyer-audit-etalons-windows-2025.json');
  assert.equal(etalonManifestName('windows-2019'), null);
  assert.equal(etalonManifestName(undefined), null);
  assert.notEqual(etalonManifestPath('windows-2022'), etalonManifestPath('windows-2025'));
});

test('Ф55 seeded: размер чужого раннера — FAIL поименно, свой размер — чисто', () => {
  const shot2025 = {
    '00-default-screen.png': { sha256: 'b'.repeat(64), width: 1008, height: 681, bytes: 10 },
  };
  const etalon2022 = {
    '00-default-screen.png': { sha256: 'b'.repeat(64), width: 1008, height: 689, bytes: 10 },
  };
  const etalon2025 = {
    '00-default-screen.png': { sha256: 'b'.repeat(64), width: 1008, height: 681, bytes: 10 },
  };
  const wrong = diffManifest(shot2025, etalon2022);
  assert.equal(wrong.problems.length, 1);
  assert.match(wrong.problems[0], /00-default-screen\.png: размеры 1008x681 != эталон 1008x689/);
  assert.deepEqual(diffManifest(shot2025, etalon2025), {
    problems: [],
    changed: [],
    maskedOnly: [],
    aaOnly: [],
    bgResample: [],
    excluded: [],
  });
  // Ф55 фронт C: хэш при тех же размерах без maskedSha256 —
  // изменение нельзя отнести к времени, FAIL поименно (раньше
  // warning; детектор усилен, не ослаблен).
  const visual = diffManifest(shot2025, {
    '00-default-screen.png': { sha256: 'c'.repeat(64), width: 1008, height: 681, bytes: 10 },
  });
  assert.deepEqual(visual.changed, ['00-default-screen.png']);
  assert.equal(visual.problems.length, 1);
  assert.match(visual.problems[0], /maskedSha256 отсутствует/);
});

test('Ф55: набор скриншотов между раннерами не дрейфует поименно', () => {
  const cand = { 'a.png': good['tab-main.png'], 'b.png': good['tab-main.png'] };
  const sib = { 'a.png': good['tab-main.png'], 'c.png': good['tab-main.png'] };
  const problems = crossRunnerProblems(cand, sib, 'windows-2025', 'windows-2022');
  assert.equal(problems.length, 2);
  assert.match(problems[0], /c\.png.*windows-2022.*windows-2025/);
  assert.match(problems[1], /b\.png.*windows-2025.*windows-2022/);
  assert.deepEqual(crossRunnerProblems(cand, cand, 'windows-2025', 'windows-2022'), []);
});

function pngHeader(width, height) {
  const buf = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}
function runTool(script, args) {
  return spawnSync(process.execPath, [path.join(__dirname, script), ...args], {
    encoding: 'utf8',
  });
}

test('Ф55 CLI seeded: accept без --runner и с чужим --out — отказ, со своим — пишет манифест раннера', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etalons55-'));
  try {
    const cand = path.join(tmp, 'buyer-audit-etalons-windows-2025.candidate.json');
    fs.writeFileSync(cand, JSON.stringify(good));
    const noRunner = runTool('buyer-audit-etalons-accept.cjs', [
      '--candidate',
      cand,
      '--reviewed-by',
      'тест',
    ]);
    assert.equal(noRunner.status, 2);
    assert.match(noRunner.stderr, /--runner/);
    const wrongOut = runTool('buyer-audit-etalons-accept.cjs', [
      '--runner',
      'windows-2025',
      '--candidate',
      cand,
      '--reviewed-by',
      'тест',
      '--out',
      path.join(tmp, 'buyer-audit-etalons-windows-2022.json'),
    ]);
    assert.equal(wrongOut.status, 2);
    assert.match(wrongOut.stderr, /windows-2025/);
    const ok = runTool('buyer-audit-etalons-accept.cjs', [
      '--runner',
      'windows-2025',
      '--candidate',
      cand,
      '--reviewed-by',
      'тест',
      '--out',
      path.join(tmp, 'buyer-audit-etalons-windows-2025.json'),
    ]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /\[windows-2025\]/);
    // Второй раннер с другим набором имён рядом с первым — отказ поименно.
    const cand2 = path.join(tmp, 'cand2.json');
    fs.writeFileSync(cand2, JSON.stringify({ 'other.png': good['tab-main.png'] }));
    const drift = runTool('buyer-audit-etalons-accept.cjs', [
      '--runner',
      'windows-2022',
      '--candidate',
      cand2,
      '--reviewed-by',
      'тест',
      '--out',
      path.join(tmp, 'buyer-audit-etalons-windows-2022.json'),
    ]);
    assert.equal(drift.status, 1);
    assert.match(drift.stderr, /other\.png/);
    assert.match(drift.stderr, /tab-main\.png/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Ф55 CLI seeded: screenshot-diff --runner ловит размер поименно, --update с --runner запрещён', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shotdiff55-'));
  try {
    fs.writeFileSync(path.join(tmp, '00-default-screen.png'), pngHeader(1008, 681));
    const manifest = path.join(tmp, 'buyer-audit-etalons-windows-2025.json');
    fs.writeFileSync(
      manifest,
      JSON.stringify({
        '00-default-screen.png': { sha256: 'd'.repeat(64), width: 1008, height: 689, bytes: 33 },
      }),
    );
    const seeded = runTool('screenshot-diff.cjs', ['--dir', tmp, '--manifest', manifest]);
    assert.equal(seeded.status, 1);
    assert.match(seeded.stderr, /00-default-screen\.png: размеры 1008x681 != эталон 1008x689/);
    const unknown = runTool('screenshot-diff.cjs', ['--dir', tmp, '--runner', 'windows-2019']);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /windows-2019/);
    const upd = runTool('screenshot-diff.cjs', [
      '--dir',
      tmp,
      '--runner',
      'windows-2025',
      '--update',
    ]);
    assert.equal(upd.status, 2);
    assert.match(upd.stderr, /--update с --runner запрещён/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Фаза 55 фронт C: маски времени и исключение 01-after-clicks.
// Настоящий PNG (RGB, filter 0) собирается здесь же: seeded пиксель
// внутри поименной маски времени — зелёно, вне маски — красный.
function encodePng(width, height, mutate) {
  const zlib = require('node:zlib');
  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(height * (1 + width * 3), 40);
  for (let y = 0; y < height; y++) raw[y * (1 + width * 3)] = 0;
  if (mutate) mutate(raw, width);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function setPixel(raw, width, x, y) {
  const i = y * (1 + width * 3) + 1 + x * 3;
  raw[i] = 255;
  raw[i + 1] = 0;
  raw[i + 2] = 0;
}

test('Ф55C seeded: изменение внутри маски времени зелёно, вне маски — FAIL поименно', () => {
  const D = require('./screenshot-diff.cjs');
  const name = 'screen-main-theme-premium.png';
  const base = D.describe(encodePng(1008, 689), name);
  assert.deepEqual(base.masks, [
    'refresh-countdown',
    'refresh-meta-checked-clock',
    'refresh-meta-server-clock-and-age',
    'freshness-data-clock',
  ]);
  assert.match(base.maskedSha256, /^[0-9a-f]{64}$/);
  const manifest = { [name]: base };
  // Внутри каждой поименной маски: часы, обратный отсчёт, баннер.
  for (const [x, y] of [
    [920, 215],
    [340, 430],
    [550, 430],
    [120, 552],
  ]) {
    const cur = {
      [name]: D.describe(
        encodePng(1008, 689, (raw, w) => setPixel(raw, w, x, y)),
        name,
      ),
    };
    const diff = D.diffManifest(cur, manifest);
    assert.deepEqual(diff.problems, [], 'пиксель ' + x + ',' + y + ' внутри маски');
    assert.deepEqual(diff.maskedOnly, [name]);
  }
  // Вне масок: угол кадра и сразу за краем маски часов.
  for (const [x, y] of [
    [10, 10],
    [462, 430],
    [500, 300],
  ]) {
    const cur = {
      [name]: D.describe(
        encodePng(1008, 689, (raw, w) => setPixel(raw, w, x, y)),
        name,
      ),
    };
    const diff = D.diffManifest(cur, manifest);
    assert.equal(diff.problems.length, 1, 'пиксель ' + x + ',' + y + ' вне маски');
    assert.match(diff.problems[0], /изменение вне масок времени/);
    assert.deepEqual(diff.changed, [name]);
  }
  // «Игры»: строки #refreshMeta нет, баннер свежести выше.
  assert.deepEqual(
    D.masksFor('screen-games-theme-ice.png').map((mask) => mask.name),
    ['refresh-countdown', 'freshness-data-clock'],
  );
  assert.deepEqual(D.masksFor('00-default-screen.png'), []);
  assert.deepEqual(D.masksFor('screen-settings-keys.png'), []);
});

test('Ф55C: 01-after-clicks исключён из эталонов поименно, кандидат старого формата отказ', () => {
  const D = require('./screenshot-diff.cjs');
  const entry = {
    sha256: 'a'.repeat(64),
    maskedSha256: 'b'.repeat(64),
    aaRef: require('node:zlib')
      .deflateSync(Buffer.alloc(Math.ceil(1008 / 16) * Math.ceil(689 / 16) * 3 * 2))
      .toString('base64'),
    masks: [],
    width: 1008,
    height: 689,
    bytes: 10,
  };
  const diff = D.diffManifest(
    { '00-default-screen.png': entry, '01-after-clicks.png': entry },
    { '00-default-screen.png': entry },
  );
  assert.deepEqual(diff.problems, []);
  assert.deepEqual(diff.excluded, ['01-after-clicks.png']);
  const inManifest = D.diffManifest(
    { '01-after-clicks.png': entry },
    { '01-after-clicks.png': entry },
  );
  assert.equal(inManifest.problems.length, 1);
  assert.match(inManifest.problems[0], /01-after-clicks\.png: исключён из эталонов поименно/);
  assert.match(validateCandidate({ '01-after-clicks.png': entry })[0], /исключён из эталонов/);
  const oldFormat = validateCandidate({
    'screen-main-theme-premium.png': {
      sha256: 'a'.repeat(64),
      width: 1008,
      height: 689,
      bytes: 10,
    },
  });
  assert.ok(oldFormat.some((problem) => /maskedSha256/.test(problem)));
  assert.ok(oldFormat.some((problem) => /маски времени/.test(problem)));
});

test('Ф55I: маски на фактических цифрах buyer #47, манифест в biome-формате', () => {
  const D = require('./screenshot-diff.cjs');
  const masks = Object.fromEntries(
    D.masksFor('screen-main-theme-premium.png').map((m) => [m.name, m]),
  );
  // Замер по кадрам #47: checked-цифры x319..369, server+возраст
  // x486..624, freshness-цифры x104..138 y551..563, кнопка
  // «Обновить» y201..237. Маска обязана накрывать цифры целиком
  // и не залезать на неподвижный суффикс дальше запаса.
  const covers = (m, x0, x1, y0, y1) =>
    m.x <= x0 && m.x + m.width >= x1 && m.y <= y0 && m.y + m.height >= y1;
  assert.ok(covers(masks['refresh-meta-checked-clock'], 319, 369, 428, 440));
  assert.ok(covers(masks['refresh-meta-server-clock-and-age'], 486, 624, 428, 440));
  assert.ok(covers(masks['freshness-data-clock'], 104, 138, 551, 563));
  assert.ok(covers(masks['refresh-countdown'], 900, 955, 210, 228));
  assert.ok(
    masks['refresh-meta-checked-clock'].x + masks['refresh-meta-checked-clock'].width < 400,
  );
  const games = Object.fromEntries(
    D.masksFor('screen-games-theme-ice.png').map((m) => [m.name, m]),
  );
  assert.ok(covers(games['freshness-data-clock'], 104, 138, 462, 474));
  // Сериализатор: masks одной строкой (biome format), roundtrip.
  const manifest = {
    'screen-main-theme-premium.png': D.describe(
      encodePng(1008, 689),
      'screen-main-theme-premium.png',
    ),
  };
  const text = D.formatManifest(manifest);
  // 4 маски в строку шире 80 — biome оставляет многострочно,
  // 2 маски игр сворачиваются в одну строку.
  assert.match(text, /"masks": \[\n\s*"refresh-countdown",/);
  const gamesText = D.formatManifest({
    'screen-games-theme-ice.png': D.describe(encodePng(1008, 689), 'screen-games-theme-ice.png'),
  });
  assert.match(gamesText, /"masks": \["refresh-countdown", "freshness-data-clock"\]/);
  assert.deepEqual(JSON.parse(text), manifest);
  // Продукт: тикающие часы tabular, аудит: фокус/шрифты/картинки
  // стабилизируются до захвата классом, не по кадрам.
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.match(indexHtml, /#refreshMeta\{[^}]*font-variant-numeric:tabular-nums/);
  assert.match(indexHtml, /#freshnessBanner\{font-variant-numeric:tabular-nums\}/);
  const auditSrc = fs.readFileSync(path.join(__dirname, 'buyer-audit-exe230.cjs'), 'utf8');
  assert.match(auditSrc, /document\.fonts\.ready/);
  assert.match(auditSrc, /im\.decode\(\)/);
  assert.match(auditSrc, /ae\.blur\(\)/);
});

test('Ф55K seeded: антиалиас-шум зелёный, реальное изменение красный поименно', () => {
  const D = require('./screenshot-diff.cjs');
  const name = 'screen-main-theme-premium.png';
  const base = D.describe(encodePng(1008, 689), name);
  assert.ok(D.aaRefSums(base.aaRef, 1008, 689), 'aaRef подпись валидна');
  const manifest = { [name]: base };
  const setPx = (raw, w, x, y, delta) => {
    const i = y * (1 + w * 3) + 1 + x * 3;
    raw[i] += delta;
    raw[i + 1] += delta;
    raw[i + 2] += delta;
  };
  // Шум как buyer #48: 76 px, delta 1-2 по одному каналу, углы
  // карточек — 6 плиток вне масок времени (замер #46->#48: L1<=44,
  // плитка-канал<=5; seeded в ~2,5 раза плотнее замера) — зелёно
  // поименно aaOnly. Пороги плиток строже худшего бюджета
  // delta/доли: концентрированный шум ниже красный сознательно.
  const noise = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        const corners = [
          [100, 100],
          [300, 100],
          [500, 100],
          [100, 300],
          [300, 300],
          [500, 300],
        ];
        for (let k = 0; k < 76; k++) {
          const [cx, cy] = corners[k % corners.length];
          const i = (cy + Math.floor(k / corners.length)) * (1 + w * 3) + 1 + cx * 3;
          raw[i] += k % 2 ? 2 : 1;
        }
      }),
      name,
    ),
  };
  const noiseDiff = D.diffManifest(noise, manifest);
  assert.deepEqual(noiseDiff.problems, []);
  assert.deepEqual(noiseDiff.aaOnly, [name]);
  const noiseFacts = D.aaCompare(noise[name], base);
  assert.equal(noiseFacts.aaOnly, true);
  assert.ok(noiseFacts.maxTileChannel <= D.AA_TILE_CHANNEL_SUM_MAX);
  assert.ok(noiseFacts.totalL1 <= D.AA_TOTAL_L1_MAX);
  // Реальное изменение: блок 20x20 вне масок — красный поименно.
  const block = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        for (let y = 100; y < 120; y++) for (let x = 100; x < 120; x++) setPx(raw, w, x, y, 200);
      }),
      name,
    ),
  };
  const blockDiff = D.diffManifest(block, manifest);
  assert.equal(blockDiff.problems.length, 1);
  assert.match(blockDiff.problems[0], /антиалиас-допуск не пройден: вне логотипа шапки L1=/);
  assert.deepEqual(blockDiff.changed, [name]);
  // Сильный одиночный пиксель вне масок — тоже красный, не шум.
  const single = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => setPx(raw, w, 500, 300, 215)),
      name,
    ),
  };
  assert.equal(D.diffManifest(single, manifest).problems.length, 1);
  // Концентрированный шум: те же 76 px delta=2 в одной плитке —
  // красный: допуск только на разбросанный антиалиас углов.
  const concentrated = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        for (let k = 0; k < 76; k++) setPx(raw, w, 100 + (k % 10), 100 + Math.floor(k / 10), 2);
      }),
      name,
    ),
  };
  assert.equal(D.diffManifest(concentrated, manifest).problems.length, 1);
  // Эталон без aaRef (до фронта K): шум допуска не получает.
  const oldManifest = { [name]: { ...base, aaRef: undefined } };
  const oldDiff = D.diffManifest(noise, oldManifest);
  assert.equal(oldDiff.problems.length, 1);
  assert.match(oldDiff.problems[0], /aaRef отсутствует или битый/);
  // Кандидат без aaRef accept отклоняет поименно.
  const noAa = validateCandidate({ [name]: { ...base, aaRef: undefined } });
  assert.ok(noAa.some((problem) => /aaRef отсутствует или битый/.test(problem)));
  assert.deepEqual(validateCandidate({ [name]: base }), []);
  // Пороги поименно: delta и доля — наблюдаемый шум #48.
  assert.equal(D.AA_MAX_CHANNEL_DELTA, 2);
  assert.equal(D.AA_MAX_PIXEL_SHARE, 0.0002);
});

test('Ф56L seeded: ресемпл фона зелёный поименно, глобальная перекраска красная', () => {
  const D = require('./screenshot-diff.cjs');
  const name = 'screen-main-theme-premium.png';
  const base = D.describe(encodePng(1008, 681), name);
  const manifest = { [name]: base };
  // Ресемпл как gate70: глобально, дельты плиток обоих знаков
  // поровну (шахматка плиток 16x16, 16 px delta=1 на плитку),
  // среднее L1/плитку и плитка-канал внутри формы класса.
  const resample = {
    [name]: D.describe(
      encodePng(1008, 681, (raw, w) => {
        for (let ty = 0; ty < 681; ty += 16) {
          for (let tx = 0; tx < 1008; tx += 16) {
            if (tx < 96 && ty < 96) continue;
            const delta = (tx / 16 + ty / 16) % 2 ? 1 : -1;
            for (let k = 0; k < 16; k++) {
              const i = (ty + k) * (1 + w * 3) + 1 + tx * 3;
              raw[i] += delta;
              raw[i + 1] += delta;
              raw[i + 2] += delta;
            }
          }
        }
      }),
      name,
    ),
  };
  const facts = D.aaCompare(resample[name], base, name);
  assert.equal(facts.bgResampleOnly, true, JSON.stringify(facts.bgResample));
  assert.ok(facts.outsideLogo.changedTiles >= D.BG_RESAMPLE_MIN_CHANGED_TILES);
  assert.ok(facts.bgResample.signBalance.every((v) => v >= D.BG_RESAMPLE_SIGN_BALANCE_MIN));
  assert.ok(facts.bgResample.netRatio.every((v) => v <= D.BG_RESAMPLE_NET_RATIO_MAX));
  const resampleDiff = D.diffManifest(resample, manifest);
  assert.deepEqual(resampleDiff.problems, []);
  assert.deepEqual(resampleDiff.bgResample, [name]);
  assert.deepEqual(resampleDiff.aaOnly, []);
  // Глобальная перекраска той же плотности, но одного знака
  // (альфа/акцент/яркость темы): баланс знаков 0 — красный
  // поименно, класс ресемпла реальное изменение не маскирует.
  const brighten = {
    [name]: D.describe(
      encodePng(1008, 681, (raw, w) => {
        for (let ty = 0; ty < 681; ty += 16) {
          for (let tx = 0; tx < 1008; tx += 16) {
            if (tx < 96 && ty < 96) continue;
            for (let k = 0; k < 16; k++) {
              const i = (ty + k) * (1 + w * 3) + 1 + tx * 3;
              raw[i] += 1;
              raw[i + 1] += 1;
              raw[i + 2] += 1;
            }
          }
        }
      }),
      name,
    ),
  };
  const brightenFacts = D.aaCompare(brighten[name], base, name);
  assert.equal(brightenFacts.bgResampleOnly, false);
  assert.equal(brightenFacts.aaOnly, false);
  assert.equal(D.diffManifest(brighten, manifest).problems.length, 1);
  // Тот же ресемпл на кадре настроек (без фона-темы и бюджета
  // логотипа) класса не получает — глобальное изменение там
  // красное как раньше.
  const settingsName = 'screen-settings-keys.png';
  const settingsBase = D.describe(encodePng(1008, 681), settingsName);
  const settingsResample = {
    [settingsName]: D.describe(
      encodePng(1008, 681, (raw, w) => {
        for (let ty = 0; ty < 681; ty += 16) {
          for (let tx = 0; tx < 1008; tx += 16) {
            if (tx < 96 && ty < 96) continue;
            const delta = (tx / 16 + ty / 16) % 2 ? 1 : -1;
            for (let k = 0; k < 16; k++) {
              const i = (ty + k) * (1 + w * 3) + 1 + tx * 3;
              raw[i] += delta;
              raw[i + 1] += delta;
              raw[i + 2] += delta;
            }
          }
        }
      }),
      settingsName,
    ),
  };
  assert.equal(
    D.aaCompare(settingsResample[settingsName], settingsBase, settingsName).bgResampleOnly,
    false,
  );
  assert.equal(
    D.diffManifest(settingsResample, { [settingsName]: settingsBase }).problems.length,
    1,
  );
});

test('Ф56M seeded: светлый перекошенный ресемпл зелёный поименно, перекраска и локальное красные', () => {
  const D = require('./screenshot-diff.cjs');
  // Перекос как gate72 light: плитки обоих знаков 7:3 (баланс
  // ~0,30, |net|/abs ~0,40), величина малая (3 px delta=1 на
  // плитку: среднее L1/плитку ~9, плитка-канал 3).
  const skewed = (name, pxPerTile) => ({
    [name]: D.describe(
      encodePng(1008, 681, (raw, w) => {
        for (let ty = 0; ty < 681; ty += 16) {
          for (let tx = 0; tx < 1008; tx += 16) {
            if (tx < 96 && ty < 96) continue;
            const tileIndex = (ty / 16) * 63 + tx / 16;
            const delta = tileIndex % 10 < 7 ? 1 : -1;
            for (let k = 0; k < pxPerTile; k++) {
              const i = (ty + k) * (1 + w * 3) + 1 + tx * 3;
              raw[i] += delta;
              raw[i + 1] += delta;
              raw[i + 2] += delta;
            }
          }
        }
      }),
      name,
    ),
  });
  const lightName = 'screen-main-theme-light.png';
  const lightBase = D.describe(encodePng(1008, 681), lightName);
  assert.equal(D.bgResampleLightFrameFor(lightName), true);
  assert.equal(D.bgResampleLightFrameFor('screen-main-theme-premium.png'), false);
  const lightSkewed = skewed(lightName, 3);
  const facts = D.aaCompare(lightSkewed[lightName], lightBase, lightName);
  // Форма фронта L перекос не проходит (баланс и net вне её
  // порогов), светлая форма M — проходит поименно.
  assert.ok(facts.bgResample.signBalance.some((v) => v < D.BG_RESAMPLE_SIGN_BALANCE_MIN));
  assert.ok(facts.bgResample.netRatio.some((v) => v > D.BG_RESAMPLE_NET_RATIO_MAX));
  assert.ok(
    facts.bgResample.signBalance.every((v) => v >= D.BG_RESAMPLE_LIGHT_SIGN_BALANCE_MIN),
    JSON.stringify(facts.bgResample),
  );
  assert.ok(facts.bgResample.netRatio.every((v) => v <= D.BG_RESAMPLE_LIGHT_NET_RATIO_MAX));
  assert.ok(facts.bgResample.avgTileL1 <= D.BG_RESAMPLE_LIGHT_AVG_TILE_L1_MAX);
  assert.ok(facts.outsideLogo.maxTileChannel <= D.BG_RESAMPLE_LIGHT_TILE_CHANNEL_MAX);
  assert.equal(facts.bgResampleOnly, true);
  assert.equal(facts.bgResample.form, 'light-skewed');
  const lightDiff = D.diffManifest(lightSkewed, { [lightName]: lightBase });
  assert.deepEqual(lightDiff.problems, []);
  assert.deepEqual(lightDiff.bgResample, [lightName]);
  // Перекраска одного знака той же плотности на light (альфа
  // вуали/яркость): баланс 0, |net|/abs 1 — красная поименно,
  // светлая форма реальное изменение не маскирует.
  const brighten = {
    [lightName]: D.describe(
      encodePng(1008, 681, (raw, w) => {
        for (let ty = 0; ty < 681; ty += 16) {
          for (let tx = 0; tx < 1008; tx += 16) {
            if (tx < 96 && ty < 96) continue;
            for (let k = 0; k < 3; k++) {
              const i = (ty + k) * (1 + w * 3) + 1 + tx * 3;
              raw[i] += 1;
              raw[i + 1] += 1;
              raw[i + 2] += 1;
            }
          }
        }
      }),
      lightName,
    ),
  };
  const brightenFacts = D.aaCompare(brighten[lightName], lightBase, lightName);
  assert.equal(brightenFacts.bgResampleOnly, false);
  assert.equal(brightenFacts.bgResample.form, null);
  assert.equal(D.diffManifest(brighten, { [lightName]: lightBase }).problems.length, 1);
  // Тот же перекос на тёмной теме: светлой формы там нет,
  // форма L перекос не пропускает — красный как раньше.
  const premiumName = 'screen-main-theme-premium.png';
  const premiumBase = D.describe(encodePng(1008, 681), premiumName);
  const premiumSkewed = skewed(premiumName, 3);
  assert.equal(
    D.aaCompare(premiumSkewed[premiumName], premiumBase, premiumName).bgResampleOnly,
    false,
  );
  assert.equal(D.diffManifest(premiumSkewed, { [premiumName]: premiumBase }).problems.length, 1);
  // Перекос сильнее светлой величины (16 px/плитку: среднее
  // L1/плитку ~48 > 16) на light — красный: компенсация
  // величиной обязательна, не декорация.
  const strongSkewed = skewed(lightName, 16);
  const strongFacts = D.aaCompare(strongSkewed[lightName], lightBase, lightName);
  assert.ok(strongFacts.bgResample.avgTileL1 > D.BG_RESAMPLE_LIGHT_AVG_TILE_L1_MAX);
  assert.equal(strongFacts.bgResampleOnly, false);
  assert.equal(D.diffManifest(strongSkewed, { [lightName]: lightBase }).problems.length, 1);
  // Локальное изменение на light (блок 32x32 вне масок) —
  // красное по числу плиток, класс его не накрывает.
  const local = {
    [lightName]: D.describe(
      encodePng(1008, 681, (raw, w) => {
        for (let y = 300; y < 332; y++)
          for (let x = 300; x < 332; x++) {
            const i = y * (1 + w * 3) + 1 + x * 3;
            raw[i] = 200;
            raw[i + 1] = 200;
            raw[i + 2] = 200;
          }
      }),
      lightName,
    ),
  };
  assert.equal(D.aaCompare(local[lightName], lightBase, lightName).bgResampleOnly, false);
  assert.equal(D.diffManifest(local, { [lightName]: lightBase }).problems.length, 1);
});

test('Ф56B seeded: маска возраста под максимум суффикса, legacy-эталон без большого L1', () => {
  const D = require('./screenshot-diff.cjs');
  const name = 'screen-main-theme-ice.png';
  const masks = Object.fromEntries(D.masksFor(name).map((m) => [m.name, m]));
  const age = masks['refresh-meta-server-clock-and-age'];
  // Замер buyer #51: «(только что)» глифы x562..637, «(1 мин
  // назад)» x562..647; максимум dataAgeBadge «(47 ч 59 мин
  // назад)» по advance Inter 13px tabular — глифы до x~686.
  // Маска накрывает максимум и не заходит правее x688, где при
  // максимальном возрасте начинается соседний суффикс строки.
  assert.equal(age.x, 480);
  assert.equal(age.x + age.width, 688);
  assert.equal(D.MASK_GEOMETRY_VERSION, 2);
  assert.deepEqual(D.AGE_MASK_EXPANSION_STRIP, { x: 632, y: 424, width: 56, height: 20 });
  const base = D.describe(encodePng(1008, 689), name);
  assert.equal(base.maskVersion, 2);
  // Legacy-эталон v1: aaRef посчитан узкой маской (край 632),
  // полоса расширения в подписи — фон 40 encodePng; maskVersion
  // в манифесте нет. Собираем подпись v1 из подписи v2 честно:
  // добавляем фон полосы по плиткам.
  const sums = D.aaRefSums(base.aaRef, 1008, 689);
  const strip = D.AGE_MASK_EXPANSION_STRIP;
  const tilesX = Math.ceil(1008 / D.AA_TILE);
  for (let y = strip.y; y < strip.y + strip.height; y++)
    for (let x = strip.x; x < strip.x + strip.width; x++) {
      const tile = (Math.floor(y / D.AA_TILE) * tilesX + Math.floor(x / D.AA_TILE)) * 3;
      sums[tile] += 40;
      sums[tile + 1] += 40;
      sums[tile + 2] += 40;
    }
  const rawSums = Buffer.alloc(sums.length * 2);
  for (let i = 0; i < sums.length; i++) rawSums.writeUInt16LE(sums[i], i * 2);
  const legacy = {
    ...base,
    // maskedSha256 эталона v1 посчитан узкой маской и с текущим
    // v2-хэшем не совпадёт даже при том же времени — вердикт
    // даёт aa-сравнение с исключением полосы, не maskedOnly.
    maskedSha256: 'c'.repeat(64),
    aaRef: require('node:zlib').deflateSync(rawSums, { level: 9 }).toString('base64'),
    maskVersion: undefined,
  };
  const block = (x0, y0, w, h) => (raw, width) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setPixel(raw, width, x, y);
  };
  // Возраст перешёл минуту: глифы в полосе расширения x640..680
  // (за прежним краем 632, внутри новой маски) против legacy-
  // эталона — зелёно, большой L1 полосы не считается.
  const aged = { [name]: D.describe(encodePng(1008, 689, block(640, 428, 40, 12)), name) };
  const agedDiff = D.diffManifest(aged, { [name]: legacy });
  assert.deepEqual(agedDiff.problems, []);
  assert.deepEqual(agedDiff.aaOnly, [name]);
  const agedFacts = D.aaCompare(aged[name], legacy);
  assert.equal(agedFacts.totalL1, 0);
  assert.ok(agedFacts.excludedTiles > 0, 'плитки полосы исключены поименно');
  // Тот же кадр против эталона новой версии: полоса внутри маски,
  // изменение только времени — maskedOnly, исключений нет.
  const sameVersion = D.diffManifest(aged, { [name]: base });
  assert.deepEqual(sameVersion.problems, []);
  assert.deepEqual(sameVersion.maskedOnly, [name]);
  assert.equal(D.aaCompare(aged[name], base).excludedTiles, 0);
  // Соседний текст правее маски (x700) против legacy-эталона —
  // красный поименно: исключение полосы детектор не глушит.
  const neighbor = { [name]: D.describe(encodePng(1008, 689, block(700, 428, 20, 12)), name) };
  const neighborDiff = D.diffManifest(neighbor, { [name]: legacy });
  assert.equal(neighborDiff.problems.length, 1);
  assert.match(neighborDiff.problems[0], /изменение вне масок времени/);
  // Кандидат с maskVersion accept принимает (поле переживает
  // фиксацию эталонов, сравнение после неё снова полное).
  assert.deepEqual(validateCandidate({ [name]: base }), []);
});

test('Ф56D seeded: флип логотипа в бюджете зелёный, сверх бюджета и вне — красный поименно', () => {
  const D = require('./screenshot-diff.cjs');
  const name = 'screen-session-theme-ice.png';
  // Замер buyer #54 против эталонов buyer #53: коробка логотипа
  // x30..93/y24..87, плиточная оболочка x16..96/y16..96, флип
  // L1=453, плитка-канал max=67, плиток=10. Глобальные пороги
  // фронта K не подняты, бюджет логотипа поименный с запасом.
  assert.deepEqual(D.HEADER_LOGO_BOX, { x: 30, y: 24, width: 64, height: 64 });
  assert.deepEqual(D.HEADER_LOGO_TILE_RECT, { x: 16, y: 16, width: 80, height: 80 });
  assert.equal(D.AA_TOTAL_L1_MAX, 192);
  assert.equal(D.AA_TILE_CHANNEL_SUM_MAX, 32);
  assert.equal(D.AA_CHANGED_TILES_MAX, 16);
  assert.equal(D.LOGO_RASTER_L1_MAX, 768);
  assert.equal(D.LOGO_RASTER_TILE_CHANNEL_MAX, 112);
  assert.equal(D.LOGO_RASTER_CHANGED_TILES_MAX, 16);
  assert.deepEqual(D.headerLogoTileRectFor(name), D.HEADER_LOGO_TILE_RECT);
  assert.deepEqual(D.headerLogoTileRectFor('00-default-screen.png'), D.HEADER_LOGO_TILE_RECT);
  // На кадрах настроек логотип закрыт модалкой — бюджета нет.
  assert.equal(D.headerLogoTileRectFor('screen-settings-keys.png'), null);
  assert.equal(D.headerLogoTileRectFor('tab-main.png'), null);
  const base = D.describe(encodePng(1008, 689), name);
  const manifest = { [name]: base };
  const addPx = (raw, w, x, y, delta) => {
    const i = y * (1 + w * 3) + 1 + x * 3;
    raw[i] += delta;
    raw[i + 1] += delta;
    raw[i + 2] += delta;
  };
  // Флип как замер #54: те же 10 плиток оболочки, суммарный
  // L1=453 одним каналом (плитка-канал max=67) — глобальный
  // порог L1=192 превышен, зелёно только бюджетом логотипа.
  const flipTiles = [
    [2, 1, 67],
    [5, 1, 58],
    [1, 2, 12],
    [2, 2, 5],
    [5, 2, 10],
    [1, 4, 40],
    [2, 4, 5],
    [5, 4, 34],
    [2, 5, 12],
    [5, 5, 210],
  ];
  // Последняя плитка добирает сумму до 453 тремя каналами по
  // 70: плитка-канал max=70, рядом с замером 67.
  const flip = (raw, w) => {
    for (const [tx, ty, sum] of flipTiles) {
      if (sum > 112) {
        for (let k = 0; k < 70; k++)
          addPx(raw, w, tx * 16 + (k % 16), ty * 16 + Math.floor(k / 16), 1);
      } else {
        for (let k = 0; k < sum; k++) {
          const i = (ty * 16 + Math.floor(k / 16)) * (1 + w * 3) + 1 + (tx * 16 + (k % 16)) * 3;
          raw[i] += 1;
        }
      }
    }
  };
  const flipped = { [name]: D.describe(encodePng(1008, 689, flip), name) };
  const flipFacts = D.aaCompare(flipped[name], base, name);
  assert.equal(flipFacts.totalL1, 453);
  assert.equal(flipFacts.maxTileChannel, 70);
  assert.equal(flipFacts.changedTiles, 10);
  assert.deepEqual(flipFacts.outsideLogo, {
    totalL1: 0,
    maxTileChannel: 0,
    changedTiles: 0,
    posTiles: [0, 0, 0],
    negTiles: [0, 0, 0],
    netByChannel: [0, 0, 0],
    absByChannel: [0, 0, 0],
  });
  assert.equal(flipFacts.logoRaster.totalL1, 453);
  assert.equal(flipFacts.logoRaster.withinBudget, true);
  assert.equal(flipFacts.aaOnly, true);
  const flipDiff = D.diffManifest(flipped, manifest);
  assert.deepEqual(flipDiff.problems, []);
  assert.deepEqual(flipDiff.aaOnly, [name]);
  // Тот же флип без имени кадра бюджета не получает: прежний
  // глобальный вердикт красный, бюджет не глобальный.
  assert.equal(D.aaCompare(flipped[name], base).aaOnly, false);
  // Сильный блок внутри логотипа сверх бюджета — красный
  // поименно с бюджетом в диагнозе, логотип не маскируется.
  const strongLogo = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        for (let y = 40; y < 60; y++) for (let x = 40; x < 60; x++) addPx(raw, w, x, y, 200);
      }),
      name,
    ),
  };
  const strongDiff = D.diffManifest(strongLogo, manifest);
  assert.equal(strongDiff.problems.length, 1);
  assert.match(strongDiff.problems[0], /логотип шапки \(плитки x16\.\.96\/y16\.\.96\) L1=/);
  assert.match(strongDiff.problems[0], /бюджет растрового флипа 768/);
  assert.deepEqual(strongDiff.changed, [name]);
  // Плитка-канал сверх бюджета при малом L1 — тоже красный:
  // блок 2x2 px delta 29 по каналу даёт плитку-канал 116 > 112.
  const tileOver = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        for (let y = 48; y < 50; y++)
          for (let x = 48; x < 50; x++) raw[y * (1 + w * 3) + 1 + x * 3] += 29;
      }),
      name,
    ),
  };
  const tileFacts = D.aaCompare(tileOver[name], base, name);
  assert.equal(tileFacts.logoRaster.maxTileChannel, 116);
  assert.equal(tileFacts.logoRaster.withinBudget, false);
  assert.equal(D.diffManifest(tileOver, manifest).problems.length, 1);
  // Суммарный L1 логотипа сверх бюджета при плитке в бюджете —
  // красный: 8 плиток оболочки, L1=769 > 768.
  const l1Over = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        const sums = [112, 112, 112, 112, 112, 112, 97, 0];
        sums.forEach((sum, idx) => {
          const tx = 1 + (idx % 5);
          const ty = 1 + Math.floor(idx / 5);
          for (let k = 0; k < sum; k++) {
            const i = (ty * 16 + Math.floor(k / 16)) * (1 + w * 3) + 1 + (tx * 16 + (k % 16)) * 3;
            raw[i] += 1;
          }
        });
      }),
      name,
    ),
  };
  const l1Facts = D.aaCompare(l1Over[name], base, name);
  assert.equal(l1Facts.logoRaster.totalL1, 769);
  assert.equal(l1Facts.logoRaster.withinBudget, false);
  assert.equal(D.diffManifest(l1Over, manifest).problems.length, 1);
  // Блок вне логотипа — прежние глобальные пороги, красный.
  const outside = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        for (let y = 100; y < 120; y++) for (let x = 200; x < 220; x++) addPx(raw, w, x, y, 200);
      }),
      name,
    ),
  };
  const outsideDiff = D.diffManifest(outside, manifest);
  assert.equal(outsideDiff.problems.length, 1);
  assert.match(outsideDiff.problems[0], /вне логотипа шапки L1=/);
  // Флип в бюджете + сильный блок вне — красный: бюджет
  // логотипа не прикрывает изменение вне оболочки.
  const flipPlusOutside = {
    [name]: D.describe(
      encodePng(1008, 689, (raw, w) => {
        flip(raw, w);
        for (let y = 100; y < 120; y++) for (let x = 200; x < 220; x++) addPx(raw, w, x, y, 200);
      }),
      name,
    ),
  };
  assert.equal(D.diffManifest(flipPlusOutside, manifest).problems.length, 1);
  // Тот же флип на кадре настроек (логотип закрыт модалкой) —
  // красный: бюджета у кадра нет поименно.
  const settingsName = 'screen-settings-keys.png';
  const settingsBase = D.describe(encodePng(1008, 689), settingsName);
  const settingsFlip = { [settingsName]: D.describe(encodePng(1008, 689, flip), settingsName) };
  const settingsDiff = D.diffManifest(settingsFlip, { [settingsName]: settingsBase });
  assert.equal(settingsDiff.problems.length, 1);
  assert.match(settingsDiff.problems[0], /бюджета логотипа у кадра нет поименно/);
});
