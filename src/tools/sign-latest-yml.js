// sign-latest-yml.js — подпись OTA-канала Ed25519.
//
// Назначение (ночной анализ 11.12.2026, O1): latest.yml до сих пор
// НЕ подписан — единственная защита канала это sha512 из того же
// неподписанного файла (кто подменил latest.yml, подменит и sha512).
// Этот скрипт подписывает байты latest.yml приватным ключом Ed25519
// и пишет подпись (base64, одна строка) в latest.yml.sig рядом
// с latest.yml. Приложение (когда в него вшьют публичный ключ —
// см. ниже) сможет проверить подпись до скачивания установщика.
//
// КЛЮЧ — ТОЛЬКО ИЗ ОКРУЖЕНИЯ, НИКОГДА ИЗ РЕПОЗИТОРИЯ:
//   BLITZ_CHANNEL_SIGNING_KEY — PEM приватного ключа Ed25519,
//   задаётся как GitHub repo secret (Settings → Secrets and variables
//   → Actions → New repository secret, имя BLITZ_CHANNEL_SIGNING_KEY).
//   Скрипт НЕ читает ключ из файла, НЕ коммитит его, НЕ печатает
//   в лог (в логе — только публичный ключ и его fingerprint).
//   Без переменной окружения скрипт падает с exit 2 и явным
//   сообщением; шаг CI до вызова проверяет наличие секрета и
//   пропускает подпись с WARNING, а не роняет сборку.
//
// ПУБЛИЧНЫЙ КЛЮЧ (пара к секрету):
//   Публичная часть выводится в лог при каждой подписи — сверьте её
//   с эталоном перед первой публикацией канала с подписью. В приложение
//   публичный ключ вшит (src/main.js, LATEST_YML_PUBLIC_KEY_PEM, 2.2.6):
//   приложение проверяет подпись до скачивания обновления
//   (verifyChannelSignature, fail-closed). Секрет и вшитый ключ —
//   одна пара; при смене пары менять ОБА места.
//   Сгенерировать пару локально (один раз, вне репозитория):
//     openssl genpkey -algorithm ed25519 -out channel-signing-key.pem
//     openssl pkey -in channel-signing-key.pem -pubout -out public.pem
//   Приватный PEM — в секрет BLITZ_CHANNEL_SIGNING_KEY, публичный —
//   в LATEST_YML_PUBLIC_KEY_PEM. Приватный ключ НЕ хранить в репо.
//
// Использование:
//   BLITZ_CHANNEL_SIGNING_KEY="$(cat channel-signing-key.pem)" \
//     node src/tools/sign-latest-yml.js --latest-yml latest.yml \
//       --out latest.yml.sig [--key-env BLITZ_CHANNEL_SIGNING_KEY]
//
// Зависимостей нет (только встроенный node:crypto). Выход: 0 —
// подписано и самопроверено; 1 — ошибка подписи/самопроверки;
// 2 — нет ключа или неверные аргументы.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
// P3 QC 22 Dec 2026 15:17 CET: дата канала строгим разбором всех
// компонентов (час 24:00 раньше сдвигался в следующий день).
const { strictChannelDateMs } = require('./yaml-key230.cjs');

function arg(name) {
  const i = process.argv.indexOf(name);
  // P2 (g): флаг без значения НЕ должен «съедать» следующий флаг
  // (раньше `--out --key-env X` молча брало '--key-env' как путь).
  // Нет следующего токена или он сам флаг — значение не задано.
  if (i === -1 || i + 1 >= process.argv.length) return null;
  const next = process.argv[i + 1];
  if (next.startsWith('-')) return null;
  return next;
}

