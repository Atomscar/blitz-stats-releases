'use strict';
// av-gate232.cjs — вердикты гейта репутации (ремонт класса «гейт
// обещает шаг, который сам не проверяет», контроль качества
// 21 Dec 2026 23:13 CET). Чистые функции + CLI, fail-closed:
// нет входа / битый вход / пустой скан = FAIL, не PASS.
// CLI:
//   node tools/av-gate232.cjs vt <vt.json> [nowEpoch]
//   node tools/av-gate232.cjs submission <setupId> <portableId> <setupResult> <portableResult> [version] [setupSubmittedAt] [portableSubmittedAt]
//   node tools/av-gate232.cjs defender <clean|skip|detect|missing> [причина пропуска]
//   node tools/av-gate232.cjs channel <evidence.json> <version> <setupSha256> <portableSha256> <repairSha256>
//   node tools/av-gate232.cjs publish <evidence.json> <version> <setupFile> <portableFile> <repairFile>
//   node tools/av-gate232.cjs evidence <gateEvidenceDir> <version> <setupId> <portableId> <setupResult> <portableResult> <out.json>
//   node tools/av-gate232.cjs hashes <sha256.txt> <version>
//   node tools/av-gate232.cjs channel-list <evidence.json> <version> <sha256.txt>
// Контроль качества 22 Dec 2026 02:37 CET (P2 до канала): evidence
// обязано нести вердикт VirusTotal и дату скана по КАЖДОМУ файлу
// (setup/portable/repair) со свежестью, ID отправок Setup и Portable
// обязаны различаться поименно, пропуск Defender — только код из
// allowlist DEFENDER_SKIP_REASONS, не произвольный текст.
// Контроль качества 22 Dec 2026 09:53 CET (P2 до канала): гейт
// проверял квитанцию отправки в Microsoft, а не результат.
// Результат Microsoft по Setup и Portable поименно обязателен из
// закрытого списка clean|detect|pending и несётся в evidence
// рядом с ID и привязкой к SHA-256 файла; pending — честное
// ожидание ответа Microsoft, не провал владельца, но канал до
// чистого результата по обоим файлам не переключается, детект —
// стоп до разбора.
// Контроль качества 22 Dec 2026 12:15 CET (P3): сборка evidence
// не требовала разных SHA-256 у Setup, Portable и ремонтного
// архива, а сверка хэша ответа VirusTotal была условной — проба с
// одним хэшем на три файла и ответом без собственного sha256
// собрала evidence «в порядке». Теперь одинаковые хэши любых двух
// файлов и ответ VirusTotal без собственного sha256 или с
// несовпадающим отклоняются поименно и в сборке, и в проверке
// канала (publish идёт через неё же).
// Контроль качества 22 Dec 2026 13:05 CET (P3): список хэшей
// читался по номерам строк, имена файлов в строках игнорировались
// — переставленные строки Setup и Portable собирали зелёное
// evidence, где ID и результат Microsoft Setup лежали на хэше
// Portable и наоборот, а проверка канала теми же номерами строк
// расхождения не видела. Теперь каждая строка обязана называть
// ожидаемый файл поименно на своём месте: перестановка, чужое
// имя, дубль и пропуск красные поименно в сборке и в проверке.
// Контроль качества 22 Dec 2026 15:59 CET (P3): проверка ID
// отправки отклоняла только пустое, пробелы, подчёркивания и
// длину короче четырёх — заглушки TODO, test, 1234, abcd, none,
// null, xxxx, четыре дефиса и подчёркивания с буквой зеленили
// гейт. Настоящий ID портала Microsoft — UUID 8-4-4-4-12
// шестнадцатеричных символов (в дереве: ID Portable 2.3.2 в
// publish-channel-232-owner-override.yml). Теперь формат
// обязателен поименно, однотипный UUID из одного-двух символов
// тоже заглушка. Один валидатор на все пути: submission,
// сборка evidence, channel, channel-list и publish.
// Контроль качества 22 Dec 2026 17:47 CET (P3, остаток от
// 08:19 CET): тонкий скан VirusTotal зеленил гейт — один чистый
// движок при 69 type-unsupported давал зелёный вердикт при общем
// счёте 1, минимального числа чистых движков не было, а
// неподдерживающие тип файла в итог не входили и тонкость скана в
// доказательстве не была видна. Теперь поименный минимум
// VT_MIN_CLEAN_ENGINES чистых движков обязателен, type-unsupported
// входит в общее число движков и называется в проблеме поименно;
// обычный скан из десятков движков остаётся зелёным. Один
// vtVerdict на все пути: CLI vt, сборка evidence, channel,
// channel-list и publish.
// Контроль качества 22 Dec 2026 16:49 CET (P3): проверка смотрела
// только форму и число разных символов — канонический пример UUID
// из документации, та же пара с последней цифрой счётчика,
// нулевые версия и вариант и последовательные UUID зеленили
// гейт. Теперь поименный список канонических примеров запрещён,
// версия UUID допустима только 1–8, вариант только 8/9/a/b,
// последовательные значения и пары-счётчики красные поименно;
// настоящий ID портала из дерева (Portable 2.3.2, версия 4,
// вариант 9) остаётся зелёным.
// Контроль качества 23 Dec 2026 05:38 CET (P3): хэши доказательства
// в верхнем регистре ложно краснили ручной путь восемью проблемами,
// аргумент канала в верхнем регистре — тремя, хотя байты те же.
// Регистр записи хэша не файл: нормализация одним каноном на всех
// сравнениях инструмента поименно — evidence, аргументы канала,
// привязки Microsoft и VirusTotal, сборка evidence.
// Контроль качества 24 Dec 2026 06:49 CET (P3, П24AB234):
// заявленная дата подачи известной заявки Microsoft не сверялась
// со списком известных заявок — известные заявки 2.3.3 с заявленной
// свежей датой подачи зеленили гейт за свою версию, а через 40 суток
// свежая заявленная дата обходила границу давности 30 суток.
// Теперь заявленная дата подачи известной заявки обязана совпадать
// с известной датой подачи поименно (тот же момент в другой зоне —
// тот же момент), отсутствие даты у известной заявки тоже красное.
// Один knownSubmittedAtProblem через submissionVerdict на все пути:
// submission, сборка evidence (в памяти и из каталога), channel,
// channel-list и publish. У известной заявки без записанной даты
// подачи (Portable 2.3.2) дата не выдумывается.
// Контроль качества 24 Dec 2026 06:54 CET (P3, П24AC234, кандидаты
// незаписанного среза 06:49 CET): лишняя и неизвестная категории
// VirusTotal с пятью детектами игнорировались — vtVerdict смотрел
// только известные ключи, — а список хэшей с одинаковым SHA-256
// установщика и переносной сборки был зелёным: distinctHashProblems
// стоял в channel и сборке evidence, но не в parseHashList, поэтому
// CLI hashes печатал дубли как честные хэши. Теперь категории
// VirusTotal — закрытый список поименно (семь категорий и
// type-unsupported), любой другой ключ красный поименно, а
// parseHashList отклоняет одинаковые хэши любых двух файлов тем же
// distinctHashProblems. Один vtVerdict и один parseHashList на все
// пути: vt, сборка evidence (в памяти и из каталога), channel,
// channel-list, hashes и publish.
// Контроль качества 24 Dec 2026 09:04 CET (P3, П24AS234): у
// статистики VirusTotal был минимум чистых движков, но не было
// верхней границы — миллион чистых движков при нуле детектов и
// дробная дата скана с половиной секунды зеленили гейт, хотя у
// службы около 70 движков и дата отдаётся целыми секундами.
// Теперь суммарное число движков ограничено поименно сверху
// (VT_MAX_ENGINES), дробная дата скана красная поименно. Тем же
// пакетом наблюдение того же среза: имя файла в списке хэшей в
// нижнем регистре было ложно-красным — файловая система Windows
// регистр имени не различает, поэтому имя сверяется без регистра
// при точном хэше, точной позиции строки и точной версии в имени;
// привязка хэша к файлу от этого не слабеет (два ожидаемых имени
// различаются не только регистром и на Windows сосуществовать как
// разные файлы не могут).
// publish — ручной путь публикации канала: хэши считаются от самих
// публикуемых файлов, а не берутся у вызывающего (иначе evidence
// сверялось бы само с собой). Без зелёного evidence той же версии и
// тех же файлов — exit 1, канал руками не переключать.
const fs = require('node:fs');
const crypto = require('node:crypto');

