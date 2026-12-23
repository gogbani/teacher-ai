/* Lysna Gemini Flash TTS player (Kore voice, Iraqi Arabic).
   Plays audio from POST /api/tts and exposes simple callbacks.
   Callers keep their browser speechSynthesis path as a fallback
   whenever this reports an error. */
(function (global) {
  'use strict';
  var current = null;
  var failCount = 0, disabledUntil = 0;

  function stop() {
    var active = current;
    current = null;
    if (!active) return;
    if (active.controller) active.controller.abort();
    try {
      if (active.audio) {
        active.audio.pause();
        active.audio.src = '';
      }
    } catch (e) {}
    try {
      if (active.url) URL.revokeObjectURL(active.url);
    } catch (e) {}
  }

  function speak(text, opts) {
    opts = opts || {};
    if (Date.now() < disabledUntil) {
      if (opts.onerror) opts.onerror();
      return null;
    }
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) {
      if (opts.onerror) opts.onerror();
      return null;
    }
    stop();
    var token = { audio: null, url: null, controller: new AbortController() };
    current = token;

    function fail() {
      if (current !== token) return;
      current = null;
      failCount++;
      if (failCount >= 2) { disabledUntil = Date.now() + 10 * 60 * 1000; failCount = 0; }
      if (token.url) {
        try { URL.revokeObjectURL(token.url); } catch (e) {}
      }
      if (opts.onerror) opts.onerror();
    }

    function done() {
      if (current !== token) return;
      current = null;
      if (token.url) {
        try { URL.revokeObjectURL(token.url); } catch (e) {}
      }
      if (opts.onend) opts.onend();
    }

    var gender = opts.gender;
    if (!gender) {
      try { gender = window.localStorage.getItem('lysna-tutor') === 'girl' ? 'female' : 'male'; } catch (e) { gender = 'female'; }
    }
    fetch('/api/tts', {
      method: 'POST',
      signal: token.controller.signal,
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ text: clean, lang: opts.lang || 'ar', gender: gender }),
    })
      .then(function (res) {
        if (!res.ok) throw new Error('tts ' + res.status);
        return res.blob();
      })
      .then(function (blob) {
        if (current !== token) return;
        token.url = URL.createObjectURL(blob);
        var audio = new Audio(token.url);
        token.audio = audio;
        audio.preload = 'auto';
        audio.volume = Math.max(0, Math.min(1, opts.volume == null ? 1 : opts.volume));
        audio.onplaying = function () {
          if (current !== token) return;
          failCount = 0;
          if (opts.onstart) opts.onstart();
        };
        audio.ontimeupdate = function () {
          if (current !== token || !isFinite(audio.duration) || audio.duration <= 0) return;
          if (opts.onprogress) opts.onprogress(Math.min(1, audio.currentTime / audio.duration));
        };
        audio.onended = done;
        audio.onerror = fail;
        var p = audio.play();
        if (p && p.catch) p.catch(fail);
      })
      .catch(fail);
    return token;
  }

  global.LysnaGeminiTts = { speak: speak, stop: stop };
})(window);
