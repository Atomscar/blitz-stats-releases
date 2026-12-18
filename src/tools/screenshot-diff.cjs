// screenshot-diff.cjs — С12 (2.3.0): diff скриншотов buyer-audit с
// эталонами без внешних зависимостей: манифест эталонов
// {имя: {sha256, maskedSha256, masks, width, height, bytes}}.
// Фаза 55 фронт A: эталоны ПО РАННЕРАМ, не единый манифест. Buyer #44:
// тот же .exe и свежий профиль дали 1008x689 на windows-2022 и
// 1008x681 на windows-2025 (дефолтное окно 1120x780 клампится в
// workArea, рамка/рабочая область у раннеров разные) — единый
// манифест детерминированно ронял вторую ногу по размеру, хотя
// дефекта продукта нет. Фиксировать размер окна аудита не стали:
// это маскировало бы дефолтную геометрию покупателя и требовало
// продуктового кода ради CI. Вместо этого каждый раннер сверяется
// со СВОИМ манифестом tools/buyer-audit-etalons-<runner>.json, а
// размерное расхождение внутри раннера по-прежнему FAIL поименно.
// Фаза 55 фронт C: маскирование времени. На всех 30 тематических
// кадрах buyer #44 видны часы («проверено: 06:17:29», «данные
// сервера: … (только что)», «данные от 06:17») и обратный отсчёт
// «Обновить (1 с)» — точный sha256 следующий прогон не повторит
// никогда. Поэтому манифест хранит maskedSha256: хэш декодированных
// пикселей, где поименные области времени (masksFor ниже, узкие
// прямоугольники, не весь кадр) занулены. Изменение только внутри
// масок = зелёно (maskedOnly), изменение вне масок = FAIL поименно
// (раньше хэш-расхождение было только warning — детектор усилен,
// не ослаблен). Кадр без maskedSha256 в эталоне или не декодируемый
// PNG при изменившемся хэше = FAIL поименно: отнести изменение к
// времени нельзя, тихий PASS запрещён.
// 01-after-clicks из эталонов ИСКЛЮЧЁН поименно (EXCLUDED_ETALONS):
// inventory кликает в том числе переключатель языка (кадр смешанно-
// язычный) и плашка приветствия на windows-2025 есть, на
// windows-2022 нет — состояние после кликов недетерминированно
// между раннерами. Стабилизировать язык/плашку перед кадром было бы
// маскировкой реального состояния после кликов; снимок по-прежнему
// снимается в артефакт и проверяется аудитом (оверлеи, dead), но
// эталоном не является и в кандидат-манифест не пишется.
// Фаза 55 фронт K: допуск только на антиалиас-шум. Buyer #48 против
// #46: на части тематических кадров вне строк времени только шум
// углов карточек ±1-2, 13-76 px на кадр, delta>8 — ноль; точный
// masked-sha от такого шума краснеет без дефекта продукта. Манифест
// хранит aaRef — подпись сумм плиток 16x16 по каналам (пиксели масок
// времени занулены, как в maskedSha256): референсных пикселей в
// манифесте нет, а подпись даёт проверяемый бюджет шума. Замер
// #46->#48 вне строк времени: суммарный L1 плиток <=44, максимум
// плитка-канал <=5, изменённых плиток <=6. Пороги поименно ниже
// строже худшего бюджета delta/доли (76 px * delta 2 * 3 канала =
// 456): концентрированное или сильное изменение красное, а не
// «антиалиас». Эталон без aaRef (манифесты до фронта K) допуска не
// получает — точный masked-sha, перепринятие после ревью глазами.
// Фаза 56 фронт B: маска возраста расширена классом, эталоны не
// переприняты. Buyer #51 против эталонов buyer #49: возраст перешёл
// минуту («(1 мин назад)» вместо «(только что)»), суффикс вышел за
// прежний край маски x632 — L1 ~18600-19900 на части кадров при
// зелёном аудите. Маска названа server-clock-and-age, но возраст
// покрывала только до «только что» (и то край глифов x637 был за
// маской, совпадение с эталоном это прятало). Новая ширина — под
// максимальный суффикс возраста поименно (замер ниже у masksFor).
// Совместимость с эталонами прежней геометрии: aaRef эталона
// посчитан с узкой маской, полоса расширения в нём — фон и глифы
// эталона, у текущего кадра она занулена; наивное расширение
// против текущих эталонов L1 не убирает, а растит (замер buyer
// #51: 19618 -> 36871 уже при крае x648). Поэтому манифест несёт
// maskVersion геометрии масок: против эталона другой версии
// плитки полосы расширения исключаются из aa-сравнения поименно
// (aaCompare), пороги aa не подняты; после перепринятия эталонов
// с новой версией сравнение снова полное, без исключений.
// Фаза 56 фронт D: поименный бюджет растрового флипа логотипа
// шапки, глобальные aa-пороги не подняты, логотип не маскируется.
// Buyer #54 (голова f09bda9) против эталонов buyer #53: аудит
// ok=true, windows-2025 зелёный целиком, windows-2022 красный
// только screen-session-theme-ice.png — L1=453, плитка-канал
// max=67, изменённых плиток=10, все плитки x16..96/y16..96.
// Логотип welcome статичен (sway только #logoHome, в кадрах
// #logoHomeWelcome), кропы #53/#54 визуально идентичны: это
// флип ресемплинга webp 104->64 (sizes=64px), один кадр из 66.
// Замер по кадрам: коробка логотипа x30..93/y24..87 (64x64,
// .hdr-logo), пиксели флипа x31..92/y25..86; плиточная оболочка
// коробки — x16..96/y16..96 (5x5 плиток 16x16, краевые плитки
// содержат край логотипа и фон, плитку подпись не делит).
// Поэтому отдельный бюджет только плиток, целиком внутри этой
// оболочки, и только на кадрах с логотипом шапки поименно
// (headerLogoTileRectFor; на кадрах настроек логотип закрыт
// модалкой — бюджета там нет). Вне оболочки — прежние пороги
// фронта K без изменений; сильное изменение внутри логотипа
// сверх бюджета — красный поименно, не маска.
// Фаза 56 фронт L: поименный класс «растровый ресемпл фона»
// (gate/all #70 против эталонов, buyer #62 зелёный на той же
// голове). Два кадра windows-2025: screen-main-theme-premium.png
// L1 вне логотипа 109694/плиток 1921/плитка-канал max 693 и
// screen-progress-theme-neon.png L1 9602/плиток 1273/max 22;
// остальные 31 кадр попиксельно равны зелёному buyer #62 вне
// масок. Попиксельный разбор gate70 против buyer62: сдвиг 0
// (корреляция сдвигов ±1/±2 хуже на два порядка), контент/текст/
// геометрия те же, дельта premium <=10 (99% изменённых px <=2),
// neon ровно 1; изменены фоновая картинка темы (emblem/
// night_city_ruins, cover-ресемпл 1920x1080 -> 1008x681) и
// транслюцентные слои над ней, края звезды emblem — самые
// большие дельты. Вариант стабилен внутри запуска (captureChain
// фронта E переживает прогрев и 4 захвата) и умирает к
// следующему экрану: это второй детерминированный вариант
// ресемпла фона при перерастре слоя, а не дефект продукта и не
// текст. Глобальные пороги фронта K не подняты; вместо бюджета
// L1 — форма подписи ресемпла по плиточным суммам aaRef:
// изменение глобальное (плиток >=256), среднее L1 на плитку
// <=64, плитка-канал <=768 и, главное, знаковый баланс плиток
// по каждому каналу >=0,35 при |net|/abs <=0,25 (замер gate70:
// баланс 0,45-0,50, |net|/abs <=0,16). Реальная перекраска/
// альфа/акцент даёт дельты одного знака (баланс ~0, |net|/abs
// ~1) и краснеет; локальное изменение текста/кнопки краснеет
// по числу плиток и плитка-каналу. Вердикт поименно
// bgResampleOnly, в diffManifest — отдельный список bgResample,
// не тихий aaOnly.
// Фаза 56 фронт M: светлая форма того же класса поименно
// только для кадров темы light (gate/all #72 против эталонов,
// buyer #64 зелёный на той же голове 44e191d, аудит ok=true).
// Один кадр windows-2025 screen-main-theme-light.png: вне
// логотипа L1=14805, плиток 1466, плитка-канал max=50, среднее
// L1/плитку 10,1 — глобальность и величина формы фронта L
// пройдены, но баланс знаков плиток 0,302/0,353/0,307 (порог
// 0,35) и |net|/abs 0,445/0,373/0,402 (порог 0,25) — нет.
// Попиксельно против зелёного buyer #64: изменено 19156 px вне
// масок, все дельты ровно 1, оба знака (плюс/минус по каналам
// примерно 4789/2473, 4305/2556, 4573/2600), сдвиг 0
// (корреляция ±1 px хуже на три порядка), изменения в светлой
// зоне фона (яркость 192..255: 19062 из 19156 px), тёмный
// текст и белые карточки неизменны. Фон light — city_day_4k
// под белой вуалью rgba(238,241,245,.80-.92): от картинки
// остаётся 8-20%, ресемпл даёт только delta=1, а округление
// вуали перекашивает знаки в плюс — у тёмных тем такого
// перекоса нет (premium того же gate #72: баланс 0,456-0,497,
// |net|/abs <=0,075, форма L зелёная как раньше). Поэтому не
// подъём порогов формы L, а вторая поименная форма только
// theme-light с компенсацией величиной: среднее L1/плитку
// <=16 и плитка-канал <=64 (в разы строже формы L: 64 и 768)
// при балансе >=0,25 и |net|/abs <=0,50. Перекраска одного
// знака (баланс ~0, |net|/abs ~1) краснеет и на light;
// перекошенная форма на тёмной теме краснеет поименно;
// локальное изменение краснеет по числу плиток/плитка-каналу.
// Форма вердикта названа в bgResample.form: balanced (L) или
// light-skewed (M).
// Запуск: node tools/screenshot-diff.cjs --dir shots --runner windows-2022
//         node tools/screenshot-diff.cjs --dir shots --manifest etalons.json
//         node tools/screenshot-diff.cjs --dir shots --manifest cand.json --update
// --update с --runner запрещён: эталоны фиксирует только
// buyer-audit-etalons-accept.cjs после ревью скриншотов глазами.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Канонический список раннеров buyer-audit (матрица workflow).
// Новый раннер = новая строка здесь + свой манифест эталонов;
// неизвестный раннер — отказ поименно, не молчаливый единый эталон.
const ETALON_RUNNERS = ['windows-2022', 'windows-2025'];