const VT_CATEGORIES = [
  'malicious',
  'suspicious',
  'timeout',
  'confirmed-timeout',
  'failure',
  'undetected',
  'harmless',
];
const VT_BLOCKING = ['malicious', 'suspicious', 'timeout', 'confirmed-timeout', 'failure'];
// П24AC234: закрытый список категорий поименно — всё, что служба
// назвала вне него (лишняя, неизвестная, вариант регистра известной),
// гейт не игнорирует: детекты в чужой категории не прячутся.
const VT_ALLOWED_CATEGORIES = [...VT_CATEGORIES, 'type-unsupported'];
// Минимум чистых движков поименно (17:47 CET): настоящий скан
// исполняемого файла или архива у VirusTotal даёт десятки
// движков (фикстура обычного скана в тестах — 65 чистых), 40 —
// большинство из ~70 движков службы с запасом на
// type-unsupported, но не «один движок сказал чисто».
const VT_MIN_CLEAN_ENGINES = 40;
// Верхняя граница суммарного числа движков поименно (П24AS234):
// у VirusTotal около 70 движков, 200 — запас почти втрое на рост
// службы и type-unsupported, но миллион чистых движков — не
// настоящий ответ службы, а выдуманная или повреждённая
// статистика, и гейт её не зеленит.
const VT_MAX_ENGINES = 200;
const VT_MAX_AGE_SEC = 30 * 24 * 3600;
const VT_CLOCK_SKEW_SEC = 300;

// Канон записи SHA-256 (05:38 CET): регистр не значим, сравнение
// только нормализованных значений.
function normHash(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function vtVerdict(payload, nowEpoch) {
  const problems = [];
  const attrs = payload?.data?.attributes;
  const stats = attrs?.last_analysis_stats;
  if (!stats || typeof stats !== 'object') {
    return { ok: false, problems: ['нет last_analysis_stats'] };
  }
  // 13:54 CET: движки считаются целыми — дробная категория
  // (undetected 0,5) зеленила гейт чистым счётом в полдвижка.
  for (const key of VT_CATEGORIES) {
    if (!Number.isInteger(stats[key]) || stats[key] < 0) {
      problems.push(`категория ${key} отсутствует или не целое неотрицательное число движков`);
    }
  }
  if (
    stats['type-unsupported'] !== undefined &&
    (!Number.isInteger(stats['type-unsupported']) || stats['type-unsupported'] < 0)
  ) {
    problems.push('категория type-unsupported не целое неотрицательное число движков');
  }
  // П24AC234: ключ вне закрытого списка красный поименно при любом
  // значении, включая ноль и вариант регистра известной категории:
  // гейт не решает за службу, что чужая категория безопасна.
  for (const key of Object.keys(stats)) {
    if (VT_ALLOWED_CATEGORIES.includes(key)) continue;
    const shown = [...key]
      .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? '?' : ch))
      .join('')
      .slice(0, 64);
    const count = Number.isFinite(stats[key]) ? `=${stats[key]}` : '';
    problems.push(
      `неизвестная категория VirusTotal «${shown}»${count} не из закрытого списка ` +
        `(${VT_ALLOWED_CATEGORIES.join(', ')}) — детекты вне известных категорий не игнорируются`,
    );
  }
  if (problems.length) return { ok: false, problems };
  // Пустой и тонкий скан (17:47 CET): чистых вердиктов меньше
  // поименного минимума — это не доказательство чистоты, а его
  // отсутствие. type-unsupported входит в общее число движков:
  // тонкость скана обязана быть видна в итоге, а не прятаться.
  const clean = stats.harmless + stats.undetected;
  const unsupported = stats['type-unsupported'] || 0;
  const total = VT_CATEGORIES.reduce((sum, key) => sum + stats[key], unsupported);
  if (total > VT_MAX_ENGINES) {
    problems.push(
      `нереальная статистика VirusTotal: всего движков ${total}, максимум ${VT_MAX_ENGINES} ` +
        `(у службы около 70 движков, type-unsupported ${unsupported}) — ` +
        'такое значение не настоящий ответ службы',
    );
  }
  if (clean < VT_MIN_CLEAN_ENGINES) {
    problems.push(
      `тонкий скан VirusTotal: чистых вердиктов ${clean}, минимум ${VT_MIN_CLEAN_ENGINES} ` +
        `чистых движков, всего движков ${total} (type-unsupported ${unsupported})`,
    );
  }
  for (const key of VT_BLOCKING) {
    if (stats[key] > 0) problems.push(`VirusTotal ${key}=${stats[key]}`);
  }
  // 12:15 CET: ответ без собственного sha256 не доказательство —
  // вердикт обязан называть файл своим содержимым, не именем файла.
  if (!/^[0-9a-f]{64}$/i.test(String(attrs.sha256 || ''))) {
    problems.push('ответ VirusTotal без собственного sha256');
  }
  const date = attrs.last_analysis_date;
  const now = Number(nowEpoch) || Math.floor(Date.now() / 1000);
  if (typeof date !== 'number' || !Number.isFinite(date) || date <= 0) {
    problems.push('нет даты скана last_analysis_date');
  } else if (!Number.isInteger(date)) {
    // П24AS234: служба отдаёт дату скана целыми секундами epoch;
    // дробная секунда — не настоящий ответ службы.
    problems.push(
      `дата скана last_analysis_date=${date} дробная — служба отдаёт целые секунды поименно`,
    );
  } else if (date > now + VT_CLOCK_SKEW_SEC) {
    problems.push(`дата скана в будущем: last_analysis_date=${date}, now=${now}`);
  } else if (now - date > VT_MAX_AGE_SEC) {
    problems.push(`скан старше 30 дней: last_analysis_date=${date}, now=${now}`);
  }
  return { ok: problems.length === 0, problems, clean, total, unsupported };
}

