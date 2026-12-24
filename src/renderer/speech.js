// Blitz Stats — озвучка «Умного разбора» (идея №20).
// Web Speech API (speechSynthesis) — встроен в Chromium/Electron,
// бесплатно, без сервера и без ключа. Кнопка «Прослушать разбор» —
// опция, а не замена текста: русских голосов в системе может не быть
// (тогда честно говорим об этом, а не молчим).
// Модуль живёт в РЕНДЕРЕ (renderer), не в main: speechSynthesis есть
// только в окне Chromium. UMD: работает и в браузере, и в Node
// (в Node — isSupported() === false, speak() возвращает честную ошибку).
// Никаких звёздочек и markdown в озвучке: текст чистится перед чтением.

((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlitzSpeech = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Убрать markdown/звёздочки, заголовки, лишние пробелы — для голоса.
  // ПРЕНД-C9: '_' внутри ника (ник_игрока) сохраняется — съедаются
  // только markdown-подчёркивания по краям слов.
  function entityChar(cp) {
    return Number.isInteger(cp) && cp >= 32 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
      ? String.fromCodePoint(cp)
      : ' ';
  }
  // П28LR28-LR01/LR02: форма слова — по записи числа: дробная запись
  // («61,00») всегда «процента/градуса», целые — обычная плюрализация;
  // forms[3] — особая дробная форма (л.с.).
  function pluralSpeech(num, forms) {
    const s = String(num).replace(/[\s\u00a0\u202f]/g, '');
    if (/[.,]/.test(s)) return forms[3] || forms[1];
    const v = Math.abs(Number(s.replace(',', '.'))) % 100;
    const b = v % 10;
    return b === 1 && v !== 11
      ? forms[0]
      : b >= 2 && b <= 4 && !(v >= 12 && v <= 14)
        ? forms[1]
        : forms[2];
  }
  function stripForSpeech(text) {
    return (
      String(text || '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        // ПBU-230: голые URL вслух не читаются.
        .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
        // ПАW8-230: HTML-теги не читаются; математические < > сохраняются.
        .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
        // ПBU-230: HTML-сущности декодируются (&amp; -> &, &lt; -> <).
        // ПCU-230: код вне Unicode/суррогат — пробел, не RangeError.
        // FW-230: ОДИН проход: &#38;lt; и &amp;lt; дают литерал &lt;,
        // а не двойной декод в '<'.
        .replace(
          /&#x([0-9a-fA-F]+);|&#(\d+);|&(mdash|ndash|laquo|raquo|copy|reg|trade|hellip|bull|middot|deg|plusmn|times|divide|minus|le|ge|ne|rarr|larr|uarr|darr|harr|infin|asymp|sect|para|euro|pound|yen|cent|curren|brvbar|uml|ordf|ordm|iexcl|iquest|szlig|agrave|eacute|ccedil|ntilde|ouml|uuml)(?:;|(?![a-z0-9]))|&(amp|lt|gt|quot|apos|nbsp)(?:;|(?![a-z0-9]))|&[a-z][a-z0-9]+;/gi, // GV13: &amp без ; тоже сущность
          (_m, hex, dec, named, basic) => {
            if (hex) return entityChar(parseInt(hex, 16));
            if (dec) return entityChar(Number(dec));
            if (basic) {
              return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[
                basic.toLowerCase()
              ];
            }
            if (named) {
              return (
                {
                  mdash: '—',
                  ndash: '–',
                  laquo: '«',
                  raquo: '»',
                  copy: '©',
                  reg: '®',
                  trade: '™',
                  hellip: '…',
                  bull: '•',
                  middot: '·',
                  deg: '°',
                  plusmn: '±',
                  times: '×',
                  divide: '÷',
                  minus: '−',
                  le: '≤',
                  ge: '≥',
                  ne: '≠',
                  rarr: '→',
                  larr: '←',
                  uarr: '↑',
                  darr: '↓',
                  harr: '↔',
                  infin: '∞',
                  asymp: '≈',
                  sect: '§',
                  para: '¶',
                  euro: '€',
                  pound: '£',
                  yen: '¥',
                  cent: '¢',
                  curren: '¤',
                  brvbar: '¦',
                  uml: '¨',
                  ordf: 'ª',
                  ordm: 'º',
                  iexcl: '¡',
                  iquest: '¿',
                  szlig: 'ß',
                  agrave: 'à',
                  eacute: 'é',
                  ccedil: 'ç',
                  ntilde: 'ñ',
                  ouml: 'ö',
                  uuml: 'ü',
                }[String(named).toLowerCase()] || ' '
              );
            }
            return ' '; // ПEZ3-230: неизвестная именованная сущность не читается дословно
          },
        )
        // GV11: bidi/управляющие/невидимые не читаются и не едут в лог.
        .replace(
          // biome-ignore lint/suspicious/noControlCharactersInRegex: вырезаются намеренно
          /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|\u034f/g,
          ' ',
        )
        // ПCU-230: '|' — разделитель таблицы, не склеивает числа 61|95.
        .replace(/\|/g, ' ')
        .replace(/[*#`~]/g, '')
        .replace(/(^|\s)>+\s?/g, '$1')
        .replace(/(^|\s)_+|_+(?=\s|$)/g, '$1')
        // П27ES-VL11: символы и сокращения раскрываются словами для голоса.
        // П28LR28-LR02: единица склоняется по предшествующему числу.
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*км\/ч/g,
          (_m, n) =>
            n + ' ' + pluralSpeech(n, ['километр в час', 'километра в час', 'километров в час']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*м\/с/g,
          (_m, n) =>
            n + ' ' + pluralSpeech(n, ['метр в секунду', 'метра в секунду', 'метров в секунду']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*л\.с\./g,
          (_m, n) =>
            n +
            ' ' +
            pluralSpeech(n, [
              'лошадиная сила',
              'лошадиные силы',
              'лошадиных сил',
              'лошадиной силы',
            ]),
        )
        .replace(/км\/ч/g, 'километров в час')
        .replace(/м\/с/g, 'метров в секунду')
        .replace(/л\.с\./g, 'лошадиных сил')
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*дн\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['день', 'дня', 'дней']),
        ) /* DH2159D16-ZJJ02 */
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*нед\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['неделя', 'недели', 'недель']),
        ) /* DH2159D16-ZJJ02 */
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*мес\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['месяц', 'месяца', 'месяцев']),
        ) /* DH2159D16-ZJJ02 */
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*сут\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['сутки', 'суток', 'суток']),
        ) /* DH2159D16-ZJJ02 */
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*ед\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['единица', 'единицы', 'единиц']),
        ) /* DH2159D16-ZJJ02 */
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*шт\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['штука', 'штуки', 'штук']),
        ) /* DH2159D16-ZJJ02 */
        .replace(
          /(?<![А-Яа-яЁёA-Za-z])дн\.(?![А-Яа-яЁёA-Za-z])/g,
          'дней',
        ) /* DH2159D16-ZJJ02 без числа */
        .replace(
          /(?<![А-Яа-яЁёA-Za-z])нед\.(?![А-Яа-яЁёA-Za-z])/g,
          'недель',
        ) /* DH2159D16-ZJJ02 без числа */
        .replace(
          /(?<![А-Яа-яЁёA-Za-z])мес\.(?![А-Яа-яЁёA-Za-z])/g,
          'месяцев',
        ) /* DH2159D16-ZJJ02 без числа */
        .replace(
          /(?<![А-Яа-яЁёA-Za-z])сут\.(?![А-Яа-яЁёA-Za-z])/g,
          'суток',
        ) /* DH2159D16-ZJJ02 без числа */
        .replace(
          /(?<![А-Яа-яЁёA-Za-z])ед\.(?![А-Яа-яЁёA-Za-z])/g,
          'единиц',
        ) /* DH2159D16-ZJJ02 без числа */
        .replace(
          /(?<![А-Яа-яЁёA-Za-z])шт\.(?![А-Яа-яЁёA-Za-z])/g,
          'штук',
        ) /* DH2159D16-ZJJ02 без числа */
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*мс(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['миллисекунда', 'миллисекунды', 'миллисекунд']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*мм(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['миллиметр', 'миллиметра', 'миллиметров']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*см(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['сантиметр', 'сантиметра', 'сантиметров']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*км(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['километр', 'километра', 'километров']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*кг(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['килограмм', 'килограмма', 'килограммов']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*мин\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['минута', 'минуты', 'минут']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*(?:сек|с)\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['секунда', 'секунды', 'секунд']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*ч\.?(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['час', 'часа', 'часов']),
        )
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*м(?![А-Яа-яЁёA-Za-z])/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['метр', 'метра', 'метров']),
        )
        .replace(/ср\.(?=\s+([А-Яа-яЁё]+))/g, (_m, w) =>
          /^(выживаемость|точность|эффективность|результативность|стабильность|активность|популярность|броня|динамика|доля|частота|вероятность|длительность|дальность|подвижность|скорость|величина|перезарядка|скорострельность|проходимость|маскировка|заметность|маневренность|прочность|мощность|масса|оценка|награда|прибыль|сумма|статистика|цель|роль|серия|игра|карта|победа)$/i.test(
            w,
          )
            ? 'средняя'
            : /^(броню|динамику|долю|частоту|величину|перезарядку|маскировку|массу|оценку|награду|сумму|статистику|серию|игру|карту|победу)$/i.test(
                  w,
                )
              ? 'среднюю'
              : /^(выживаемости|точности|эффективности|результативности|стабильности|активности|популярности|брони|броне|динамики|динамике|доли|доле|частоты|частоте|вероятности|длительности|дальности|подвижности|скорости|величины|величине|перезарядки|перезарядке|скорострельности|проходимости|маскировки|маскировке|заметности|маневренности|прочности|мощности|массы|массе|оценки|оценке|награды|награде|прибыли|суммы|сумме|статистики|статистике|цели|роли|серии|игры|игре|карты|карте|победы|победе|выживаемостью|точностью|эффективностью|результативностью|стабильностью|активностью|популярностью|бронёй|броней|динамикой|долей|частотой|вероятностью|длительностью|дальностью|подвижностью|скоростью|величиной|перезарядкой|скорострельностью|проходимостью|маскировкой|заметностью|маневренностью|прочностью|мощностью|массой|оценкой|наградой|прибылью|суммой|статистикой|целью|ролью|серией|игрой|картой|победой)$/i.test(
                    w,
                  )
                ? 'средней'
                : /^(урона|опыта|винрейта|процента|показателя|результата|уровня|рейтинга|значения|количества|числа|места|отношения)$/i.test(
                      w,
                    )
                  ? 'среднего'
                  : /^(урону|опыту|винрейту|проценту|показателю|результату|уровню|рейтингу|значению|количеству|числу|месту|отношению)$/i.test(
                        w,
                      )
                    ? 'среднему'
                    : /^(уроном|опытом|винрейтом|процентом|показателем|результатом|уровнем|рейтингом|значением|временем|количеством|числом|местом|отношением)$/i.test(
                          w,
                        )
                      ? 'средним'
                      : /^(уроне|опыте|винрейте|проценте|показателе|результате|уровне|рейтинге|значении|количестве|числе|месте|отношении)$/i.test(
                            w,
                          )
                        ? 'среднем'
                        : /^(значение|время|количество|число|место|отношение|поражение)$/i.test(w)
                          ? 'среднее'
                          : /^(бои|победы|поражения|фраги|танки)$/i.test(w)
                            ? 'средние'
                            : /^(фрагов|очков|выстрелов|боёв|боев|побед|поражений|танков|игроков|попаданий|пробитий|засветов|медалей|дней|часов|минут|секунд|метров|километров|процентов|наград|игр|карт|серий|целей|ролей)$/i.test(
                                  w,
                                )
                              ? 'среднее число'
                              : 'средний',
        ) /* DH2159D16-ZJJ01 родительный множественный согласован */
        .replace(/т\.д\./gi, (m) => (m[0] === 'Т' ? 'Так далее' : 'так далее'))
        .replace(/т\.п\./gi, (m) => (m[0] === 'Т' ? 'Тому подобное' : 'тому подобное'))
        .replace(/т\.е\./gi, (m) => (m[0] === 'Т' ? 'То есть' : 'то есть'))
        .replace(/т\.к\./gi, (m) => (m[0] === 'Т' ? 'Так как' : 'так как')) // П29OW29-OW02
        .replace(/[≈~]\s*(?=\d)/g, 'примерно ')
        .replace(/→/g, ' затем ')
        .replace(/←/g, ' обратно ')
        .replace(/↑/g, ' вверх ')
        .replace(/↓/g, ' вниз ')
        .replace(/≥/g, ' не меньше ')
        .replace(/≤/g, ' не больше ')
        .replace(/×/g, ' умножить на ')
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*°/g,
          (_m, n) => n + ' ' + pluralSpeech(n, ['градус', 'градуса', 'градусов']),
        )
        .replace(/°/g, () => ' градусов ')
        .replace(/(^|[\s(])[−-]\s*(?=\d)/g, '$1минус ')
        .replace(
          /(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*%/g,
          (_m, num) => num + ' ' + pluralSpeech(num, ['процент', 'процента', 'процентов']),
        )
        .replace(/%/g, ' процент ')
        .replace(/\s+/g, ' ')
        .trim()
    );
  }

  // Длинный разбор режется на чанки по предложениям: Chrome ставит
  // длинный utterance на паузу примерно через 15 секунд.
  function chunkForSpeech(text, maxLen) {
    // ПАW8-230: limit >= 2 — maxLen=1 на emoji и отрицательный не вешают цикл.
    var limitNum = Math.floor(Number(maxLen));
    var limit = Number.isFinite(limitNum) && limitNum > 0 ? Math.max(2, limitNum) : 180;
    // ПЛОК2-230: точка между цифрами (61.95) — десятичная дробь,
    // а не конец предложения.
    // ПBU-230: «т.д.»/«т.п.»/«т.е.»/«т.к.» — не конец предложения.
    // ПCU-230: плейсхолдер выбирается отсутствующим в исходнике —
    // собственный \uE001 пользователя не превращается в точку.
    var srcText = String(text || '').replace(/(\p{M}{20})\p{M}+/gu, '$1'); // MAXR2-W10: графема не раздувает чанк
    var placeholder = null;
    for (var pc = 0xe001; pc <= 0xe00f; pc++) {
      var cand = String.fromCharCode(pc);
      if (srcText.indexOf(cand) === -1) {
        placeholder = cand;
        break;
      }
    }
    var protectedText = placeholder
      ? srcText.replace(/([Тт])\.(д|п|е|к)\./g, '$1' + placeholder + '$2' + placeholder)
      : srcText;
    var parts = protectedText.match(/[^.!?…]+(?:\.(?=\d)[^.!?…]*)*[.!?…]*\s*/g) || [protectedText];
    var chunks = [];
    var cur = '';
    parts.forEach((part) => {
      var piece = part.trim();
      if (!piece) return;
      while (piece.length > limit) {
        var cut = piece.lastIndexOf(' ', limit);
        if (cut <= 0) cut = limit;
        // П25CF-OV03: режем только по границе графемы и НЕ дальше
        // лимита: откатываемся назад от суррогатной пары, ZWJ-цепочки
        // и комбинирующих знаков (прежний ход вперёд давал чанки
        // длиннее лимита с одинокими суррогатами).
        var insideGrapheme = (at) =>
          at > 0 &&
          at < piece.length &&
          (piece[at] === '\u200d' ||
            piece[at - 1] === '\u200d' ||
            /\p{M}/u.test(piece[at]) ||
            (piece.charCodeAt(at - 1) >= 0xd800 && piece.charCodeAt(at - 1) <= 0xdbff) ||
            (piece.charCodeAt(at) >= 0xdc00 && piece.charCodeAt(at) <= 0xdfff));
        while (cut > 1 && insideGrapheme(cut)) cut -= 1;
        if (cut <= 1 || insideGrapheme(cut)) {
          // Одна графема длиннее лимита: режем по кодовым точкам.
          cut = 0;
          for (const ch of piece) {
            if (cut && cut + ch.length > limit) break;
            cut += ch.length;
            if (cut >= limit) break;
          }
          if (cut <= 0) cut = Math.min(limit, piece.length);
        }
        if (cur) {
          chunks.push(cur);
          cur = '';
        }
        chunks.push(piece.slice(0, cut).trim());
        piece = piece.slice(cut).trim();
      }
      if (cur && cur.length + 1 + piece.length > limit) {
        chunks.push(cur);
        cur = piece;
      } else {
        cur = cur ? cur + ' ' + piece : piece;
      }
    });
    if (cur) chunks.push(cur);
    return chunks.filter(Boolean).flatMap((c) => {
      const t = placeholder ? c.split(placeholder).join('.') : c;
      // П25CF-OV03: финальная нарезка по кодовым точкам, не по кодовым
      // единицам: ZWJ-цепочка emoji не даёт одиноких суррогатов, лимит
      // длины в кодовых единицах не превышается.
      const out = [];
      let curChunk = '';
      for (const ch of t) {
        if (curChunk && curChunk.length + ch.length > Math.max(limit, 2)) {
          out.push(curChunk);
          curChunk = ch;
        } else curChunk += ch;
      }
      if (curChunk) out.push(curChunk);
      return out;
    }); // MAXR2-W10
  }

  function isSupported() {
    try {
      return (
        typeof window !== 'undefined' &&
        !!window.speechSynthesis &&
        typeof SpeechSynthesisUtterance !== 'undefined'
      );
    } catch (_e) {
      return false; // ПАW8-230: бросающий getter speechSynthesis — не краш
    }
  }

  // ПРЕНД-C9: первый getVoices() в Chromium часто пуст — голоса
  // подгружаются асинхронно и приходят с событием voiceschanged.
  // Без слушателя «русского голоса нет» было ложным выводом.
  var voicesCache = null;
  var voicesListenerOn = false;
  var pendingSpeak = null;
  // FW-230: терминальный колбэк ровно один: stop()/новый speak()
  // завершают предыдущую озвучку через onerror('canceled'), а не
  // оставляют вызывающего висеть без onend/onerror навсегда.
  var activeSpeak = null; // {onend, onerror, settled}
  var pendingCallbacks = null;
  function settleCallbacks(rec, kind, ev) {
    if (!rec || rec.settled) return;
    rec.settled = true;
    const cb = kind === 'error' ? rec.onerror : rec.onend;
    if (typeof cb === 'function') {
      try {
        cb(ev);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
  function settleActive(kind, ev) {
    const rec = activeSpeak;
    activeSpeak = null;
    settleCallbacks(rec, kind, ev);
  }
  function settlePending() {
    const rec = pendingCallbacks;
    pendingCallbacks = null;
    settleCallbacks(rec, 'error', { error: 'canceled' });
  }
  var speakGen = 0; // ПО-230: поколение озвучки — отложенный старый текст не говорит после нового
  var resumeTimer = null; // ПАW8-230: один активный resume-interval, чистится stop/speak/ошибкой
  function clearResumeTimer() {
    if (resumeTimer != null) {
      clearInterval(resumeTimer);
      resumeTimer = null;
    }
  }
  function ensureVoicesListener() {
    if (voicesListenerOn || !isSupported()) return;
    try {
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          voicesCache = null;
          if (pendingSpeak) {
            var run = pendingSpeak;
            pendingSpeak = null;
            run();
          }
        });
        voicesListenerOn = true;
      }
    } catch (_e) {
      /* слушатель не критичен — speak ниже с таймаут-фолбэком */ if (
        globalThis.__blitzNoteSwallowed
      )
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  function listVoices() {
    if (!isSupported()) return [];
    ensureVoicesListener();
    // HR15-230: без voiceschanged кэш не держим — иначе список голосов
    // вечно не свежий; с слушателем кэш сбрасывает событие.
    if (voicesListenerOn && voicesCache?.length) return voicesCache.slice();
    try {
      const raw = window.speechSynthesis.getVoices();
      // HR13-230: getVoices() не массив (строка/мусор) — пустой список.
      const list = Array.isArray(raw) ? raw.slice() : [];
      voicesCache = voicesListenerOn ? list : null;
      return list.slice(); // ПАW8-230: копия — мутация вызывающего не портит кэш
    } catch (_e) {
      return [];
    }
  }

  function findVoiceForLang(langCode, preferredName) {
    // ПCU-230: null/мусорные записи голосов пропускаются, кэш не отравлен.
    const voices = listVoices().filter((v) => v && typeof v === 'object');
    if (preferredName) {
      const byName = voices.filter((v) => {
        try {
          return v.name === preferredName;
        } catch (_e) {
          void _e;
          return false;
        }
      });
      if (byName.length) return byName[0];
    }
    // П29RS29DH-RS07: точная локаль главнее, затем голос по умолчанию,
    // затем первый по языку; 'EN'/'en_US' нормализуются.
    const want = String(langCode || 'ru')
      .toLowerCase()
      .replace(/_/g, '-');
    const code = want.split('-')[0] || 'ru';
    let best = null;
    let bestScore = -1;
    for (const v of voices) {
      try {
        if (typeof v.lang !== 'string') continue;
        const vl = v.lang.toLowerCase().replace(/_/g, '-');
        if (vl !== code && vl.indexOf(code + '-') !== 0) continue;
        const score = (vl === want ? 4 : 0) + (v.default === true ? 2 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = v;
        }
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    return best;
  }
  function findRussianVoice(preferredName) {
    return findVoiceForLang('ru', preferredName);
  }

  // speak(text, {voiceName, rate=1, pitch=1, onend, onerror}) -> {ok, reason?}
  function speak(text, opts) {
    opts = opts || {};
    let clean,
      inputTruncated = false; // П28MW28-MW05
    try {
      clean = stripForSpeech(typeof text === 'string' ? text.slice(0, 50 * 180) : text); // MAXR2-W11 кап до strip/chunk
      inputTruncated =
        typeof text === 'string' &&
        text.length > 50 * 180 &&
        stripForSpeech(text.slice(50 * 180, 50 * 180 + 4096)).length > 0;
    } catch (_e) {
      // HR14-230: бросающий toString текста — честный {ok:false}.
      void _e;
      return {
        ok: false,
        reason: 'invalid-text',
        message: 'Нечего озвучивать: текст разбора пуст.',
      };
    }
    if (!clean) {
      // ПEZ3-230+GV14: пустой speak отменяет pending и активную озвучку.
      speakGen += 1;
      pendingSpeak = null;
      settlePending();
      settleActive('error', { error: 'canceled' });
      clearResumeTimer();
      if (isSupported()) {
        try {
          window.speechSynthesis.cancel();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return { ok: false, reason: 'empty', message: 'Нечего озвучивать: текст разбора пуст.' };
    }
    if (!isSupported())
      return {
        ok: false,
        reason: 'unsupported',
        message: 'В этом окне нет синтеза речи (Web Speech API недоступен).',
      };
    try {
      // ПDH0939D15-WY03+П28MW28-MW06: volume 0 (и строкой '0' из синка) — честный отказ, не полная громкость.
      const volumeNum =
        typeof opts.volume === 'number'
          ? opts.volume
          : typeof opts.volume === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(opts.volume.trim())
            ? Number(opts.volume)
            : NaN;
      const volume = Number.isFinite(volumeNum) ? Math.min(1, Math.max(0, volumeNum)) : 1;
      if (volume === 0) {
        speakGen += 1;
        pendingSpeak = null;
        settlePending();
        settleActive('error', { error: 'canceled' });
        clearResumeTimer();
        try {
          window.speechSynthesis.cancel();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        return {
          ok: false,
          reason: 'volume-zero',
          message: 'Громкость звуков 0% — озвучка не запущена, поднимите ползунок громкости.',
        };
      }
      ensureVoicesListener();
      // Голоса ещё не подгрузились: ждём voiceschanged, но не дольше
      // 600 мс — потом говорим голосом по умолчанию с lang ru-RU.
      if (!listVoices().length && !opts._voicesWaited) {
        var deferredOpts = Object.assign({}, opts, { _voicesWaited: true });
        var myGen = ++speakGen;
        var fired = false;
        var fire = () => {
          if (fired) return;
          fired = true;
          if (myGen !== speakGen) return; // пришёл новый speak/stop — старый текст молчит
          pendingCallbacks = null; // колбэки переходят активной озвучке ниже
          const started234 = speak(clean, deferredOpts); // П23DS234 итог отложенного старта — вызывающему
          if (typeof opts.onstart === 'function') opts.onstart(started234);
        };
        settlePending(); // прежняя отложенная озвучка отменена этой
        // П27IL-ZD06: вход в pending сразу гасит активную речь и
        // завершает её canceled, как немедленный speak/stop — старый
        // разбор не говорит поверх нажатия нового до fire.
        settleActive('error', { error: 'canceled' });
        clearResumeTimer();
        try {
          window.speechSynthesis.cancel();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        pendingCallbacks = { onend: opts.onend, onerror: opts.onerror, settled: false };
        pendingSpeak = fire;
        setTimeout(fire, 600);
        return {
          ok: true,
          pending: true,
          voice: null,
          // ПDH0939D15-WY01: голоса ещё не проверены — null («неизвестно»),
          // а не false («русского голоса нет»): вывод до проверки врёт.
          russianVoice: null,
          voiceFound: null,
          truncated: inputTruncated || chunkForSpeech(clean, 180).length > 50, // П28MW28-MW05
          chars: clean.length,
        };
      }
      speakGen += 1; // немедленная озвучка отменяет отложенную старую
      var genNow = speakGen;
      pendingSpeak = null;
      settlePending();
      settleActive('error', { error: 'canceled' }); // FW-230: вытесненная озвучка завершена
      clearResumeTimer(); // ПАW8-230: предыдущий interval не живёт дальше
      window.speechSynthesis.cancel();
      activeSpeak = { onend: opts.onend, onerror: opts.onerror, settled: false };
      // ПCU-230: голос по языку озвучки; en не форсит русский голос.
      const langCode =
        { ru: 'ru', en: 'en', uk: 'uk', ua: 'uk' } /* П29QX29-QX07 алиас ua */[
          String(opts.language || 'ru')
            .toLowerCase()
            .split(/[-_]/)[0]
        ] || 'ru';
      const voice = findVoiceForLang(
        { ru: 'ru-RU', en: 'en-US', uk: 'uk-UA' }[langCode] || langCode,
        opts.voiceName,
      ); // RS07 точная локаль utterance
      var allChunks = chunkForSpeech(clean, 180); // ПАW8-230: кап очереди — не больше 50 utterance
      var truncated = inputTruncated || allChunks.length > 50; // П28MW28-MW05
      const chunks = truncated ? allChunks.slice(0, 50) : allChunks;
      // ПРЕНД-C9: pitch по умолчанию 1 (Number(undefined) — NaN, а не null).
      const pitchNum = Number(opts.pitch);
      const pitch = Number.isFinite(pitchNum) ? Math.min(2, Math.max(0, pitchNum)) : 1;
      const rateNum = Number(opts.rate);
      const rate =
        Number.isFinite(rateNum) && rateNum > 0 ? Math.min(2, Math.max(0.5, rateNum)) : 1;
      // biome-ignore format: компактно (лимит строк модуля), периодический resume() против Chrome-паузы
      let watchdogTicks = 0, watchdogMaxTicks = Math.max(180, chunks.length * 12), watchdogDeadlineAt = Date.now() + watchdogMaxTicks * 10000, pausedSinceAt = null; // DH0944D16-ZAB08 сторож по реальному времени: throttled-интервал скрытого окна не растягивает resume/watchdog в разы; тики — только backstop при откате часов
      // biome-ignore format: компактно (лимит строк модуля)
      resumeTimer = setInterval(() => {
        try {
          if (++watchdogTicks > watchdogMaxTicks || Date.now() >= watchdogDeadlineAt) { clearResumeTimer(); if (genNow === speakGen) { try { window.speechSynthesis.cancel(); } catch (_e2) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2); } settleActive('error', { error: 'watchdog-timeout' }); } } else if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            pausedSinceAt = null;
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          } else if (window.speechSynthesis.paused) {
            /* П26EE-UI01/DH0944D16-ZAB08: пауза движка — resume на первом же тике после неё (номинал 10 с, throttled до ~60 с), а не через 7 тиков; пользовательской паузы озвучки нет, resume идемпотентен */
            if (pausedSinceAt == null) pausedSinceAt = Date.now();
            window.speechSynthesis.resume();
            pausedSinceAt = null;
          } else if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
            clearResumeTimer();
            if (genNow === speakGen) settleActive('end', { type: 'end' }); /* DH1129D16-ZBV05 движок замолчал, onend потерян — колбэк завершается один раз */
          }
        } catch (_e) {
          clearResumeTimer();
          if (genNow === speakGen) settleActive('error', { error: 'watchdog-error' }); /* DH1129D16-ZBV05 */
        }
      }, 10000);
      var errorHandled = false;
      chunks.forEach((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        // ПBJ4-230: голос/язык по языку интерфейса, как в web.
        u.lang = { ru: 'ru-RU', en: 'en-US', uk: 'uk-UA' }[langCode] || 'ru-RU';
        u.rate = rate;
        u.pitch = pitch;
        u.volume = volume; // ПDH0939D15-WY03
        if (voice) u.voice = voice;
        if (idx === chunks.length - 1) {
          u.onend = (ev) => {
            if (genNow !== speakGen) return;
            clearResumeTimer();
            settleActive('end', ev);
          };
        }
        u.onerror = (ev) => {
          // ПАW8-230: первая ошибка останавливает очередь, onerror — один раз.
          if (genNow !== speakGen || errorHandled) return;
          errorHandled = true;
          clearResumeTimer();
          try {
            window.speechSynthesis.cancel();
          } catch (_e) {
            /* очередь уже остановлена ниже по факту ошибки */ if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_e);
          }
          settleActive('error', ev);
        };
        window.speechSynthesis.speak(u);
      });
      return {
        ok: true,
        voice: voice ? voice.name : null,
        // ПАW8-230: флаг честный — preferred немецкий голос не «русский».
        russianVoice: !!voice && (voice.lang || '').toLowerCase().indexOf('ru') === 0,
        // ПDH0939D15-WY02: подпись — по языку озвучки и факту голоса,
        // en/uk с найденным голосом не «русского голоса нет».
        voiceFound: !!voice,
        language: langCode,
        chars: clean.length,
        chunks: chunks.length,
        truncated: truncated,
      };
    } catch (_e) {
      // ПАW8-230: бросок utterance посреди чанков — очередь отменяется, interval чистится.
      // biome-ignore format: компактно, порядок слева направо
      [settleActive('error', { error: 'speak-failed' }), globalThis.__blitzNoteSwallowed?.(_e)]; // П28OF28-OF08 сырой текст — в диагностику
      clearResumeTimer();
      try {
        if (isSupported()) window.speechSynthesis.cancel();
      } catch (_e2) {
        /* cancel не удался — ошибка ниже всё равно честная */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e2);
      }
      return { ok: false, reason: 'speak-failed', message: 'Озвучка прервана.' };
    }
  }

  function stop() {
    speakGen += 1;
    pendingSpeak = null;
    settlePending();
    settleActive('error', { error: 'canceled' }); // FW-230: вызывающий не висит
    clearResumeTimer(); // ПАW8-230
    if (!isSupported()) return { ok: false, reason: 'unsupported' };
    try {
      window.speechSynthesis.cancel();
      return { ok: true };
    } catch (_e) {
      return { ok: false, reason: 'stop-failed' };
    }
  }

  function isSpeaking() {
    if (!isSupported()) return false;
    try {
      return !!window.speechSynthesis.speaking;
    } catch (_e) {
      return false;
    }
  }

  return {
    stripForSpeech: stripForSpeech,
    chunkForSpeech: chunkForSpeech,
    isSupported: isSupported,
    listVoices: listVoices,
    findRussianVoice: findRussianVoice,
    findVoiceForLang: findVoiceForLang,
    speak: speak,
    stop: stop,
    isSpeaking: isSpeaking,
  };
});
