// tier-xi-images230.test.cjs — фронт AH: картинки XI-танков (скриншот
// владельца 14 Dec 2026 16:13 CET). Официальных изображений XI в WG API
// до выхода Update 2.0 нет, чужие ассеты не копируем: собственные
// плашки exe+web байт-в-байт, честная подпись, приоритет big/<id>.webp.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const M = require('../tier-xi230.js');
const T = require('../renderer/tank-image230.js');

const EXE_XI = path.join(__dirname, '..', 'assets', 'offline', 'tanks', 'xi');
const WEB_ROOT = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const WEB_XI = path.join(WEB_ROOT, 'assets', 'tanks', 'xi');

// Проверка плашки: своя, без скриптов/внешних ссылок, с честной подписью.
function plateOk(svg, name) {
  return (
    typeof svg === 'string' &&
    svg.includes('<svg') &&
    svg.includes(name) &&
    svg.includes('своя плашка Blitz Stats') &&
    svg.includes('официальная картинка — после выхода Update 2.0') &&
    !/<script|https?:\/\/|href=|url\(http/i.test(svg.replace('http://www.w3.org/2000/svg', ''))
  );
}

test('AH: 9 плашек XI в exe и web, байт-в-байт, честная подпись', () => {
  assert.equal(M.TIER_XI_TANKS.length, 9);
  for (const tank of M.TIER_XI_TANKS) {
    const img = M.tierXiImage(tank.name);
    assert.equal(img.official, false, tank.name);
    assert.equal(img.slug, tank.slug);
    const exe = fs.readFileSync(path.join(EXE_XI, tank.slug + '.svg'));
    const web = fs.readFileSync(path.join(WEB_XI, tank.slug + '.svg'));
    assert.equal(
      crypto.createHash('sha256').update(exe).digest('hex'),
      crypto.createHash('sha256').update(web).digest('hex'),
      tank.slug,
    );
    assert.ok(plateOk(exe.toString('utf8'), tank.name), tank.slug);
    const row = M.tierXiRow({ name: tank.name }, {});
    assert.equal(row.image, img.exe);
    assert.match(row.imageCaption, /своя плашка.*официальная картинка — после выхода/);
  }
  // Лишних/чужих файлов в папках XI нет.
  const want = M.TIER_XI_TANKS.map((t) => t.slug + '.svg').sort();
  assert.deepEqual(fs.readdirSync(EXE_XI).sort(), want);
  assert.deepEqual(fs.readdirSync(WEB_XI).sort(), want);
});

test('AH: написания со скриншота владельца находят плашку', () => {
  for (const [alias, slug] of [
    ['AS-XX40T', 'as-xx-40t'],
    ['HO-RI4', 'ho-ri-4'],
    ['TASCHENRATTE', 'taschenratte'],
    ['HIRSCHKÄFER', 'hirschkafer'],
    ['XM69 HACKER', 'xm69-hacker'],
    ['КР-1', 'kr-1'],
    ['BZ-79', 'bz-79'],
    ['BLACK ROCK', 'black-rock'],
    ['ОБЪЕКТ 432У', 'object-432u'],
  ]) {
    assert.equal(M.tierXiImage(alias)?.slug, slug, alias);
    assert.equal(T.resolveTankImage({ name: alias }).src.endsWith('xi/' + slug + '.svg'), true);
  }
  assert.equal(M.tierXiImage('ИС-7'), null);
  assert.equal(T.resolveTankImage({ name: 'ИС-7' }).kind, 'fallback');
});

test('AH: с реальным id приоритет официальной картинке big/<id>.webp', () => {
  // П28NG28DH-NG03: big побеждает, когда id в известном списке файлов;
  // без списка (и с пустым) — плашка, а не отсутствующий файл.
  const withId = T.resolveTankImage(
    { name: 'BZ-79', tankId: 12345 },
    { knownIds: new Set([12345]) },
  );
  assert.equal(withId.src, '../assets/offline/tanks/big/12345.webp');
  assert.equal(
    T.resolveTankImage({ name: 'BZ-79', tankId: 12345 }).src,
    '../assets/offline/tanks/xi/bz-79.svg',
  );
  assert.equal(withId.caption, '');
  // Файла id в комплекте нет — плашка XI, а не «?».
  const missing = T.resolveTankImage({ name: 'BZ-79', tankId: 12345 }, { knownIds: new Set() });
  assert.equal(missing.src, '../assets/offline/tanks/xi/bz-79.svg');
  assert.match(missing.caption, /своя плашка/);
  // Web-база даёт web-путь той же плашки.
  const web = T.resolveTankImage({ name: 'Black Rock' }, { base: T.WEB_BASE });
  assert.equal(web.src, 'assets/tanks/xi/black-rock.svg');
});

test('AH: web index.html отдаёт те же плашки XI без id', () => {
  const index = fs.readFileSync(path.join(WEB_ROOT, 'index.html'), 'utf8');
  // П26EL-VC07/П27GL-XL02: известный id — рендер, иначе xiFirst-плашка,
  // неизвестный id без плашки — TANK_PLACEHOLDER без 404.
  assert.match(index, /KNOWN_TANK_IDS_WEB\.has\(tid\).*BLITZ_ICON_BIG\(tid\)/);
  assert.match(index, /const xiFirst = xiPlateSrc\(r\);[\s\S]{0,200}if\(xiFirst\) return xiFirst;/);
  assert.match(index, /if\(tid\) return TANK_PLACEHOLDER;/);
  for (const tank of M.TIER_XI_TANKS) assert.ok(index.includes("'" + tank.slug + "'"), tank.slug);
});

test('AH seeded negative: чужая/скриптовая/без подписи плашка отвергается', () => {
  const good = fs.readFileSync(path.join(EXE_XI, 'bz-79.svg'), 'utf8');
  assert.equal(plateOk(good, 'BZ-79'), true);
  // Подсаженные дефекты обязаны краснеть, а не проходить молча.
  assert.equal(
    plateOk(good.replaceAll('своя плашка Blitz Stats', 'официальный рендер'), 'BZ-79'),
    false,
  );
  assert.equal(plateOk(good + '<script>alert(1)</script>', 'BZ-79'), false);
  assert.equal(plateOk(good.replaceAll('BZ-79', 'Чужой танк'), 'BZ-79'), false);
  assert.equal(
    plateOk(good.replace('</svg>', '<image href="https://example.com/x.png"/></svg>'), 'BZ-79'),
    false,
  );
  assert.equal(fs.existsSync(path.join(EXE_XI, 'seeded-missing.svg')), false);
});