// Формат настоящего ID отправки портала Microsoft: UUID
// 8-4-4-4-12 шестнадцатеричных символов, регистр не важен.
// Всё остальное — заглушка или скопированный пример, а не
// доказательство отправки (15:59 CET).
const MICROSOFT_SUBMISSION_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Канонические примеры UUID из документации и стандартов
// поименно (16:49 CET): скопированный пример формой не отличается
// от настоящего ID, поэтому запрещён списком, а не эвристикой.
// RFC 4122/9562: пример, nil, max и пространства имён DNS/URL/
// OID/X.500; остальные — примеры из документации и учебников.
const CANONICAL_EXAMPLE_UUIDS = new Set([
  '123e4567-e89b-12d3-a456-426614174000',
  '550e8400-e29b-41d4-a716-446655440000',
  '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
  '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
  '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  '11111111-2222-3333-4444-555555555555',
  '12345678-1234-1234-1234-123456789abc',
  'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
]);
// Самая длинная серия в hex-строке с шагом step между соседями
// (0 — одинаковые символы, 1 — возрастание, -1 — убывание).
function longestHexRun(hex, step) {
  let best = 1;
  let run = 1;
  for (let i = 1; i < hex.length; i++) {
    run = parseInt(hex[i], 16) - parseInt(hex[i - 1], 16) === step ? run + 1 : 1;
    if (run > best) best = run;
  }
  return best;
}
// П23MS234 известные ID заявок прошлых версий поименно: гейт не
// зеленит скопированный ID прошлой версии за новую и перестановку
// известных ID между Setup и Portable. Список пополняется при
// каждой новой подаче (чеклист docs/wdsi-checklist-230.md).
const KNOWN_PAST_SUBMISSION_IDS = new Map([
  // П23KP234 (QC 06:04 CET 24 Dec 2026): настоящий ID Portable
  // 2.3.2 из дерева тестов гейта; хэш и дата подачи в дереве не
  // названы, поэтому запись без них — сверка по хэшу для неё не
  // выдумывается (см. guard ниже), а версия и вид файла названы.
  ['ceead783-00be-4834-91db-054e652a6718', { version: '2.3.2', kind: 'Portable' }],
  [
    '1d414b18-2a8b-45e1-ae12-61561cf0ba38',
    {
      version: '2.3.3',
      kind: 'Setup',
      sha256: '1d3a6997a9639170126254052b66eaf599b1e634b69da5804903fd8b6bb0c1d4',
      submittedAt: '2026-12-22T21:06:29+01:00',
    },
  ],
  [
    'bc769b43-faec-4a40-b929-867444c0a7de',
    {
      version: '2.3.3',
      kind: 'Portable',
      sha256: '52dbe06cfa57f96ad4fcf6d0d7d3b95c93b3874a1e25137d9a32651a0ab56ed3',
      submittedAt: '2026-12-22T21:09:56+01:00',
    },
  ],
]);
// П24AB234 (QC 06:49 CET 24 Dec 2026): заявленная дата подачи
// известной заявки сверяется с известной датой подачи поименно по
// моменту времени, а не по записи: тот же момент в другой зоне —
// честная запись, свежая дата известную заявку не омолаживает.
function knownSubmittedAtProblem(label, value, claimedSubmittedAt) {
  const known = KNOWN_PAST_SUBMISSION_IDS.get(
    String(value || '')
      .trim()
      .toLowerCase(),
  );
  if (!known?.submittedAt) return null;
  const claimed = strictIsoEpoch(claimedSubmittedAt);
  if (claimed != null && claimed === strictIsoEpoch(known.submittedAt)) return null;
  return (
    `дата подачи известной заявки Microsoft ${label} версии ${known.version} ` +
    'не совпадает с известной датой подачи поименно: заявлена ' +
    `«${String(claimedSubmittedAt || '').trim() || 'нет'}», известная подача ` +
    `${known.submittedAt} — свежая дата известную заявку не омолаживает ` +
    'и границу давности 30 суток не обходит (П24AB234)'
  );
}
function submissionIdProblem(label, value, gateVersion, sha256) {
  // П23KH234 известная заявка привязана к хэшу
  const id = String(value || '').trim();
  if (!id) return `нет идентификатора отправки в Microsoft для ${label}`;
  if (/\s/.test(id)) return `идентификатор отправки для ${label} содержит пробелы`;
  if (!MICROSOFT_SUBMISSION_ID_RE.test(id)) {
    return (
      `идентификатор отправки для ${label} «${id.slice(0, 64)}» не похож на настоящий ` +
      'ID портала Microsoft (UUID 8-4-4-4-12 шестнадцатеричных символов) — ' +
      'заглушка гейт не зеленит'
    );
  }
  const lower = id.toLowerCase();
  const knownPast = KNOWN_PAST_SUBMISSION_IDS.get(lower);
  if (knownPast && String(gateVersion || '') !== knownPast.version) {
    return (
      `идентификатор отправки для ${label} «${id}» — известная заявка ` +
      `${knownPast.kind} версии ${knownPast.version}, а не новая отправка` +
      (gateVersion ? ` за версию ${gateVersion}` : '') +
      ': ID прошлой версии гейт не зеленит, дубль не подавать'
    );
  }
  // П23KP234: хэш сверяется только когда он записан в списке
  // поименно; у Portable 2.3.2 хэша в дереве нет, и отсутствие
  // записи не должно ложно краснить её собственную версию.
  if (knownPast?.sha256 && sha256 && String(sha256).trim().toLowerCase() !== knownPast.sha256) {
    return `известная заявка ${label} версии ${knownPast.version} подавалась по другому SHA-256 — пересборка старыми заявками гейт не зеленит (П23KH234)`;
  }
  if (knownPast && knownPast.kind !== label) {
    return (
      `идентификатор отправки для ${label} «${id}» — известная заявка ` +
      `${knownPast.kind} версии ${knownPast.version}: ID Setup и Portable переставлены`
    );
  }
  if (CANONICAL_EXAMPLE_UUIDS.has(lower)) {
    return (
      `идентификатор отправки для ${label} «${id}» — канонический пример UUID ` +
      'из документации, а не ID портала Microsoft'
    );
  }
  // UUID из одного-двух разных символов (нули, aaaa…, abab…) —
  // однотипная заглушка в правильной форме, не ID портала.
  const hex = lower.replaceAll('-', '');
  if (new Set(hex).size <= 2) {
    return (
      `идентификатор отправки для ${label} «${id}» однотипный ` +
      '(один-два повторяющихся символа) — заглушка, а не ID портала Microsoft'
    );
  }
  // Версия и вариант по RFC 9562 (16:49 CET): версия 1–8, вариант
  // 8/9/a/b. Нулевые и прочие значения портал не выдаёт — это
  // набранное вручную значение счётчика, а не ID отправки.
  const version = hex[12];
  if (!'12345678'.includes(version)) {
    return (
      `идентификатор отправки для ${label} «${id}»: версия UUID «${version}» ` +
      'недопустима (допустимы 1–8) — не ID портала Microsoft'
    );
  }
  const variant = hex[16];
  if (!'89ab'.includes(variant)) {
    return (
      `идентификатор отправки для ${label} «${id}»: вариант UUID «${variant}» ` +
      'недопустим (допустимы 8, 9, a, b) — не ID портала Microsoft'
    );
  }
  // Последовательное значение счётчика в правильной форме:
  // длинная серия одинаковых символов (00000000-0000-4000-8000-
  // 000000000001) или возрастающая/убывающая последовательность.
  // У случайного ID портала таких серий не бывает.
  if (longestHexRun(hex, 0) >= 10) {
    return (
      `идентификатор отправки для ${label} «${id}» последовательный ` +
      '(длинная серия одинаковых символов, значение счётчика) — не ID портала Microsoft'
    );
  }
  if (longestHexRun(hex, 1) >= 10 || longestHexRun(hex, -1) >= 10) {
    return (
      `идентификатор отправки для ${label} «${id}» последовательный ` +
      '(возрастающая или убывающая последовательность символов) — не ID портала Microsoft'
    );
  }
  return null;
}

