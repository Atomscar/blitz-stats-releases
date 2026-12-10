// Blitz Stats — озвучка «Умного разбора» (идея №20).
// Web Speech API (speechSynthesis) — встроен в Chromium/Electron,
// бесплатно, без сервера и без ключа. Кнопка «Прослушать разбор» —
// опция, а не замена текста: русских голосов в системе может не быть
// (тогда честно говорим об этом, а не молчим).
// Модуль живёт в РЕНДЕРЕ (renderer), не в main: speechSynthesis есть
// только в окне Chromium. UMD: работает и в браузере, и в Node
// (в Node — isSupported() === false, speak() возвращает честную ошибку).
// Никаких звёздочек и markdown в озвучке: текст чистится перед чтением.
'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlitzSpeech = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Убрать markdown/звёздочки, заголовки, лишние пробелы — для голоса.
  function stripForSpeech(text) {
    return String(text || '')
      .replace(/[*_#`>|~]/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isSupported() {
    return (
      typeof window !== 'undefined' &&
      !!window.speechSynthesis &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  function listVoices() {
    if (!isSupported()) return [];
    try {
      return window.speechSynthesis.getVoices() || [];
    } catch (e) {
      return [];
    }
  }

  function findRussianVoice(preferredName) {
    const voices = listVoices();
    if (preferredName) {
      const byName = voices.filter(function (v) {
        return v.name === preferredName;
      });
      if (byName.length) return byName[0];
    }
    const ru = voices.filter(function (v) {
      return (v.lang || '').toLowerCase().indexOf('ru') === 0;
    });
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
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = 'ru-RU';
      u.rate = Math.min(2, Math.max(0.5, Number(opts.rate) || 1));
      u.pitch = Math.min(2, Math.max(0, Number(opts.pitch) == null ? 1 : Number(opts.pitch)));
      const voice = findRussianVoice(opts.voiceName);
      if (voice) u.voice = voice;
      if (typeof opts.onend === 'function') u.onend = opts.onend;
      if (typeof opts.onerror === 'function') u.onerror = opts.onerror;
      window.speechSynthesis.speak(u);
      return {
        ok: true,
        voice: voice ? voice.name : null,
        russianVoice: !!voice,
        chars: clean.length,
      };
    } catch (e) {
      return { ok: false, reason: 'speak-failed', message: String((e && e.message) || e) };
    }
  }

  function stop() {
    if (!isSupported()) return { ok: false, reason: 'unsupported' };
    try {
      window.speechSynthesis.cancel();
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'stop-failed' };
    }
  }

  function isSpeaking() {
    if (!isSupported()) return false;
    try {
      return !!window.speechSynthesis.speaking;
    } catch (e) {
      return false;
    }
  }

  return {
    stripForSpeech: stripForSpeech,
    isSupported: isSupported,
    listVoices: listVoices,
    findRussianVoice: findRussianVoice,
    speak: speak,
    stop: stop,
    isSpeaking: isSpeaking,
  };
});
