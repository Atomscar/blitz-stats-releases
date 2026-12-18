'use strict';
/* Фаза 57 фронт J: verify-release-channel и wait-release-assets
 * требуют BlitzStats-Portable-<V>.exe обязательным ассетом Release,
 * а теговый build-release.yml собирал/заливал только Setup, blockmap
 * и Repair zip — verify падал на скачивании Portable (404).
 * Ремонт классом: build-release собирает Portable тем же
 * makensis-паттерном и заливает 4-м ассетом; списки ассетов поименно
 * согласованы (upload/create, verify-список, артефакт, аттестация,
 * чек-лист). В desktop-дереве build-release.yml нет (теговый релиз —
 * только зеркало канала), там тот же класс проверяется по
 * release-build.yml, который Portable собирает поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ASSETS = [
  'BlitzStats-Setup-',
  'BlitzStats-Setup-',
  'BlitzStats-Portable-',
  'BlitzStats-Repair-',
];

function assertAssetList(text, label) {
  for (const asset of new Set(ASSETS)) {
    assert.ok(text.includes(asset), label + ': нет ассета ' + asset);
  }
  assert.ok(text.includes('.exe.blockmap'), label + ': нет .exe.blockmap');
}

test('wait-release-assets требует 4 ассета поименно, включая Portable', () => {
  const wait = read(
    path.join(path.basename(path.join(__dirname, '..')), 'tools', 'wait-release-assets.js'),
  );
  assertAssetList(wait, 'wait-release-assets');
  assert.ok(
    wait.includes('Setup exe, blockmap, Portable exe и repair zip'),
    'wait-release-assets: текст ошибки не называет Portable',
  );
});

test('чек-лист релиза называет Portable поименно', () => {
  assert.ok(read('RELEASE-CHECKLIST.md').includes('Portable `.exe`'));
});

test('теговый build-release собирает и заливает Portable 4-м ассетом', (t) => {
  const wfPath = path.join(ROOT, '.github', 'workflows', 'build-release.yml');
  if (!fs.existsSync(wfPath)) {
    // Desktop-дерево: тегового workflow нет, Portable собирает
    // release-build.yml поименно (build:portable + артефакт).
    const rb = read(path.join('.github', 'workflows', 'release-build.yml'));
    assert.ok(rb.includes('npm run build:portable'), 'release-build: нет build:portable');
    assertAssetList(rb, 'release-build');
    return;
  }
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('makensis "-DVERSION=$V" portable.nsi'), 'нет makensis portable.nsi');
  assert.ok(wf.includes('makensis "-DVERSION=$V" installer.nsi'), 'нет makensis installer.nsi');
  const upload = wf.split('\n').find((l) => l.includes('gh release upload "v$V"'));
  assertAssetList(upload, 'gh release upload --clobber');
  assert.ok(upload.includes('--clobber'), 'upload без --clobber');
  const create = wf.split('\n').find((l) => l.trim().startsWith('"BlitzStats-Setup-$V.exe"'));
  assertAssetList(create, 'gh release create assets');
  const verifyList = wf.split('\n').find((l) => l.includes('for ASSET in'));
  assertAssetList(verifyList, 'verify-release asset-list');
  assert.ok(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: литерал GitHub Actions, не шаблон JS
    wf.includes('BlitzStats-Portable-${{ steps.ver.outputs.version }}.exe'),
    'нет Portable в артефакте/аттестации',
  );
  t.diagnostic('build-release: Portable собирается, заливается и проверяется поименно');
});