// Пара-счётчик (16:49 CET, хвост — П23KP234): два независимых ID
// портала не бывают соседними значениями, не различаются одним-двумя
// символами и не делят ни общий префикс первых четырёх групп, ни
// общий хвост той же длины (20 hex-символов). Такая пара — одно
// значение, скопированное с правкой счётчика или начала, а не две
// отправки. Один counterPairProblem на все пути через
// submissionVerdict: submission, сборка evidence, channel,
// channel-list и publish.
function counterPairProblem(setupId, portableId) {
  const a = String(setupId || '')
    .trim()
    .toLowerCase();
  const b = String(portableId || '')
    .trim()
    .toLowerCase();
  if (!MICROSOFT_SUBMISSION_ID_RE.test(a) || !MICROSOFT_SUBMISSION_ID_RE.test(b) || a === b) {
    return null;
  }
  const hexA = a.replaceAll('-', '');
  const hexB = b.replaceAll('-', '');
  const diff = BigInt('0x' + hexA) - BigInt('0x' + hexB);
  const absDiff = diff < 0n ? -diff : diff;
  let differing = 0;
  let prefix = 0;
  for (let i = 0; i < hexA.length; i++) {
    if (hexA[i] !== hexB[i]) differing++;
    else if (differing === 0) prefix++;
  }
  let suffix = 0;
  for (let i = hexA.length - 1; i >= 0 && hexA[i] === hexB[i]; i--) suffix++;
  // П23KP234 (QC 06:04 CET 24 Dec 2026): общий хвост той же
  // длины, что общий префикс (20 hex-символов), — та же скопированная
  // пара, только правка в начале; причина называется поименно.
  if (absDiff > 255n && differing > 2 && prefix < 20 && suffix < 20) return null;
  if (suffix >= 20) {
    return (
      'идентификаторы отправки Setup и Portable — пара-счётчик: общий хвост ' +
      `последних ${suffix} шестнадцатеричных символов при разных префиксах — ` +
      'одно значение, скопированное с правкой начала, а не две независимые ' +
      'отправки поименно'
    );
  }
  if (prefix >= 20) {
    return (
      'идентификаторы отправки Setup и Portable — пара-счётчик: общий префикс ' +
      `первых ${prefix} шестнадцатеричных символов при разных хвостах — ` +
      'одно значение, скопированное с правкой счётчика, а не две независимые ' +
      'отправки поименно'
    );
  }
  return (
    'идентификаторы отправки Setup и Portable — пара-счётчик: последовательные ' +
    'или почти одинаковые значения (различаются только счётчиком), а не две ' +
    'независимые отправки поименно'
  );
}

const MICROSOFT_RESULTS = ['clean', 'detect', 'pending'];
function microsoftResultProblem(label, value) {
  const result = String(value || '')
    .trim()
    .toLowerCase();
  if (!result) {
    return `нет результата Microsoft для ${label} — квитанция отправки результатом не является`;
  }
  if (result === 'pending') {
    return (
      `результат Microsoft для ${label} ещё не получен (pending) — ` +
      'это ожидание ответа Microsoft, не провал владельца; канал не переключать до чистого результата'
    );
  }
  if (result === 'detect') {
    return `Microsoft для ${label}: детект — канал не переключается до разбора`;
  }
  if (result !== 'clean') {
    return `результат Microsoft для ${label} «${result}» не из закрытого списка (${MICROSOFT_RESULTS.join(', ')})`;
  }
  return null;
}