// LH19: строгая валидация CLI до --help: --bogus --help и дубли флагов
// не exit 0; help — только единственным аргументом.
{
  const knownFlags = ['--latest-yml', '--out', '--key-env'];
  const seenFlags = new Set();
  const argv = process.argv.slice(2);
  const helpOnly = argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h');
  if (!helpOnly) {
    for (let i = 0; i < argv.length; i++) {
      if (!knownFlags.includes(argv[i])) {
        console.error('ERROR: неизвестный аргумент ' + argv[i]);
        process.exit(2);
      }
      if (seenFlags.has(argv[i])) {
        console.error('ERROR: дублирующийся флаг ' + argv[i]);
        process.exit(2);
      }
      seenFlags.add(argv[i]);
      if (i + 1 >= argv.length || argv[i + 1].startsWith('-')) {
        console.error('ERROR: флаг ' + argv[i] + ' без значения');
        process.exit(2);
      }
      i++;
    }
  }
}
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(
    'usage: BLITZ_CHANNEL_SIGNING_KEY=<Ed25519 private key PEM> node sign-latest-yml.js ' +
      '[--latest-yml latest.yml] [--out latest.yml.sig] [--key-env BLITZ_CHANNEL_SIGNING_KEY]',
  );
  process.exit(0);
}

// BW-230 (зеркало web): лишние/неизвестные аргументы — ошибка, не молчание.
{
  const known = ['--latest-yml', '--out', '--key-env'];
  for (let i = 2; i < process.argv.length; i++) {
    if (known.includes(process.argv[i])) {
      i++;
      continue;
    }
    console.error('ERROR: неизвестный аргумент ' + process.argv[i]);
    process.exit(2);
  }
}
const latestYmlPath = arg('--latest-yml') || 'latest.yml';
const outPath = arg('--out') || latestYmlPath + '.sig'; // П29RX29-RX03: подпись рядом со входом (beta.yml -> beta.yml.sig), не latest.yml.sig в cwd
const keyEnv = arg('--key-env') || 'BLITZ_CHANNEL_SIGNING_KEY';
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) {
  console.error('ERROR: --key-env — не имя переменной окружения: ' + keyEnv);
  process.exit(2);
}
// CW19-230: подпись поверх входного latest.yml уничтожает канал.
{
  const samePath = path.resolve(latestYmlPath) === path.resolve(outPath);
  let sameFile = false;
  try {
    const a = fs.statSync(latestYmlPath);
    const b = fs.statSync(outPath);
    sameFile = a.dev === b.dev && a.ino === b.ino;
  } catch {
    sameFile = false; // одного из файлов нет — samePath выше достаточен
  }
  if (samePath || sameFile) {
    console.error('ERROR: --out совпадает с --latest-yml: подпись не должна перезаписывать канал');
    process.exit(2);
  }
}

const keyPem = process.env[keyEnv];
if (!keyPem) {
  console.error(
    `ERROR: переменная окружения ${keyEnv} не задана — приватный ключ Ed25519 для подписи канала не найден.\n` +
      `Добавьте секрет ${keyEnv} в репозиторий (Settings → Secrets and variables → Actions → New repository secret,\n` +
      `значение — PEM приватного ключа Ed25519). Ключ НЕЛЬЗЯ класть в репозиторий файлом — только секретом.`,
  );
  process.exit(2);
}

let privateKey;
try {
  privateKey = crypto.createPrivateKey(keyPem);
} catch (e) {
  console.error(`ERROR: ${keyEnv} — невалидный PEM приватного ключа: ${e.message}`);
  process.exit(2);
}
if (privateKey.asymmetricKeyType !== 'ed25519') {
  console.error(
    `ERROR: ${keyEnv} — ключ типа '${privateKey.asymmetricKeyType}', а нужен Ed25519. ` +
      `Сгенерируйте пару: openssl genpkey -algorithm ed25519 -out channel-signing-key.pem`,
  );
  process.exit(2);
}

