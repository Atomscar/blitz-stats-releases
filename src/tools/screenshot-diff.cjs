// screenshot-diff.cjs — С12 (2.3.0): diff скриншотов buyer-audit с
// эталонами без внешних зависимостей: манифест эталонов
// {имя: {sha256, maskedSha256, masks, width, height, bytes}}.
// Фаза 55 фронт A: эталоны ПО РАННЕРАМ, не единый манифест. Buyer #44:
// тот же .exe и свежий профиль дали 1008x689 на windows-2022 и
// 1008x681 на windows-2025 (дефолтное окно 1120x780 клампится в
// workArea, рамка/рабочая область у раннеров разные) — единый
// манифест детерминированно ронял вторую ногу по размеру, хотя
// дефекта продукта нет. Фиксировать размер окна аудита не стали:
// это маскировало бы дефолтную геометрию покупателя и требовало
// продуктового кода ради CI. Вместо этого каждый раннер сверяется
// со СВОИМ манифестом tools/buyer-audit-etalons-<runner>.json, а
// размерное расхождение внутри раннера по-прежнему FAIL поименно.
// Фаза 55 фронт C: маскирование времени. На всех 30 тематических
// кадрах buyer #44 видны часы («проверено: 06:17:29», «данные
// сервера: … (только что)», «данные от 06:17») и обратный отсчёт
// «Обновить (1 с)» — точный sha256 следующий прогон не повторит
// никогда. Поэтому манифест хранит maskedSha256: хэш декодированных
// пикселей, где поименные области времени (masksFor ниже, узкие
// прямоугольники, не весь кадр) занулены. Изменение только внутри
// масок = зелёно (maskedOnly), изменение вне масок = FAIL поименно
// (раньше хэш-расхождение было только warning — детектор усилен,
// не ослаблен). Кадр без maskedSha256 в эталоне или не декодируемый
// PNG при изменившемся хэше = FAIL поименно: отнести изменение к
// времени нельзя, тихий PASS запрещён.
// 01-after-clicks из эталонов ИСКЛЮЧЁН поименно (EXCLUDED_ETALONS):
// inventory кликает в том числе переключатель языка (кадр смешанно-
// язычный) и плашка приветствия на windows-2025 есть, на
// windows-2022 нет — состояние после кликов недетерминированно
// между раннерами. Стабилизировать язык/плашку перед кадром было бы
// маскировкой реального состояния после кликов; снимок по-прежнему
// снимается в артефакт и проверяется аудитом (оверлеи, dead), но
// эталоном не является и в кандидат-манифест не пишется.
// Запуск: node tools/screenshot-diff.cjs --dir shots --runner windows-2022
//         node tools/screenshot-diff.cjs --dir shots --manifest etalons.json
//         node tools/screenshot-diff.cjs --dir shots --manifest cand.json --update
// --update с --runner запрещён: эталоны фиксирует только
// buyer-audit-etalons-accept.cjs после ревью скриншотов глазами.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Канонический список раннеров buyer-audit (матрица workflow).
// Новый раннер = новая строка здесь + свой манифест эталонов;
// неизвестный раннер — отказ поименно, не молчаливый единый эталон.
const ETALON_RUNNERS = ['windows-2022', 'windows-2025'];

// Поименные исключения из эталонов с причиной (Ф55 фронт C).
// Исключённый снимок в манифесте = FAIL, в каталоге снимков =
// информация поименно, не «скриншот без эталона».
const EXCLUDED_ETALONS = Object.freeze({
  '01-after-clicks.png':
    'состояние после inventory недетерминированно: клики меняют язык ' +
    '(смешанный язык кадра), плашка приветствия между раннерами ' +
    'появляется не всегда (buyer #44: windows-2025 есть, windows-2022 нет)',
});