// Отправка в Microsoft покрывает каждый файл поименно: Setup и
// Portable — разные файлы с разными хэшами, репутация одного не
// покрывает другой. ID без чистого результата Microsoft гейт не
// зеленит (09:53 CET).
function submissionVerdict(
  setupId,
  portableId,
  setupResult,
  portableResult,
  version,
  hashes,
  submittedAts,
) {
  const problems = [
    submissionIdProblem('Setup', setupId, version, hashes?.setup),
    submissionIdProblem('Portable', portableId, version, hashes?.portable),
    // П24AB234: даты подачи известных заявок сверяются здесь же,
    // чтобы ранний шаг submission и все пути evidence видели одно.
    knownSubmittedAtProblem('Setup', setupId, submittedAts?.setup),
    knownSubmittedAtProblem('Portable', portableId, submittedAts?.portable),
    microsoftResultProblem('Setup', setupResult),
    microsoftResultProblem('Portable', portableResult),
  ].filter(Boolean);
  // Один ID на два разных файла = одна отправка: репутация Setup не
  // покрывает Portable, одинаковый ID поименно красный (02:37 CET).
  const a = String(setupId || '').trim();
  const b = String(portableId || '').trim();
  if (a && b && a.toLowerCase() === b.toLowerCase()) {
    problems.push(
      'идентификаторы отправки Setup и Portable одинаковые — нужны две разные отправки поименно',
    );
  }
  const counter = counterPairProblem(a, b);
  if (counter) problems.push(counter);
  return { ok: problems.length === 0, problems };
}

// Defender: вердикт clean — проход; skip — только код причины из
// allowlist поименно (02:37 CET: произвольный текст причиной не
// является, иначе пропуск зеленится любой фразой); всё остальное FAIL.
const DEFENDER_SKIP_REASONS = [
  'mpcmdrun-missing-on-runner',
  'defender-service-disabled-by-policy',
  'defender-unavailable-on-runner-image',
];
function defenderVerdict(verdict, skipReason) {
  const v = String(verdict || '')
    .trim()
    .toLowerCase();
  if (v === 'clean') return { ok: true, problems: [], verdict: v };
  if (v === 'skip') {
    const reason = String(skipReason || '').trim();
    if (!DEFENDER_SKIP_REASONS.includes(reason)) {
      return {
        ok: false,
        problems: [
          'пропуск сканирования Defender: причина не из allowlist поименно (' +
            DEFENDER_SKIP_REASONS.join(', ') +
            ')',
        ],
        verdict: v,
      };
    }
    return { ok: true, problems: [], verdict: v, skipReason: reason };
  }
  return {
    ok: false,
    problems: [`Defender: вердикт «${v || 'нет'}» — канал не переключать`],
    verdict: v,
  };
}

// П23DF234 (QC 17:49): вердикт Defender привязан к версии и SHA-256
// трёх просканированных файлов, как VirusTotal и Microsoft.
function defenderBindingProblems(defender, version, hashes) {
  const problems = [];
  if (!defender || typeof defender !== 'object') {
    problems.push('вердикт Defender без привязки: нет объекта defender');
    return problems;
  }
  if (defender.version !== version)
    problems.push(
      `вердикт Defender за версию ${defender.version || 'нет'}, публикуется ${version}`,
    );
  for (const name of ['setup', 'portable', 'repair']) {
    const got = normHash(defender.files?.[name]?.sha256);
    if (!got || got !== normHash(hashes?.[name]))
      problems.push(`вердикт Defender не привязан к SHA-256 файла ${name}`);
  }
  return problems;
}

// Механическая блокировка канала: evidence зелёного гейта обязан
// называть ту же версию и те же SHA-256 всех трёх файлов, что
// публикуются, с идентификаторами отправки и вердиктом Defender.
// Evidence VirusTotal по файлу: вердикт, статистика, дата скана и
// SHA-256, к которому вердикт привязан. Свежесть и категории — тем
// же vtVerdict, что живой гейт; отсутствие любого поля = FAIL.
function evidenceVtProblems(name, fileEvidence, expectedSha256, nowEpoch) {
  const vt = fileEvidence?.virustotal;
  if (!vt || typeof vt !== 'object') {
    return [`evidence без вердикта VirusTotal для ${name}`];
  }
  const problems = [];
  if (vt.verdict !== 'clean') {
    problems.push(`VirusTotal для ${name}: вердикт «${vt.verdict || 'нет'}», нужен clean`);
  }
  if (!normHash(vt.sha256) || normHash(vt.sha256) !== normHash(expectedSha256)) {
    problems.push(`VirusTotal для ${name}: вердикт не привязан к SHA-256 публикуемого файла`);
  }
  const payload = {
    data: {
      attributes: {
        sha256: vt.sha256,
        last_analysis_date: vt.lastAnalysisDate,
        last_analysis_stats: vt.stats,
      },
    },
  };
  for (const problem of vtVerdict(payload, nowEpoch).problems) {
    problems.push(`VirusTotal для ${name}: ${problem}`);
  }
  return problems;
}

// Три файла релиза — три разных набора байтов: одинаковый SHA-256
// у любых двух означает, что evidence называет разные файлы при
// одних байтах, репутация одного не покрывает другой (12:15 CET).
function distinctHashProblems(hashes) {
  const problems = [];
  const pairs = [
    ['setup', 'portable'],
    ['setup', 'repair'],
    ['portable', 'repair'],
  ];
  for (const [a, b] of pairs) {
    const ha = normHash(hashes?.[a]);
    const hb = normHash(hashes?.[b]);
    if (ha && hb && ha === hb) {
      problems.push(`SHA-256 файлов ${a} и ${b} одинаковые — нужны три разных файла поименно`);
    }
  }
  return problems;
}

