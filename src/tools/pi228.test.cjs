// ПИ 2.2.8: установщик и логотип везде (EMBERCHARGE emblem).
// Сторож находок глубокого анализа 12 Dec 08:26 CET: полный набор
// размеров ICO, прозрачность, DPI-манифест, NOSTRETCH, пути portable,
// брендинг всех экранов и ярлыков. Ассеты генерирует
// tools/make-installer-assets.py — тест проверяет результат, не процесс.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(__dirname, '..', 'assets');
const ROOT = path.join(__dirname, '..', '..');
const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

function icoEntries() {
  const d = fs.readFileSync(path.join(ASSETS, 'icon.ico'));
  assert.equal(d.readUInt16LE(0), 0);
  assert.equal(d.readUInt16LE(2), 1);
  const n = d.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 16;
    const size = d[e] === 0 ? 256 : d[e];
    const len = d.readUInt32LE(e + 8);
    const off = d.readUInt32LE(e + 12);
    out.push({
      size,
      height: d[e + 1] === 0 ? 256 : d[e + 1],
      bpp: d.readUInt16LE(e + 6),
      data: d.subarray(off, off + len),
    });
  }
  return out;
}

function pngSize(buf) {
  assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colorType: buf[25] };
}

test('ПИ icon.ico: полный набор 16/20/24/32/40/48/64/128/256, квадрат, 32bpp', () => {
  const entries = icoEntries();
  assert.deepEqual(
    entries.map((e) => e.size).sort((a, b) => a - b),
    [16, 20, 24, 32, 40, 48, 64, 128, 256],
  );
  for (const e of entries) {
    assert.equal(e.height, e.size);
    assert.equal(e.bpp, 32);
    const png = pngSize(e.data);
    assert.equal(png.w, e.size);
    assert.equal(png.h, e.size);
    assert.equal(png.colorType, 6, 'RGBA: прозрачный фон, не чёрный квадрат');
  }
});

test('ПИ icon.png/logo.png/tray-icon.png: эмблема с альфой, размеры честные', () => {
  for (const [name, size] of [
    ['icon.png', 512],
    ['logo.png', 512],
    ['tray-icon.png', 32],
  ]) {
    const png = pngSize(fs.readFileSync(path.join(ASSETS, name)));
    assert.equal(png.w, size, name);
    assert.equal(png.h, size, name);
    assert.equal(png.colorType, 6, name + ' RGBA');
  }
});

test('ПИ BMP установщика: точные размеры MUI 164x314 и 150x57, 24bpp', () => {
  for (const [name, w, h] of [
    ['install-welcome.bmp', 164, 314],
    ['install-header.bmp', 150, 57],
  ]) {
    const d = fs.readFileSync(path.join(ASSETS, name));
    assert.equal(d.subarray(0, 2).toString('latin1'), 'BM', name);
    assert.equal(d.readInt32LE(18), w, name);
    assert.equal(Math.abs(d.readInt32LE(22)), h, name);
    assert.equal(d.readUInt16LE(28), 24, name);
  }
});

test('ПИ installer.nsi: DPI, без NOSTRETCH, брендинг всех экранов и деинсталлятора', () => {
  assert.match(installer, /^ManifestDPIAware true$/m);
  assert.doesNotMatch(installer, /MUI_HEADERIMAGE_BITMAP_NOSTRETCH/);
  for (const needle of [
    'MUI_ICON',
    'MUI_UNINSTALLICON',
    'MUI_WELCOMEFINISHPAGE_BITMAP',
    'MUI_UNWELCOMEFINISHPAGE_BITMAP',
    'MUI_HEADERIMAGE_BITMAP',
    'MUI_HEADERIMAGE_UNBITMAP',
    'MUI_PAGE_WELCOME',
    'MUI_PAGE_DIRECTORY',
    'MUI_PAGE_INSTFILES',
    'MUI_PAGE_FINISH',
    'MUI_UNPAGE_CONFIRM',
    'MUI_UNPAGE_INSTFILES',
    'MUI_UNPAGE_FINISH',
  ])
    assert.ok(installer.includes(needle), needle);
  assert.match(installer, /Icon "\$\{__FILEDIR__\}[^"]*icon\.ico"/);
  assert.match(installer, /UninstallIcon "\$\{__FILEDIR__\}[^"]*icon\.ico"/);
});

test('ПИ ярлыки: пересоздание, иконка icon.ico везде, включая «Удалить»', () => {
  for (const needle of [
    'Delete "$DESKTOP\\$' + '{APPNAME}.lnk"',
    'CreateShortcut "$DESKTOP\\$' +
      '{APPNAME}.lnk" "$INSTDIR\\$' +
      '{APPNAME}.exe" "$PrevDesktopShortcutArgs" "$INSTDIR\\icon.ico" 0', // Ф31: аргументы сохранены
    'CreateShortcut "$SMPROGRAMS\\$' +
      '{APPNAME}\\$' +
      '{APPNAME}.lnk" "$INSTDIR\\$' +
      '{APPNAME}.exe" "$PrevStartShortcutArgs" "$INSTDIR\\icon.ico" 0',
    'CreateShortcut "$SMPROGRAMS\\$' +
      '{APPNAME}\\$(MsgUninstallLnk).lnk" "$INSTDIR\\Uninstall.exe" "" "$INSTDIR\\icon.ico" 0', // FH06: ярлык по языку MUI
    'WriteRegStr HKLM "$' + '{UNINST_KEY}" "DisplayIcon" "$INSTDIR\\icon.ico"',
    'SHChangeNotify',
  ])
    assert.ok(installer.includes(needle), needle);
});

test('ПИ portable.nsi: абсолютные пути, иконка, защита запущенного экземпляра', () => {
  assert.match(portable, /Icon "\$\{__FILEDIR__\}[^"]*icon\.ico"/);
  assert.match(portable, /File \/r .*win-unpacked/); // Ф31: исключения маркеров
  assert.doesNotMatch(portable, /"(src|src-build)\/assets/);
  assert.match(portable, /FindWindow \$0 "" "Blitz Stats"/);
});

test('ПИ приложение: трей — медальон, окна — icon.ico, пакет покрывает ассеты', () => {
  assert.ok(main.includes("'assets', 'tray-icon.png'"));
  assert.ok((main.match(/'assets', 'icon\.ico'/g) || []).length >= 3, 'главное окно/виджет/попап');
  assert.equal(pkg.build.win.icon, 'assets/icon.ico');
  assert.ok(
    pkg.build.files.includes('assets/**/*'),
    'новые ассеты в пакете и манифесте целостности',
  );
});
