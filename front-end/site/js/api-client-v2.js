/* ==========================================================================
   LYSNA api-client.js
   Browser-side API client that talks only to this frontend Worker's /api/*
   endpoints. No backend URLs or backend secrets exist in the browser.
   Chat uses SSE streaming so tokens render as they arrive.
   ========================================================================== */
(function () {
  'use strict';

  async function requestJson(path, options) {
    try {
      var res = await fetch(path, options || {});
      var data = null;
      try { data = await res.json(); } catch (e) {}
      return { ok: res.ok, status: res.status, data: data };
    } catch (err) {
      return { ok: false, status: 0, data: null, error: err && err.message };
    }
  }

  function postJson(path, payload, signal) {
    return requestJson(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: signal
    });
  }

  /**
   * POST JSON and consume text/event-stream from the tutor pipeline.
   * handlers: { onStatus, onMeta, onDelta, onReply, onDone, onError }
   * Resolves with { ok, status, data } matching the previous postJson shape
   * (data = final `done` payload, or error payload).
   */
  async function postTutorStream(path, payload, signal, handlers) {
    handlers = handlers || {};
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var idle, deadline, verified = '', sessionId;
    function cancel() { if (controller) controller.abort(); }
    function resetIdle() {
      if (!controller || !window.setTimeout) return;
      window.clearTimeout(idle);
      // The server sends a heartbeat every eight seconds while generating.
      idle = window.setTimeout(cancel, verified ? 4000 : 30000);
    }
    function recover() {
      if (!verified || (signal && signal.aborted)) return null;
      var data = {ok:true, partial:true, reply:verified, steps:[verified], sessionId:sessionId};
      if (handlers.onDone) handlers.onDone(data);
      return {ok:true, status:200, data:data};
    }
    if (controller && signal) {
      if (signal.aborted) cancel();
      else signal.addEventListener('abort', cancel, {once:true});
    }
    if (controller && window.setTimeout) deadline = window.setTimeout(cancel, 80000);
    resetIdle();
    try {
      var res = await fetch(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream'
        },
        body: JSON.stringify(Object.assign({ stream: true }, payload || {})),
        signal: controller ? controller.signal : signal
      });

      var ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok && !ctype.includes('text/event-stream')) {
        var errData = null;
        try { errData = await res.json(); } catch (e) {}
        if (handlers.onError) handlers.onError(errData || { error: 'Request failed.' });
        return { ok: false, status: res.status, data: errData };
      }

      /* Non-stream fallback (older backend) */
      if (!ctype.includes('text/event-stream') || !res.body) {
        var data = null;
        try { data = await res.json(); } catch (e) {}
        if (data && data.ok && handlers.onDone) handlers.onDone(data);
        if (data && !data.ok && handlers.onError) handlers.onError(data);
        return { ok: !!(data && data.ok), status: res.status, data: data };
      }

      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var finalData = null;
      var sawError = null;

      function dispatchBlock(block) {
        var lines = block.split('\n');
        var eventName = 'message';
        var dataLines = [];
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i];
          if (line.indexOf('event:') === 0) {
            eventName = line.slice(6).trim();
          } else if (line.indexOf('data:') === 0) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (!dataLines.length) return;
        var raw = dataLines.join('\n');
        var parsed = null;
        try { parsed = JSON.parse(raw); } catch (e) { return; }

        if (eventName === 'status' && handlers.onStatus) handlers.onStatus(parsed);
        else if (eventName === 'meta') {
          sessionId = parsed.sessionId;
          if (handlers.onMeta) handlers.onMeta(parsed);
        }
        else if (eventName === 'delta' && handlers.onDelta) handlers.onDelta(parsed);
        else if (eventName === 'reply') {
          // Only the server's reviewed reply can survive a broken stream.
          if (typeof parsed.text === 'string' && parsed.text.trim()) verified = parsed.text;
          if (handlers.onReply) handlers.onReply(parsed);
        }
        else if (eventName === 'done') {
          finalData = parsed;
          if (handlers.onDone) handlers.onDone(parsed);
        } else if (eventName === 'error') {
          sawError = parsed;
          if (handlers.onError) handlers.onError(parsed);
        }
      }

      while (!finalData && !sawError) {
        var chunk = await reader.read();
        if (chunk.done) {
          buffer += decoder.decode();
          if (buffer.trim()) dispatchBlock(buffer);
          break;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
        var parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() || '';
        for (var p = 0; p < parts.length && !finalData && !sawError; p++) {
          if (parts[p].trim()) dispatchBlock(parts[p]);
        }
        resetIdle();
      }
      if (finalData || sawError) {
        // A completed response does not need to wait for transport shutdown.
        reader.cancel().catch(function(){});
        return {ok:!!(finalData && finalData.ok), status:res.status, data:finalData || sawError};
      }
      return recover() || {ok:false, status:res.status, data:null};
    } catch (err) {
      if (verified && !sawError && !(signal && signal.aborted)) return recover();
      if (handlers.onError) {
        handlers.onError({ error: err && err.message ? err.message : 'Network error' });
      }
      return { ok: false, status: 0, data: null, error: err && err.message };
    } finally {
      if (controller && signal) signal.removeEventListener('abort', cancel);
      if (window.clearTimeout) {
        window.clearTimeout(idle);
        window.clearTimeout(deadline);
      }
    }
  }

  window.LysnaApi = {
    health: async function () {
      try {
        var res = await fetch('/api/health');
        return await res.json();
      } catch (e) {
        return { ok: false, backendLinked: false };
      }
    },
    me: function () {
      return requestJson('/api/me');
    },
    confirmCurriculum: function (payload) {
      return postJson('/api/onboarding/curriculum', payload);
    },
    signup: function (payload) {
      return postJson('/api/signup', payload);
    },
    login: function (payload) {
      return postJson('/api/auth/login', payload);
    },
    logout: function () {
      return requestJson('/api/auth/logout', { method: 'POST' });
    },
    getStudent: function (email) {
      return requestJson('/api/student?email=' + encodeURIComponent(email || ''));
    },
    getCurriculum: function (params) {
      var q = new URLSearchParams();
      if (params && params.stage) q.set('stage', params.stage);
      if (params && params.className) q.set('className', params.className);
      if (params && params.q) q.set('q', params.q);
      var qs = q.toString();
      return requestJson('/api/curriculum' + (qs ? '?' + qs : ''));
    },
    getSubjectDetail: function (subjectPath) {
      return requestJson('/api/curriculum/subject?path=' + encodeURIComponent(subjectPath || ''));
    },
    getSessions: function (email) {
      var qs = email ? '?email=' + encodeURIComponent(email) : '';
      return requestJson('/api/sessions' + qs);
    },
    getSession: function (sessionId) {
      return requestJson('/api/sessions/' + encodeURIComponent(sessionId || ''));
    },
    deleteSession: function (sessionId) {
      return requestJson('/api/sessions/' + encodeURIComponent(sessionId || ''), { method: 'DELETE' });
    },
    sendChat: function (payload, signal, handlers) {
      return postTutorStream('/api/chat', payload, signal, handlers);
    },
    startLesson: function (payload, signal, handlers) {
      return postTutorStream('/api/lesson', payload, signal, handlers);
    },
    practice: function (payload, signal) {
      return postJson('/api/practice', payload, signal);
    }
  };
})();