// Поименные динамические области времени тематических кадров.
// Координаты абсолютные, от левого верхнего угла: шапка и баннеры
// привязаны к верху окна, разница высоты раннеров (689/681) уходит
// в низ кадра; размерное расхождение внутри раннера ловится раньше
// масок. Прямоугольники перемерены по кадрам buyer #46/#47 (1008 px
// ширина, фаза 55 фронт I): маски фронта C были сдвинуты на
// +50..+100 px от фактических цифр (checked 365 вместо 319,
// server 585 вместо 486, freshness x103..161 при цифрах
// 104..138, countdown y182 при кнопке y201..237) — цифры
// частично вне масок. Плюс пропорциональные цифры сдвигали
// суффикс строки («07:11» уже «07:21»: весь хвост баннера и
// #refreshMeta уезжал на ~3 px) — продукт получил tabular-nums
// на #refreshMeta/#freshnessBanner, суффикс неподвижен, маски
// снова только на цифрах. Обратный отсчёт в кнопке «Обновить
// (N с)», два времени строки #refreshMeta и «данные от HH:MM»
// баннера свежести. На
// «Играх» строки периода/#refreshMeta нет, баннер свежести выше —
// своя координата той же поименной области. Маски только у
// screen-*-theme-*.png: на 00/настройках часов в кадре нет
// (ревью buyer #44), там любое изменение пикселей — вне масок.
function masksFor(name) {
  const m = /^screen-(main|vehicles|session|progress|games)-theme-[a-z]+\.png$/.exec(
    String(name || ''),
  );
  if (!m) return [];
  const countdown = { name: 'refresh-countdown', x: 888, y: 204, width: 76, height: 30 };
  if (m[1] === 'games')
    return [countdown, { name: 'freshness-data-clock', x: 98, y: 458, width: 50, height: 20 }];
  return [
    countdown,
    { name: 'refresh-meta-checked-clock', x: 312, y: 424, width: 72, height: 20 },
    { name: 'refresh-meta-server-clock-and-age', x: 480, y: 424, width: 152, height: 20 },
    { name: 'freshness-data-clock', x: 98, y: 546, width: 50, height: 20 },
  ];
}

// Фаза 55 фронт I: сериализация манифеста в biome-формате.
// JSON.stringify(...,2) пишет masks многострочно, biome format
// хочет короткий массив в одну строку — Security #326 и Code
// quality #45 краснели ровно на двух манифестах эталонов
// (error:format=2 при потолке 0). Генератор и accept пишут
// только через formatManifest, baseline не поднят.
function formatManifest(manifest) {
  return (
    JSON.stringify(manifest, null, 2).replace(
      /^(\s*)"masks": \[\n\s*([^\]]*?)\n\s*\]/gm,
      (all, indent, inner) => {
        const line =
          indent +
          '"masks": [' +
          inner
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
            .join(', ') +
          '],';
        // Biome сворачивает массив, только если строка влезает
        // в ширину 80: 2 маски игр — да, 4 маски остальных — нет.
        return line.length <= 80 ? line.slice(0, -1) : all;
      },
    ) + '\n'
  );
}

function etalonManifestName(runner) {
  return ETALON_RUNNERS.includes(runner) ? 'buyer-audit-etalons-' + runner + '.json' : null;
}

function etalonManifestPath(runner, dir) {
  const name = etalonManifestName(runner);
  return name ? path.join(dir || __dirname, name) : null;
}

