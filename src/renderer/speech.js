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
      .replace(/[*#`>|~]/g, '')
      .replace(/(^|\s)_+|_+(?=\s|$)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Длинный разбор режется на чанки по предложениям: Chrome ставит
  // длинный utterance на паузу примерно через 15 секунд.
  function chunkForSpeech(text, maxLen) {
    var limit = maxLen || 180;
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
        // Не режем суррогатную пару пополам (lone surrogate в utterance).
        var cc = piece.charCodeAt(cut - 1);
        if (cc >= 0xd800 && cc <= 0xdbff) cut -= 1;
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
    return (
      typeof window !== 'undefined' &&
      !!window.speechSynthesis &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  // ПРЕНД-C9: первый getVoices() в Chromium часто пуст — голоса
  // подгружаются асинхронно и приходят с событием voiceschanged.
  // Без слушателя «русского голоса нет» было ложным выводом.
  var voicesCache = null;
  var voicesListenerOn = false;
  var pendingSpeak = null;
  var speakGen = 0; // ПО-230: поколение озвучки — отложенный старый текст не говорит после нового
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
    if (voicesCache && voicesCache.length) return voicesCache;
    try {
      voicesCache = window.speechSynthesis.getVoices() || [];
      return voicesCache;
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
      pendingSpeak = null;
      window.speechSynthesis.cancel();
      const voice = findRussianVoice(opts.voiceName);
      const chunks = chunkForSpeech(clean, 180);
      // ПРЕНД-C9: pitch по умолчанию 1 (Number(undefined) — NaN, а не null).
      const pitchNum = Number(opts.pitch);
      const pitch = Number.isFinite(pitchNum) ? Math.min(2, Math.max(0, pitchNum)) : 1;
      const rateNum = Number(opts.rate);
      const rate =
        Number.isFinite(rateNum) && rateNum > 0 ? Math.min(2, Math.max(0.5, rateNum)) : 1;
      // Периодический resume() против Chrome-паузы на длинном тексте.
      const resumeTimer = setInterval(() => {
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          } else if (!window.speechSynthesis.speaking) {
            clearInterval(resumeTimer);
          }
        } catch (_e) {
          clearInterval(resumeTimer);
        }
      }, 10000);
      chunks.forEach((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.lang = 'ru-RU';
        u.rate = rate;
        u.pitch = pitch;
        if (voice) u.voice = voice;
        if (idx === chunks.length - 1) {
          u.onend = (ev) => {
            clearInterval(resumeTimer);
            if (typeof opts.onend === 'function') opts.onend(ev);
          };
        }
        u.onerror = (ev) => {
          clearInterval(resumeTimer);
          if (typeof opts.onerror === 'function') opts.onerror(ev);
        };
        window.speechSynthesis.speak(u);
      });
      return {
        ok: true,
        voice: voice ? voice.name : null,
        russianVoice: !!voice,
        chars: clean.length,
        chunks: chunks.length,
      };
    } catch (e) {
      return { ok: false, reason: 'speak-failed', message: String((e && e.message) || e) };
    }
  }

  function stop() {
    speakGen += 1;
    pendingSpeak = null;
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
