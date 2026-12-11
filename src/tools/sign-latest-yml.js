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
'use strict';
const fs = require('fs');
const crypto = require('crypto');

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

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(
    'usage: BLITZ_CHANNEL_SIGNING_KEY=<Ed25519 private key PEM> node sign-latest-yml.js ' +
      '[--latest-yml latest.yml] [--out latest.yml.sig] [--key-env BLITZ_CHANNEL_SIGNING_KEY]',
  );
  process.exit(0);
}

const latestYmlPath = arg('--latest-yml') || 'latest.yml';
const outPath = arg('--out') || 'latest.yml.sig';
const keyEnv = arg('--key-env') || 'BLITZ_CHANNEL_SIGNING_KEY';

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
fs.writeFileSync(outPath, writtenB64 + '\n');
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