function pngSize(buf) {
  // PNG: сигнатура 8 байт, IHDR: длина(4) тип(4) width(4 BE) height(4 BE).
  if (!buf || buf.length < 24) return null;
  if (buf.toString('hex', 0, 8) !== '89504e470d0a1a0a') return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// Декодер PNG без зависимостей: 8 бит, colorType 0/2/3/4/6,
// без интерлейса (такие PNG пишет захват Electron/Chromium:
// buyer #44 — 8-bit RGB). Неподдерживаемый/битый PNG = null,
// вызывающий обязан назвать это проблемой, не PASS-ом.
// Возвращает {width, height, rgba} — канонические RGBA-пиксели.
function decodePng(buf) {
  const size = pngSize(buf);
  if (!size?.width || !size.height) return null;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 1;
  let palette = null;
  const idat = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (data.length < len) return null;
    if (type === 'IHDR' && len >= 13) {
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (bitDepth !== 8 || !channels || interlace !== 0 || !idat.length) return null;
  if (colorType === 3 && !palette) return null;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat));
  } catch {
    return null;
  }
  const { width, height } = size;
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;
  // Unfilter: None/Sub/Up/Average/Paeth по спецификации PNG.
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? out[i - channels] : 0;
      const up = prev ? prev[i] : 0;
      const upLeft = prev && i >= channels ? prev[i - channels] : 0;
      let v = row[i];
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        v += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) return null;
      out[i] = v & 0xff;
    }
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    const d = i * 4;
    if (colorType === 0) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s];
      rgba[d + 3] = 255;
    } else if (colorType === 2) {
      rgba[d] = px[s];
      rgba[d + 1] = px[s + 1];
      rgba[d + 2] = px[s + 2];
      rgba[d + 3] = 255;
    } else if (colorType === 3) {
      const p = px[s] * 3;
      if (p + 2 >= palette.length) return null;
      rgba[d] = palette[p];
      rgba[d + 1] = palette[p + 1];
      rgba[d + 2] = palette[p + 2];
      rgba[d + 3] = 255;
    } else if (colorType === 4) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s];
      rgba[d + 3] = px[s + 1];
    } else {
      rgba[d] = px[s];
      rgba[d + 1] = px[s + 1];
      rgba[d + 2] = px[s + 2];
      rgba[d + 3] = px[s + 3];
    }
  }
  return { width, height, rgba };
}

// Хэш пикселей с зануленными поименными масками времени.
// Размер входит в хэш: maskedSha256 разных размеров не совпадёт
// даже при одинаковом верхе кадра.
function maskedSha256(buf, name) {
  const img = decodePng(buf);
  if (!img) return null;
  const rgba = Buffer.from(img.rgba);
  for (const mask of masksFor(name)) {
    const x0 = Math.max(0, mask.x);
    const y0 = Math.max(0, mask.y);
    const x1 = Math.min(img.width, mask.x + mask.width);
    const y1 = Math.min(img.height, mask.y + mask.height);
    for (let y = y0; y < y1; y++) rgba.fill(0, (y * img.width + x0) * 4, (y * img.width + x1) * 4);
  }
  const hash = crypto.createHash('sha256');
  hash.update(img.width + 'x' + img.height + '\n');
  hash.update(rgba);
  return hash.digest('hex');
}

function describe(buf, name) {
  const size = pngSize(buf);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    maskedSha256: maskedSha256(buf, name),
    masks: masksFor(name).map((mask) => mask.name),
    width: size ? size.width : null,
    height: size ? size.height : null,
    bytes: buf.length,
  };
}

function diffManifest(current, manifest) {
  const problems = [];
  const changed = [];
  const maskedOnly = [];
  const excluded = [];
  for (const name of Object.keys(manifest || {})) {
    const cur = current[name];
    const ref = manifest[name];
    if (EXCLUDED_ETALONS[name]) {
      problems.push(
        name +
          ': исключён из эталонов поименно (' +
          EXCLUDED_ETALONS[name] +
          '), в манифесте быть не должен',
      );
      continue;
    }
    if (!cur) {
      problems.push(name + ': эталон есть, скриншота нет');
      continue;
    }
    if (cur.width !== ref.width || cur.height !== ref.height) {
      problems.push(
        name +
          ': размеры ' +
          cur.width +
          'x' +
          cur.height +
          ' != эталон ' +
          ref.width +
          'x' +
          ref.height,
      );
      continue;
    }
    if (cur.sha256 === ref.sha256) continue;
    if (cur.maskedSha256 && ref.maskedSha256 && cur.maskedSha256 === ref.maskedSha256) {
      // Изменилось только внутри поименных областей времени.
      maskedOnly.push(name);
      continue;
    }
    changed.push(name);
    if (!cur.maskedSha256 || !ref.maskedSha256)
      problems.push(
        name +
          ': хэш изменился, но maskedSha256 отсутствует (' +
          (!ref.maskedSha256
            ? 'эталон без масок времени, перепринять после ревью'
            : 'PNG не декодируется') +
          ') — изменение нельзя отнести к времени',
      );
    else
      problems.push(
        name +
          ': изменение вне масок времени (' +
          (masksFor(name)
            .map((mask) => mask.name)
            .join(', ') || 'масок у кадра нет') +
          ') — ревью глазами и перепринятие эталона, не авто-PASS',
      );
  }
  for (const name of Object.keys(current || {})) {
    if (EXCLUDED_ETALONS[name]) {
      if (!excluded.includes(name)) excluded.push(name);
      continue;
    }
    if (!manifest?.[name]) problems.push(name + ': скриншот без эталона');
  }
  return { problems, changed, maskedOnly, excluded };
}