// П23DT234 (QC 18:34): каждый вердикт датирован поименно, свежесть
// тем же сроком 30 суток, что VirusTotal; недатированный красный.
// П23CH234 (QC 00:34): дата evidence — только строгий ISO с зоной и
// существующим календарным днём; 12/23/2026, дата без зоны и
// 2026-02-30 отказом поименно, а не перекатом парсера.
function strictIsoEpoch(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,7})?(Z|[+-]\d{2}:\d{2})$/.exec(
    value.trim(),
  );
  if (!m) return null;
  const probe = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  if (
    probe.getUTCFullYear() !== +m[1] ||
    probe.getUTCMonth() !== +m[2] - 1 ||
    probe.getUTCDate() !== +m[3] ||
    probe.getUTCHours() !== +m[4] ||
    probe.getUTCMinutes() !== +m[5] ||
    probe.getUTCSeconds() !== +m[6]
  )
    return null;
  const t = Date.parse(value.trim()) / 1000;
  return Number.isFinite(t) && t > 0 ? t : null;
}
function verdictDateProblem(label, value, nowEpoch) {
  const now = nowEpoch == null ? Math.floor(Date.now() / 1000) : nowEpoch;
  if (value == null || value === '') return `${label}: нет даты вердикта поименно`;
  const t = strictIsoEpoch(value);
  if (t == null) return `${label}: дата вердикта не строгий ISO с зоной и существующим днём`;
  if (t > now + VT_CLOCK_SKEW_SEC) return `${label}: дата вердикта в будущем`;
  if (now - t > VT_MAX_AGE_SEC) return `${label}: вердикт старше 30 суток`;
  return null;
}
// П23CH234 хронология: evidence собрано не раньше каждого вердикта
// поименно (тот же допуск перекоса часов), иначе переписанное задним
// числом доказательство неотличимо от честного.
function chronologyProblems(evidence) {
  const built = strictIsoEpoch(evidence?.builtAt);
  if (built == null) return [];
  const verdicts = [
    ['Microsoft setup', strictIsoEpoch(evidence.files?.setup?.microsoft?.determinedAt)],
    ['Microsoft portable', strictIsoEpoch(evidence.files?.portable?.microsoft?.determinedAt)],
    ['Defender', strictIsoEpoch(evidence.defender?.scannedAt)],
    ...['setup', 'portable', 'repair'].map((n) => [
      `VirusTotal ${n}`,
      typeof evidence.files?.[n]?.virustotal?.lastAnalysisDate === 'number'
        ? evidence.files[n].virustotal.lastAnalysisDate
        : null,
    ]),
  ];
  const problems = verdicts
    .filter(([, t]) => t != null && built + VT_CLOCK_SKEW_SEC < t)
    .map(([label]) => `evidence собрано раньше вердикта ${label} поименно — хронология нарушена`);
  // П23MS234 (QC 03:49 CET 24 Dec 2026): определение Microsoft раньше
  // подачи известной заявки поименно красное.
  for (const name of ['setup', 'portable']) {
    const ms = evidence.files?.[name]?.microsoft;
    const known = KNOWN_PAST_SUBMISSION_IDS.get(
      String(ms?.submissionId || '')
        .trim()
        .toLowerCase(),
    );
    const determined = strictIsoEpoch(ms?.determinedAt);
    if (known?.submittedAt && determined != null && determined < strictIsoEpoch(known.submittedAt))
      problems.push(
        `дата определения Microsoft ${name} раньше подачи известной заявки поименно — хронология нарушена (П23MS234)`,
      );
    // П23SA234 (QC 04:38): дата подачи новой заявки поименно в
    // доказательстве; определение раньше подачи красное на всех путях.
    const submitted = strictIsoEpoch(ms?.submittedAt);
    if (submitted == null)
      problems.push(
        `дата подачи заявки Microsoft ${name} отсутствует или не строгий ISO поименно (П23SA234)`,
      );
    else if (determined != null && determined < submitted)
      problems.push(
        `дата определения Microsoft ${name} раньше даты подачи заявки поименно — хронология нарушена (П23SA234)`,
      );
  }
  return problems;
}

function channelVerdict(evidence, version, hashes, nowEpoch) {
  const problems = [...distinctHashProblems(hashes)];
  if (!evidence || typeof evidence !== 'object') {
    return { ok: false, problems: ['нет evidence гейта репутации'] };
  }
  if (evidence.version !== version) {
    problems.push(
      `evidence гейта за версию ${evidence.version || 'нет'}, канал публикует ${version}`,
    );
  }
  for (const name of ['setup', 'portable', 'repair']) {
    const got = normHash(evidence.files?.[name]?.sha256);
    if (!got || got !== normHash(hashes[name])) {
      problems.push(`SHA-256 ${name} в evidence не совпадает с публикуемым файлом`);
    }
  }
  problems.push(
    ...submissionVerdict(
      evidence.files?.setup?.microsoft?.submissionId,
      evidence.files?.portable?.microsoft?.submissionId,
      evidence.files?.setup?.microsoft?.result,
      evidence.files?.portable?.microsoft?.result,
      version,
      hashes,
      {
        setup: evidence.files?.setup?.microsoft?.submittedAt,
        portable: evidence.files?.portable?.microsoft?.submittedAt,
      },
    ).problems,
  );
  for (const name of ['setup', 'portable']) {
    const msSha = normHash(evidence.files?.[name]?.microsoft?.sha256);
    if (!msSha || msSha !== normHash(hashes[name])) {
      problems.push(`результат Microsoft для ${name} не привязан к SHA-256 публикуемого файла`);
    }
  }
  problems.push(
    ...defenderVerdict(evidence.defender?.verdict, evidence.defender?.skipReason).problems,
    ...defenderBindingProblems(evidence.defender, version, hashes),
  );
  for (const problem of [
    verdictDateProblem('evidence', evidence.builtAt, nowEpoch),
    verdictDateProblem('Microsoft setup', evidence.files?.setup?.microsoft?.determinedAt, nowEpoch),
    verdictDateProblem(
      'Microsoft portable',
      evidence.files?.portable?.microsoft?.determinedAt,
      nowEpoch,
    ),
    verdictDateProblem('Defender', evidence.defender?.scannedAt, nowEpoch),
    // П23SB234 (QC 05:19): давность даты подачи — тот же срок 30 суток,
    // что у определения; подача 2020 года при сегодняшнем определении
    // не доказывает заявку за эти файлы.
    verdictDateProblem(
      'Microsoft setup submitted',
      evidence.files?.setup?.microsoft?.submittedAt,
      nowEpoch,
    ),
    verdictDateProblem(
      'Microsoft portable submitted',
      evidence.files?.portable?.microsoft?.submittedAt,
      nowEpoch,
    ),
  ]) {
    if (problem) problems.push(problem);
  }
  problems.push(...chronologyProblems(evidence));
  for (const name of ['setup', 'portable', 'repair']) {
    problems.push(...evidenceVtProblems(name, evidence.files?.[name], hashes[name], nowEpoch));
  }
  return { ok: problems.length === 0, problems };
}