if (!fs.existsSync(latestYmlPath)) {
  console.error(`ERROR: не найден ${latestYmlPath} — подписывать нечего`);
  process.exit(1);
}
const data = fs.readFileSync(latestYmlPath);
// CW20-230: подписываем только канал, который пройдёт verify: строгий
// semver (prerelease разрешён — beta), дубли ключей запрещены, url/path
// точно ассет этого репозитория и версии, sha512 строгий и совпадает в
// files[] и сверху, size/blockMapSize/releaseDate обязательны. Раньше
// подписывался чужой хост с дублями, который verify потом отвергал.
{
  const text = data.toString('utf8');
  const SEMVER_RE =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:alpha|beta|rc)\.(0|[1-9]\d*)))?$/;
  // П26DQ-SS03: канонический последний символ, как клиент (FS12-230):
  // неканонический sha512 канал подписывать нельзя — клиент его режет.
  const SHA512_RE = /^[A-Za-z0-9+/]{85}[AQgw]==$/;
  /* ПDH0529D16-VV07: ключ в кавычках/escape-форме ("version", "vers\u0069on", 'version') — тот же ключ YAML, что plain: дубли и allowlist считаются по нормализованному имени. */
  const decodeYamlKey = (token) => {
    const t = String(token || '');
    if (t.startsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
    if (!t.startsWith('"')) return t;
    const body = t.slice(1, -1);
    let out = '';
    for (let i = 0; i < body.length; i++) {
      if (body[i] !== '\\') {
        out += body[i];
        continue;
      }
      const e = body[++i];
      if (e === 'u') {
        out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16) || 0);
        i += 4;
      } else if (e === 'U') {
        const cpU = parseInt(body.slice(i + 1, i + 9), 16) || 0;
        out +=
          cpU <= 0x10ffff && !(cpU >= 0xd800 && cpU <= 0xdfff)
            ? String.fromCodePoint(cpU)
            : '\uFFFD'; /* П23EC232 */
        i += 8;
      } else if (e === 'x') {
        out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16) || 0);
        i += 2;
      } else out += { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e ?? '';
    }
    return out;
  };
  const KEY_TOKEN = "(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^']|'')*'|[A-Za-z][A-Za-z0-9]*)";
  const topKeys = [];
  const fileKeys = [];
  for (const line of text.split(/\r?\n/)) {
    // П26DQ-SS01: тег/якорь перед ключом — тот же ключ для дублей.
    const top = new RegExp('^(?:(?:!!?[^\\s]+|&[^\\s]+)\\s+){0,2}' + KEY_TOKEN + '\\s*:').exec(
      line,
    );
    if (top) topKeys.push(decodeYamlKey(top[1]));
    const inner = new RegExp('^\\s+-?\\s*' + KEY_TOKEN + '\\s*:').exec(line);
    if (inner && !top) fileKeys.push(decodeYamlKey(inner[1]));
  }
  const dup = (arr) => arr.find((k, i) => arr.indexOf(k) !== i);
  const version = (text.match(/^version:\s*(\S+)\s*$/m) ||
    [])[1]; /* DH0026D17-ZKZ02 версия только plain, как verify */
  const vm = SEMVER_RE.exec(version || '');
  const installerName = version ? 'BlitzStats-Setup-' + version + '.exe' : '';
  const expectedUrl =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v' +
    version +
    '/' +
    installerName;
  const url = (text.match(/^\s+-\s+url:\s*(\S+)\s*$/m) || [])[1];
  const pathVal = (text.match(/^path:\s*(\S+)\s*$/m) || [])[1];
  const shas = [...text.matchAll(/^\s*sha512:\s*(\S+)\s*$/gm)].map((m) => m[1]);
  const size = (text.match(/^\s+size:\s*(\d+)\s*$/m) || [])[1];
  const blockMapSize = (text.match(/^\s+blockMapSize:\s*(\d+)\s*$/m) || [])[1];
  const releaseDate = (text.match(/^releaseDate:\s*['"]?([^'"\s]+)['"]?\s*$/m) || [])[1];
  const staging = (text.match(
    /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:\s*(\S+)(?:\s+#.*)?\s*$/m,
  ) || [])[1]; // П26DQ-SS01 + ПDH0246D16-TX05 комментарий/кавычки не прячут staging
  const stagingPresent = /(?:^|[{,]\s*)['"]?stagingPercentag(?:e|\\u0065|\\x65)['"]?\s*:/im.test(
    text,
  );
  const allowedTop = new Set([
    'version',
    'stagingPercentage',
    'files',
    'path',
    'sha512',
    'releaseDate',
    'releaseNotes', // П23RN234 заметки канала подписываются вместе с манифестом
  ]);
  const allowedFile = new Set(['url', 'sha512', 'size', 'blockMapSize']);
  // Ф57-K: archived-заглушка не-Windows канала (latest-linux.yml /
  // latest-mac.yml / beta-linux.yml / beta-mac.yml) подписывается тем
  // же ключом, но только в канонической форме без payload: ровно
  // 'archived: true' + перевод строки. Любой payload рядом с archived
  // (version/files/url/.exe) — не заглушка, а живой канал, и он обязан
  // пройти полную проверку ниже (и упадёт на неизвестном ключе).
  const archivedStub = text === 'archived: true\n' || text === 'archived: true';
  const bad = archivedStub
    ? null
    : !text.trim()
      ? 'файл пуст'
      : dup(topKeys)
        ? 'duplicate ключ ' + dup(topKeys)
        : dup(fileKeys)
          ? 'duplicate ключ files[].' + dup(fileKeys)
          : topKeys.some((k) => !allowedTop.has(k))
            ? 'неизвестный ключ верхнего уровня'
            : fileKeys.some((k) => !allowedFile.has(k))
              ? 'неизвестный ключ files[]'
              : !vm ||
                  [vm[1], vm[2], vm[3]].some((n) => Number(n) > 65535) ||
                  // П28LK28-LN01: pre-номер ≤65535, как установщик.
                  (vm[4] || '').split('.').some((id) => /^\d+$/.test(id) && Number(id) > 65535)
                ? 'нет строгого version: X.Y.Z[-prerelease]'
                : url !== expectedUrl
                  ? 'files[].url не равен ассету репозитория ' + expectedUrl
                  : pathVal !== installerName
                    ? 'path не равен ' + installerName
                    : shas.length !== 2 || !SHA512_RE.test(shas[0]) || shas[0] !== shas[1]
                      ? 'sha512: нужны строгие совпадающие files[].sha512 и верхний'
                      : !size ||
                          !Number.isSafeInteger(Number(size)) ||
                          Number(size) <= 50_000_000 ||
                          Number(size) > 2_000_000_000 /* DH1146D16-ZCC08 как verify */
                        ? 'files[].size вне 50 МБ..2 ГБ установщика'
                        : !blockMapSize ||
                            !Number.isSafeInteger(Number(blockMapSize)) ||
                            Number(blockMapSize) <= 0 ||
                            Number(blockMapSize) > 16 * 1024 * 1024 /* DH1146D16-ZCC08 */
                          ? 'files[].blockMapSize вне 1..16 МБ'
                          : strictChannelDateMs(releaseDate) === null ||
                              strictChannelDateMs(releaseDate) >
                                Date.now() +
                                  24 *
                                    60 *
                                    60 *
                                    1000 /* DH0026D17-ZKZ02 дата из будущего, как verify */
                            ? 'нет валидного releaseDate'
                            : stagingPresent && staging === undefined
                              ? 'stagingPercentage в неподдерживаемой форме'
                              : staging !== undefined &&
                                  (!/^\d+$/.test(staging) || Number(staging) > 100)
                                ? 'stagingPercentage вне 0..100'
                                : !/^releaseNotes:\s*"(?:[^"\\]|\\.)+"\s*$/m.test(text) ||
                                    !JSON.parse(
                                      (text.match(/^releaseNotes:\s*("(?:[^"\\]|\\.)*")\s*$/m) ||
                                        [])[1] || '""',
                                    ).trim()
                                  ? 'нет непустых releaseNotes (П23SN234 заметки обязательны перед подписью)'
                                  : null;
  if (bad) {
    console.error('ERROR: ' + latestYmlPath + ' — не latest.yml канала: ' + bad);
    process.exit(1);
  }
}

