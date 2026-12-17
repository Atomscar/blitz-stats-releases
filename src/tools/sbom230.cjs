// sbom230.cjs — ПSKILL9-230 (2.3.0): SBOM (CycloneDX) из package-lock
// и его проверка перед переключением канала. В CI SBOM генерирует
// anchore/sbom-action и аттестует actions/attest-* в av-release-gate;
// этот инструмент — локальный детерминированный генератор/верификатор
// того же формата (proof без сети) и привязка SBOM к хэшу установщика.
// Канал здесь не переключается, публикаций нет.
//
// CLI:
//   node tools/sbom230.cjs generate [--lock package-lock.json]
//        [--subject <installer.exe>] [--out sbom.cdx.json]
//   node tools/sbom230.cjs verify --sbom sbom.cdx.json
//        [--subject <installer.exe>]
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// package-lock v3: packages {"": root, "node_modules/x": {...}}.
// Компоненты — только реальные пакеты с версией; integrity из lock
// кладётся как хэш SHA-512 (base64 -> hex), если разбирается.
function componentsFromLock(lock) {
  const pkgs = (lock && lock.packages) || {};
  const out = [];
  for (const [key, info] of Object.entries(pkgs)) {
    if (!key || !info || !info.version) continue;
    const name = key.replace(/^.*node_modules\//, '');
    const comp = {
      type: 'library',
      name,
      version: String(info.version),
      purl: 'pkg:npm/' + name.replace('@', '%40') + '@' + info.version,
    };
    if (typeof info.integrity === 'string' && info.integrity.startsWith('sha512-')) {
      comp.hashes = [
        {
          alg: 'SHA-512',
          content: Buffer.from(info.integrity.slice('sha512-'.length), 'base64').toString('hex'),
        },
      ];
    }
    if (info.license) comp.licenses = [{ license: { name: String(info.license) } }];
    out.push(comp);
  }
  out.sort((a, b) => (a.name + '@' + a.version).localeCompare(b.name + '@' + b.version));
  return out;
}

function buildSbom(lock, opts) {
  const o = opts || {};
  const root = (lock && lock.packages && lock.packages['']) || {};
  const metadata = {
    timestamp: o.timestamp || new Date().toISOString(),
    tools: [{ vendor: 'Blitz Stats', name: 'sbom230', version: '1' }],
    component: {
      type: 'application',
      name: root.name || (lock && lock.name) || 'blitz-stats',
      version: root.version || (lock && lock.version) || '0.0.0',
    },
  };
  if (o.subjectSha256) {
    metadata.component.hashes = [{ alg: 'SHA-256', content: o.subjectSha256 }];
    metadata.properties = [
      { name: 'blitz:subject', value: o.subjectName || 'installer' },
      { name: 'blitz:subject-sha256', value: o.subjectSha256 },
    ];
  }
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: 'urn:uuid:' + crypto.randomUUID(),
    version: 1,
    metadata,
    components: componentsFromLock(lock),
  };
}

// Проверка SBOM: формат, компоненты с версиями, привязка к subject.
// Битый/пустой SBOM = FAIL, а не «SBOM есть».
function verifySbom(sbom, opts) {
  const o = opts || {};
  const problems = [];
  if (!sbom || sbom.bomFormat !== 'CycloneDX') problems.push('не CycloneDX SBOM');
  const comps = sbom && Array.isArray(sbom.components) ? sbom.components : [];
  if (!comps.length) problems.push('SBOM без компонентов');
  for (const c of comps) {
    if (!c.name || !c.version) problems.push('компонент без name/version: ' + JSON.stringify(c));
    // TRC338-P9C-1: purl обязан сходиться с name/version компонента;
    // подменённая версия при старом purl — внутренне противоречивый
    // SBOM, а не «SBOM есть» (проверка перед переключением канала).
    if (c.name && c.version && c.purl) {
      const expected = 'pkg:npm/' + String(c.name).replace('@', '%40') + '@' + c.version;
      if (c.purl !== expected) {
        problems.push('purl не сходится с name/version: ' + c.name + '@' + c.version);
      }
    }
  }
  const names = comps.map((c) => c.name);
  for (const must of o.mustInclude || []) {
    if (!names.includes(must)) problems.push('в SBOM нет обязательного компонента ' + must);
  }
  if (o.subjectSha256) {
    const props = (sbom && sbom.metadata && sbom.metadata.properties) || [];
    const bound = props.find((p) => p.name === 'blitz:subject-sha256');
    if (!bound) problems.push('SBOM не привязан к хэшу установщика');
    else if (bound.value !== o.subjectSha256) {
      problems.push('хэш установщика в SBOM не совпадает с файлом');
    }
  }
  return { ok: problems.length === 0, problems, components: comps.length };
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
}

function main() {
  const argv = process.argv.slice(2);
  const subject = argValue(argv, '--subject');
  const subjectSha256 = subject ? sha256File(subject) : null;
  if (argv[0] === 'generate') {
    const lockFile = argValue(argv, '--lock') || path.join(__dirname, '..', 'package-lock.json');
    const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    const sbom = buildSbom(lock, {
      subjectSha256,
      subjectName: subject ? path.basename(subject) : null,
    });
    const out = argValue(argv, '--out');
    const text = JSON.stringify(sbom, null, 2) + '\n';
    if (out) fs.writeFileSync(out, text);
    else process.stdout.write(text);
    console.error('[SBOM] компонентов=' + sbom.components.length + (out ? ' -> ' + out : ''));
    return;
  }
  if (argv[0] === 'verify') {
    const sbomFile = argValue(argv, '--sbom');
    if (!sbomFile) throw new Error('verify требует --sbom');
    const sbom = JSON.parse(fs.readFileSync(sbomFile, 'utf8'));
    const v = verifySbom(sbom, {
      subjectSha256,
      mustInclude: argv.includes('--must-runtime') ? ['electron-updater', 'tesseract.js'] : [],
    });
    console.log(JSON.stringify(v, null, 2));
    if (!v.ok) process.exitCode = 1;
    return;
  }
  console.log('node tools/sbom230.cjs generate|verify [--subject file] [--out f] [--sbom f]');
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('[SBOM] FAIL: ' + err.message);
    process.exitCode = 1;
  }
}

module.exports = { componentsFromLock, buildSbom, verifySbom, sha256File };