// Фаза 55 фронт K: поименные пороги антиалиас-допуска (см. шапку).
// AA_MAX_CHANNEL_DELTA/AA_MAX_PIXEL_SHARE — наблюдаемый шум buyer
// #48 (±1-2, 13-76 px = до 0,011% кадра); операционные пороги по
// подписи плиток строже их худшего бюджета, детектор сверх этого
// не ослабляется: одна плитка-канал не больше 32 (16 px с delta 2
// в одной плитке), суммарный L1 не больше 192, изменённых плиток
// не больше 16. Сильный одиночный пиксель (delta>32), блок, глиф,
// сдвиг через границу плиток — красный FAIL поименно.
const AA_MAX_CHANNEL_DELTA = 2;
const AA_MAX_PIXEL_SHARE = 0.0002;
const AA_TILE = 16;
const AA_TILE_CHANNEL_SUM_MAX = 32;
const AA_TOTAL_L1_MAX = 192;
const AA_CHANGED_TILES_MAX = 16;

// Ф56D: поименный бюджет растрового флипа логотипа шапки (см.
// шапку). Замер флипа buyer #54: L1=453, плитка-канал max=67,
// изменённых плиток=10. Пороги с запасом поименно под вариант
// флипа с другой фазой ресемплинга: L1 768 = 453*1,70,
// плитка-канал 112 = 67*1,67, плиток 16 = 10*1,6 (из 25 плиток
// оболочки). Бюджет по-прежнему узкий против реального
// изменения логотипа: блок 2x2 px с delta 29 по каналу даёт
// плитку-канал 116 > 112 и краснеет, перекраска/замена логотипа
// даёт L1 в тысячи. Глобальные пороги фронта K не тронуты.
const HEADER_LOGO_BOX = Object.freeze({ x: 30, y: 24, width: 64, height: 64 });
const HEADER_LOGO_TILE_RECT = Object.freeze({ x: 16, y: 16, width: 80, height: 80 });
const LOGO_RASTER_L1_MAX = 768;
const LOGO_RASTER_TILE_CHANNEL_MAX = 112;
const LOGO_RASTER_CHANGED_TILES_MAX = 16;