// Ручная публикация канала одним входом: evidence + версия + три
// публикуемых файла. Отсутствующий файл — FAIL поименно, не пропуск.
function publishVerdict(evidence, version, files) {
  const hashes = {};
  const problems = [];
  for (const name of ['setup', 'portable', 'repair']) {
    try {
      hashes[name] = crypto.createHash('sha256').update(fs.readFileSync(files[name])).digest('hex');
    } catch {
      problems.push(`публикуемый файл ${name} не читается: ${files[name] || 'нет пути'}`);
    }
  }
  if (problems.length) return { ok: false, problems };
  return channelVerdict(evidence, version, hashes);
}

// Сборка evidence итоговым заданием workflow (П22AV232, контроль
// качества 22 Dec 2026 09:13 CET): вердикты VirusTotal по каждому
// из трёх файлов кладутся в evidence из скачанных ответов службы
// тем же кодом, что проверяет тест, — не inline-копией в workflow.
// Нет vt-<hash>.json, вердикт не чистый, дата/статистика битые или
// ответ не про этот SHA-256 = сборка красная поименно, evidence
// не пишется. Пропуск Defender — только allowlist-код.
function buildEvidence(input, nowEpoch) {
  const problems = [...distinctHashProblems(input?.hashes)];
  const names = ['setup', 'portable', 'repair'];
  const files = {};
  for (const name of names) {
    const hash = normHash(input?.hashes?.[name]);
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      problems.push(`сборка evidence: нет SHA-256 файла ${name}`);
      continue;
    }
    const payload = input?.vtPayloads?.[name];
    if (!payload || typeof payload !== 'object') {
      problems.push(`сборка evidence: нет ответа VirusTotal для ${name} (vt-${hash}.json)`);
      continue;
    }
    const attrs = payload.data?.attributes || {};
    // 12:15 CET: собственный sha256 ответа обязателен, не условен —
    // без него вердикт привязан к файлу только именем vt-<hash>.json.
    const payloadSha = normHash(attrs.sha256);
    if (!payloadSha) {
      problems.push(
        `сборка evidence: ответ VirusTotal для ${name} без собственного sha256 — вердикт не привязан к файлу`,
      );
      continue;
    }
    if (payloadSha !== hash) {
      problems.push(`сборка evidence: ответ VirusTotal для ${name} про другой SHA-256`);
      continue;
    }
    const payloadId = normHash(payload.data?.id);
    if (payloadId && payloadId !== hash) {
      problems.push(
        `сборка evidence: идентификатор объекта VirusTotal для ${name} про другой SHA-256`,
      );
      continue;
    }
    const verdict = vtVerdict(payload, nowEpoch);
    if (!verdict.ok) {
      for (const problem of verdict.problems) {
        problems.push(`сборка evidence: VirusTotal для ${name}: ${problem}`);
      }
      continue;
    }
    files[name] = {
      sha256: hash,
      virustotal: {
        verdict: 'clean',
        sha256: hash,
        lastAnalysisDate: attrs.last_analysis_date,
        stats: attrs.last_analysis_stats,
      },
    };
  }
  problems.push(
    ...submissionVerdict(
      input?.setupId,
      input?.portableId,
      input?.setupResult,
      input?.portableResult,
      input?.version,
      input?.hashes,
      { setup: input?.setupSubmittedAt, portable: input?.portableSubmittedAt },
    ).problems,
  );
  problems.push(
    ...defenderVerdict(input?.defender?.verdict, input?.defender?.skipReason).problems,
    ...defenderBindingProblems(input?.defender, input?.version, input?.hashes),
  );
  if (problems.length) return { ok: false, problems, evidence: null };
  files.setup.microsoft = {
    submissionId: String(input.setupId).trim(),
    result: String(input.setupResult).trim().toLowerCase(),
    sha256: normHash(input.hashes.setup),
    determinedAt: input.setupDeterminedAt || null,
    submittedAt: input.setupSubmittedAt || null,
  };
  files.portable.microsoft = {
    submissionId: String(input.portableId).trim(),
    result: String(input.portableResult).trim().toLowerCase(),
    sha256: normHash(input.hashes.portable),
    determinedAt: input.portableDeterminedAt || null,
    submittedAt: input.portableSubmittedAt || null,
  };
  const evidence = {
    version: input.version,
    builtAt: new Date((nowEpoch || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    files,
    defender: input.defender,
  };
  const check = channelVerdict(evidence, input.version, input.hashes, nowEpoch);
  if (!check.ok) return { ok: false, problems: check.problems, evidence: null };
  return { ok: true, problems: [], evidence };
}

// Имена файлов релиза поименно: хэш привязывается к файлу его
// именем в строке списка, а не номером строки (13:05 CET).
function expectedHashFiles(version) {
  return [
    ['setup', `BlitzStats-Setup-${version}.exe`],
    ['portable', `BlitzStats-Portable-${version}.exe`],
    ['repair', `BlitzStats-Repair-${version}.zip`],
  ];
}

function parseHashList(text, version) {
  const expected = expectedHashFiles(version);
  const problems = [];
  const hashes = {};
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length !== expected.length) {
    problems.push(
      `список хэшей: строк ${lines.length}, ожидалось ${expected.length} поименно (${expected
        .map(([, file]) => file)
        .join(', ')})`,
    );
  }
  lines.forEach((line, index) => {
    const match = line.trim().match(/^([0-9a-fA-F]{64})[ \t]+\*?(.+)$/);
    if (!match) {
      problems.push(`список хэшей: строка ${index + 1} не в формате «<sha256>  <имя файла>»`);
      return;
    }
    const hash = normHash(match[1]);
    const file = match[2].trim().split(/[\\/]/).pop();
    // П24AS234: регистр имени не значим (Windows), значимы точный
    // хэш, позиция строки и версия в имени — см. шапку файла.
    const owner = expected.find(([, name]) => name.toLowerCase() === file.toLowerCase());
    if (!owner) {
      problems.push(
        `список хэшей: строка ${index + 1} называет чужой файл ${file}, ожидались поименно ${expected
          .map(([, name]) => name)
          .join(', ')}`,
      );
      return;
    }
    const [name] = owner;
    if (hashes[name]) {
      problems.push(`список хэшей: файл ${file} назван дважды поименно`);
      return;
    }
    const [expectedName, expectedFile] = expected[index] || [];
    if (name !== expectedName) {
      problems.push(
        `список хэшей: строка ${index + 1} называет ${file}, на этом месте ожидался ${expectedFile} — перестановка строк, хэш не привязывается по номеру строки`,
      );
      return;
    }
    hashes[name] = hash;
  });
  for (const [name, file] of expected) {
    if (!hashes[name] && !problems.some((problem) => problem.includes(file))) {
      problems.push(`список хэшей: нет строки файла ${file} поименно`);
    }
  }
  // П24AC234: одинаковый SHA-256 у любых двух файлов списка красный
  // уже здесь, а не только в channel и сборке evidence: CLI hashes
  // и channel-list не печатают и не принимают дубль как честные
  // хэши трёх разных файлов. Регистр записи не значим (normHash).
  for (const problem of distinctHashProblems(hashes)) {
    problems.push(`список хэшей: ${problem}`);
  }
  return { ok: problems.length === 0, problems, hashes };
}