function scanDir(dir) {
  const out = {};
  for (const name of fs.readdirSync(dir).sort())
    if (/\.png$/i.test(name)) out[name] = describe(fs.readFileSync(path.join(dir, name)), name);
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const dir = get('--dir');
  const runner = get('--runner');
  let manifestPath = get('--manifest');
  if (runner && manifestPath) {
    console.error('::error::screenshot-diff: --runner и --manifest вместе нельзя — неоднозначно');
    process.exit(2);
  }
  if (runner) {
    manifestPath = etalonManifestPath(runner);
    if (!manifestPath) {
      console.error(
        '::error::screenshot-diff: неизвестный раннер ' +
          runner +
          ' (известны: ' +
          ETALON_RUNNERS.join(', ') +
          ') — эталона для него нет',
      );
      process.exit(2);
    }
    if (args.includes('--update')) {
      console.error(
        '::error::screenshot-diff: --update с --runner запрещён — эталоны ' +
          runner +
          ' фиксирует buyer-audit-etalons-accept.cjs после ревью скриншотов',
      );
      process.exit(2);
    }
  }
  if (!dir || !manifestPath) {
    console.error('::error::screenshot-diff: нужны --dir и --runner (или --manifest)');
    process.exit(2);
  }
  const current = scanDir(dir);
  if (!Object.keys(current).length) {
    console.error('::error::screenshot-diff: в ' + dir + ' нет PNG — аудит не доказан');
    process.exit(1);
  }
  if (args.includes('--update')) {
    const candidate = {};
    for (const name of Object.keys(current)) {
      if (EXCLUDED_ETALONS[name]) {
        console.log(name + ': исключён из кандидат-манифеста поименно — ' + EXCLUDED_ETALONS[name]);
        continue;
      }
      candidate[name] = current[name];
    }
    fs.writeFileSync(manifestPath, formatManifest(candidate));
    console.log('эталоны обновлены: ' + Object.keys(candidate).length + ' скриншотов');
    process.exit(0);
  }
  if (!fs.existsSync(manifestPath)) {
    console.error(
      '::error::screenshot-diff: манифест эталонов не закоммичен: ' +
        manifestPath +
        (runner ? ' (раннер ' + runner + ')' : '') +
        ' — diff не выполнен',
    );
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const { problems, changed, maskedOnly, excluded } = diffManifest(current, manifest);
  for (const name of maskedOnly)
    console.log(name + ': изменилось только время внутри поименных масок — зелёно');
  for (const name of excluded)
    console.log(name + ': исключён из эталонов поименно — ' + EXCLUDED_ETALONS[name]);
  for (const p of problems)
    console.error('::error::screenshot-diff' + (runner ? ' [' + runner + ']' : '') + ': ' + p);
  if (problems.length) process.exit(1);
  console.log(
    'screenshot-diff OK' +
      (runner ? ' [' + runner + ']' : '') +
      ': ' +
      Object.keys(manifest).length +
      ' эталонов, изменилось вне масок времени: ' +
      changed.length +
      ', только время: ' +
      maskedOnly.length +
      ', исключено поименно: ' +
      excluded.length,
  );
}

module.exports = {
  pngSize,
  decodePng,
  masksFor,
  maskedSha256,
  describe,
  diffManifest,
  scanDir,
  ETALON_RUNNERS,
  EXCLUDED_ETALONS,
  etalonManifestName,
  etalonManifestPath,
  formatManifest,
};