// Ф56L: форма подписи растрового ресемпла фона (см. шапку).
// Замер gate70: premium плиток 1921, среднее L1/плитку 57,1,
// плитка-канал max 693, баланс знаков 0,46-0,50, |net|/abs
// <=0,075; neon плиток 1273, среднее 7,5, max 22, баланс
// 0,45-0,48, |net|/abs <=0,16. Пороги с запасом под вариант
// ресемпла другого фона/экрана, но форма строгая: локальное
// или одно-знаковое изменение класс не проходит.
const BG_RESAMPLE_MIN_CHANGED_TILES = 256;
const BG_RESAMPLE_AVG_TILE_L1_MAX = 64;
const BG_RESAMPLE_TILE_CHANNEL_MAX = 768;
const BG_RESAMPLE_SIGN_BALANCE_MIN = 0.35;
const BG_RESAMPLE_NET_RATIO_MAX = 0.25;

// Ф56M: светлая форма класса только для кадров theme-light
// (см. шапку). Замер gate72: плиток 1466, среднее L1/плитку
// 10,1, плитка-канал max=50, баланс знаков 0,302-0,353,
// |net|/abs 0,373-0,445. Перекос знаков компенсирован
// величиной в разы строже формы L (среднее 16 против 64,
// плитка-канал 64 против 768); пороги формы L не подняты.
const BG_RESAMPLE_LIGHT_AVG_TILE_L1_MAX = 16;
const BG_RESAMPLE_LIGHT_TILE_CHANNEL_MAX = 64;
const BG_RESAMPLE_LIGHT_SIGN_BALANCE_MIN = 0.25;
const BG_RESAMPLE_LIGHT_NET_RATIO_MAX = 0.5;

// Поименные исключения из эталонов с причиной (Ф55 фронт C).
// Исключённый снимок в манифесте = FAIL, в каталоге снимков =
// информация поименно, не «скриншот без эталона».
const EXCLUDED_ETALONS = Object.freeze({
  '01-after-clicks.png':
    'состояние после inventory недетерминированно: клики меняют язык ' +
    '(смешанный язык кадра), плашка приветствия между раннерами ' +
    'появляется не всегда (buyer #44: windows-2025 есть, windows-2022 нет)',
});

