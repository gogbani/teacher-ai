/* ==========================================================================
   LYSNA api-client.js
   Browser-side API client that talks only to this frontend Worker's /api/*
   endpoints. No backend URLs or backend secrets exist in the browser.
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

  function postJson(path, payload) {
    return requestJson(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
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
    sendChat: function (payload) {
      return postJson('/api/chat', payload);
    },
    startLesson: function (payload) {
      return postJson('/api/lesson', payload);
    },
    practice: function (payload) {
      return postJson('/api/practice', payload);
    }
  };
})();
