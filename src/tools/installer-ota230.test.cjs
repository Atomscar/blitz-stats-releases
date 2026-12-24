'use strict';
/* Пакет installer/OTA/зеркало 2.3.0: ПDIFFA2,A4,A5,A6,A9,A10,
 * ПDIFFC1, MAXC5, MAXC6 (NSIS-часть), ПСЕК6/7, ПSKILL5, ПОТ1.
 * Статика по installer.nsi desktop+зеркало и чистые функции;
 * живой Windows/ПК — отдельный остаток, здесь не имитируется. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const MIRROR = test.mirrorRoot(ROOT); // фаза32 H: в зеркале корень — само зеркало
const read = (p) => fs.readFileSync(p, 'utf8');
const installer = read(path.join(ROOT, 'installer.nsi'));
const portable = read(path.join(ROOT, 'portable.nsi'));
const main = read(path.join(SRC, 'main.js'));

test('зеркало installer/portable байт-в-байт как desktop', () => {
  // Ф56U: единственное законное различие деревьев — путь приложения:
  // зеркало src\, desktop src-build\ (фронт T требует именно так);
  // всё остальное обязано совпадать байт-в-байт.
  const fd = '$' + '{__FILEDIR__}';
  const normalize = (t) => t.split(`${fd}\\src-build\\`).join(`${fd}\\src\\`);
  for (const f of ['installer.nsi', 'portable.nsi']) {
    assert.equal(normalize(read(path.join(MIRROR, f))), normalize(read(path.join(ROOT, f))), f);
  }
});

test('ПDIFFA2: LangDLL список, cancel, реестр, un.onInit, страница лицензии', () => {
  assert.match(installer, /Push 1033[\s\S]*Push A[\s\S]*LangDLL::LangDialog/);
  assert.match(installer, /StrCmp \$LANGUAGE "cancel"/);
  assert.match(installer, /MUI_LANGDLL_REGISTRY_ROOT/);
  assert.match(installer, /Function un\.onInit[\s\S]*MUI_UNGETLANGUAGE/);
  // ПLIC-NSIS-230: NSIS читает UTF-16LE LICENSE-nsis.txt, не UTF-8 LICENSE
  // (кракозябры на ПК владельца 13 Dec 2026 при OTA 2.2.7 PRO→2.2.9).
  assert.match(installer, /^Unicode true$/m);
  assert.match(installer, /MUI_PAGE_LICENSE "\$\{__FILEDIR__\}\\LICENSE-nsis\.txt"/);
  assert.ok(fs.existsSync(path.join(ROOT, 'LICENSE')));
  assert.ok(fs.existsSync(path.join(MIRROR, 'LICENSE')));
  for (const root of [ROOT, MIRROR]) {
    const lic = fs.readFileSync(path.join(root, 'LICENSE-nsis.txt'));
    assert.deepEqual([...lic.subarray(0, 2)], [0xff, 0xfe], 'LICENSE-nsis.txt без UTF-16LE BOM');
    assert.equal(
      lic.subarray(2).toString('utf16le').replace(/\r\n/g, '\n'),
      fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'),
      'текст LICENSE-nsis.txt != LICENSE',
    );
  }
});

test('ПDIFFA4/A5/A6/A9/A10 + MAXC6 NSIS', () => {
  assert.match(
    installer,
    /SetShellVarContext current[\s\S]{0,600}\$\{If\} \$PrevDesktopShortcutUser == 1\s*\n\s*Delete "\$DESKTOP/,
  ); // П25CH-OY02+П23SC232 per-user при замене all-users или явном отказе
  assert.match(installer, /GetOptions\} \$R0 "\/D=" \$R1/);
  assert.match(installer, /\$CmdInstDirExplicit == 1[\s\S]*StrCpy \$INSTDIR \$CmdInstDir/);
  const ghost = installer.indexOf('DeleteRegKey HKCU "$' + '{UNINST_KEY}"');
  const downgrade = installer.indexOf('ReadRegStr $9 HKCU');
  assert.ok(ghost > 0 && ghost < downgrade, 'ghost cleanup до downgrade');
  assert.match(installer, /Function \.onVerifyInstDir[\s\S]*DetailPrint/);
  assert.match(installer, /MUI_DIRECTORYPAGE_TEXT_TOP/);
  assert.match(installer, /swap_rollback:[\s\S]*Delete "\$INSTDIR\\\.blitz-stats-backup"/);
  assert.match(installer, /^ManifestLongPathAware true$/m);
  assert.match(portable, /^ManifestLongPathAware true$/m);
  assert.match(portable, /\/D=путь portable сознательно НЕ поддерживает/);
});

test('ПDIFFC1: OTA-гейт платформы', () => {
  const { otaPlatformGate } = require(path.join(SRC, 'ota-max230.js'));
  assert.equal(otaPlatformGate('win32', false).enabled, true);
  assert.equal(otaPlatformGate('linux', false).enabled, false);
  assert.equal(otaPlatformGate('darwin', false).reason, 'platform-no-build');
  assert.equal(otaPlatformGate('linux', 'http://127.0.0.1:8080/feed').enabled, true); // ПDH1306D16-ZDC03 тестовый фид только loopback
  assert.equal(otaPlatformGate('linux', 'https://example.com/feed').enabled, false); // ПDH1306D16-ZDC03 чужой хост OTA вне Windows не включает
  assert.equal(otaPlatformGate('linux', 'http://user:pass@127.0.0.1/feed').enabled, false);
  assert.equal(otaPlatformGate('linux', '0').enabled, false);
  assert.equal(otaPlatformGate('linux', true).enabled, false);
  const { channelAssetMatchesVersion } = require(path.join(SRC, 'ota-max230.js'));
  assert.equal(
    channelAssetMatchesVersion(
      'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.1/BlitzStats-Setup-2.3.1.exe',
      '2.3.1+build',
    ),
    true,
  ); // ПDH1306D16-ZDC04
  assert.match(main, /otaPlatformGate\(process\.platform/);
});

test('MAXC5: system proxy + certificate-error честный отказ', () => {
  assert.match(main, /setProxy\(\{ mode: 'system' \}\)/);
  assert.match(main, /app\.on\('certificate-error'[\s\S]*callback\(false\)/);
  assert.doesNotMatch(main, /certificate-error'[\s\S]{0,600}callback\(true\)/);
});

test('ПСТ1: OCR utilityProcess фоновый приоритет, disk-cache, spellcheck off', () => {
  assert.match(main, /utilityProcess\.fork/);
  assert.match(
    main,
    /os\.setPriority\(child\.pid, os\.constants\.priority\.PRIORITY_BELOW_NORMAL\)/,
  );
  assert.match(main, /disk-cache-size/);
  assert.match(main, /spellcheck: false/);
});

test('ПСЕК6/ПSKILL5: fuses явный набор + readback mismatch', () => {
  const fuses = require(path.join(__dirname, 'set-fuses.js'));
  const { FuseV1Options } = require('@electron/fuses');
  assert.equal(fuses.FUSES[FuseV1Options.EnableEmbeddedAsarIntegrityValidation], false);
  assert.equal(fuses.FUSES[FuseV1Options.RunAsNode], false);
  const wire = {};
  for (const [k, v] of Object.entries(fuses.FUSES)) wire[k] = v ? 0x31 : 0x30;
  assert.deepEqual(fuses.fuseMismatches(wire), []);
  wire[FuseV1Options.RunAsNode] = 0x31;
  assert.ok(fuses.fuseMismatches(wire).length > 0, 'откаченный fuse = mismatch');
});

test('ПСЕК7: makensis <3.11 гейт в build-makensis', () => {
  const src = read(path.join(__dirname, 'build-makensis.cjs'));
  assert.match(src, /BLITZ_ALLOW_OLD_MAKENSIS/);
  assert.match(src, /ниже требуемых 3\.11/);
});

test('ПОТ1: замер пары, известные значения', () => {
  const { measurePair } = require(path.join(__dirname, 'ota-size-measure.cjs'));
  assert.deepEqual(measurePair(1000, 1100, 100), {
    oldSize: 1000,
    newSize: 1100,
    deltaBytes: 100,
    deltaPercent: 10,
    blockmapSize: 100,
    differentialWorthIt: true,
  });
  assert.equal(measurePair(1000, 900).differentialWorthIt, null);
  assert.throws(() => measurePair(0, 1));
});

test('prepackage --strict-skip: SKIP не зелёный', () => {
  const tool = path.join(__dirname, 'prepackage-check.cjs');
  let out = '';
  try {
    out = execFileSync(process.execPath, [tool, '--strict-skip', '--no-biome', __filename], {
      encoding: 'utf8',
    });
    assert.fail('strict-skip обязан падать на SKIP');
  } catch (e) {
    out = String(e.stdout || '');
    assert.equal(e.status, 1);
  }
  assert.match(out, /\[SKIP\] (registry-proof|manual-checklist)/);
  assert.match(out, /strict-skip/);
});

test('П23LG234 диалог языка пропускается при живом сохранённом языке', () => {
  const check = (nsi) => {
    const seg = nsi.slice(nsi.indexOf('ReadRegStr $LANGUAGE'), nsi.indexOf('LangDLL::LangDialog'));
    assert.ok(seg.includes('П23LG234'), 'нет условия пропуска диалога поименно');
    for (const id of ['1049', '1033', '1058'])
      assert.ok(seg.includes('$LANGUAGE == ' + id), 'нет допустимого языка ' + id);
    assert.ok(seg.includes('Goto langdll_skip'), 'нет пропуска диалога при сохранённом языке');
    return true;
  };
  assert.equal(check(installer), true);
  // Seeded: безусловный диалог без условия сохранённого языка красный.
  assert.throws(() => check(installer.replace('Goto langdll_skip', 'Nop')), /пропуска диалога/);
  // Портативная версия диалога языка не показывает вовсе.
  assert.ok(!portable.includes('LangDLL::LangDialog'), 'portable без LangDialog');
});

test('П23SC234 владение ярлыком по цели, ручной ярлык не уничтожается (QC 16:44)', () => {
  const check = (text) => {
    assert.match(text, /StrCpy \$ShortcutTargetOk 1/, 'проба цели ставит владение');
    assert.match(text, /\$ForeignDesktopAll != 1/, 'чужой all-users ярлык не перезаписывается');
    assert.match(text, /\$ForeignStartAll != 1/, 'чужой ярлык Пуск не перезаписывается');
    assert.match(
      text,
      /\$\{If\} \$PrevDesktopShortcutUser == 1\s*\n\s*Delete "\$DESKTOP/,
      'per-user удаляется только свой по цели',
    );
    assert.ok(
      !/IfFileExists "\$DESKTOP\\\$\{APPNAME\}\.lnk" 0 \+2\s*\n\s*StrCpy \$PrevDesktopShortcut 1/.test(
        text,
      ),
      'владение по одному имени файла запрещено',
    );
  };
  check(installer);
  assert.throws(
    () => check(installer.replaceAll('$ForeignDesktopAll != 1', '$ForeignDesktopAll == 1')),
    /чужой all-users/,
  );
});