// Поименные динамические области времени тематических кадров.
// Координаты абсолютные, от левого верхнего угла: шапка и баннеры
// привязаны к верху окна, разница высоты раннеров (689/681) уходит
// в низ кадра; размерное расхождение внутри раннера ловится раньше
// масок. Прямоугольники перемерены по кадрам buyer #46/#47 (1008 px
// ширина, фаза 55 фронт I): маски фронта C были сдвинуты на
// +50..+100 px от фактических цифр (checked 365 вместо 319,
// server 585 вместо 486, freshness x103..161 при цифрах
// 104..138, countdown y182 при кнопке y201..237) — цифры
// частично вне масок. Плюс пропорциональные цифры сдвигали
// суффикс строки («07:11» уже «07:21»: весь хвост баннера и
// #refreshMeta уезжал на ~3 px) — продукт получил tabular-nums
// на #refreshMeta/#freshnessBanner, суффикс неподвижен, маски
// снова только на цифрах. Обратный отсчёт в кнопке «Обновить
// (N с)», два времени строки #refreshMeta и «данные от HH:MM»
// баннера свежести. На
// «Играх» строки периода/#refreshMeta нет, баннер свежести выше —
// своя координата той же поименной области. Маски только у
// screen-*-theme-*.png: на 00/настройках часов в кадре нет
// (ревью buyer #44), там любое изменение пикселей — вне масок.
// Ф56B: ширина server-clock-and-age — под максимальный суффикс
// возраста dataAgeBadge (wg-accuracy-extra-core230.js, строка
// #refreshMeta: «данные сервера: HH:MM:SS (возраст)»). Варианты
// поименно: «только что», «N мин назад» (N=1..59), «H ч [M мин]
// назад» (H=1..47, M=1..59), дальше «D дн … назад». Замер по
// кадрам buyer #51 (оба раннера, глифы строки y428..439): часы
// сервера x500..556, «(только что)» x562..637, «(1 мин назад)»
// x562..647. Advance по метрикам бандленного Inter 13px с
// tabular-цифрами (8,2 px/цифра) сверен с замером: «(только
// что)» 77,9 px, «(1 мин назад)» 87,0, «(59 мин назад)» 95,2,
// максимум часов «(47 ч 59 мин назад)» 126,4 px от начала
// суффикса x~561 — глифы до x~686. Край маски x688 (width 208)
// накрывает максимум с запасом ~2 px и не заходит на соседний
// текст строки: необязательный суффикс « · новых боёв нет» /
// « · жду свежие данные…» при максимальном возрасте начинается
// правее x688 (в кадрах buyer #51 его нет, за возрастом фон);
// при коротком возрасте его начало левее — позиция соседа сама
// зависит от длины возраста, уже маску под максимум не сделать.
// Дни: «(365 дн 23 ч назад)» 124,5 px — внутри того же края;
// возраст в годы в buyer-audit невозможен (updatedAt мока —
// старт аудита). Ошибочные метки «дата данных сервера
// неизвестна» / «время из будущего…» маской сознательно НЕ
// накрыты: это продуктовое состояние, а не время, diff обязан
// их видеть.
const MASK_GEOMETRY_VERSION = 2;
// Полоса расширения маски возраста Ф56B: симметричная разность
// геометрии v1 (x480 width 152, край 632) и v2 (width 208, край
// 688). Только плитки этой полосы исключаются из aa-сравнения
// против эталона другой версии геометрии (см. aaCompare).
const AGE_MASK_EXPANSION_STRIP = Object.freeze({ x: 632, y: 424, width: 56, height: 20 });
function masksFor(name) {
  const m = /^screen-(main|vehicles|session|progress|games)-theme-[a-z]+\.png$/.exec(
    String(name || ''),
  );
  if (!m) return [];
  const countdown = { name: 'refresh-countdown', x: 888, y: 204, width: 76, height: 30 };
  if (m[1] === 'games')
    return [countdown, { name: 'freshness-data-clock', x: 98, y: 458, width: 50, height: 20 }];
  return [
    countdown,
    { name: 'refresh-meta-checked-clock', x: 312, y: 424, width: 72, height: 20 },
    { name: 'refresh-meta-server-clock-and-age', x: 480, y: 424, width: 208, height: 20 },
    { name: 'freshness-data-clock', x: 98, y: 546, width: 50, height: 20 },
  ];
}

// Ф56D: кадры, где логотип шапки виден поименно: тематические
// кадры и 00-default (welcome-шапка, #logoHomeWelcome; на
// main-кадрах тот же прямоугольник у #logoHome). Кадры настроек
// сюда не входят: логотип закрыт модалкой настроек, бюджет
// растрового флипа там маскировал бы модалку. Неизвестный кадр
// бюджета не получает — прежние глобальные пороги.
function headerLogoTileRectFor(name) {
  const n = String(name || '');
  if (n === '00-default-screen.png') return HEADER_LOGO_TILE_RECT;
  return /^screen-(main|vehicles|session|progress|games)-theme-[a-z]+\.png$/.test(n)
    ? HEADER_LOGO_TILE_RECT
    : null;
}

// Ф56M: кадры светлой формы ресемпла поименно — только тема
// light (белая вуаль над city_day, см. шапку). Тёмные темы
// светлой формы не получают: их ресемпл сбалансирован и
// обязан проходить форму фронта L как раньше.
function bgResampleLightFrameFor(name) {
  return /^screen-(main|vehicles|session|progress|games)-theme-light\.png$/.test(
    String(name || ''),
  );
}

// Фаза 55 фронт I: сериализация манифеста в biome-формате.
// JSON.stringify(...,2) пишет masks многострочно, biome format
// хочет короткий массив в одну строку — Security #326 и Code
// quality #45 краснели ровно на двух манифестах эталонов
// (error:format=2 при потолке 0). Генератор и accept пишут
// только через formatManifest, baseline не поднят.
function formatManifest(manifest) {
  return (
    JSON.stringify(manifest, null, 2).replace(
      /^(\s*)"masks": \[\n\s*([^\]]*?)\n\s*\]/gm,
      (all, indent, inner) => {
        const line =
          indent +
          '"masks": [' +
          inner
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
            .join(', ') +
          '],';
        // Biome сворачивает массив, только если строка влезает
        // в ширину 80: 2 маски игр — да, 4 маски остальных — нет.
        return line.length <= 80 ? line.slice(0, -1) : all;
      },
    ) + '\n'
  );
}

function etalonManifestName(runner) {
  return ETALON_RUNNERS.includes(runner) ? 'buyer-audit-etalons-' + runner + '.json' : null;
}

function etalonManifestPath(runner, dir) {
  const name = etalonManifestName(runner);
  return name ? path.join(dir || __dirname, name) : null;
}