// П26DU-TD06: производный публичный ключ сверяется с вшитым в
// приложение LATEST_YML_PUBLIC_KEY_PEM (main.js рядом с tools/) ДО
// подписи: ошибочный/ротированный секрет не даёт валидно выглядящую
// подпись, которую клиенты fail-closed отвергнут. Нет main.js или
// ключа в нём — отказ, не подпись вслепую.
{
  const mainPath = path.join(__dirname, '..', 'main.js');
  let embeddedPem = null;
  try {
    const mainText = fs.readFileSync(mainPath, 'utf8');
    const keyMatch = mainText.match(/const LATEST_YML_PUBLIC_KEY_PEM = '([^']+)'/);
    if (keyMatch) embeddedPem = keyMatch[1].replace(/\\n/g, '\n');
  } catch {
    embeddedPem = null;
  }
  if (!embeddedPem) {
    console.error(
      'ERROR: в ' +
        mainPath +
        ' не найден LATEST_YML_PUBLIC_KEY_PEM — подпись без сверки с вшитым ключом запрещена',
    );
    process.exit(1);
  }
  let embeddedDer;
  let derivedDer;
  try {
    embeddedDer = crypto.createPublicKey(embeddedPem).export({ type: 'spki', format: 'der' });
    derivedDer = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  } catch (e) {
    console.error('ERROR: сверка публичного ключа с вшитым не удалась: ' + e.message);
    process.exit(1);
  }
  if (!embeddedDer.equals(derivedDer)) {
    console.error(
      'ERROR: публичный ключ из ' +
        keyEnv +
        ' НЕ совпадает с вшитым LATEST_YML_PUBLIC_KEY_PEM — подпись чужим ключом запрещена, канал не подписан',
    );
    process.exit(1);
  }
}

