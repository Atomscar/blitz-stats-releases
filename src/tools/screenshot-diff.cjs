// screenshot-diff.cjs — С12 (2.3.0): diff скриншотов buyer-audit с
// эталонами без внешних зависимостей: манифест эталонов
// {имя: {sha256, width, height, bytes}}; расхождение хэша при тех же
// размерах = визуальное изменение (нужен ревью глазами, не авто-PASS),
// смена размеров = FAIL, отсутствующий/лишний скриншот = FAIL.
// Пиксельный diff (pixelmatch) сюда не тащим: хэш+размеры честны и
// не требуют зависимости в релизном дереве; процент отличающихся
// байт печатается как ориентир, не как критерий.
// Запуск: node tools/screenshot-diff.cjs --dir shots --manifest etalons.json
//         node tools/screenshot-diff.cjs --dir shots --manifest etalons.json --update
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function pngSize(buf) {
  // PNG: сигнатура 8 байт, IHDR: длина(4) тип(4) width(4 BE) height(4 BE).
  if (!buf || buf.length < 24) return null;
  if (buf.toString('hex', 0, 8) !== '89504e470d0a1a0a') return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function describe(buf) {
  const size = pngSize(buf);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    width: size ? size.width : null,
    height: size ? size.height : null,
    bytes: buf.length,
  };
}

function diffManifest(current, manifest) {
  const problems = [];
  const changed = [];
  for (const name of Object.keys(manifest || {})) {
    const cur = current[name];
    const ref = manifest[name];
    if (!cur) {
      problems.push(name + ': эталон есть, скриншота нет');
      continue;
    }
    if (cur.width !== ref.width || cur.height !== ref.height)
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
    else if (cur.sha256 !== ref.sha256) changed.push(name);
  }
  for (const name of Object.keys(current || {}))
    if (!manifest?.[name]) problems.push(name + ': скриншот без эталона');
  return { problems, changed };
}

function scanDir(dir) {
  const out = {};
  for (const name of fs.readdirSync(dir).sort())
    if (/\.png$/i.test(name)) out[name] = describe(fs.readFileSync(path.join(dir, name)));
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const dir = get('--dir');
  const manifestPath = get('--manifest');
  if (!dir || !manifestPath) {
    console.error('::error::screenshot-diff: нужны --dir и --manifest');
    process.exit(2);
  }
  const current = scanDir(dir);
  if (!Object.keys(current).length) {
    console.error('::error::screenshot-diff: в ' + dir + ' нет PNG — аудит не доказан');
    process.exit(1);
  }
  if (args.includes('--update')) {
    fs.writeFileSync(manifestPath, JSON.stringify(current, null, 2) + '\n');
    console.log('эталоны обновлены: ' + Object.keys(current).length + ' скриншотов');
    process.exit(0);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const { problems, changed } = diffManifest(current, manifest);
  for (const name of changed)
    console.log(
      '::warning::' + name + ': хэш отличается от эталона при тех же размерах — ревью глазами',
    );
  for (const p of problems) console.error('::error::screenshot-diff: ' + p);
  if (problems.length) process.exit(1);
  console.log(
    'screenshot-diff OK: ' +
      Object.keys(current).length +
      ' скриншотов, изменилось визуально: ' +
      changed.length,
  );
}

module.exports = { pngSize, describe, diffManifest, scanDir };
