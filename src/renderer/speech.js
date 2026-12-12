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
  function stripForSpeech(text) {
    return String(text || '')
      .replace(/<[^>]*>/g, ' ') // ПАW8-230: HTML-теги не читаются вслух
      .replace(/[*#`>|~]/g, '')
      .replace(/(^|\s)_+|_+(?=\s|$)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Длинный разбор режется на чанки по предложениям: Chrome ставит
  // длинный utterance на паузу примерно через 15 секунд.
  function chunkForSpeech(text, maxLen) {
    // ПАW8-230: limit >= 2 — maxLen=1 на emoji и отрицательный не вешают цикл.
    var limitNum = Math.floor(Number(maxLen));
    var limit = Number.isFinite(limitNum) && limitNum > 0 ? Math.max(2, limitNum) : 180;
    // ПЛОК2-230: точка между цифрами (61.95) — десятичная дробь,
    // а не конец предложения.
    var parts = String(text || '').match(/[^.!?…]+(?:\.(?=\d)[^.!?…]*)*[.!?…]*\s*/g) || [
      String(text || ''),
    ];
    var chunks = [];
    var cur = '';
    parts.forEach((part) => {
      var piece = part.trim();
      if (!piece) return;
      while (piece.length > limit) {
        var cut = piece.lastIndexOf(' ', limit);
        if (cut <= 0) cut = limit;
        // Не режем суррогатную пару пополам (lone surrogate в utterance)
        // и гарантируем прогресс: cut никогда не откатывается в 0.
        var cc = piece.charCodeAt(cut - 1);
        if (cc >= 0xd800 && cc <= 0xdbff) cut = cut > 1 ? cut - 1 : cut + 1;
        if (cut <= 0) cut = Math.min(limit, piece.length);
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
    return chunks.filter(Boolean);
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
      /* слушатель не критичен — speak ниже с таймаут-фолбэком */
    }
  }
  function listVoices() {
    if (!isSupported()) return [];
    ensureVoicesListener();
    if (voicesCache && voicesCache.length) return voicesCache.slice();
    try {
      voicesCache = (window.speechSynthesis.getVoices() || []).slice();
      return voicesCache.slice(); // ПАW8-230: копия — мутация вызывающего не портит кэш
    } catch (_e) {
      return [];
    }
  }

  function findRussianVoice(preferredName) {
    const voices = listVoices();
    if (preferredName) {
      const byName = voices.filter((v) => v.name === preferredName);
      if (byName.length) return byName[0];
    }
    const ru = voices.filter((v) => (v.lang || '').toLowerCase().indexOf('ru') === 0);
    return ru[0] || null;
  }

  // speak(text, {voiceName, rate=1, pitch=1, onend, onerror}) -> {ok, reason?}
  function speak(text, opts) {
    opts = opts || {};
    const clean = stripForSpeech(text);
    if (!clean)
      return { ok: false, reason: 'empty', message: 'Нечего озвучивать: текст разбора пуст.' };
    if (!isSupported())
      return {
        ok: false,
        reason: 'unsupported',
        message: 'В этом окне нет синтеза речи (Web Speech API недоступен).',
      };
    try {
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
          speak(clean, deferredOpts);
        };
        pendingSpeak = fire;
        setTimeout(fire, 600);
        return { ok: true, pending: true, voice: null, russianVoice: false, chars: clean.length };
      }
      speakGen += 1; // немедленная озвучка отменяет отложенную старую
      var genNow = speakGen;
      pendingSpeak = null;
      clearResumeTimer(); // ПАW8-230: предыдущий interval не живёт дальше
      window.speechSynthesis.cancel();
      const voice = findRussianVoice(opts.voiceName);
      // ПАW8-230: кап очереди — не больше 50 utterance.
      var allChunks = chunkForSpeech(clean, 180);
      var truncated = allChunks.length > 50;
      const chunks = truncated ? allChunks.slice(0, 50) : allChunks;
      // ПРЕНД-C9: pitch по умолчанию 1 (Number(undefined) — NaN, а не null).
      const pitchNum = Number(opts.pitch);
      const pitch = Number.isFinite(pitchNum) ? Math.min(2, Math.max(0, pitchNum)) : 1;
      const rateNum = Number(opts.rate);
      const rate =
        Number.isFinite(rateNum) && rateNum > 0 ? Math.min(2, Math.max(0.5, rateNum)) : 1;
      // Периодический resume() против Chrome-паузы на длинном тексте.
      resumeTimer = setInterval(() => {
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          } else if (!window.speechSynthesis.speaking) {
            clearResumeTimer();
          }
        } catch (_e) {
          clearResumeTimer();
        }
      }, 10000);
      var errorHandled = false;
      chunks.forEach((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.lang = 'ru-RU';
        u.rate = rate;
        u.pitch = pitch;
        if (voice) u.voice = voice;
        if (idx === chunks.length - 1) {
          u.onend = (ev) => {
            if (genNow !== speakGen) return;
            clearResumeTimer();
            if (typeof opts.onend === 'function') opts.onend(ev);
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
            /* очередь уже остановлена ниже по факту ошибки */
          }
          if (typeof opts.onerror === 'function') opts.onerror(ev);
        };
        window.speechSynthesis.speak(u);
      });
      return {
        ok: true,
        voice: voice ? voice.name : null,
        // ПАW8-230: флаг честный — preferred немецкий голос не «русский».
        russianVoice: !!voice && (voice.lang || '').toLowerCase().indexOf('ru') === 0,
        chars: clean.length,
        chunks: chunks.length,
        truncated: truncated,
      };
    } catch (e) {
      // ПАW8-230: бросок конструктора utterance посреди чанков — уже
      // поставленные в очередь чанки отменяются, interval чистится.
      clearResumeTimer();
      try {
        if (isSupported()) window.speechSynthesis.cancel();
      } catch (_e2) {
        /* cancel не удался — ошибка ниже всё равно честная */
      }
      return { ok: false, reason: 'speak-failed', message: String((e && e.message) || e) };
    }
  }

  function stop() {
    speakGen += 1;
    pendingSpeak = null;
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
    speak: speak,
    stop: stop,
    isSpeaking: isSpeaking,
  };
});