// Ed25519: crypto.sign с algorithm=null (алгоритм — сам ключ).
let signature;
try {
  signature = crypto.sign(null, data, privateKey);
} catch (e) {
  console.error(`ERROR: подпись не удалась: ${e.message}`);
  process.exit(1);
}

// Самопроверка подписи производным публичным ключом — подписанный
// файл с битой подписью не должен уйти в канал.
const publicKey = crypto.createPublicKey(privateKey);
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
if (!crypto.verify(null, data, publicKey, signature)) {
  console.error('ERROR: самопроверка подписи НЕ прошла — подпись не записана');
  process.exit(1);
}

const writtenB64 = signature.toString('base64');
{
  // П28KA28-KL06 класс: непредсказуемый tmp + O_EXCL.
  const sigTmp = outPath + `.tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  fs.writeFileSync(sigTmp, writtenB64 + '\n', { flag: 'wx' });
  fs.renameSync(sigTmp, outPath);
}
// P2 (g): самопроверка должна проверять ЗАПИСАННЫЙ файл, а не только
// подпись в памяти — перечитываем с диска и сверяем байты и подпись.
// (До этого проверялся только `signature` до записи: битая запись на
// диск — оборванный файл, чужая кодировка — прошла бы незамеченной.)
let writtenSig;
try {
  const onDisk = fs.readFileSync(outPath, 'utf8').trim();
  if (onDisk !== writtenB64) {
    console.error(
      `ERROR: записанная подпись в ${outPath} НЕ совпадает с вычисленной — файл на диске отличается от подписи в памяти`,
    );
    process.exit(1);
  }
  writtenSig = Buffer.from(onDisk, 'base64');
} catch (e) {
  console.error(`ERROR: не удалось перечитать подпись из ${outPath}: ${e.message}`);
  process.exit(1);
}
if (!crypto.verify(null, data, publicKey, writtenSig)) {
  console.error('ERROR: самопроверка ЗАПИСАННОЙ подписи НЕ прошла — подпись на диске невалидна');
  process.exit(1);
}
console.log('OK: самопроверка записанного файла подписи прошла (перечитано с диска)');
const fingerprint = crypto
  .createHash('sha256')
  .update(publicKey.export({ type: 'spki', format: 'der' }))
  .digest('hex');
console.log(`OK: подписан ${latestYmlPath} (${data.length} байт) -> ${outPath}`);
console.log(
  `OK: самопроверка подписи прошла (Ed25519, sha256 fingerprint публичного ключа: ${fingerprint})`,
);
console.log(
  'Публичный ключ (сверьте с эталоном; он же — для LATEST_YML_PUBLIC_KEY_PEM в приложении):',
);
console.log(publicPem);
