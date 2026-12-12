// Генерация beta.yml из latest.yml релиза (п.64). Бета-версия обязана
// быть prerelease (x.y.z-beta.N): иначе beta-канал раздаст stable и
// sticky-логика клиента потеряет смысл. Подпись — sign-latest-yml.js
// тем же секретом, что latest.yml. Канал в прод переключает только
// workflow beta-channel.yml вручную владельцем/релизом.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
function makeBetaYml(latestText, betaVersion) {
  if (!/^\d+\.\d+\.\d+-[0-9A-Za-z.-]+$/.test(betaVersion || '')) {
    throw new Error(
      'бета-версия должна быть prerelease вида 2.2.8-beta.1, получено: ' + betaVersion,
    );
  }
  if (!/^version:/m.test(latestText)) throw new Error('в latest.yml нет version:');
  if (!/files:/.test(latestText) || !/url: https:\/\//.test(latestText)) {
    throw new Error('в latest.yml нет files[].url полным https URL');
  }
  // ПКАНАЛ230: ассет тоже бета — url/path переписываются на бета-версию
  // (раньше beta.yml указывал на stable-ассет с чужим номером внутри).
  const stableVersion = (latestText.match(/^version:\s*(\S+)\s*$/m) || [])[1];
  if (!stableVersion || !/^\d+\.\d+\.\d+$/.test(stableVersion)) {
    throw new Error('в latest.yml нет semver version:');
  }
  return latestText
    .split(stableVersion)
    .join(betaVersion)
    .replace(/^version:.*$/m, 'version: ' + betaVersion);
}
if (require.main === module) {
  const src = process.argv[2];
  const version = process.argv[3];
  if (!src || !version) {
    console.error('Использование: node make-beta-yml.cjs <latest.yml> <x.y.z-beta.N>');
    process.exit(2);
  }
  const out = makeBetaYml(fs.readFileSync(src, 'utf8'), version);
  const dst = path.join(path.dirname(src), 'beta.yml');
  fs.writeFileSync(dst, out);
  console.log('beta.yml создан:', dst, 'версия', version);
}
module.exports = { makeBetaYml: makeBetaYml };