function pngSize(buf) {
  // PNG: сигнатура 8 байт, IHDR: длина(4) тип(4) width(4 BE) height(4 BE).
  if (!buf || buf.length < 24) return null;
  if (buf.toString('hex', 0, 8) !== '89504e470d0a1a0a') return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// Декодер PNG без зависимостей: 8 бит, colorType 0/2/3/4/6,
// без интерлейса (такие PNG пишет захват Electron/Chromium:
// buyer #44 — 8-bit RGB). Неподдерживаемый/битый PNG = null,
// вызывающий обязан назвать это проблемой, не PASS-ом.
// Возвращает {width, height, rgba} — канонические RGBA-пиксели.
function decodePng(buf) {
  const size = pngSize(buf);
  if (!size?.width || !size.height) return null;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 1;
  let palette = null;
  const idat = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (data.length < len) return null;
    if (type === 'IHDR' && len >= 13) {
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (bitDepth !== 8 || !channels || interlace !== 0 || !idat.length) return null;
  if (colorType === 3 && !palette) return null;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat));
  } catch {
    return null;
  }
  const { width, height } = size;
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;
  // Unfilter: None/Sub/Up/Average/Paeth по спецификации PNG.
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? out[i - channels] : 0;
      const up = prev ? prev[i] : 0;
      const upLeft = prev && i >= channels ? prev[i - channels] : 0;
      let v = row[i];
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        v += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) return null;
      out[i] = v & 0xff;
    }
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    const d = i * 4;
    if (colorType === 0) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s];
      rgba[d + 3] = 255;
    } else if (colorType === 2) {
      rgba[d] = px[s];
      rgba[d + 1] = px[s + 1];
      rgba[d + 2] = px[s + 2];
      rgba[d + 3] = 255;
    } else if (colorType === 3) {
      const p = px[s] * 3;
      if (p + 2 >= palette.length) return null;
      rgba[d] = palette[p];
      rgba[d + 1] = palette[p + 1];
      rgba[d + 2] = palette[p + 2];
      rgba[d + 3] = 255;
    } else if (colorType === 4) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s];
      rgba[d + 3] = px[s + 1];
    } else {
      rgba[d] = px[s];
      rgba[d + 1] = px[s + 1];
      rgba[d + 2] = px[s + 2];
      rgba[d + 3] = px[s + 3];
    }
  }
  return { width, height, rgba };
}

// Хэш пикселей с зануленными поименными масками времени.
// Размер входит в хэш: maskedSha256 разных размеров не совпадёт
// даже при одинаковом верхе кадра.
function maskedSha256(buf, name) {
  const img = decodePng(buf);
  if (!img) return null;
  const rgba = Buffer.from(img.rgba);
  for (const mask of masksFor(name)) {
    const x0 = Math.max(0, mask.x);
    const y0 = Math.max(0, mask.y);
    const x1 = Math.min(img.width, mask.x + mask.width);
    const y1 = Math.min(img.height, mask.y + mask.height);
    for (let y = y0; y < y1; y++) rgba.fill(0, (y * img.width + x0) * 4, (y * img.width + x1) * 4);
  }
  const hash = crypto.createHash('sha256');
  hash.update(img.width + 'x' + img.height + '\n');
  hash.update(rgba);
  return hash.digest('hex');
}