function buildEvidenceFromDir(
  dir,
  version,
  setupId,
  portableId,
  setupResult,
  portableResult,
  nowEpoch,
) {
  const problems = [];
  let hashes = {};
  try {
    const parsed = parseHashList(fs.readFileSync(dir + '/av-gate/sha256.txt', 'utf8'), version);
    hashes = parsed.hashes;
    problems.push(...parsed.problems.map((problem) => 'сборка evidence: ' + problem));
  } catch {
    problems.push('сборка evidence: нет gate-evidence/av-gate/sha256.txt');
  }
  const vtPayloads = {};
  for (const name of ['setup', 'portable', 'repair']) {
    try {
      vtPayloads[name] = JSON.parse(fs.readFileSync(dir + '/vt-' + hashes[name] + '.json', 'utf8'));
    } catch {
      vtPayloads[name] = null;
    }
  }
  let defender = null;
  try {
    defender = JSON.parse(fs.readFileSync(dir + '/defender.json', 'utf8'));
  } catch {
    problems.push('сборка evidence: нет defender.json');
  }
  if (problems.length) return { ok: false, problems, evidence: null };
  return buildEvidence(
    {
      version,
      hashes,
      vtPayloads,
      defender,
      setupId,
      portableId,
      setupResult,
      portableResult,
      setupDeterminedAt: process.env.MS_SETUP_DETERMINED_AT || null,
      portableDeterminedAt: process.env.MS_PORTABLE_DETERMINED_AT || null,
      setupSubmittedAt: process.env.MS_SETUP_SUBMITTED_AT || null,
      portableSubmittedAt: process.env.MS_PORTABLE_SUBMITTED_AT || null,
    },
    nowEpoch,
  );
}

function printVerdict(label, verdict) {
  if (verdict.ok) {
    console.log(`${label}: OK`);
    return 0;
  }
  for (const problem of verdict.problems) console.error(`::error::${label}: ${problem}`);
  return 1;
}

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  let code = 1;
  if (cmd === 'vt') {
    let payload = null;
    try {
      payload = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      payload = null;
    }
    code = printVerdict('VirusTotal', vtVerdict(payload, args[1]));
  } else if (cmd === 'submission') {
    code = printVerdict(
      'Microsoft submission',
      submissionVerdict(args[0], args[1], args[2], args[3], args[4], null, {
        setup: args[5],
        portable: args[6],
      }),
    );
  } else if (cmd === 'defender') {
    code = printVerdict('Defender', defenderVerdict(args[0], args.slice(1).join(' ')));
  } else if (cmd === 'channel') {
    let evidence = null;
    try {
      evidence = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      evidence = null;
    }
    code = printVerdict(
      'Гейт репутации канала',
      channelVerdict(evidence, args[1], { setup: args[2], portable: args[3], repair: args[4] }),
    );
  } else if (cmd === 'publish') {
    let evidence = null;
    try {
      evidence = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      evidence = null;
    }
    code = printVerdict(
      'Публикация канала (evidence гейта репутации)',
      publishVerdict(evidence, args[1], { setup: args[2], portable: args[3], repair: args[4] }),
    );
  } else if (cmd === 'hashes') {
    let parsed = { ok: false, problems: ['нет списка хэшей'], hashes: {} };
    try {
      parsed = parseHashList(fs.readFileSync(args[0], 'utf8'), args[1]);
    } catch {
      parsed = { ok: false, problems: [`нет списка хэшей ${args[0] || ''}`], hashes: {} };
    }
    if (parsed.ok) {
      console.log([parsed.hashes.setup, parsed.hashes.portable, parsed.hashes.repair].join(' '));
      code = 0;
    } else {
      code = printVerdict('Список хэшей гейта репутации', parsed);
    }
  } else if (cmd === 'channel-list') {
    let evidence = null;
    try {
      evidence = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    } catch {
      evidence = null;
    }
    let parsed = { ok: false, problems: ['нет списка хэшей'], hashes: {} };
    try {
      parsed = parseHashList(fs.readFileSync(args[2], 'utf8'), args[1]);
    } catch {
      parsed = { ok: false, problems: [`нет списка хэшей ${args[2] || ''}`], hashes: {} };
    }
    code = printVerdict(
      'Гейт репутации канала',
      parsed.ok
        ? channelVerdict(evidence, args[1], parsed.hashes)
        : { ok: false, problems: parsed.problems },
    );
  } else if (cmd === 'evidence') {
    const built = buildEvidenceFromDir(args[0], args[1], args[2], args[3], args[4], args[5]);
    if (built.ok && args[6]) {
      fs.writeFileSync(args[6], JSON.stringify(built.evidence, null, 2) + '\n');
      console.log(JSON.stringify(built.evidence, null, 2));
    }
    code = printVerdict('Сборка evidence гейта репутации', built);
  } else {
    console.error(
      'usage: av-gate232.cjs vt|submission|defender|channel|channel-list|hashes|publish|evidence ...',
    );
  }
  process.exit(code);
}

module.exports = {
  strictIsoEpoch,
  vtVerdict,
  submissionVerdict,
  defenderVerdict,
  defenderBindingProblems,
  channelVerdict,
  publishVerdict,
  buildEvidence,
  buildEvidenceFromDir,
  parseHashList,
  DEFENDER_SKIP_REASONS,
  MICROSOFT_RESULTS,
  VT_MIN_CLEAN_ENGINES,
  VT_MAX_ENGINES,
};