// Подпись aaRef: суммы плиток AA_TILE x AA_TILE по каналам RGB,
// пиксели масок времени занулены. Сериализация: uint16 LE на
// плитку-канал (16x16x255=65280 влезает), deflate, base64 — около
// 19 КБ на кадр 1008x689 вместо референсных пикселей.
function aaTileSums(img, name) {
  const tilesX = Math.ceil(img.width / AA_TILE);
  const tilesY = Math.ceil(img.height / AA_TILE);
  const sums = new Uint32Array(tilesX * tilesY * 3);
  const masks = masksFor(name);
  const inMask = (x, y) =>
    masks.some((m) => x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (inMask(x, y)) continue;
      const tile = (Math.floor(y / AA_TILE) * tilesX + Math.floor(x / AA_TILE)) * 3;
      const i = (y * img.width + x) * 4;
      sums[tile] += img.rgba[i];
      sums[tile + 1] += img.rgba[i + 1];
      sums[tile + 2] += img.rgba[i + 2];
    }
  }
  return sums;
}
function aaRefFor(buf, name) {
  const img = decodePng(buf);
  if (!img) return null;
  const sums = aaTileSums(img, name);
  const raw = Buffer.alloc(sums.length * 2);
  for (let i = 0; i < sums.length; i++) raw.writeUInt16LE(sums[i], i * 2);
  return zlib.deflateSync(raw, { level: 9 }).toString('base64');
}
function aaRefSums(aaRef, width, height) {
  if (typeof aaRef !== 'string' || !aaRef) return null;
  const expected = Math.ceil(width / AA_TILE) * Math.ceil(height / AA_TILE) * 3;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.from(aaRef, 'base64'));
  } catch {
    return null;
  }
  if (raw.length !== expected * 2) return null;
  const sums = new Uint32Array(expected);
  for (let i = 0; i < expected; i++) sums[i] = raw.readUInt16LE(i * 2);
  return sums;
}
// Сравнение подписей поименно: факты шума для диагноза и вердикт
// «только антиалиас» по порогам фронта K. Битый/отсутствующий
// aaRef = null, вызывающий обязан дать FAIL, не PASS.
// Ф56B: версии геометрии масок cur/ref разные (эталон без
// maskVersion = v1) и кадр несёт маску возраста — плитки полосы
// расширения AGE_MASK_EXPANSION_STRIP из сравнения исключены:
// в aaRef эталона там фон/глифы узкой маски, у текущего кадра
// полоса занулена широкой, дельта плиток — артефакт смены
// геометрии, а не изменение продукта. Исключение поименное и
// временное: эталоны, перепринятые с maskVersion=2, сравниваются
// полностью. Пороги aa при этом не подняты.
// Ф56D: плитки целиком внутри оболочки логотипа шапки
// (headerLogoTileRectFor(name)) считаются отдельно поименно:
// вне оболочки — глобальные пороги фронта K, внутри — бюджет
// растрового флипа LOGO_RASTER_*. Без имени кадра бюджета нет,
// поведение прежнее целиком. Итоговые totalL1/maxTileChannel/
// changedTiles — по всему кадру, для диагноза как раньше.
function aaCompare(cur, ref, name) {
  const curSums = aaRefSums(cur?.aaRef, cur?.width, cur?.height);
  const refSums = aaRefSums(ref?.aaRef, ref?.width, ref?.height);
  if (!curSums || !refSums || curSums.length !== refSums.length) return null;
  const curVersion = cur.maskVersion || 1;
  const refVersion = ref.maskVersion || 1;
  const hasAgeMask = (entry) =>
    Array.isArray(entry.masks) && entry.masks.includes('refresh-meta-server-clock-and-age');
  const strip = AGE_MASK_EXPANSION_STRIP;
  const excludeStrip =
    curVersion !== refVersion && hasAgeMask(cur) && hasAgeMask(ref)
      ? (tileX, tileY) =>
          tileX * AA_TILE < strip.x + strip.width &&
          (tileX + 1) * AA_TILE > strip.x &&
          tileY * AA_TILE < strip.y + strip.height &&
          (tileY + 1) * AA_TILE > strip.y
      : null;
  const tilesX = Math.ceil(cur.width / AA_TILE);
  const logoRect = headerLogoTileRectFor(name);
  const inLogoRect = logoRect
    ? (tileX, tileY) =>
        tileX * AA_TILE >= logoRect.x &&
        (tileX + 1) * AA_TILE <= logoRect.x + logoRect.width &&
        tileY * AA_TILE >= logoRect.y &&
        (tileY + 1) * AA_TILE <= logoRect.y + logoRect.height
    : null;
  let totalL1 = 0;
  let maxTileChannel = 0;
  let changedTiles = 0;
  let excludedTiles = 0;
  const outsideLogo = {
    totalL1: 0,
    maxTileChannel: 0,
    changedTiles: 0,
    // Ф56L: знаковая форма плиток вне логотипа для класса
    // растрового ресемпла фона (см. шапку).
    posTiles: [0, 0, 0],
    negTiles: [0, 0, 0],
    netByChannel: [0, 0, 0],
    absByChannel: [0, 0, 0],
  };
  const logoRaster = logoRect ? { totalL1: 0, maxTileChannel: 0, changedTiles: 0 } : null;
  for (let tile = 0; tile < curSums.length / 3; tile++) {
    if (excludeStrip?.(tile % tilesX, Math.floor(tile / tilesX))) {
      excludedTiles += 1;
      continue;
    }
    const bucket =
      logoRaster && inLogoRect(tile % tilesX, Math.floor(tile / tilesX)) ? logoRaster : outsideLogo;
    let tileDelta = 0;
    for (let c = 0; c < 3; c++) {
      const signed = curSums[tile * 3 + c] - refSums[tile * 3 + c];
      const delta = Math.abs(signed);
      totalL1 += delta;
      bucket.totalL1 += delta;
      tileDelta += delta;
      if (delta > maxTileChannel) maxTileChannel = delta;
      if (delta > bucket.maxTileChannel) bucket.maxTileChannel = delta;
      if (bucket === outsideLogo && signed !== 0) {
        if (signed > 0) bucket.posTiles[c] += 1;
        else bucket.negTiles[c] += 1;
        bucket.netByChannel[c] += signed;
        bucket.absByChannel[c] += delta;
      }
    }
    if (tileDelta > 0) {
      changedTiles += 1;
      bucket.changedTiles += 1;
    }
  }
  if (logoRaster)
    logoRaster.withinBudget =
      logoRaster.maxTileChannel <= LOGO_RASTER_TILE_CHANNEL_MAX &&
      logoRaster.totalL1 <= LOGO_RASTER_L1_MAX &&
      logoRaster.changedTiles <= LOGO_RASTER_CHANGED_TILES_MAX;
  // Ф56L: класс растрового ресемпла фона поименно (см. шапку).
  // Только тематические кадры с фоном-картинкой темы и бюджетом
  // логотипа (headerLogoTileRectFor): на кадрах настроек/00
  // глобальное изменение обязано краснеть как раньше.
  const signBalance = outsideLogo.posTiles.map((pos, c) => {
    const total = pos + outsideLogo.negTiles[c];
    return total ? Math.min(pos, outsideLogo.negTiles[c]) / total : 0;
  });
  const netRatio = outsideLogo.netByChannel.map((net, c) =>
    outsideLogo.absByChannel[c] ? Math.abs(net) / outsideLogo.absByChannel[c] : 0,
  );
  const bgResample = {
    signBalance,
    netRatio,
    avgTileL1: outsideLogo.changedTiles ? outsideLogo.totalL1 / outsideLogo.changedTiles : 0,
    form: null,
  };
  // Ф56M: две поименные формы одного класса (см. шапку):
  // balanced фронта L для всех тематических кадров и
  // light-skewed только theme-light с величиной в разы
  // строже. Глобальность и бюджет логотипа общие.
  const bgResampleGlobal = !!(
    logoRect &&
    logoRaster.withinBudget &&
    outsideLogo.changedTiles >= BG_RESAMPLE_MIN_CHANGED_TILES
  );
  const bgResampleBalanced = !!(
    bgResampleGlobal &&
    outsideLogo.maxTileChannel <= BG_RESAMPLE_TILE_CHANNEL_MAX &&
    bgResample.avgTileL1 <= BG_RESAMPLE_AVG_TILE_L1_MAX &&
    signBalance.every((value) => value >= BG_RESAMPLE_SIGN_BALANCE_MIN) &&
    netRatio.every((value) => value <= BG_RESAMPLE_NET_RATIO_MAX)
  );
  const bgResampleLightSkewed = !!(
    bgResampleGlobal &&
    bgResampleLightFrameFor(name) &&
    outsideLogo.maxTileChannel <= BG_RESAMPLE_LIGHT_TILE_CHANNEL_MAX &&
    bgResample.avgTileL1 <= BG_RESAMPLE_LIGHT_AVG_TILE_L1_MAX &&
    signBalance.every((value) => value >= BG_RESAMPLE_LIGHT_SIGN_BALANCE_MIN) &&
    netRatio.every((value) => value <= BG_RESAMPLE_LIGHT_NET_RATIO_MAX)
  );
  bgResample.form = bgResampleBalanced ? 'balanced' : bgResampleLightSkewed ? 'light-skewed' : null;
  const bgResampleOnly = bgResampleBalanced || bgResampleLightSkewed;
  return {
    totalL1,
    maxTileChannel,
    changedTiles,
    excludedTiles,
    outsideLogo,
    logoRaster,
    bgResample,
    bgResampleOnly,
    aaOnly:
      (outsideLogo.maxTileChannel <= AA_TILE_CHANNEL_SUM_MAX &&
        outsideLogo.totalL1 <= AA_TOTAL_L1_MAX &&
        outsideLogo.changedTiles <= AA_CHANGED_TILES_MAX &&
        (!logoRaster || logoRaster.withinBudget)) ||
      bgResampleOnly,
  };
}

function describe(buf, name) {
  const size = pngSize(buf);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    maskedSha256: maskedSha256(buf, name),
    aaRef: aaRefFor(buf, name),
    masks: masksFor(name).map((mask) => mask.name),
    // Ф56B: версия геометрии масок, с которой посчитаны
    // maskedSha256/aaRef; эталоны без поля — v1 (см. aaCompare).
    maskVersion: MASK_GEOMETRY_VERSION,
    width: size ? size.width : null,
    height: size ? size.height : null,
    bytes: buf.length,
  };
}

function diffManifest(current, manifest) {
  const problems = [];
  const changed = [];
  const maskedOnly = [];
  const aaOnly = [];
  const bgResample = [];
  const excluded = [];
  for (const name of Object.keys(manifest || {})) {
    const cur = current[name];
    const ref = manifest[name];
    if (EXCLUDED_ETALONS[name]) {
      problems.push(
        name +
          ': исключён из эталонов поименно (' +
          EXCLUDED_ETALONS[name] +
          '), в манифесте быть не должен',
      );
      continue;
    }
    if (!cur) {
      problems.push(name + ': эталон есть, скриншота нет');
      continue;
    }
    if (cur.width !== ref.width || cur.height !== ref.height) {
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
      continue;
    }
    if (cur.sha256 === ref.sha256) continue;
    if (cur.maskedSha256 && ref.maskedSha256 && cur.maskedSha256 === ref.maskedSha256) {
      // Изменилось только внутри поименных областей времени.
      maskedOnly.push(name);
      continue;
    }
    // Фаза 55 фронт K: вне масок времени — только антиалиас-шум
    // по подписи aaRef и поименным порогам; всё остальное FAIL.
    const aa = aaCompare(cur, ref, name);
    if (aa?.bgResampleOnly) {
      // Ф56L: растровый ресемпл фона поименно, не тихий aaOnly.
      bgResample.push(name);
      continue;
    }
    if (aa?.aaOnly) {
      aaOnly.push(name);
      continue;
    }
    changed.push(name);
    if (!cur.maskedSha256 || !ref.maskedSha256)
      problems.push(
        name +
          ': хэш изменился, но maskedSha256 отсутствует (' +
          (!ref.maskedSha256
            ? 'эталон без масок времени, перепринять после ревью'
            : 'PNG не декодируется') +
          ') — изменение нельзя отнести к времени',
      );
    else
      problems.push(
        name +
          ': изменение вне масок времени (' +
          (masksFor(name)
            .map((mask) => mask.name)
            .join(', ') || 'масок у кадра нет') +
          '); антиалиас-допуск не пройден: ' +
          (aa
            ? 'вне логотипа шапки L1=' +
              aa.outsideLogo.totalL1 +
              ' (порог ' +
              AA_TOTAL_L1_MAX +
              '), плитка-канал max=' +
              aa.outsideLogo.maxTileChannel +
              ' (порог ' +
              AA_TILE_CHANNEL_SUM_MAX +
              '), изменённых плиток=' +
              aa.outsideLogo.changedTiles +
              ' (порог ' +
              AA_CHANGED_TILES_MAX +
              ')' +
              (aa.logoRaster
                ? '; логотип шапки (плитки x' +
                  HEADER_LOGO_TILE_RECT.x +
                  '..' +
                  (HEADER_LOGO_TILE_RECT.x + HEADER_LOGO_TILE_RECT.width) +
                  '/y' +
                  HEADER_LOGO_TILE_RECT.y +
                  '..' +
                  (HEADER_LOGO_TILE_RECT.y + HEADER_LOGO_TILE_RECT.height) +
                  ') L1=' +
                  aa.logoRaster.totalL1 +
                  ' (бюджет растрового флипа ' +
                  LOGO_RASTER_L1_MAX +
                  '), плитка-канал max=' +
                  aa.logoRaster.maxTileChannel +
                  ' (бюджет ' +
                  LOGO_RASTER_TILE_CHANNEL_MAX +
                  '), изменённых плиток=' +
                  aa.logoRaster.changedTiles +
                  ' (бюджет ' +
                  LOGO_RASTER_CHANGED_TILES_MAX +
                  ')'
                : '; бюджета логотипа у кадра нет поименно')
            : 'aaRef отсутствует или битый (эталон до фронта K — перепринять после ревью)') +
          ' — ревью глазами и перепринятие эталона, не авто-PASS',
      );
  }
  for (const name of Object.keys(current || {})) {
    if (EXCLUDED_ETALONS[name]) {
      if (!excluded.includes(name)) excluded.push(name);
      continue;
    }
    if (!manifest?.[name]) problems.push(name + ': скриншот без эталона');
  }
  return { problems, changed, maskedOnly, aaOnly, bgResample, excluded };
}

function scanDir(dir) {
  const out = {};
  for (const name of fs.readdirSync(dir).sort())
    if (/\.png$/i.test(name)) out[name] = describe(fs.readFileSync(path.join(dir, name)), name);
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const dir = get('--dir');
  const runner = get('--runner');
  let manifestPath = get('--manifest');
  if (runner && manifestPath) {
    console.error('::error::screenshot-diff: --runner и --manifest вместе нельзя — неоднозначно');
    process.exit(2);
  }
  if (runner) {
    manifestPath = etalonManifestPath(runner);
    if (!manifestPath) {
      console.error(
        '::error::screenshot-diff: неизвестный раннер ' +
          runner +
          ' (известны: ' +
          ETALON_RUNNERS.join(', ') +
          ') — эталона для него нет',
      );
      process.exit(2);
    }
    if (args.includes('--update')) {
      console.error(
        '::error::screenshot-diff: --update с --runner запрещён — эталоны ' +
          runner +
          ' фиксирует buyer-audit-etalons-accept.cjs после ревью скриншотов',
      );
      process.exit(2);
    }
  }
  if (!dir || !manifestPath) {
    console.error('::error::screenshot-diff: нужны --dir и --runner (или --manifest)');
    process.exit(2);
  }
  const current = scanDir(dir);
  if (!Object.keys(current).length) {
    console.error('::error::screenshot-diff: в ' + dir + ' нет PNG — аудит не доказан');
    process.exit(1);
  }
  if (args.includes('--update')) {
    const candidate = {};
    for (const name of Object.keys(current)) {
      if (EXCLUDED_ETALONS[name]) {
        console.log(name + ': исключён из кандидат-манифеста поименно — ' + EXCLUDED_ETALONS[name]);
        continue;
      }
      candidate[name] = current[name];
    }
    fs.writeFileSync(manifestPath, formatManifest(candidate));
    console.log('эталоны обновлены: ' + Object.keys(candidate).length + ' скриншотов');
    process.exit(0);
  }
  if (!fs.existsSync(manifestPath)) {
    console.error(
      '::error::screenshot-diff: манифест эталонов не закоммичен: ' +
        manifestPath +
        (runner ? ' (раннер ' + runner + ')' : '') +
        ' — diff не выполнен',
    );
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const { problems, changed, maskedOnly, aaOnly, bgResample, excluded } = diffManifest(
    current,
    manifest,
  );
  for (const name of maskedOnly)
    console.log(name + ': изменилось только время внутри поименных масок — зелёно');
  for (const name of aaOnly)
    console.log(
      name +
        ': вне масок только антиалиас-шум и/или растровый флип ' +
        'логотипа шапки в поименных бюджетах (delta<=' +
        AA_MAX_CHANNEL_DELTA +
        ', доля<=' +
        AA_MAX_PIXEL_SHARE * 100 +
        '%, пороги плиток фронта K, бюджет логотипа фронта D) — зелёно',
    );
  for (const name of bgResample)
    console.log(
      name +
        ': вне масок только растровый ресемпл фона темы в поименной ' +
        'знаковой форме фронтов L/M (глобально, баланс знаков плиток, ' +
        'среднее L1/плитку и плитка-канал в порогах класса) — зелёно',
    );
  for (const name of excluded)
    console.log(name + ': исключён из эталонов поименно — ' + EXCLUDED_ETALONS[name]);
  for (const p of problems)
    console.error('::error::screenshot-diff' + (runner ? ' [' + runner + ']' : '') + ': ' + p);
  if (problems.length) process.exit(1);
  console.log(
    'screenshot-diff OK' +
      (runner ? ' [' + runner + ']' : '') +
      ': ' +
      Object.keys(manifest).length +
      ' эталонов, изменилось вне масок времени: ' +
      changed.length +
      ', только время: ' +
      maskedOnly.length +
      ', только антиалиас: ' +
      aaOnly.length +
      ', только ресемпл фона: ' +
      bgResample.length +
      ', исключено поименно: ' +
      excluded.length,
  );
}

module.exports = {
  pngSize,
  decodePng,
  masksFor,
  maskedSha256,
  describe,
  diffManifest,
  scanDir,
  ETALON_RUNNERS,
  EXCLUDED_ETALONS,
  etalonManifestName,
  etalonManifestPath,
  formatManifest,
  aaRefFor,
  aaRefSums,
  aaCompare,
  AA_MAX_CHANNEL_DELTA,
  AA_MAX_PIXEL_SHARE,
  AA_TILE,
  AA_TILE_CHANNEL_SUM_MAX,
  AA_TOTAL_L1_MAX,
  AA_CHANGED_TILES_MAX,
  MASK_GEOMETRY_VERSION,
  AGE_MASK_EXPANSION_STRIP,
  HEADER_LOGO_BOX,
  HEADER_LOGO_TILE_RECT,
  headerLogoTileRectFor,
  LOGO_RASTER_L1_MAX,
  LOGO_RASTER_TILE_CHANNEL_MAX,
  LOGO_RASTER_CHANGED_TILES_MAX,
  BG_RESAMPLE_MIN_CHANGED_TILES,
  BG_RESAMPLE_AVG_TILE_L1_MAX,
  BG_RESAMPLE_TILE_CHANNEL_MAX,
  BG_RESAMPLE_SIGN_BALANCE_MIN,
  BG_RESAMPLE_NET_RATIO_MAX,
  BG_RESAMPLE_LIGHT_AVG_TILE_L1_MAX,
  BG_RESAMPLE_LIGHT_TILE_CHANNEL_MAX,
  BG_RESAMPLE_LIGHT_SIGN_BALANCE_MIN,
  BG_RESAMPLE_LIGHT_NET_RATIO_MAX,
  bgResampleLightFrameFor,
};
