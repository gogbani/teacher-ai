/* LYSNA chat page behaviour: live AI tutor via Cloudflare AI Gateway + D1 curricula + D1 sessions,
   whiteboard rendering (steps, formulas, tables, diagrams, textbook images),
   drawer, settings, study timer, and board drawing. */
(function () {
  'use strict';

  var app = document.getElementById('app');
  var greetView = document.getElementById('greetView');
  var boardStartView = document.getElementById('boardStartView');
  var msgsView = document.getElementById('msgsView');
  var modes = Array.prototype.slice.call(document.querySelectorAll('.mode'));

  function T(key) { return (window.LysnaI18n && LysnaI18n.t(key)) || key; }
  function lang() {
    if (window.LysnaI18n && LysnaI18n.current) return LysnaI18n.current;
    if (window.LysnaI18nResolve && LysnaI18nResolve.resolve) return LysnaI18nResolve.resolve();
    return 'ar';
  }
  function pick(obj) { return obj && (obj[lang()] || obj.en || obj.ar) || ''; }
  function catalogLabel(value) {
    return String(value == null ? '' : value).replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  }
  function gradeLabel(grade, fallback) {
    return catalogLabel(grade && pick(grade.labels)) || catalogLabel(fallback);
  }
  /* UI label for a curriculum tree value (stage / className / subject).
     Content (lesson titles, book pages, PDFs) is never passed through this. */
  function CL(kind, name) {
    var I18n = window.LysnaI18n;
    return I18n && I18n.curriculumLabel ? I18n.curriculumLabel(kind, name) : name;
  }
  /* Same label in a specific language (used for the English subtitle). */
  function CLang(l, kind, name) {
    var I18n = window.LysnaI18n;
    return I18n && I18n.curriculumLabelIn ? I18n.curriculumLabelIn(l, kind, name) : name;
  }

  /* Never show the raw lesson payload. Strips wrapping code fences and, if a
     string is still a structured tutor payload (e.g. stored by an older
     backend), keeps only its student-facing fields. */
  function sanitizeTutorText(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s) { return ''; }
    var fenced = s.match(/^```(?:json|jsonc|js|javascript)?\s*([\s\S]*?)```$/i);
    if (fenced) { s = fenced[1].trim(); }
    if (/^\{[\s\S]*\}$/.test(s) && /"(?:title|reply|introSpeech|steps|blocks)"/.test(s)) {
      try {
        var obj = JSON.parse(s);
        var out = obj.reply || obj.introSpeech || (Array.isArray(obj.steps) ? obj.steps.join(' ') : '') || obj.title || '';
        if (out) { return String(out).trim(); }
      } catch (e) {
        var m = s.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (m) { try { return JSON.parse('"' + m[1] + '"').trim(); } catch (e2) {} }
      }
      return '';
    }
    return s.split(/\r?\n/).filter(function (line) {
      var l = line.trim();
      if (!l) { return false; }
      if (/^```/.test(l)) { return false; }
      if (/^[{}\[\],:]+$/.test(l)) { return false; }
      if (/^"(?:title|reply|introSpeech|steps|blocks|implicit_question|implicit_answer)"\s*:/.test(l)) { return false; }
      return true;
    }).join('\n').trim();
  }

  function sanitizeSteps(steps) {
    return (Array.isArray(steps) ? steps : []).map(sanitizeTutorText).filter(Boolean);
  }

  /* ---------- student context & session state ---------- */
  /* Bumped whenever the student explicitly leaves the board, so a slow
     board response can never pull them back into it. */
  var boardSessionToken = 0;

  /* Server-side account profile (locked curriculum). Null when signed out. */
  var accountState = null;
  function applyAccountAccess() {
    var isUniversity = Boolean(accountState && accountState.level === 'university');
    var booksBtn = document.getElementById('booksModeBtn');
    if (booksBtn) { booksBtn.hidden = isUniversity; }
    if (isUniversity) {
      var params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'books' || window.location.hash === '#books') {
        showToast(T('chat.curriculaUnavailable'));
      }
      if (books && !books.hidden) { books.hidden = true; app.classList.remove('books-open'); }
    }
  }
  function loadAccount() {
    function requireSignIn() {
      var language = (function () {
        try {
          var p = new URLSearchParams(window.location.search).get('lang');
          if (p) return p;
        } catch (e) {}
        try { return localStorage.getItem('lysna-lang') || 'ar'; } catch (e2) { return 'ar'; }
      })();
      var href = 'signin.html' + (language && language !== 'ar' ? '?lang=' + encodeURIComponent(language) : '');
      window.location.replace(href);
    }
    if (!window.LysnaApi || !window.LysnaApi.me) {
      requireSignIn();
      return;
    }
    window.LysnaApi.me().then(function (res) {
      if (res && res.ok && res.data && res.data.account) {
        accountState = res.data.account;
        applyAccountAccess();
        if (books && !books.hidden && !bookState.tree) openBooks();
        resumeExercise();
        // Opening the chat page must not automatically open the book picker.
        return;
      }
      requireSignIn();
    }, requireSignIn);
  }
  loadAccount();

  var sessionState = {
    sessionId: null,
    subjectPath: '',
    subject: '',
    className: '',
    stage: '',
    lessonIndex: null,
    lessonTopic: '',
    pendingImageDataUrl: null,
    pendingImageName: ''
  };

  function schoolPupilNeedsLesson() {
    return Boolean(accountState && accountState.level !== 'university' && accountState.onboarded);
  }
  function hasLessonZone() {
    return Boolean(sessionState.subjectPath && sessionState.lessonIndex);
  }
  function maybeRequireLessonStart() {
    if ((accountState && !schoolPupilNeedsLesson()) || sessionState.sessionId || hasLessonZone()) { return; }
    openRequiredLessonPicker();
  }
  function showLessonZoneChip() {
    if (!chipsBar) { return; }
    chipsBar.innerHTML = '';
    if (!hasLessonZone()) {
      chipsBar.hidden = true;
      return;
    }
    var chip = document.createElement('span');
    chip.className = 'lesson-zone-chip';
    chip.textContent = (sessionState.subject || '') + ' · ' + (sessionState.lessonTopic || '');
    chipsBar.appendChild(chip);
    chipsBar.hidden = false;
  }

  function getSignupProfile() {
    try {
      var saved = JSON.parse(window.localStorage.getItem('lysna-signup') || 'null');
      return saved && typeof saved === 'object' ? saved : {};
    } catch (e) { return {}; }
  }

  function applyAccountDisplay() {
    var profile = getSignupProfile();
    var email = (profile.email || '').trim();
    var settingsEmail = document.getElementById('settingsAccountEmail');
    if (settingsEmail) settingsEmail.textContent = email;
    if (!email) {
      var fallbackLabel = T('chat.yourAccount');
      if (!fallbackLabel || fallbackLabel === 'chat.yourAccount') { fallbackLabel = 'Your account'; }
      document.querySelectorAll('.account-mail').forEach(function (el) { el.textContent = fallbackLabel; });
      document.querySelectorAll('.account .avatar, .set-account .avatar').forEach(function (el) { el.textContent = 'L'; });
      return;
    }
    var initial = email.charAt(0).toUpperCase();
    document.querySelectorAll('.account-mail').forEach(function (el) { el.textContent = email; });
    document.querySelectorAll('.account .avatar, .set-account .avatar').forEach(function (el) { el.textContent = initial; });
  }
  applyAccountDisplay();
  window.addEventListener('pageshow', applyAccountDisplay);

  /* ---------- views ---------- */
  function hasMessages() { return msgsView.children.length > 0; }
  function showChat() {
    boardStartView.hidden = true;
    greetView.hidden = hasMessages();
    msgsView.hidden = !hasMessages();
    app.setAttribute('data-mode', 'chat');
    modes.forEach(function (o, i) { o.classList.toggle('is-active', i === 0); });
  }
  function showBoardStart() {
    greetView.hidden = true;
    msgsView.hidden = true;
    boardStartView.hidden = false;
    app.setAttribute('data-mode', 'board');
    modes.forEach(function (o, i) { o.classList.toggle('is-active', i === 1); });
  }
  modes.forEach(function (m, i) {
    m.addEventListener('click', function () {
      if (i !== 1) { boardSessionToken++; resetBoardStartRequest(); }
      i === 1 ? showBoardStart() : showChat();
    });
  });

  /* ---------- toast ---------- */
  var toast = document.getElementById('toast');
  var toastTimer = null;
  function showToast(msg) {
    toast.textContent = msg;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 2600);
  }

  /* ---------- model picker (top bar) ---------- */
  var tutorMode = 0; /* 0 step by step, 1 quick, 2 practice */
  var sel = document.getElementById('titleMenu');
  if (sel) {
    var selBtn = sel.querySelector('.lang-select-btn');
    var menu = sel.querySelector('.lang-menu');
    function closeMenu() {
      sel.classList.remove('open');
      if (menu) { menu.hidden = true; }
      if (selBtn) { selBtn.setAttribute('aria-expanded', 'false'); }
    }
    selBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = menu.hidden;
      if (willOpen) { sel.classList.add('open'); menu.hidden = false; selBtn.setAttribute('aria-expanded', 'true'); }
      else { closeMenu(); }
    });
    menu.addEventListener('click', function (e) { e.stopPropagation(); });
    sel.querySelectorAll('.lang-option').forEach(function (opt, i) {
      opt.addEventListener('click', function () {
        resetDrill();
        tutorMode = Number(opt.getAttribute('data-mode') || i);
        sel.querySelectorAll('.lang-option').forEach(function (o) { o.classList.remove('is-active'); });
        opt.classList.add('is-active');
        closeMenu();
        showToast(opt.querySelector('strong').textContent);
      });
    });
    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeMenu(); } });
  }

  /* ---------- drawer sidebar & D1 recent sessions ---------- */
  var side = document.getElementById('side');
  var backdrop = document.getElementById('backdrop');
  var boardMenuBtn = document.getElementById('sheetClose');
  var drawerOpener = null;
  var sessionLoadRequest = 0, conversationGeneration=0, lessonController=null;
  var pendingChats=new Set();
  function invalidateTurn(){
    endDictation(true);
    if(window.LysnaGeminiTts && window.LysnaGeminiTts.clear)window.LysnaGeminiTts.clear();
    conversationGeneration++;
    if(lessonController)lessonController.abort();
    lessonController=null;
    pendingChats.forEach(function(controller){controller.abort();});
    pendingChats.clear();
  }
  function openSide(event) {
    drawerOpener = event.currentTarget;
    var onBoard = drawerOpener === boardMenuBtn;
    app.classList.toggle('is-board-drawer', onBoard);
    if (onBoard) {
      boardMenuBtn.setAttribute('aria-expanded', 'true');
      sheet.inert = true;
    }
    side.hidden = false;
    backdrop.hidden = false;
    showMenuView();
    refreshRecents();
    if (onBoard) { document.getElementById('sideClose').focus(); }
  }
  function closeSide() {
    side.hidden = true;
    backdrop.hidden = true;
    app.classList.remove('is-board-drawer');
    boardMenuBtn.setAttribute('aria-expanded', 'false');
    sheet.inert = false;
    if (drawerOpener) { drawerOpener.focus(); drawerOpener = null; }
  }
  document.getElementById('menuBtn').addEventListener('click', openSide);
  boardMenuBtn.addEventListener('click', openSide);
  document.getElementById('sideClose').addEventListener('click', closeSide);
  backdrop.addEventListener('click', closeSide);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !side.hidden && app.classList.contains('is-board-drawer') && !sideSettingsView.open) { closeSide(); }
  });
  function leaveBoardForSessionChange() {
    invalidateTurn();
    resetDrill();
    boardSessionToken++;
    resetBoardStartRequest();
    resetFollowUp();
    if (sheet.hidden) { return; }
    sheet.hidden = true;
    wbChatInput.value = '';
    clearBoardAttachment();
    resetBoardRecording();
    stopWriting();
    setTutorControls(false);
    setVolumeOpen(false);
    stopNarration();
  }

  function refreshRecents() {
    if (!window.LysnaApi || !window.LysnaApi.getSessions) { return; }
    var profile = getSignupProfile();
    window.LysnaApi.getSessions(profile.email || '').then(function (res) {
      if (!res || !res.ok || !res.data || !Array.isArray(res.data.sessions) || !res.data.sessions.length) {
        return;
      }
      var nav = document.querySelector('.recents');
      if (!nav) { return; }
      var label = nav.querySelector('.recents-label');
      nav.innerHTML = '';
      if (label) { nav.appendChild(label); }
      res.data.sessions.slice(0, 12).forEach(function (sess) {
        var btn = document.createElement('button');
        btn.className = 'recent';
        btn.type = 'button';
        if (sess.id === sessionState.sessionId) { btn.setAttribute('aria-current', 'true'); }
        var span = document.createElement('span');
        span.textContent = sess.title || sess.subject || sess.subject_path || 'Lesson chat';
        btn.appendChild(span);
        btn.addEventListener('click', function () {
          if (!sheet.hidden && sess.id === sessionState.sessionId) { closeSide(); return; }
          loadSessionFromDb(sess.id);
        });
        nav.appendChild(btn);
      });
    });
  }

  function loadSessionFromDb(sessionId) {
    closeSide();
    if (!window.LysnaApi || !window.LysnaApi.getSession) { return; }
    var request = ++sessionLoadRequest;
    window.LysnaApi.getSession(sessionId).then(function (res) {
      if (request !== sessionLoadRequest) { return; }
      if (!res || !res.ok || !res.data || !res.data.session) {
        showToast('Could not load chat session.');
        return;
      }
      leaveBoardForSessionChange();
      var s = res.data.session;
      sessionState.sessionId = s.id;
      sessionState.subjectPath = s.subject_path || '';
      sessionState.subject = s.subject || '';
      sessionState.lessonIndex = s.lesson_index || null;
      sessionState.lessonTopic = s.lesson_topic || s.title || '';
      showLessonZoneChip();
      msgsView.innerHTML = '';
      (res.data.messages || []).forEach(function (m) {
        if (m.role === 'user') {
          addMsg('user', m.content);
        } else if (m.role === 'assistant') {
          var meta = null;
          var steps = null;
          try { meta = m.metadata_json ? JSON.parse(m.metadata_json) : null; } catch (e) {}
          try { steps = m.steps_json ? JSON.parse(m.steps_json) : null; } catch (e) {}
          var histSteps = sanitizeSteps(Array.isArray(steps) && steps.length ? steps : [m.content]);
          var sheetPayload = meta ? {
            label: sanitizeTutorText(meta.title || s.title) || T('chat.sheetQ'),
            text: sanitizeTutorText(m.content),
            steps: histSteps.length ? histSteps : sheetStepsFor('question'),
            blocks: Array.isArray(meta.blocks) ? meta.blocks : [],
            introSpeech: sanitizeTutorText(meta.introSpeech),
            implicit_question: sanitizeTutorText(meta.implicit_question),
            implicit_answer: sanitizeTutorText(meta.implicit_answer),
            source: meta.source
          } : null;
          addTutorMessage(m.content, sheetPayload);
        }
      });
      showChat();
      scrollMsgs(true);
    }).catch(function () {
      if (request === sessionLoadRequest) { showToast('Could not load chat session.'); }
    });
  }

  /* ---------- messaging ---------- */
  /* Keep the conversation pinned to the newest message only when the pupil is
     already at the bottom. Scrolling up to read an earlier explanation is
     never yanked back down by a late reply, image or resize. */
  var msgsPinned = true;
  var msgsScrollQueued = false;
  function msgsNearBottom() {
    return msgsView.scrollHeight - msgsView.scrollTop - msgsView.clientHeight < 96;
  }
  msgsView.addEventListener('scroll', function () {
    msgsPinned = msgsNearBottom();
  }, { passive: true });
  function scrollMsgs(force) {
    if (force) { msgsPinned = true; }
    if (!msgsPinned || msgsScrollQueued) { return; }
    msgsScrollQueued = true;
    window.requestAnimationFrame(function () {
      msgsScrollQueued = false;
      if (msgsPinned) { msgsView.scrollTop = msgsView.scrollHeight; }
    });
  }
  /* Images and viewport changes alter message height after insertion. */
  msgsView.addEventListener('load', function (e) {
    if (e.target && e.target.tagName === 'IMG') { scrollMsgs(); }
  }, true);
  window.addEventListener('resize', function () { scrollMsgs(); });
  if(window.visualViewport)window.visualViewport.addEventListener('resize',function(){scrollMsgs();});
  if(window.ResizeObserver)new ResizeObserver(function(){scrollMsgs();}).observe(msgsView);
  function addMsg(kind, text) {
    var div = document.createElement('div');
    div.className = 'msg ' + kind;
    div.textContent = text;
    msgsView.appendChild(div);
    showChat();
    /* A message the pupil just sent should always be visible. */
    scrollMsgs(kind === 'user');
    return div;
  }

  // A procedural glass orb. Moving fold and rim light are drawn on demand;
  // there are no video, image or network assets for this indicator.
  function paintThinkingOrb(canvas) {
    var ctx = canvas.getContext('2d');
    if (!ctx) { canvas.classList.add('typing-orb-static'); return; }
    var n = canvas.width;
    var image = ctx.createImageData(n, n);
    var d = image.data;
    var points = [];
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        var x = (i + .5 - n / 2) / (n / 2 - 2);
        var y = (j + .5 - n / 2) / (n / 2 - 2);
        var r = Math.hypot(x, y);
        if (r <= 1.022) {
          var z = Math.sqrt(Math.max(0, 1 - r * r));
          points.push([4 * (j * n + i), x, y, r, z,
            Math.min(1, Math.max(0, (1.022 - r) * 49))]);
        }
      }
    }
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var start = performance.now();
    var dt = -Infinity;
    function draw(now) {
      if (!canvas.isConnected) { return; }
      dt = now;
      var t = reduced.matches ? .6 : (now - start) * Math.PI * 2 / 4100 + .6;
      var angle = reduced.matches ? -.45 + .72 * Math.sin(.6) : -.45 + Math.PI * (now - start) / 4100;
      if (!reduced.matches) {
        var gB = 12 + 12 * (.5 + .5 * Math.sin(t));
        var gA = .36 + .32 * (.5 + .5 * Math.sin(t));
        canvas.style.filter = 'drop-shadow(0 0 ' + gB.toFixed(1) + 'px rgba(122,156,237,' + gA.toFixed(3) + '))';
      }
      var co = Math.cos(angle), si = Math.sin(angle);
      var p1 = Math.sin(t), p2 = Math.cos(t), p3 = Math.sin(2 * t - .75);
      var seamC = reduced.matches ? .33 : .33 + .26 * Math.sin(3 * t + 1.2);
      var bandC = reduced.matches ? .40 : .40 + .22 * Math.sin(2 * t + 2.0);
      var darkV = reduced.matches ? .17 * p2 : .17 * p2 + .10 * Math.sin(3 * t + .7);
      var L = reduced.matches ? 0 : .45 * Math.sin(t);
      var lc = Math.cos(L), ls = Math.sin(L);
      for (var k = 0; k < points.length; k++) {
        var p = points[k], a = p[0], x = p[1], y = p[2], r = p[3], z = p[4];
        var u = x * co + y * si, v = -x * si + y * co;
        var flow = u + .50 * Math.sin(2.3 * v + 1.2 * p1) + .25 * p2 * z + .15 * p3;
        var fold = flow + .10 * p1;
        var dark = Math.exp(-3.2 * fold * fold - 2.0 * (v - darkV) * (v - darkV));
        var seam = Math.exp(-9.0 * (flow + seamC) * (flow + seamC) - 1.4 * (v + .15) * (v + .15));
        var band = Math.exp(-5.5 * (flow - bandC) * (flow - bandC) - 1.1 * (v - .35) * (v - .35));
        var teal = .5 + .5 * Math.sin(1.8 * u - 1.4 * v + 1.1 * p1 + .8);
        var xl = x * lc + y * ls, yl = -x * ls + y * lc;
        var top = Math.max(0, -.56 * xl - .7 * yl + .22 * z);
        var rim = Math.pow(Math.min(r, 1), 7) * (.46 + .54 * top);
        var cool = .5 + .5 * Math.sin(3.1 * u - 2.2 * v + .8 * p1);
        var r0 = 121 - 45 * teal, g0 = 169 + 36 * teal, b0 = 217 - 4 * teal;
        d[a] = r0 - 58 * dark + 85 * seam + 74 * band + 58 * rim + 34 * top + 18 * cool;
        d[a+1] = g0 - 62 * dark + 62 * seam + 64 * band + 52 * rim + 26 * top - 16 * cool;
        d[a+2] = b0 - 52 * dark + 44 * seam + 50 * band + 30 * rim + 15 * top + 14 * cool;
        d[a+3] = 255 * p[5];
      }
      ctx.putImageData(image, 0, 0);
      if (!reduced.matches) { requestAnimationFrame(draw); }
    }
    draw(start);
  }

  function addTyping() {
    var typing = document.createElement('div');
    typing.className = 'msg tutor typing';
    typing.setAttribute('role', 'status');
    var status = document.createElement('span');
    status.className = 'typing-status';
    var orb = document.createElement('canvas');
    orb.className = 'typing-orb';
    orb.width = orb.height = 112;
    orb.setAttribute('aria-hidden', 'true');
    typing.appendChild(status);
    typing.appendChild(orb);
    msgsView.appendChild(typing);
    status.textContent = T('chat.typing');
    paintThinkingOrb(orb);
    showChat();
    scrollMsgs();
    return typing;
  }

  function addTutorMessage(replyText, sheetData) {
    var div = addMsg('tutor', sanitizeTutorText(replyText) || T('chat.parseFallback'));
    if (sheetData && sheetData.source && sheetData.source.matchedLessons && sheetData.source.matchedLessons[0]) {
      var l = sheetData.source.matchedLessons[0];
      var meta = document.createElement('small');
      meta.className = 'msg-source-meta';
      meta.textContent = (sheetData.source.subjectPath ? sheetData.source.subjectPath + ' · ' : '')
        + l.lessonPageName + pageLabel(l);
      div.appendChild(meta);
    }
    if (sheetData) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'msg-board-btn';
      b.textContent = T('chat.sheetReopen');
      b.addEventListener('click', function () { openSheet(sheetData); });
      div.appendChild(b);
    }
    return div;
  }

  function buildSheetDataFromResponse(promptText, data, attachedImgUrl) {
    var steps = sanitizeSteps(
      Array.isArray(data.steps) && data.steps.length
        ? data.steps
        : (data.reply ? [data.reply] : []),
    );
    if (!steps.length) { steps = sheetStepsFor('question'); }
    return {
      label: sanitizeTutorText(data.title) || T('chat.sheetQ'),
      text: promptText,
      img: attachedImgUrl || undefined,
      steps: steps,
      blocks: Array.isArray(data.blocks) ? data.blocks : [],
      introSpeech: sanitizeTutorText(data.introSpeech),
      replySpeech: sanitizeTutorText(data.reply),
      implicit_question: data.implicit_question,
      implicit_answer: data.implicit_answer,
      illustrationUrl: data.illustrationUrl || undefined,
      illustrationPrompt: data.illustration_prompt || undefined,
      source: data.source || null
    };
  }

  // One active problem per lesson. The server chooses the source and grades
  // independently. Board questions run in submission order.
  var drill = null, drillRequest = null, reviewQueue = [], reviewZone = '';
  function drillKey() {
    return typeof accountState!=='undefined' && accountState && accountState.id ? 'lysna:drill:v5:'+accountState.id : '';
  }
  function storeExercise(){
    try{
      var key=drillKey(); if(!key)return;
      if(!drill){window.sessionStorage.removeItem(key);return;}
      window.sessionStorage.setItem(key,JSON.stringify({saved:Date.now(),drill:drill,queue:reviewQueue,
        lesson:sessionState.lessonIndex,topic:sessionState.lessonTopic,sessionId:sessionState.sessionId,
        subject:sessionState.subject,path:sessionState.subjectPath}));
    }catch(e){}
  }
  function resumeExercise(){
    try{
      if(!drillKey() || sessionState.sessionId || sessionState.lessonIndex || drill || sessionLoadRequest) return;
      var saved=JSON.parse(window.sessionStorage.getItem(drillKey()) || 'null');
      if(!saved || !saved.path || !saved.lesson || !saved.drill || !saved.drill.problem.exerciseId ||
          Date.now()-saved.saved>=86400000 || !Array.isArray(saved.queue))return;
      if(saved.drill.zone!==JSON.stringify([saved.sessionId,saved.path,saved.lesson]))return;
      sessionState.sessionId=saved.sessionId;sessionState.subjectPath=saved.path;
      sessionState.lessonIndex=saved.lesson;sessionState.lessonTopic=saved.topic;sessionState.subject=saved.subject;
      drill=saved.drill;reviewQueue=saved.queue;reviewZone=drillZone();tutorMode=2;
      if(sel)sel.querySelectorAll('.lang-option').forEach(function(opt,i){
        opt.classList.toggle('is-active',Number(opt.getAttribute('data-mode') || i)===2);
      });
      showChat();showLessonZoneChip();addMsg('tutor',drill.problem.problem);
    }catch(e){}
  }
  function resetDrill() {
    if (drillRequest) drillRequest.abort();
    drillRequest = drill = null;
    reviewQueue=[];
    reviewZone='';
    storeExercise();
  }
  function drillZone() {
    return JSON.stringify([sessionState.sessionId,sessionState.subjectPath,sessionState.lessonIndex]);
  }
  async function runDrill(payload, signal) {
    var zone = drillZone();
    if ((drill && drill.zone !== zone) || (reviewZone && reviewZone!==zone)) resetDrill();
    if (drillRequest) return {ok:false,data:{error:narrationCopy('انتظر تصحيح المحاولة الحالية.','Wait for your current exercise.','Bitte warte auf die Auswertung.')}};
    var text = payload.message.trim();
    var review = /^(?:مراجعة تراكمية|مراجعه تراكميه|اختبار تراكمي|تراكمي|review|wiederholung)[.!؟]?$/i.test(text);
    var next = /^(?:التالي|سؤال جديد|تمرين جديد|next|weiter)[.!؟]?$/i.test(text);
    function respond(lines, source) {
      var label = source.lessonPageName;
      return {ok:true,data:{ok:true,title:label,reply:lines.join('\n'),steps:lines,
        source:{subjectPath:payload.subjectPath,pdfUrl:source.pdfUrl,matchedLessons:[source]},
        blocks:lines.map(function(line,i){return {type:'text',text:line,speech:line,column:1,order:i+1};})}};
    }
    if (drill && /^(?:تلميح|انطيني تلميح|أعطني تلميح|لمحلي|ساعدني|hint|tipp)[.!؟]?$/i.test(text)) {
      var hint = [drill.problem.hint,drill.problem.secondHint][drill.hints];
      if (hint) {drill.hints++;storeExercise();}
      return respond([hint || narrationCopy('جرّب أول خطوة حتى أصحّحها لك.','Try the first step for feedback.','Versuche den ersten Schritt.')],drill.source);
    }
    var current = next || review ? null : drill;
    var queuedLesson = next && reviewQueue.length ? reviewQueue[0] : null;
    var controller = drillRequest = new AbortController();
    function abort() { controller.abort(); }
    if (signal) signal.addEventListener('abort',abort,{once:true});
    try {
      var data = {sessionId:payload.sessionId,subjectPath:payload.subjectPath,lang:payload.lang,
        action:current?'check':'generate',count:1,lessonIndex:current?current.lesson:(queuedLesson || payload.lessonIndex),
        cumulative:review,focus:review||next?'':text};
      if (current) {
        data.exerciseId=current.problem.exerciseId;
        data.question = current.problem.problem;
        data.studentAnswer = text;
        data.studentSteps = text.split(/\n+/).map(function(s){return s.trim();}).filter(Boolean);
        if (data.studentSteps.length < 2) delete data.studentSteps;
        delete data.focus;
      }
      var response = await window.LysnaApi.practice(data,controller.signal);
      if (zone!==drillZone() || controller.signal.aborted || drillRequest!==controller) return {stale:true};
      if(response && response.status===409){drill=null;storeExercise();}
      if (!response || !response.ok || !response.data || !response.data.ok) return response;
      var result = response.data;
      if (!current) {
        if (queuedLesson) reviewQueue.shift();
        else reviewQueue = review && Array.isArray(result.reviewQueue) ? result.reviewQueue.slice(0,4) : [];
        reviewZone=zone;
        drill = {zone:zone,lesson:result.lessonIndex,source:result.source,problem:result.problems[0],hints:0};
        storeExercise();
        return respond([drill.problem.problem,narrationCopy(
          'أرسل الحل، واكتب كل خطوة بسطر. للتلميح اكتب «تلميح» ولتغيير السؤال اكتب «التالي».',
          'Send your solution, one step per line. Type “hint” or “next”.',
          'Schreibe jeden Schritt in eine Zeile. Sende „Tipp“ oder „weiter“.')],drill.source);
      }
      drill = null;storeExercise();
      var lines = [String(result.score)+'/100 · '+result.feedback];
      result.steps.forEach(function(s,i) {
        lines.push((i+1)+'. '+s.feedback+(s.status!=='correct' && s.fix?' — '+s.fix:''));
      });
      if (!result.isCorrect && result.correctAnswer) lines.push(result.correctAnswer);
      if (reviewQueue.length) lines.push(narrationCopy('دروس متبقية في المراجعة','Review lessons left','Verbleibende Lektionen')+' · '+reviewQueue.length);
      if (result.nextTopic) lines.push(narrationCopy('المقترح للدراسة','Suggested lesson','Empfohlene Lektion')+' · '+result.nextTopic);
      if (result.learning && result.learning.reviewAt) {
        lines.push(narrationCopy('موعد المراجعة','Review on','Wiederholen am')+' · '+
          new Date(result.learning.reviewAt).toLocaleDateString(lang(),{timeZone:'Asia/Baghdad'}));
      }
      lines.push(narrationCopy('اكتب «التالي» لتمرين آخر أو «مراجعة تراكمية» لدروس حان موعدها.',
        'Type “next” for another problem or “review” for due lessons.','Sende „weiter“ oder „Wiederholung“.'));
      return respond(lines,result.source);
    } finally {
      if (signal) signal.removeEventListener('abort',abort);
      if (drillRequest===controller) drillRequest=null;
    }
  }

  function pageLabel(lesson) {
    var pages = lesson && lesson.sourcePages;
    if (!Array.isArray(pages) || !pages.length) return lesson && lesson.sourcePdfPage ? ' (ص.'+lesson.sourcePdfPage+')' : '';
    var continuous = pages.every(function(n,i){return n===pages[0]+i;});
    var range = pages.length>1 && continuous ? pages[0]+'–'+pages[pages.length-1] : pages.join('، ');
    return ' (ص.'+range+')';
  }

  function dispatchAiChat(text, opts) {
    opts = opts || {};
    if (!opts.queuedBoardDispatch && !sheet.hidden) {
      if (enqueueBoardQuestion(text, {imageDataUrl: opts.imageDataUrl, fileName: opts.fileName, fileText: opts.fileText})) {
        if (opts.onComplete) opts.onComplete(true);
      } else if (opts.onComplete) opts.onComplete(false);
      return;
    }
    var onBoard = Boolean(opts.onBoard);
    var boardToken = boardSessionToken;
    var generation=conversationGeneration;
    var chatController=null;
    if(!onBoard && !opts.signal){
      chatController=new AbortController();
      pendingChats.add(chatController);
      opts.signal=chatController.signal;
    }
    var profile = getSignupProfile();
    var payload = {
      sessionId: sessionState.sessionId || undefined,
      message: text,
      mode: tutorMode,
      lang: lang(),
      email: profile.email || undefined,
      level: profile.level || undefined,
      grade: profile.grade || undefined,
      className: sessionState.className || undefined,
      subject: sessionState.subject || undefined,
      subjectPath: sessionState.subjectPath || undefined,
      topic: sessionState.lessonTopic || undefined,
      lessonIndex: sessionState.lessonIndex || undefined,
      imageDataUrl: opts.imageDataUrl || undefined,
      fileName: opts.fileName || undefined,
      fileText: opts.fileText || undefined
    };

    var typing = onBoard ? null : addTyping();
    var liveMsg = null;
    var liveBody = null;
    var liveFrame = null;
    var pendingReply = '';
    if (!window.LysnaApi || !window.LysnaApi.sendChat) {
      if (typing) { typing.remove(); }
      if (!onBoard) { addMsg('tutor', T('chat.reply1')); }
      if(chatController) pendingChats.delete(chatController);
      if (opts.onComplete) { opts.onComplete(false); }
      return;
    }

    function ensureLiveBubble() {
      if (onBoard || liveMsg) return;
      if (typing) { typing.remove(); typing = null; }
      liveMsg = addMsg('tutor', '');
      liveBody = liveMsg.querySelector('.msg-body') || liveMsg;
      liveBody.textContent = '';
    }

    function cancelLiveFrame() {
      if (liveFrame !== null) {
        window.cancelAnimationFrame(liveFrame);
        liveFrame = null;
      }
    }

    function paintLiveReply(replyText, immediate) {
      if (onBoard) return;
      pendingReply = replyText;
      function flush() {
        liveFrame = null;
        if (generation!==conversationGeneration || (opts.signal && opts.signal.aborted)) return;
        var clean = sanitizeTutorText(pendingReply) || '';
        if (!liveMsg && !clean && !immediate) return;
        ensureLiveBubble();
        if (liveBody && liveBody.textContent !== clean) {
          liveBody.textContent = clean;
          scrollMsgs();
        }
      }
      if (immediate) { cancelLiveFrame(); flush(); }
      else if (liveFrame === null) { liveFrame = window.requestAnimationFrame(flush); }
    }

    Promise.resolve().then(function () {
      if (payload.mode===2 && !payload.imageDataUrl && !payload.fileText && window.LysnaApi.practice) {
        return runDrill(payload,opts.signal);
      }
      return window.LysnaApi.sendChat(payload, opts.signal, {
        onMeta: function (meta) {
          if (generation===conversationGeneration && !(opts.signal && opts.signal.aborted) && meta && meta.sessionId) sessionState.sessionId = meta.sessionId;
        },
        onReply: function (ev) {
          if (onBoard && (boardToken !== boardSessionToken || (opts.signal && opts.signal.aborted))) return;
          if (ev && typeof ev.text === 'string') paintLiveReply(ev.text);
        }
      });
    }).then(function (res) {
      cancelLiveFrame();
      if(chatController)pendingChats.delete(chatController);
      if(generation!==conversationGeneration){if(typing)typing.remove();if(liveMsg)liveMsg.remove();return;}
      if (typing) { typing.remove(); typing = null; }
      if (res && res.stale) { if (opts.onComplete) opts.onComplete(false); return; }
      /* An abandoned board response must not update the newly selected session. */
      if (onBoard && (boardToken !== boardSessionToken || (opts.signal && opts.signal.aborted))) { return; }
      if (res && res.ok && res.data && res.data.ok) {
        if (res.data.sessionId) { sessionState.sessionId = res.data.sessionId; }
        if (res.data.source && res.data.source.subjectPath) {
          sessionState.subjectPath = res.data.source.subjectPath;
        }
        var sheetData = buildSheetDataFromResponse(text, res.data, opts.previewImgUrl);
        if (onBoard) {
          /* Board surface: the answer is written on the board only, and
             never re-opens after the student returned to Chat. */
          if (opts.appendToBoard && !sheet.hidden) { appendBoardAnswer(sheetData); } else { openSheet(sheetData); }
          if (opts.onComplete) { opts.onComplete(true); }
          return;
        }
        /* Chat surface: finalize the live bubble with board reopen control. */
        var finalReply = res.data.reply || T('chat.sheetOpen');
        if (liveMsg) {
          paintLiveReply(finalReply, true);
          if (sheetData && sheetData.source && sheetData.source.matchedLessons && sheetData.source.matchedLessons[0]) {
            var l = sheetData.source.matchedLessons[0];
            var meta = document.createElement('small');
            meta.className = 'msg-source-meta';
            meta.textContent = (sheetData.source.subjectPath ? sheetData.source.subjectPath + ' · ' : '')
              + l.lessonPageName + pageLabel(l);
            liveMsg.appendChild(meta);
          }
          if (sheetData) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'msg-board-btn';
            b.textContent = T('chat.sheetReopen');
            b.addEventListener('click', function () { openSheet(sheetData); });
            liveMsg.appendChild(b);
          }
        } else {
          addTutorMessage(finalReply, sheetData);
        }
        return;
      }
      if (res && res.data && res.data.needLesson) {
        bookState.tree = null;
        openRequiredLessonPicker();
      }
      var errMsg = (res && res.data && res.data.error) || (lang() === 'ar'
        ? 'تعذر الاتصال بالمعلم الذكي حالياً، حاول مرة أخرى.'
        : 'Could not reach the AI tutor right now. Please try again.');
      if (liveMsg && liveBody) liveBody.textContent = errMsg;
      if (opts.onComplete) { opts.onComplete(false, res); return; }
      if (!onBoard && !liveMsg) { addMsg('tutor', errMsg); }
      showToast(errMsg);
    }).catch(function () {
      cancelLiveFrame();
      if(chatController)pendingChats.delete(chatController);
      if(generation!==conversationGeneration){if(typing)typing.remove();if(liveMsg)liveMsg.remove();return;}
      if (typing) { typing.remove(); }
      if (onBoard && (boardToken !== boardSessionToken || (opts.signal && opts.signal.aborted))) { return; }
      if (opts.onComplete) { opts.onComplete(false); }
      else { showToast(T('chat.parseFallback')); }
    });
  }

  var promptBox = document.querySelector('.prompt');
  var input = document.getElementById('promptInput');
  var sendBtn = document.getElementById('sendBtn');
  var micBtn = document.getElementById('micBtn');

  var boardStartStatus = document.getElementById('boardStartStatus');
  var boardStartPending = false;
  var boardStartWait = null, boardStartSlow = null;
  var boardStartController = null;
  var boardStartMessages = {
    slow: { ar: 'ما زلنا نحضّر الشرح. قد يستغرق الرد دقيقة أو أكثر.', en: 'Still preparing your explanation. A reply can take a minute or more.', de: 'Wir bereiten die Erklärung noch vor. Eine Antwort kann eine Minute oder länger dauern.' },
    loading: { ar: 'يُحضّر Lysna شرحك على السبورة…', en: 'Lysna is preparing your explanation…', de: 'Lysna bereitet deine Erklärung vor…' },
    error: { ar: 'تعذّر بدء الشرح. لم يُحذف سؤالك، اضغط إرسال للمحاولة مجدداً.', en: 'The lesson could not start. Your question is still here. Tap Send to try again.', de: 'Die Lektion konnte nicht starten. Deine Frage bleibt erhalten. Tippe zum Wiederholen auf Senden.' },
    timeout: { ar: 'تأخّر إعداد الشرح. لم يُحذف سؤالك، اضغط إرسال للمحاولة مجدداً.', en: 'The explanation is taking too long. Your question is still here. Tap Send to try again.', de: 'Die Erklärung dauert zu lange. Deine Frage bleibt erhalten. Tippe zum Wiederholen auf Senden.' },
    auth: { ar: 'يلزم تسجيل الدخول لبدء الشرح. لم يُحذف سؤالك.', en: 'Sign in to start the lesson. Your question is still here.', de: 'Melde dich an, um die Lektion zu starten. Deine Frage bleibt erhalten.' }
  };
  function showBoardStartStatus(state) {
    boardStartView.classList.toggle('is-preparing', state === 'loading' || state === 'slow');
    boardStartStatus.dataset.state = state || '';
    boardStartStatus.hidden = !state;
    boardStartStatus.textContent = state ? pick(boardStartMessages[state]) : '';
  }
  function resetBoardStartRequest() {
    clearTimeout(boardStartWait);
    clearTimeout(boardStartSlow);
    boardStartWait = null;
    if (boardStartController) { boardStartController.abort(); boardStartController = null; }
    boardStartPending = false;
    input.readOnly = false;
    sendBtn.disabled = false;
    micBtn.disabled = false;
    document.getElementById('attachBtn').disabled = false;
    showBoardStartStatus(null);
  }
  function clearPromptDraft() {
    input.value = '';
    sessionState.pendingImageDataUrl = null;
    sessionState.pendingImageName = '';
    chipsBar.innerHTML = '';
    chipsBar.hidden = true;
    autoGrowPrompt();
    refreshSend();
  }
  function refreshSend() {
    sendBtn.hidden = input.value.trim() === '' && !sessionState.pendingImageDataUrl;
  }
  /* The composer is a textarea now: one line when empty, taller for a long
     question, capped so the dock never eats the conversation. */
  function autoGrowPrompt() {
    if (!input || input.tagName !== 'TEXTAREA') { return; }
    var max = 132;
    input.style.height = 'auto';
    var full = input.scrollHeight || 0;
    input.style.height = Math.max(44, Math.min(max, full)) + 'px';
    input.style.overflowY = full > max ? 'auto' : 'hidden';
  }
  /* The home dock has two surfaces: Chat and Whiteboard. */
  function isBoardSurface() { return app.getAttribute('data-mode') === 'board'; }
  function sendNow() {
    endDictation(true);
    var text = input.value.trim();
    var imgData = sessionState.pendingImageDataUrl;
    var imgName = sessionState.pendingImageName;
    if ((!text && !imgData) || boardStartPending) { return; }
    if (schoolPupilNeedsLesson() && !sessionState.sessionId && !hasLessonZone()) {
      openRequiredLessonPicker();
      return;
    }

    var promptLabel = text || (lang() === 'ar' ? 'حل المسألة في هذه الصورة' : 'Solve the problem in this image');
    if (!sheet.hidden) {
      if (enqueueBoardQuestion(promptLabel, {imageDataUrl: imgData, fileName: imgName})) clearPromptDraft();
      return;
    }
    if (isBoardSurface()) {
      boardStartPending = true;
      input.blur();
      input.readOnly = sendBtn.disabled = micBtn.disabled = true;
      document.getElementById('attachBtn').disabled = true;
      showBoardStartStatus('loading');
      var controller = boardStartController = new AbortController();
      boardStartSlow = setTimeout(function () { if (boardStartController === controller) { showBoardStartStatus('slow'); } }, 12000);
      boardStartWait = setTimeout(function () {
        resetBoardStartRequest();
        showBoardStartStatus('timeout');
      }, 85000);
      dispatchAiChat(promptLabel, {
        onBoard: true,
        imageDataUrl: imgData,
        previewImgUrl: imgData,
        signal: controller.signal,
        onComplete: function (ok, res) {
          resetBoardStartRequest();
          if (ok) {
            if (input.value.trim() === text && sessionState.pendingImageDataUrl === imgData) { clearPromptDraft(); }
          } else {
            showBoardStartStatus(res && res.data && res.data.signIn ? 'auth' : 'error');
          }
        }
      });
      return;
    }

    clearPromptDraft();
    if (imgData) {
      var msgEl = addMsg('user', text ? text + '\n' : '');
      var im = document.createElement('img');
      im.src = imgData;
      im.alt = imgName || 'Attachment';
      im.className = 'msg-photo';
      msgEl.appendChild(im);
    } else {
      addMsg('user', text);
    }

    dispatchAiChat(promptLabel, { imageDataUrl: imgData, previewImgUrl: imgData });
    /* Desktop: keep the caret ready for the next question. Touch devices
       keep the keyboard closed unless the pupil taps the field. */
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      input.focus({ preventScroll: true });
    }
  }
  input.addEventListener('input', function () { autoGrowPrompt(); refreshSend(); });
  input.addEventListener('keydown', function (e) {
    /* Enter sends; Shift+Enter keeps a new line for multi-part questions. */
    if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) {
      e.preventDefault();
      sendNow();
    }
  });
  sendBtn.addEventListener('click', sendNow);

  /* attach: real image compression + AI Vision, and text file extraction */
  var attachInput = document.getElementById('attachInput');
  var chipsBar = document.getElementById('chipsBar');
  document.getElementById('attachBtn').addEventListener('click', function () { attachInput.click(); });

  function compressImageToDataUrl(file, maxDim, requireDecode) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { if (requireDecode) { reject(new Error('Image decoding failed')); } else { resolve(reader.result); } };
        img.onload = function () {
          var w = img.width, h = img.height;
          if (w <= maxDim && h <= maxDim && file.size < 900 * 1024) {
            resolve(reader.result);
            return;
          }
          var ratio = Math.min(maxDim / w, maxDim / h, 1);
          var canvas = document.createElement('canvas');
          canvas.width = Math.round(w * ratio);
          canvas.height = Math.round(h * ratio);
          var ctx = canvas.getContext('2d');
          try {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          } catch (err) { reject(err); }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  attachInput.addEventListener('change', function () {
    var file = attachInput.files && attachInput.files[0];
    attachInput.value = '';
    if (!file) { return; }
    if (file.size > 6 * 1024 * 1024) { showToast(T('chat.attachTooBig')); return; }
    var isImg = /^image\//.test(file.type);
    if (isImg) {
      compressImageToDataUrl(file, 1280).then(function (dataUrl) {
        sessionState.pendingImageDataUrl = dataUrl;
        sessionState.pendingImageName = file.name;
        chipsBar.innerHTML = '';
        var chip = document.createElement('span');
        chip.className = 'chip-img';
        var img = document.createElement('img');
        img.src = dataUrl;
        img.alt = file.name;
        var x = document.createElement('button');
        x.type = 'button';
        x.textContent = '×';
        x.setAttribute('aria-label', 'Remove');
        x.addEventListener('click', function () {
          sessionState.pendingImageDataUrl = null;
          sessionState.pendingImageName = '';
          chip.remove();
          if (!chipsBar.children.length) { chipsBar.hidden = true; }
          refreshSend();
        });
        chip.appendChild(img);
        chip.appendChild(x);
        chipsBar.appendChild(chip);
        chipsBar.hidden = false;
        refreshSend();
        input.focus();
      });
    } else {
      var onBoard = isBoardSurface();
      if (!onBoard) {
        var msg = addMsg('user', '');
        var fr = document.createElement('span');
        fr.className = 'msg-file';
        fr.innerHTML = FILE_ICON;
        fr.appendChild(document.createTextNode(file.name));
        msg.appendChild(fr);
      }

      if (/\.txt$|\.md$/i.test(file.name) || /^text\//.test(file.type)) {
        var r = new FileReader();
        r.onload = function () {
          dispatchAiChat(
            (lang() === 'ar' ? 'لخّص واشرح محتوى الملف: ' : 'Summarize and explain this file: ') + file.name,
            { fileName: file.name, fileText: String(r.result || '').slice(0, 4000), onBoard: onBoard }
          );
        };
        r.readAsText(file);
      } else {
        dispatchAiChat(
          (lang() === 'ar' ? 'أرفقت ملفاً بعنوان: ' : 'I attached a file named: ') + file.name,
          { fileName: file.name, onBoard: onBoard }
        );
      }
    }
  });

  // Both composers use one recognition session. Finalize just once, even
  // when the user presses Stop and the browser also dispatches onend.
  var dictation=null;
  function endDictation(discard) {
    var d=dictation;
    if(!d)return;
    dictation=null;
    clearTimeout(d.timer);
    d.control.classList.remove(d.board?'is-on':'recording');
    d.field.placeholder=d.placeholder;
    if(discard){try{d.rec.abort();}catch(e){}}
  }
  function toggleDictation(board) {
    if(dictation){
      var active=dictation;
      if(active.stopping)return;
      active.stopping=true;
      clearTimeout(active.timer);
      active.timer=setTimeout(active.finish,1600);
      try{active.rec.stop();}catch(e){active.finish();}
      return;
    }
    var Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
    function micError(){
      showToast(narrationCopy('تعذّر استخدام المايك. تأكد من إذن المتصفح أو اكتب سؤالك.','Check microphone access or type your question.','Prüfe die Mikrofonfreigabe oder tippe deine Frage ein.'));
    }
    if(!Recognition){micError();return;}
    var rec;
    try{rec=new Recognition();}catch(e){micError();return;}
    var field=board?wbChatInput:input;
    var d=dictation={rec:rec,board:board,field:field,control:board?wbMicBtn:promptBox,
      placeholder:field.placeholder,before:field.value,generation:conversationGeneration,token:boardSessionToken,spoken:''};
    d.resume=board && boardIsWriting() && !wbPaused;
    if(d.resume)setBoardPaused(true);
    d.control.classList.add(board?'is-on':'recording');
    field.placeholder=T('chat.recording');
    rec.lang=lang()==='ar'?'ar-IQ':lang()==='de'?'de-DE':'en-US';
    rec.interimResults=true;
    rec.onresult=function(ev){
      if(dictation!==d)return;
      d.spoken=Array.prototype.map.call(ev.results,function(r){return r[0].transcript;}).join(' ').trim();
      field.value=[d.before.trim(),d.spoken].filter(Boolean).join(' ');
      if(!board){autoGrowPrompt();refreshSend();}
    };
    d.finish=function(){
      if(dictation!==d)return;
      endDictation(false);
      if(d.generation!==conversationGeneration || d.token!==boardSessionToken || (board && sheet.hidden))return;
      if(d.spoken && field.value.trim() && !d.failed){
        if(board)wbChatSendNow();else sendNow();
      } else if(d.resume && wbPaused){resumeBoard();}
      if(board)scheduleBoardDrain();
    };
    rec.onend=d.finish;
    rec.onerror=function(){
      if(dictation!==d)return;
      d.failed=true;d.finish();micError();
    };
    d.timer=setTimeout(function(){
      if(dictation!==d)return;
      rec.onerror();
      try{rec.abort();}catch(e){}
    },60000);
    try{rec.start();}catch(e){rec.onerror();}
  }
  micBtn.addEventListener('click',function(){toggleDictation(false);});

  /* new chat: clear conversation, start fresh D1 session */
  var newChat = document.querySelector('.new-chat');
  if (newChat) {
    newChat.addEventListener('click', function () {
      sessionLoadRequest++;
      leaveBoardForSessionChange();
      sessionState.sessionId = null;
      sessionState.pendingImageDataUrl = null;
      sessionState.subjectPath = '';
      sessionState.subject = '';
      sessionState.lessonIndex = null;
      sessionState.lessonTopic = '';
      msgsView.innerHTML = '';
      chipsBar.innerHTML = '';
      chipsBar.hidden = true;
      refreshSend();
      closeSide();
      showChat();
      maybeRequireLessonStart();
    });
  }

  /* recent sample items before D1 sessions load */
  document.querySelectorAll('.recent').forEach(function (r) {
    r.addEventListener('click', function () {
      var title = r.textContent.trim();
      leaveBoardForSessionChange();
      closeSide();
      sessionState.sessionId = null;
      msgsView.innerHTML = '';
      if (schoolPupilNeedsLesson() && !hasLessonZone()) {
        openRequiredLessonPicker();
        return;
      }
      addMsg('user', title);
      dispatchAiChat(title);
    });
  });

  /* Full-page settings, returned to the same chat and drawer without reloading. */
  var sideSettingsView = document.getElementById('sideSettingsView');
  var settingsBtn = document.getElementById('settingsBtn');
  function showMenuView() {
    if (sideSettingsView.open) sideSettingsView.close();
  }
  settingsBtn.addEventListener('click', function () {
    applyAccountDisplay();
    sideSettingsView.showModal();
  });
  document.getElementById('settingsBack').addEventListener('click', showMenuView);
  document.getElementById('settingsDone').addEventListener('click', function () {
    showMenuView();
    closeSide();
    document.getElementById('menuBtn').focus({preventScroll:true});
  });
  sideSettingsView.addEventListener('cancel', function (e) {
    var menu = document.querySelector('#settingsLang .lang-menu');
    if (menu && !menu.hidden) {
      e.preventDefault();
      document.querySelector('#settingsLang .lang-select-btn').click();
    }
  });

  /* Keep the existing device-local Day/Night preference and chat theme. */
  var settingsThemeToggle = document.getElementById('settingsThemeToggle');
  var activeTheme = 'day';
  try { if (localStorage.getItem('lysna-theme') === 'night') activeTheme = 'night'; } catch (e) {}
  function syncSettingsLabels() {
    var night = activeTheme === 'night';
    document.getElementById('settingsThemeValue').textContent = T(night ? 'chat.themeNight' : 'chat.themeDay');
    document.getElementById('settingsThemeHint').textContent = T(night ? 'chat.settingsThemeOff' : 'chat.settingsThemeOn');
    var selectedLang = document.querySelector('#settingsLang [data-lang="' + lang() + '"]');
    document.getElementById('settingsLanguageValue').textContent = selectedLang ? selectedLang.textContent.trim() : 'English';
  }
  function applyTheme(nextTheme) {
    activeTheme = nextTheme === 'night' ? 'night' : 'day';
    var night = activeTheme === 'night';
    if (night) document.documentElement.setAttribute('data-theme', 'night');
    else document.documentElement.removeAttribute('data-theme');
    settingsThemeToggle.setAttribute('aria-checked', String(night));
    document.getElementById('settingsArtNight').hidden = !night;
    document.getElementById('settingsArtDay').hidden = night;
    syncSettingsLabels();
  }
  applyTheme(activeTheme);
  window.addEventListener('lysna:lang', syncSettingsLabels);
  settingsThemeToggle.addEventListener('click', function () {
    applyTheme(activeTheme === 'night' ? 'day' : 'night');
    try { localStorage.setItem('lysna-theme', activeTheme); } catch (e) {}
  });

  /* tutor voice */
  var voiceValue = document.getElementById('voiceValue');
  var voices = ['chat.voiceDefault', 'chat.voiceFriendly', 'chat.voiceCalm'];
  var voiceIdx = 0;
  try {voiceIdx=[0,1,2][Number(localStorage.getItem('lysna-voice-style'))] || 0;}catch(e){}
  function voiceRate(){return [1,1.06,.91][voiceIdx];}
  function syncVoice(){
    voiceValue.setAttribute('data-i18n',voices[voiceIdx]);
    voiceValue.textContent=T(voices[voiceIdx]);
    if(wbVolRange && window.LysnaGeminiTts)window.LysnaGeminiTts.adjust(Number(wbVolRange.value)/100,voiceRate());
  }
  syncVoice();
  window.addEventListener('lysna:lang',syncVoice);
  document.getElementById('voiceRow').addEventListener('click', function () {
    voiceIdx = (voiceIdx + 1) % voices.length;
    try{localStorage.setItem('lysna-voice-style',String(voiceIdx));}catch(e){}
    syncVoice();
  });

  /* account: go to sign-in (the row is a div with role="button",
     so keyboard activation must be wired up explicitly) */
  var accountRow = document.querySelector('.set-account');
  function signInHref() {
    var language = lang();
    return 'signin.html' + (language && language !== 'ar' ? '?lang=' + encodeURIComponent(language) : '');
  }
  function openAccountFlow() { window.location.href = signInHref(); }
  accountRow.addEventListener('click', openAccountFlow);

  /* sign out: clear the server session cookie and the stored profile, then
     return to the homepage */
  var signOutBtn = document.getElementById('signOutBtn');
  if (signOutBtn) {
    signOutBtn.addEventListener('click', function () {
      function finish() {
        try { window.localStorage.removeItem('lysna-signup'); } catch (e) {}
        applyAccountDisplay();
        var p = new URLSearchParams(window.location.search).get('lang');
        window.location.href = 'index.html' + (p && p !== 'ar' ? '?lang=' + encodeURIComponent(p) : '');
      }
      if (window.LysnaApi && window.LysnaApi.logout) {
        window.LysnaApi.logout().then(finish, finish);
      } else {
        finish();
      }
    });
  }

  /* ---------- whiteboard overlay ---------- */
  var board = document.getElementById('board');
  document.querySelectorAll('[data-open-board]').forEach(function (el) {
    el.addEventListener('click', function () { board.hidden = false; });
  });
  document.getElementById('boardClose').addEventListener('click', function () { board.hidden = true; });

  var penColor = '#6d85e8';
  var eraserOn = false;
  var eraserBtn = document.getElementById('eraserBtn');
  document.querySelectorAll('.board-tools .tool').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('.board-tools .tool').forEach(function (o) { o.classList.remove('is-active'); });
      t.classList.add('is-active');
      penColor = t.getAttribute('data-color') || '#6d85e8';
      eraserOn = false;
      eraserBtn.classList.remove('is-active');
    });
  });

  var drawLayer = document.getElementById('drawLayer');
  var SVGNS = 'http://www.w3.org/2000/svg';
  var strokes = [];
  var drawing = null;
  function svgPoint(e) {
    var r = drawLayer.getBoundingClientRect();
    return [(e.clientX - r.left) * 100 / r.width, (e.clientY - r.top) * 100 / r.height];
  }
  drawLayer.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (eraserOn) {
      var hit = document.elementFromPoint(e.clientX, e.clientY);
      if (hit && hit.tagName === 'path' && hit.parentNode === drawLayer) {
        strokes = strokes.filter(function (s) { return s !== hit; });
        hit.remove();
      }
      return;
    }
    drawLayer.setPointerCapture(e.pointerId);
    var p = svgPoint(e);
    var path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', 'M' + p[0] + ' ' + p[1]);
    path.setAttribute('stroke', penColor);
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('fill', 'none');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    drawLayer.appendChild(path);
    strokes.push(path);
    drawing = path;
  });
  drawLayer.addEventListener('pointermove', function (e) {
    if (!drawing) { return; }
    var p = svgPoint(e);
    drawing.setAttribute('d', drawing.getAttribute('d') + ' L' + p[0].toFixed(1) + ' ' + p[1].toFixed(1));
  });
  function endStroke() { drawing = null; }
  drawLayer.addEventListener('pointerup', endStroke);
  drawLayer.addEventListener('pointercancel', endStroke);

  eraserBtn.addEventListener('click', function () {
    eraserOn = !eraserOn;
    eraserBtn.classList.toggle('is-active', eraserOn);
    showToast(T(eraserOn ? 'chat.eraserOn' : 'chat.eraserOff'));
  });
  document.getElementById('undoBtn').addEventListener('click', function () {
    var last = strokes.pop();
    if (last) { last.remove(); }
  });
  function syncLayer() {
    drawLayer.setAttribute('viewBox', '0 0 100 100');
    drawLayer.setAttribute('preserveAspectRatio', 'none');
  }
  syncLayer();

  /* ---------- lesson sheet: dynamic AI whiteboard + diagrams + book sources ---------- */
  var sheet = document.getElementById('sheet');
  var sheetCardLabel = document.getElementById('sheetCardLabel');
  var sheetCardBody = document.getElementById('sheetCardBody');
  var sheetSteps = document.getElementById('sheetSteps');
  var sheetMetaChips = document.getElementById('sheetMetaChips');
  var wbRail = document.getElementById('wbRail');
  var wbSubjectChip = document.getElementById('wbSubjectChip');
  var lastSheet = null;
  var FILE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none"><path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9l-6-6Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13 3v6h6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';

  function sheetStepsFor(kind) {
    return kind === 'photo'
      ? [T('chat.sheetEq1'), T('chat.sheetEq2'), T('chat.sheetEq3'), T('chat.sheetEq4')]
      : [T('chat.sheetGen1'), T('chat.sheetGen2'), T('chat.sheetGen3'), T('chat.sheetGen4')];
  }

  /* two-finger pinch helper */
  function pinchWatch(el, onPinch, onPan) {
    var pts = new Map();
    var startDist = 0, startScale = 1, scale = 1;
    var panning = false, lastX = 0, lastY = 0;
    function dist() {
      var a = Array.from(pts.values());
      return Math.hypot(a[0].clientX - a[1].clientX, a[0].clientY - a[1].clientY);
    }
    el.addEventListener('pointerdown', function (e) {
      pts.set(e.pointerId, e);
      if (pts.size === 2) {
        startDist = dist(); startScale = scale; panning = false;
      } else if (pts.size === 1 && onPan && onPan.can()) {
        panning = true; lastX = e.clientX; lastY = e.clientY;
      }
    });
    el.addEventListener('pointermove', function (e) {
      if (!pts.has(e.pointerId)) { return; }
      pts.set(e.pointerId, e);
      if (pts.size === 2 && startDist > 0) {
        scale = onPinch(startScale * dist() / startDist);
        e.preventDefault();
      } else if (panning && pts.size === 1) {
        onPan.move(e.clientX - lastX, e.clientY - lastY);
        lastX = e.clientX; lastY = e.clientY;
        e.preventDefault();
      }
    });
    function drop(e) {
      pts.delete(e.pointerId);
      if (pts.size < 2) { startDist = 0; }
      if (pts.size === 0) { panning = false; }
    }
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);

    /* Fresh gesture state for every new zoom session. Without this the
       closure keeps the previous scale, so reopening an image and touching
       it with two fingers jumps straight to the old zoom level. */
    return {
      reset: function () {
        pts.clear();
        startDist = 0; startScale = 1; scale = 1;
        panning = false; lastX = 0; lastY = 0;
      }
    };
  }

  var sheetZoom = document.getElementById('sheetZoom');
  var sheetZoomBody = document.getElementById('sheetZoomBody');
  var zoomScale = 1, zoomTx = 0, zoomTy = 0;
  function applyZoom() {
    var n = sheetZoomBody.firstElementChild;
    if (n) { n.style.transform = 'translate(' + zoomTx + 'px,' + zoomTy + 'px) scale(' + zoomScale + ')'; }
  }
  var sheetZoomPinch = pinchWatch(sheetZoom, function (raw) {
    zoomScale = Math.min(4, Math.max(1, raw));
    if (zoomScale === 1) { zoomTx = 0; zoomTy = 0; }
    applyZoom();
    return zoomScale;
  }, {
    can: function () { return zoomScale > 1; },
    move: function (dx, dy) {
      zoomTx = Math.min(400, Math.max(-400, zoomTx + dx));
      zoomTy = Math.min(400, Math.max(-400, zoomTy + dy));
      applyZoom();
    }
  });
  function openZoom(el) {
    sheetZoomBody.innerHTML = '';
    var copy = el.cloneNode(true);
    sheetZoomBody.appendChild(copy);
    zoomScale = 1; zoomTx = 0; zoomTy = 0;
    sheetZoomPinch.reset();
    copy.style.transform = '';
    sheetZoom.hidden = false;
  }
  function closeZoom() { sheetZoom.hidden = true; }
  document.getElementById('sheetZoomClose').addEventListener('click', closeZoom);
  sheetZoom.addEventListener('click', function (e) { if (e.target === sheetZoom) { closeZoom(); } });

  function mediaTile(node) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'sheet-tile';
    b.setAttribute('aria-label', T('chat.sheetViewImg'));
    b.appendChild(node);
    b.addEventListener('click', function () { openZoom(node); });
    return b;
  }

  /* Desktop rail card: large preview with its label underneath.
     Only called for real images, never for placeholders. */
  function buildRailCard(kind, node, alt, label, extraClass) {
    var fig = document.createElement('figure');
    fig.className = 'wb-rail-card' + (extraClass ? ' ' + extraClass : '');
    var preview = document.createElement('button');
    preview.type = 'button';
    preview.className = 'wb-rail-preview';
    preview.setAttribute('aria-label', T('chat.sheetViewImg'));
    preview.addEventListener('click', function () { if (node) { openZoom(node); } });
    if (kind === 'img') {
      var im = document.createElement('img');
      im.src = node;
      im.alt = alt || '';
      im.loading = 'lazy';
      preview.appendChild(im);
    } else if (node) {
      preview.appendChild(node.cloneNode(true));
    }
    var cap = document.createElement('figcaption');
    cap.textContent = label;
    fig.appendChild(preview);
    fig.appendChild(cap);
    return fig;
  }

  var sheetBuildToken = 0;
  function buildSheet(data) {
    sheetBuildToken++;
    sheetCardLabel.textContent = data.label;
    sheetCardBody.innerHTML = '';
    if (sheetMetaChips) { sheetMetaChips.innerHTML = ''; }
    if (wbRail) { wbRail.innerHTML = ''; }
    if (wbSubjectChip) {
      var subjName = (data.source && data.source.subject) || '';
      wbSubjectChip.textContent = subjName;
      wbSubjectChip.hidden = !subjName;
    }

    if (data.file) {
      var fr = document.createElement('span');
      fr.className = 'sheet-file';
      fr.innerHTML = FILE_ICON;
      fr.appendChild(document.createTextNode(data.file));
      sheetCardBody.appendChild(fr);
    } else if (data.text) {
      var q = document.createElement('p');
      q.className = 'sheet-q';
      q.textContent = data.text;
      sheetCardBody.appendChild(q);
    }

    if (sheetMetaChips && data.source && (data.source.subjectPath || data.source.pdfUrl)) {
      if (data.source.subjectPath) {
        var sp = document.createElement('span');
        sp.className = 'wb-meta-chip';
        var lessonInfo = data.source.matchedLessons && data.source.matchedLessons[0];
        sp.textContent = data.source.subjectPath + pageLabel(lessonInfo);
        sheetMetaChips.appendChild(sp);
      }
      if (data.source.pdfUrl) {
        var pdfA = document.createElement('a');
        pdfA.className = 'wb-meta-chip is-pdf';
        var pages = lessonInfo && lessonInfo.sourcePages;
        var targetPage = lessonInfo && (lessonInfo.sourcePdfPage || (pages && pages[0]));
        pdfA.href = data.source.pdfUrl + (targetPage ? '#page='+targetPage : '');
        pdfA.target = '_blank';
        pdfA.rel = 'noopener';
        pdfA.textContent = T('chat.wbOpenPdf');
        sheetMetaChips.appendChild(pdfA);
      }
    }

    var media = document.createElement('div');
    media.className = 'sheet-media';
    if (data.img) {
      var im = document.createElement('img');
      im.src = data.img;
      im.alt = data.name || '';
      im.className = 'sheet-photo';
      media.appendChild(mediaTile(im));
    }

    var selectedImageKeys = (data.blocks || []).map(function (block) { return block.image_key; }).filter(Boolean);
    var matchedLesson = data.source && (data.source.matchedLessons || []).find(function (lesson) { return lesson.imageUrl && selectedImageKeys.indexOf(lesson.imagePath) >= 0; });
    var matchedImgUrl = matchedLesson && matchedLesson.imageUrl;
    var matchedImgAlt = (matchedLesson && matchedLesson.lessonPageName) || 'Textbook page';
    if (wbRail) {
      if (matchedImgUrl) {
        wbRail.appendChild(buildRailCard('img', matchedImgUrl, matchedImgAlt, T('chat.wbBookPage')+(matchedLesson.imagePage?' · ص.'+matchedLesson.imagePage:''), 'is-page'));
      }
      if (data.illustrationUrl) {
        wbRail.appendChild(buildRailCard('img', data.illustrationUrl, narrationCopy('صورة توضيحية', 'Explanatory image', 'Erklärbild'), narrationCopy('شرح مرئي', 'Visual explain', 'Visuell erklärt'), 'is-ai'));
      }
      wbRail.hidden = wbRail.children.length === 0;
      if (sheetCanvas) { sheetCanvas.classList.toggle('has-rail', !wbRail.hidden); }
    }
    if (matchedImgUrl) {
      var r2Img = document.createElement('img');
      r2Img.src = matchedImgUrl;
      r2Img.alt = matchedImgAlt;
      r2Img.className = 'sheet-photo';
      var r2Tile = mediaTile(r2Img);
      r2Tile.classList.add('wb-media-mirror');
      media.appendChild(r2Tile);
    }
    if (data.illustrationUrl) {
      var aiImg = document.createElement('img');
      aiImg.src = data.illustrationUrl;
      aiImg.alt = narrationCopy('صورة توضيحية', 'Explanatory image', 'Erklärbild');
      aiImg.className = 'sheet-photo';
      var aiTile = mediaTile(aiImg);
      aiTile.classList.add('wb-media-ai');
      media.appendChild(aiTile);
    }
    if (media.children.length > 0) { sheetCardBody.appendChild(media); }

    /* AI explanatory image arrives asynchronously so the answer is never
       delayed by image generation. KV-cached server-side by prompt hash. */
    if (data.illustrationPrompt && !data.illustrationUrl) {
      var buildToken = sheetBuildToken;
      fetch('/api/illustration', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ prompt: data.illustrationPrompt })
      }).then(function (res) {
        return res.ok ? res.json() : null;
      }).then(function (json) {
        if (!json || !json.url || buildToken !== sheetBuildToken) return;
        var alt = narrationCopy('صورة توضيحية', 'Explanatory image', 'Erklärbild');
        var aiImg = document.createElement('img');
        aiImg.src = json.url;
        aiImg.alt = alt;
        aiImg.className = 'sheet-photo';
        var aiTile = mediaTile(aiImg);
        aiTile.classList.add('wb-media-ai');
        media.appendChild(aiTile);
        if (!media.parentNode) sheetCardBody.appendChild(media);
        if (wbRail) {
          wbRail.appendChild(buildRailCard('img', json.url, alt, narrationCopy('شرح مرئي', 'Visual explain', 'Visuell erklärt'), 'is-ai'));
          wbRail.hidden = false;
          if (sheetCanvas) { sheetCanvas.classList.add('has-rail'); }
        }
      }).catch(function () {});
    }
    writing = window.LysnaInk.render(sheetSteps, data, sanitizeTutorText, {
      nucleus: narrationCopy('النواة', 'Nucleus', 'Kern')
    }, lang() === 'ar');

    var captionP = wbCaption ? wbCaption.querySelector('p') : null;
    if (captionP) {
      captionP.textContent = sanitizeTutorText(data.introSpeech || data.replySpeech || '');
      captionP.hidden = !captionP.textContent;
    }
  }

  /* Narration advances the board by cue. Real Web Speech events anchor it;
     local interpolation fills in between events and handles engines that
     do not emit word boundaries. A separate silent clock runs if needed. */
  var narrationUtterance = null, narrationStartWatch = 0, narrationAudioToken = null;
  var narrationCues = [], narrationIndex = 0, narrationHasSpeech = false;
  var narrationState = 'idle', fallbackReason = '', cueOffset = 0, cueClock = null;
  var narrationMeter = document.getElementById('wbAudioMeter');
  var narrationAnnouncement = document.getElementById('wbAudioAnnouncement');
  function narrationCopy(a, e, d) { return lang() === 'ar' ? a : lang() === 'de' ? d : e; }
  function syncNarrationButton() {
    if (!wbPauseBtn) return;
    var retry = fallbackReason === 'ready' || fallbackReason === 'error';
    var playing = !wbPaused && boardIsWriting() && !retry;
    wbPauseBtn.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    wbPauseBtn.disabled = !narrationHasSpeech && !boardIsWriting();
    wbPauseBtn.classList.toggle('is-on', !playing && !wbPauseBtn.disabled);
    var label = retry ? narrationCopy('تشغيل الشرح الصوتي','Start narration','Erklärung abspielen') :
      !wbPaused && !boardIsWriting() ? narrationCopy('إعادة الشرح','Replay explanation','Erklärung wiederholen') :
      playing ? narrationCopy('إيقاف الشرح مؤقتًا','Pause explanation','Erklärung pausieren') :
      narrationCopy('متابعة الشرح','Resume explanation','Erklärung fortsetzen');
    wbPauseBtn.setAttribute('aria-label', label);
  }
  function setNarrationState(state) {
    narrationState = state;
    narrationMeter.hidden = true;
    narrationMeter.dataset.state = state;
    narrationAnnouncement.textContent = state === 'ready' ? narrationCopy('اضغط تشغيل لبدء الصوت','Tap Play to start audio','Zum Starten Play antippen') :
      state === 'error' ? narrationCopy('الصوت غير متاح. سيظهر الشرح على السبورة.','Audio is unavailable. The explanation will continue on the board.','Audio nicht verfügbar. Die Erklärung läuft an der Tafel weiter.') : '';
    syncNarrationButton();
  }
  function cancelNarrationUtterance() {
    clearTimeout(narrationStartWatch);
    var active = narrationUtterance;
    narrationUtterance = null;
    if (active) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    if (narrationAudioToken) {
      narrationAudioToken = null;
      if (window.LysnaGeminiTts) { try { window.LysnaGeminiTts.stop(); } catch (e) {} }
    }
  }
  function stopNarration() {
    cancelNarrationUtterance();
    if(window.LysnaGeminiTts)window.LysnaGeminiTts.stop();
    cueClock = null;
    narrationCues = [];
    narrationIndex = cueOffset = 0;
    fallbackReason = '';
    narrationHasSpeech = false;
    setNarrationState('idle');
  }
  function cueReveal(progress) {
    var cue = narrationCues[narrationIndex];
    if (!cue) return;
    cue.progress = Math.max(cue.progress, Math.min(1, progress));
    if (cue.entry >= 0 && writing[cue.entry]) {
      activeWriting = cue.entry;
      window.LysnaInk.paint(writing[activeWriting], prefersReducedMotion() ? 1 : cue.progress);
    }
  }
  function setCaption(text) {
    var cap = wbCaption && wbCaption.querySelector('p');
    if (cap && text) { cap.textContent = text; cap.hidden = false; cap.scrollTop = 0; }
  }
  function cueDuration(text, entry) {
    var words = text ? text.trim().split(/\s+/).length : 0;
    var duration = Math.max(650, words * 320 + text.length * 8);
    return Math.max(duration, entry ? Math.min(8800, 680 + 125 * entry.weight) : 0);
  }
  function clockPaint(now) {
    if (!cueClock || wbPaused) return;
    var k = cueClock;
    var elapsed = Math.max(0, now-k.start);
    var blend = Math.min(1, elapsed/k.duration);
    cueReveal(k.from + (k.to-k.from)*blend);
    if (k.silent && blend >= 1) { finishCue(); }
  }
  function finishCue() {
    cueClock = null;
    cueReveal(1);
    cueOffset = 0;
    narrationIndex++;
    if(fallbackReason==='error' && narrationIndex<narrationCues.length)fallbackReason='';
    advanceNarration();
  }
  function fallbackNarration(reason) {
    cancelNarrationUtterance();
    if (cueClock) { clockPaint(performance.now()); }
    cueClock = null;
    fallbackReason = reason;
    advanceNarration();
  }
  function advanceNarration() {
    if (wbPaused || sheet.hidden || narrationUtterance || narrationAudioToken || cueClock) return;
    var cue = narrationCues[narrationIndex];
    if (!cue) {
      setNarrationState(fallbackReason || (narrationHasSpeech ? 'done' : 'idle'));
      startWritingFollowLoop();
      boardExplanationActive = false;
      scheduleBoardDrain();
      return;
    }
    var entry = writing[cue.entry];
    if (cue.entry >= 0) { activeWriting = cue.entry; }
    if (cue.progress === 0 && cue.text) { setCaption(cue.text); }
    var volume = Number(wbVolRange ? wbVolRange.value : 80) / 100;
    if (!cue.text || volume <= 0 || fallbackReason) {
      var from = cue.progress;
      cueClock = { silent:true, start:performance.now(), from:from, to:1, duration:Math.max(150, cueDuration(cue.text, entry)*(1-from)) };
      setNarrationState(fallbackReason || (volume <= 0 ? 'muted' : 'silent'));
      startWritingFollowLoop();
      return;
    }
    if(entry && !cue.progress)cueReveal(.15);
    var start = cueOffset;
    while (/\s/.test(cue.text.charAt(start))) start++;
    var remaining = cue.text.slice(start);
    if (!remaining) { finishCue(); return; }
    function nextSegment(text){
      if(text.length<=180)return text;
      var split=text.match(/^.{60,180}?[.!?؟؛،,:](?:\s+|$)/u) || text.match(/^.{1,180}\s+/u);
      return split ? split[0] : Array.from(text).slice(0,180).join('');
    }
    var segment=nextSegment(remaining);
    var nextText=remaining.slice(segment.length).trimStart();
    // Preload exactly one upcoming segment even across whiteboard blocks.
    if(!nextText){
      for(var i=narrationIndex+1;i<narrationCues.length;i++){
        if(narrationCues[i].text){nextText=narrationCues[i].text;break;}
      }
    }
    var preload=nextSegment(nextText);
    var baseTo = (start + segment.length) / cue.text.length;
    var target = Math.min(0.98, baseTo - 0.02);
    var duration = cueDuration(segment, null);
    function makeAudioClock(from, time) {
      cueClock = { silent:false, start:performance.now(), from:from, to:Math.max(from,target), duration:Math.max(140,time) };
    }
    function completeSegment() {
      cueClock = null;
      cueOffset = start + segment.length;
      if (cueOffset >= cue.text.length) {
        if (entry && !prefersReducedMotion() && cue.progress < .985) {
          cueClock = { silent:true, start:performance.now(), from:cue.progress, to:1, duration:Math.min(710,160+(1-cue.progress)*720) };
          startWritingFollowLoop();
        } else { finishCue(); }
      } else { cueReveal(baseTo); advanceNarration(); }
    }
    function speakWithBrowser() {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { fallbackNarration('error'); return; }
      try {
        var utter = new SpeechSynthesisUtterance(segment.trim());
        narrationUtterance = utter;
        var speechLang = lang();
        var preferred = speechLang === 'ar' ? 'ar-IQ' : speechLang === 'de' ? 'de-DE' : 'en-US';
        var voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
        var arVoices = speechLang === 'ar' ? voices.filter(function(v) { return /^ar/i.test(v.lang); }) : [];
        var voice = voices.find(function(v) { return v.lang.replace('_','-').toLowerCase() === preferred.toLowerCase(); }) ||
          arVoices.find(function(v) { return /neural|natural|online|premium/i.test(v.name); }) ||
          arVoices.find(function(v) { return /^ar[-_]SA/i.test(v.lang); }) ||
          arVoices[0] ||
          voices.find(function(v) { return v.lang.toLowerCase().split(/[-_]/)[0] === speechLang; });
        if (voice) utter.voice = voice;
        utter.lang = voice ? voice.lang : preferred;
        utter.rate=voiceRate();
        utter.volume = Math.max(0,Math.min(1,volume));
        utter.onstart = function() {
          if (narrationUtterance !== utter) return;
          clearTimeout(narrationStartWatch);
          setNarrationState('playing');
          makeAudioClock(cue.progress, duration * .95);
          narrationStartWatch = setTimeout(function() {
            if (narrationUtterance === utter) fallbackNarration('error');
          }, Math.max(14000, duration*3));
          startWritingFollowLoop();
        };
        utter.onboundary = function(e) {
          if (narrationUtterance !== utter || !Number.isFinite(e.charIndex) || e.charIndex < 0) return;
          cueOffset = Math.max(cueOffset,start+Math.min(utter.text.length,e.charIndex));
          cueReveal(Math.min(.98,cueOffset/cue.text.length));
          makeAudioClock(cue.progress, Math.max(180,duration*(1-e.charIndex/utter.text.length)));
        };
        utter.onend = function() {
          if (narrationUtterance !== utter) return;
          clearTimeout(narrationStartWatch);
          narrationUtterance = null;
          completeSegment();
        };
        utter.onerror = function(e) {
          if (narrationUtterance === utter) fallbackNarration(e && e.error === 'not-allowed' ? 'ready' : 'error');
        };
        setNarrationState('starting');
        narrationStartWatch = setTimeout(function() {
          if (narrationUtterance === utter && narrationState === 'starting') fallbackNarration('ready');
        }, 3200);
        window.speechSynthesis.speak(utter);
        startWritingFollowLoop();
      } catch (e) { fallbackNarration('error'); }
    }
    if (window.LysnaGeminiTts) {
      var ttsToken = {};
      narrationAudioToken = ttsToken;
      window.LysnaGeminiTts.speak(segment.trim(), {
        preload:preload,rate:voiceRate(),gender:tutorGet()==='girl'?'female':'male',
        onblocked:function(){
          if(narrationAudioToken!==ttsToken)return;
          clearTimeout(narrationStartWatch);
          // The answer must remain readable even when autoplay is blocked.
          narrationCues.forEach(function(c){
            if(c.entry>=0 && writing[c.entry]){
              c.progress=1;window.LysnaInk.paint(writing[c.entry],1);
            }
          });
          wbPaused=true;cueClock=null;setNarrationState('ready');
        },
        volume: volume,
        lang: lang(),
        onstart: function() {
          if (narrationAudioToken !== ttsToken || wbPaused) return;
          clearTimeout(narrationStartWatch);
          setNarrationState('playing');
          makeAudioClock(cue.progress, duration * .95);
          narrationStartWatch = setTimeout(function() {
            if (narrationAudioToken === ttsToken) fallbackNarration('error');
          }, Math.max(14000, duration*3));
          startWritingFollowLoop();
        },
        onprogress: function(fraction) {
          if (narrationAudioToken !== ttsToken || wbPaused) return;
          cueOffset = Math.max(cueOffset, start + segment.length * fraction);
          cueReveal(Math.min(.98, cueOffset / cue.text.length));
          makeAudioClock(cue.progress, Math.max(180, duration * (1 - fraction)));
        },
        onend: function() {
          if (narrationAudioToken !== ttsToken) return;
          clearTimeout(narrationStartWatch);
          narrationAudioToken = null;
          completeSegment();
        },
        onerror: function() {
          if (narrationAudioToken !== ttsToken) return;
          narrationAudioToken = null;
          clearTimeout(narrationStartWatch);
          speakWithBrowser();
        }
      });
      if (narrationAudioToken !== ttsToken) return;
      setNarrationState('starting');
      narrationStartWatch = setTimeout(function() {
        if (narrationAudioToken === ttsToken && narrationState === 'starting') {
          narrationAudioToken = null;
          if (window.LysnaGeminiTts) window.LysnaGeminiTts.stop();
          speakWithBrowser();
        }
      }, 30000);
      startWritingFollowLoop();
    } else {
      speakWithBrowser();
    }
  }
  function speakSheetIntro(data) {
    stopNarration();
    var first = sanitizeTutorText(data.introSpeech || (!writing.length && data.replySpeech) || '').trim();
    var index=writing.findIndex(function(entry){return entry.type!=='question';});
    var leading=index<0?'':writing[index].speech.trim().replace(/\s+/g,' ');
    var joinIntro=first && index>=0 && (first===leading || first.length+leading.length+1<=180);
    if(first && !joinIntro)narrationCues.push({text:first,entry:-1,progress:0});
    writing.forEach(function(entry,i){
      if(entry.type==='question')return;
      var text=entry.speech.trim().replace(/\s+/g,' ');
      if(i===index && joinIntro && first!==text)text=(first+' '+text).trim();
      narrationCues.push({text:text,entry:i,progress:0});
    });
    narrationHasSpeech = narrationCues.some(function(cue) { return !!cue.text; });
    resetInkPlayback();
  }
  function resetInkPlayback() {
    boardExplanationActive = true;
    cancelNarrationUtterance();
    cueClock = null;
    narrationIndex = cueOffset = 0;
    fallbackReason = '';
    activeWriting = -1;
    narrationCues.forEach(function(cue) { cue.progress = 0; });
    var reduce = prefersReducedMotion();
    writing.forEach(function(entry) { window.LysnaInk.paint(entry,reduce || entry.type==='question' ? 1 : 0); });
    syncNarrationButton();
    advanceNarration();
  }

  var sheetBody = document.getElementById('sheetBody');
  var sheetSizer = document.getElementById('sheetSizer');
  var sheetCanvas = document.getElementById('sheetCanvas');
  var wbFollowPill = document.getElementById('wbFollowPill');
  var boardZoom = 1, autoFollow = true;
  var writing = [], writingFrame = 0, activeWriting = -1;

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function syncBoardLayout() {
    var viewW = sheetBody.clientWidth, viewH = sheetBody.clientHeight;
    if (!viewW || !viewH) { return; }
    var gutterX = Math.round(viewW * .65), gutterY = Math.round(viewH * .61);
    sheetSizer.style.setProperty('--wb-canvas-gutter-x', gutterX + 'px');
    sheetSizer.style.setProperty('--wb-canvas-gutter-y', gutterY + 'px');
    sheetCanvas.style.width = viewW + 'px';
    sheetSizer.style.width = (2 * gutterX + Math.ceil(viewW * boardZoom)) + 'px';
    sheetSizer.style.height = (2 * gutterY + Math.ceil(sheetCanvas.offsetHeight * boardZoom)) + 'px';
    sheetCanvas.style.transform = 'scale(' + boardZoom + ')';
  }
  function moveCamera(dx, dy) {
    sheetBody.scrollLeft += dx;
    sheetBody.scrollTop += dy;
  }
  function resetCamera() {
    boardZoom = 1;
    syncBoardLayout();
    var rtl = document.documentElement.dir === 'rtl';
    sheetBody.scrollLeft = (rtl ? -1 : 1) * Math.round(sheetBody.clientWidth * .65);
    sheetBody.scrollTop = Math.round(sheetBody.clientHeight * .61);
  }
  function setFollowPill() {
    wbFollowPill.classList.toggle('is-following', autoFollow);
    wbFollowPill.setAttribute('aria-pressed', String(autoFollow));
    wbFollowPill.lastElementChild.textContent = autoFollow ?
      narrationCopy('تتبّع الكتابة','Following the writing','Schrift wird verfolgt') :
      narrationCopy('استئناف التتبّع','Follow the writing','Schrift folgen');
  }
  function pauseAutoFollow() {
    if (!autoFollow || sheet.hidden) { return; }
    autoFollow = false;
    setFollowPill();
  }
  function followWriting(immediate) {
    var entry = writing[activeWriting];
    if (!autoFollow || !entry || sheet.hidden) return false;
    var view = sheetBody.getBoundingClientRect();
    var toolbar = sheet.querySelector('.wb-follow-hud').getBoundingClientRect();
    var top = Math.max(view.top+12,toolbar.bottom+9);
    var bottom = view.bottom-11;
    if (bottom-top < 80) return false;
    var left = view.left+11, right = view.right-11;
    if (!desktopMq.matches && tutorToolbar.classList.contains('is-open')) {
      left = Math.max(left, tutorToolbar.getBoundingClientRect().right + 9);
      if (!wbVolPop.hidden) left = Math.max(left, Math.min(view.right - 205,wbVolPop.getBoundingClientRect().right + 7));
    }
    var reduce = prefersReducedMotion();
    var focus = entry.focus.firstElementChild || entry.focus;
    var box = focus.getBoundingClientRect();
    var naturalW = Math.max(1, box.width/boardZoom), naturalH = Math.max(1, box.height/boardZoom);
    var fitW = (right-left-4)/naturalW, fitH = (bottom-top-16)/naturalH;
    var goal = reduce ? Math.min(1,fitW) : Math.min(1.34,fitW,Math.max(.87,fitH));
    goal = Math.max(.55,goal);
    var ease = immediate || reduce ? 1 : .13;
    var before = boardZoom;
    if (Math.abs(goal-before) > .007) setBoardZoom(before+(goal-before)*ease);
    box = focus.getBoundingClientRect();
    var destX = (left+right)/2, destY = top+(bottom-top)*.43;
    var edge = box.top+box.height/2;
    if (box.height > bottom-top-12) {
      var progress = narrationCues[narrationIndex] ? narrationCues[narrationIndex].progress : 1;
      edge = box.top + Math.min(box.height-36, Math.max(36,box.height*progress));
    } else {
      destY = Math.max(top+box.height/2,Math.min(bottom-box.height/2,destY));
    }
    var dx = box.left+box.width/2-destX;
    var dy = edge-destY;
    var oldX = sheetBody.scrollLeft, oldY = sheetBody.scrollTop;
    function nudge(d) { return Math.abs(d)>1.4 ? Math.sign(d)*Math.max(1,Math.round(Math.abs(d)*ease)) : 0; }
    if (Math.abs(dx)>1.4 || Math.abs(dy)>1.4) moveCamera(nudge(dx), nudge(dy));
    return boardZoom !== before || oldX !== sheetBody.scrollLeft || oldY !== sheetBody.scrollTop;
  }
  function stopWriting(finish) {
    if (writingFrame) { cancelAnimationFrame(writingFrame); writingFrame = 0; }
    if (finish) writing.forEach(function(entry) { window.LysnaInk.paint(entry,1); });
    writing = [];
    activeWriting = -1;
  }
  function tickWriting(now) {
    writingFrame = 0;
    if (sheet.hidden || wbPaused) return;
    clockPaint(now);
    var moving = followWriting(false);
    if (boardIsWriting() || moving) startWritingFollowLoop();
  }
  function startWritingFollowLoop() {
    if (!writingFrame && !sheet.hidden && !wbPaused && (narrationCues.length || writing.length)) {
      writingFrame = requestAnimationFrame(tickWriting);
    }
  }
  function boardIsWriting() { return narrationIndex < narrationCues.length; }
  function setBoardZoom(nextZoom, focalX, focalY) {
    var prev = boardZoom;
    var next = Math.min(4.5, Math.max(.55, nextZoom));
    if (Math.abs(next - prev) < .0001) { return; }
    var page = sheetCanvas.getBoundingClientRect(), view = sheetBody.getBoundingClientRect();
    var x = Number.isFinite(focalX) ? focalX : (view.left + view.right) / 2;
    var y = Number.isFinite(focalY) ? focalY : (view.top + view.bottom) / 2;
    var localX = (x - page.left) / prev, localY = (y - page.top) / prev;
    boardZoom = next;
    syncBoardLayout();
    var resized = sheetCanvas.getBoundingClientRect();
    moveCamera(resized.left + localX * next - x, resized.top + localY * next - y);
  }
  wbFollowPill.addEventListener('click', function () {
    autoFollow = true;
    setFollowPill();
    if (wbPaused || prefersReducedMotion()) { followWriting(true); } else { startWritingFollowLoop(); }
  });

  var pointers = new Map(), lastGesture = null, movedBoard = false, dragEnded = 0;
  function gestureGeometry() {
    var pts = Array.from(pointers.values());
    if (!pts.length) { return null; }
    if (pts.length === 1) { return { x: pts[0].x, y: pts[0].y, count: 1 }; }
    return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2, count: 2,
      span: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)) };
  }
  sheetBody.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || pointers.size >= 2 || (e.pointerType === 'mouse' && e.target.closest('button, a, input, select, textarea'))) { return; }
    if (!pointers.size) { movedBoard = false; }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastGesture = gestureGeometry();
    if (pointers.size === 2) { movedBoard = true; pauseAutoFollow(); }
  });
  window.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) { return; }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    var next = gestureGeometry();
    if (!lastGesture || next.count !== lastGesture.count) { lastGesture = next; return; }
    var dx = next.x - lastGesture.x, dy = next.y - lastGesture.y;
    if (!movedBoard && Math.hypot(dx, dy) < 4) { return; }
    movedBoard = true;
    pauseAutoFollow();
    sheetBody.classList.add('is-dragging');
    if (next.count === 2) { setBoardZoom(boardZoom * next.span / lastGesture.span, lastGesture.x, lastGesture.y); }
    moveCamera(-dx, -dy);
    lastGesture = next;
    if (e.cancelable) { e.preventDefault(); }
  }, { passive: false });
  function releaseBoardPointer(e) {
    if (!pointers.delete(e.pointerId)) { return; }
    lastGesture = gestureGeometry();
    if (!pointers.size) {
      if (movedBoard) { dragEnded = Date.now(); }
      sheetBody.classList.remove('is-dragging');
    }
  }
  window.addEventListener('pointerup', releaseBoardPointer);
  window.addEventListener('pointercancel', releaseBoardPointer);
  window.addEventListener('blur', function () { pointers.clear(); lastGesture = null; sheetBody.classList.remove('is-dragging'); });
  sheetBody.addEventListener('click', function (e) {
    if (Date.now() - dragEnded < 280 && e.detail !== 0) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  sheetBody.addEventListener('dragstart', function (e) { e.preventDefault(); });
  var gestureStartZoom = 1;
  sheetBody.addEventListener('gesturestart', function (e) { e.preventDefault(); gestureStartZoom = boardZoom; pauseAutoFollow(); });
  sheetBody.addEventListener('gesturechange', function (e) {
    e.preventDefault();
    if (pointers.size < 2) { setBoardZoom(gestureStartZoom * (e.scale || 1), e.clientX, e.clientY); }
  });
  var boardScrollTimer = 0;
  function flashBoardScroll() {
    sheetBody.classList.add('is-scrolling');
    if (boardScrollTimer) { clearTimeout(boardScrollTimer); }
    boardScrollTimer = setTimeout(function () {
      sheetBody.classList.remove('is-scrolling');
      boardScrollTimer = 0;
    }, 900);
  }
  function wheelPixels(e) {
    var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(sheetBody.clientHeight, 90) : 1;
    return { x: e.deltaX * unit, y: e.deltaY * unit };
  }
  /* Wheel / trackpad scroll pans the board. Zoom stays on pinch, or
     Ctrl/Cmd + wheel (laptop pinch also arrives as ctrlKey). */
  sheetBody.addEventListener('wheel', function (e) {
    if (sheet.hidden) { return; }
    e.preventDefault();
    pauseAutoFollow();
    var delta = wheelPixels(e);
    if (e.ctrlKey || e.metaKey) {
      setBoardZoom(boardZoom * Math.exp(-delta.y * .01), e.clientX, e.clientY);
      return;
    }
    var dx = delta.x, dy = delta.y;
    if (e.shiftKey && Math.abs(dx) < Math.abs(dy)) { dx = dy; dy = 0; }
    moveCamera(dx, dy);
    flashBoardScroll();
  }, { passive: false });
  sheetBody.addEventListener('scroll', flashBoardScroll, { passive: true });
  sheetBody.addEventListener('keydown', function (e) {
    if (e.target !== sheetBody || e.altKey) { return; }
    if (['+','=','-','_','0'].indexOf(e.key) !== -1) {
      e.preventDefault();
      pauseAutoFollow();
      if (e.key === '0') { resetCamera(); }
      else { setBoardZoom(boardZoom * (e.key === '+' || e.key === '=' ? 1.2 : 1 / 1.2)); }
      return;
    }
    var step = e.shiftKey ? 96 : 56;
    var page = Math.max(120, Math.round(sheetBody.clientHeight * .82));
    var moved = true;
    if (e.key === 'ArrowUp') { moveCamera(0, -step); }
    else if (e.key === 'ArrowDown') { moveCamera(0, step); }
    else if (e.key === 'ArrowLeft') { moveCamera(document.documentElement.dir === 'rtl' ? step : -step, 0); }
    else if (e.key === 'ArrowRight') { moveCamera(document.documentElement.dir === 'rtl' ? -step : step, 0); }
    else if (e.key === 'PageUp') { moveCamera(0, -page); }
    else if (e.key === 'PageDown' || e.key === ' ') { moveCamera(0, page); }
    else if (e.key === 'Home') { sheetBody.scrollTop = 0; }
    else if (e.key === 'End') { sheetBody.scrollTop = sheetBody.scrollHeight; }
    else { moved = false; }
    if (!moved) { return; }
    e.preventDefault();
    pauseAutoFollow();
    flashBoardScroll();
  });
  function syncBoardViewport() {
    if (sheet.hidden) return;
    var dock = document.getElementById('wbLessonDock');
    var board = sheet.getBoundingClientRect();
    var pad = Math.round(Math.max(0, Math.min(board.height*.5, board.bottom-dock.getBoundingClientRect().top+7)));
    var value = pad + 'px';
    if (sheet.style.getPropertyValue('--ink-dock-space') !== value) sheet.style.setProperty('--ink-dock-space',value);
    syncBoardLayout();
    if (autoFollow && activeWriting >= 0) startWritingFollowLoop();
  }
  if (window.ResizeObserver) {
    var viewportObserver = new ResizeObserver(syncBoardViewport);
    [sheetCanvas, sheet, document.getElementById('wbLessonDock')].forEach(function(el) { viewportObserver.observe(el); });
  }
  window.addEventListener('resize',syncBoardViewport);
  if (window.visualViewport) window.visualViewport.addEventListener('resize',syncBoardViewport);
  function openSheet(data) {
    endDictation(true);
    if (data) lastSheet = data;
    if (!lastSheet) return;
    stopWriting();
    stopNarration();
    autoFollow = true;
    setBoardPaused(false);
    setFollowPill();
    buildSheet(lastSheet);
    setTutorControls(false);
    sheet.hidden = false;
    syncBoardViewport();
    resetCamera();
    speakSheetIntro(lastSheet);
  }
  function appendBoardAnswer(data) {
    stopWriting(true);
    stopNarration();
    setBoardPaused(false);
    setTutorControls(false);
    writing = window.LysnaInk.render(sheetSteps, data, sanitizeTutorText, {
      nucleus: narrationCopy('النواة','Nucleus','Kern'),
      followUp: narrationCopy('سؤال متابعة','Follow-up question','Nachfrage')
    }, lang() === 'ar', true);
    if (data.img) {
      var image = document.createElement('img');
      image.src = data.img;
      image.alt = narrationCopy('مرفق سؤال المتابعة','Follow-up attachment','Anhang zur Nachfrage');
      image.className = 'sheet-photo';
      if (writing.length) writing[0].focus.appendChild(mediaTile(image));
    }
    speakSheetIntro(data);
    syncBoardViewport();
  }
  /* ---------- whiteboard session controls ---------- */
  var wbAvatar = document.getElementById('wbAvatar');
  var wbAvatarBtn = document.getElementById('wbAvatarBtn');
  var wbComposerAvatar = document.getElementById('wbComposerAvatar');
  function tutorGet() {
    try { return window.localStorage.getItem('lysna-tutor') === 'girl' ? 'girl' : 'boy'; } catch (e) { return 'boy'; }
  }
  function tutorApply(t) {
    wbAvatar.src = t === 'girl' ? 'images/tutor-girl.webp' : 'images/tutor-boy.webp';
    if (wbComposerAvatar) { wbComposerAvatar.src = wbAvatar.src; }
    var launcher=document.querySelector('#wbLauncher img');
    if(launcher)launcher.src=wbAvatar.src;
  }
  tutorApply(tutorGet());
  wbAvatarBtn.addEventListener('click', function () {
    var t = tutorGet() === 'girl' ? 'boy' : 'girl';
    try { window.localStorage.setItem('lysna-tutor', t); } catch (e) {}
    tutorApply(t);
    if(!sheet.hidden && boardIsWriting()){
      cancelNarrationUtterance();cueClock=null;fallbackReason='';cueOffset=0;
      if(!wbPaused)advanceNarration();
    }
    showToast(t === 'girl' ? T('chat.wbTutorGirl') : T('chat.wbTutorBoy'));
  });

  var wbChatPanel = document.getElementById('wbChatPanel');
  var wbChatMsgs = document.getElementById('wbChatMsgs');
  var wbChatInput = document.getElementById('wbChatInput');
  var wbChatRow = document.getElementById('wbChatRow');
  var wbChatSendBtn = document.getElementById('wbChatSend');
  var wbMicBtn = document.getElementById('wbMic');
  var wbChatBtn = document.getElementById('wbChat');
  var wbComposer = document.getElementById('wbComposer');
  var wbComposerRow = document.getElementById('wbComposerRow');
  var lessonDock = document.getElementById('wbLessonDock');
  var tutorToolbar = sheet.querySelector('.wb-tutor');
  var tutorCluster = tutorToolbar.querySelector('.wb-cluster');
  var speaker = tutorCluster.querySelector('.wb-volume-wrap');
  var tutorLauncher = document.getElementById('wbLauncher');
  var desktopMq = window.matchMedia('(min-width: 900px)');

  function setTutorControls(open) {
    tutorToolbar.classList.toggle('is-open', open);
    tutorCluster.inert = !desktopMq.matches && !open;
    tutorLauncher.setAttribute('aria-expanded', String(open));
    tutorLauncher.setAttribute('aria-label', open ? narrationCopy('إخفاء أدوات السبورة','Hide whiteboard controls','Tafelsteuerung ausblenden') : narrationCopy('إظهار أدوات السبورة','Show whiteboard controls','Tafelsteuerung öffnen'));
    if (!open) { setVolumeOpen(false); }
    if (open && wbPaused) { followWriting(true); } else { startWritingFollowLoop(); }
  }
  tutorLauncher.addEventListener('click', function (event) {
    event.stopPropagation();
    setTutorControls(tutorLauncher.getAttribute('aria-expanded') !== 'true');
  });
  document.addEventListener('click', function (event) {
    var fromToolbar = event.composedPath ? event.composedPath().indexOf(tutorToolbar) !== -1 : tutorToolbar.contains(event.target);
    if (!desktopMq.matches && tutorToolbar.classList.contains('is-open') && !fromToolbar) { setTutorControls(false); }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !desktopMq.matches && tutorToolbar.classList.contains('is-open') && wbVolPop.hidden) {
      setTutorControls(false);
      tutorLauncher.focus();
    }
  });

  /* Both widths share one composer, including the same mic and send buttons. */
  function layoutBoardControls() {
    wbComposer.hidden = false;
    wbChatPanel.hidden = true;
    if (desktopMq.matches) {
      lessonDock.insertBefore(tutorToolbar, wbChatPanel);
      [wbAvatarBtn, wbChatBtn, wbPauseBtn, speaker, document.getElementById('wbCaptionToggle')].forEach(function (el) { tutorCluster.appendChild(el); });
      wbComposer.insertBefore(wbChatMsgs, wbComposerRow);
    } else {
      lessonDock.insertBefore(tutorToolbar, wbChatPanel);
      [wbPauseBtn, speaker, document.getElementById('wbCaptionToggle'), wbChatBtn, wbAvatarBtn].forEach(function (el) { tutorCluster.appendChild(el); });
      wbChatPanel.insertBefore(wbChatMsgs, wbChatRow);
    }
    wbComposerRow.insertBefore(wbChatInput, wbMicBtn);
    wbComposerRow.appendChild(wbChatSendBtn);
    setTutorControls(false);
  }

  /* Explicit in-app return to the main Chat view: no floating panel, no
     new chat, history and state stay untouched. */
  function returnToChat() {
    boardSessionToken++;
    resetFollowUp();
    clearBoardAttachment();
    stopWriting();
    setTutorControls(false);
    setVolumeOpen(false);
    wbChatPanel.hidden = true;
    wbChatBtn.classList.remove('is-on');
    resetBoardRecording();
    sheet.hidden = true;
    stopNarration();
    showChat();
  }
  wbChatBtn.addEventListener('click', returnToChat);

  var wbAttach = document.getElementById('wbAttach');
  var wbAttachInput = document.getElementById('wbAttachInput');
  var wbAttachNote = document.getElementById('wbAttachNote');
  var wbAttachChip = document.getElementById('wbAttachChip');
  var wbAttachPreview = document.getElementById('wbAttachPreview');
  var wbAttachName = document.getElementById('wbAttachName');
  var wbAttachRemove = document.getElementById('wbAttachRemove');
  var boardAttachment = null;
  var attachmentAttempt = 0;
  var attachmentLoading = false;
  function setAttachNote(text) {
    wbAttachNote.textContent = text || '';
    wbAttachNote.hidden = !text;
  }
  function paintBoardAttachment() {
    var img = boardAttachment && boardAttachment.imageDataUrl;
    wbAttachChip.hidden = !boardAttachment;
    wbAttachName.textContent = boardAttachment ? boardAttachment.fileName : '';
    wbAttachPreview.hidden = !img;
    if (img) { wbAttachPreview.src = img; } else { wbAttachPreview.removeAttribute('src'); }
    wbAttach.disabled = Boolean(followUp || attachmentLoading);
    wbAttachRemove.disabled = Boolean(followUp);
    wbChatSendBtn.disabled = Boolean(attachmentLoading);
    wbAttach.setAttribute('aria-pressed', String(!!boardAttachment));
  }
  function clearBoardAttachment() {
    attachmentAttempt++;
    attachmentLoading = false;
    boardAttachment = null;
    wbAttachInput.value = '';
    setAttachNote(null);
    paintBoardAttachment();
  }
  function labelBoardAttachment() {
    var attachLabel = narrationCopy('أرفق صورة أو ملفًا نصيًا', 'Attach a photo or text file', 'Foto oder Textdatei anhängen');
    wbAttach.setAttribute('aria-label', attachLabel);
    wbAttach.title = attachLabel;
    wbAttachRemove.setAttribute('aria-label', narrationCopy('إزالة المرفق', 'Remove attachment', 'Anhang entfernen'));
  }
  window.addEventListener('lysna:lang', labelBoardAttachment);
  labelBoardAttachment();
  wbAttach.addEventListener('click', function () { wbAttachInput.click(); });
  wbAttachRemove.addEventListener('click', function () { clearBoardAttachment(); wbAttach.focus(); });
  wbAttachInput.addEventListener('change', function () {
    var file = wbAttachInput.files && wbAttachInput.files[0];
    wbAttachInput.value = '';
    if (!file || followUp || sheet.hidden) { return; }
    var img = /^image\/(jpeg|png|webp|gif)$/i.test(file.type) || (!file.type && /\.(jpe?g|png|webp|gif)$/i.test(file.name));
    var text = /\.(txt|md)$/i.test(file.name) || /^(text\/plain|text\/markdown)$/i.test(file.type);
    if (!img && !text) {
      setAttachNote(narrationCopy('اختر صورة أو ملف TXT أو MD.', 'Choose a photo, TXT or MD file.', 'Wähle ein Foto, eine TXT- oder eine MD-Datei.'));
      return;
    }
    if (file.size > 6 * 1024 * 1024) { setAttachNote(narrationCopy('الحد الأقصى للمرفق ٦ ميغابايت.', 'Attachments can be up to 6 MB.', 'Anhänge dürfen höchstens 6 MB groß sein.')); return; }
    var id = ++attachmentAttempt;
    var token = boardSessionToken;
    attachmentLoading = true;
    setAttachNote(narrationCopy('جارٍ تجهيز المرفق…', 'Preparing the attachment…', 'Anhang wird vorbereitet…'));
    paintBoardAttachment();
    (img ? compressImageToDataUrl(file, 1280, true) : file.text()).then(function (content) {
      if (id !== attachmentAttempt || token !== boardSessionToken) { return; }
      if (!img && (!content.trim() || content.length > 4000)) {
        setAttachNote(narrationCopy('اختر ملفًا نصيًا يحتوي على ٤٠٠٠ حرف أو أقل.', 'Choose a nonempty text file of up to 4,000 characters.', 'Wähle eine nicht leere Textdatei mit bis zu 4.000 Zeichen.'));
        return;
      }
      boardAttachment = { fileName: file.name, imageDataUrl: img ? content : undefined, fileText: img ? undefined : content };
      setAttachNote(null);
    }).catch(function () {
      if (id === attachmentAttempt && token === boardSessionToken) {
        setAttachNote(narrationCopy('تعذّر قراءة المرفق. جرّب ملفًا آخر.', 'Could not read the attachment. Try another file.', 'Anhang konnte nicht gelesen werden. Wähle eine andere Datei.'));
      }
    }).finally(function () {
      if (id === attachmentAttempt && token === boardSessionToken) {
        attachmentLoading = false;
        paintBoardAttachment();
      }
    });
  });

  var wbSendStatus = document.getElementById('wbSendStatus');
  var followUp = null;
  var boardQuestions = [];
  var boardExplanationActive = false;
  var boardDrainTimer = null;
  function scheduleBoardDrain() {
    if (boardDrainTimer !== null || !boardQuestions.length) return;
    boardDrainTimer = setTimeout(function () {
      boardDrainTimer = null;
      drainBoardQuestions();
    }, 0);
  }
  function drainBoardQuestions() {
    if (!boardQuestions.length || followUp || sheet.hidden || (dictation && dictation.board))return;
    // The pupil is asking now. Finish the visible ink and release narration
    // before sending, even when the voice is paused or unavailable.
    if(boardExplanationActive || boardIsWriting() || wbPaused){
      stopWriting(true);stopNarration();boardExplanationActive=false;setBoardPaused(false);
    }
    var next = boardQuestions[0];
    if (next.token !== boardSessionToken) { boardQuestions = []; return; }
    sendBoardQuestion(next);
  }
  function paintFollowUp(state) {
    wbSendStatus.hidden = !state && !boardQuestions.length;
    wbSendStatus.dataset.state = state === 'loading' || state === 'slow' || (!state && boardQuestions.length) ? 'pending' : (state ? 'error' : '');
    wbSendStatus.textContent = state ? pick(boardStartMessages[state]) : (boardQuestions.length ? narrationCopy('أسئلة بالانتظار: ', 'Questions queued: ', 'Wartende Fragen: ') + boardQuestions.length : '');
    sheet.classList.toggle('is-awaiting-answer', !!followUp);
    wbChatInput.readOnly = false;
    paintBoardAttachment();
    wbMicBtn.disabled = Boolean(followUp);
  }
  function resetFollowUp() {
    boardQuestions = [];
    boardExplanationActive = false;
    if (boardDrainTimer !== null) clearTimeout(boardDrainTimer);
    boardDrainTimer = null;
    if (followUp) {
      var pending = followUp;
      followUp = null;
      clearTimeout(pending.slow);
      clearTimeout(pending.deadline);
      pending.controller.abort();
    }
    paintFollowUp(null);
  }
  function wbChatSendNow() {
    resetBoardRecording();
    var text = wbChatInput.value.trim();
    var attachment = boardAttachment;
    if ((!text && !attachment) || attachmentLoading || sheet.hidden) { return; }
    var question = text || (attachment.imageDataUrl
      ? narrationCopy('اشرح لي ما في هذه الصورة.', 'Explain what is in this image.', 'Erkläre mir den Inhalt dieses Bildes.')
      : narrationCopy('اشرح لي محتوى هذا الملف.', 'Explain the contents of this file.', 'Erkläre mir den Inhalt dieser Datei.'));
    if (enqueueBoardQuestion(question, attachment)) {
      wbChatInput.value = '';
      clearBoardAttachment();
    }
  }
  function enqueueBoardQuestion(question, attachment) {
    var last=boardQuestions[boardQuestions.length-1];
    if(last && last.question===question && !last.attachment && !attachment)return false;
    if (boardQuestions.length >= 5) { showToast(narrationCopy('قائمة الانتظار ممتلئة.', 'Question queue is full.', 'Warteschlange ist voll.')); return false; }
    boardQuestions.push({ question: question, attachment: attachment, token: boardSessionToken });
    if (!followUp) paintFollowUp(null);
    scheduleBoardDrain();
    return true;
  }
  function sendBoardQuestion(item) {
    var question = item.question, attachment = item.attachment;
    var controller = new AbortController();
    var pending = { controller: controller, token: boardSessionToken };
    followUp = pending;
    wbChatInput.blur();
    paintFollowUp('loading');
    pending.slow = setTimeout(function () { if (followUp === pending) { paintFollowUp('slow'); } }, 12000);
    function finish(state,res){
      if(followUp!==pending || pending.token!==boardSessionToken)return;
      followUp=null;
      clearTimeout(pending.slow);clearTimeout(pending.deadline);
      if(boardQuestions[0]===item)boardQuestions.shift();
      if(state && !wbChatInput.value.trim() && !boardAttachment){
        wbChatInput.value=question;
        if(attachment && (attachment.imageDataUrl || attachment.fileText))boardAttachment=attachment;
      }
      paintFollowUp(state);
      if(state && res && res.data && res.data.error)wbSendStatus.textContent=res.data.error;
      if(state && boardQuestions.length)showToast(wbSendStatus.textContent);
      scheduleBoardDrain();
    }
    pending.deadline=setTimeout(function(){
      if(followUp!==pending)return;
      controller.abort();finish('timeout');
    },85000);
    dispatchAiChat(question, {
      queuedBoardDispatch: true,
      onBoard: true,
      appendToBoard: true,
      previewImgUrl: attachment && attachment.imageDataUrl,
      imageDataUrl: attachment && attachment.imageDataUrl,
      fileName: attachment && attachment.fileName,
      fileText: attachment && attachment.fileText,
      signal: controller.signal,
      onComplete: function (ok, res) {
        finish(ok?null:(res && res.data && res.data.signIn ? 'auth':'error'),res);
      }
    });
  }
  wbChatSendBtn.addEventListener('click', wbChatSendNow);
  wbChatInput.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); wbChatSendNow(); } });
  wbChatInput.addEventListener('input', function () { if (!followUp && !wbSendStatus.hidden) { paintFollowUp(null); } });
  var PAUSE_SVG = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none"><path d="M9 5.5v13M15 5.5v13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var PLAY_SVG = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none"><path d="M8.5 5.5v13l10-6.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  var wbPauseBtn = document.getElementById('wbPause');
  var wbPaused = false;
  /* Freeze the ink timeline and the voice together. */
  function setBoardPaused(paused) {
    if (paused && cueClock) clockPaint(performance.now());
    wbPaused = paused;
    if (paused) {
      clearTimeout(narrationStartWatch);
      if(!(narrationAudioToken && window.LysnaGeminiTts && window.LysnaGeminiTts.pause()))cancelNarrationUtterance();
      cueClock = null;
      if (writingFrame) { cancelAnimationFrame(writingFrame); writingFrame = 0; }
      setNarrationState('paused');
    } else { syncNarrationButton(); }
  }
  function resumeBoard(){
    setBoardPaused(false);
    if(narrationAudioToken && window.LysnaGeminiTts && window.LysnaGeminiTts.resume())return;
    advanceNarration();
  }
  wbPauseBtn.addEventListener('click', function() {
    if (followUp) return;
    if (fallbackReason || !boardIsWriting()) {
      setBoardPaused(false);
      resetInkPlayback();
    } else if (wbPaused) {
      resumeBoard();
    } else { setBoardPaused(true); }
  });

  var wbVolPop = document.getElementById('wbVolPop');
  var wbVolRange = document.getElementById('wbVolRange');
  try { wbVolRange.value = window.localStorage.getItem('lysna-volume') || '80'; } catch (e) {}
  var wbVolValue = document.getElementById('wbVolValue');
  wbVolValue.textContent = wbVolRange.value + '%';
  var volumeButton = document.getElementById('wbVolume');
  function setVolumeOpen(open) {
    wbVolPop.hidden = !open;
    if (!sheet.hidden) { if (wbPaused) followWriting(true); else startWritingFollowLoop(); }
    volumeButton.setAttribute('aria-expanded', String(open));
    volumeButton.parentElement.classList.toggle('is-adjusting', open);
  }
  volumeButton.addEventListener('click', function (e) {
    e.stopPropagation();
    setVolumeOpen(wbVolPop.hidden);
  });
  wbVolPop.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { setVolumeOpen(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !wbVolPop.hidden) { setVolumeOpen(false); volumeButton.focus(); }
  });
  wbVolRange.addEventListener('input', function () {
    wbVolValue.textContent = wbVolRange.value + '%';
    if(window.LysnaGeminiTts)window.LysnaGeminiTts.adjust(Number(wbVolRange.value)/100,voiceRate());
    try { window.localStorage.setItem('lysna-volume', wbVolRange.value); } catch (e) {}
  });
  wbVolRange.addEventListener('change', function() {
    if (wbPaused || !boardIsWriting() || fallbackReason) return;
    if(narrationAudioToken && Number(wbVolRange.value)>0)return;
    if (cueClock) clockPaint(performance.now());
    var cue = narrationCues[narrationIndex];
    if (cue && cue.text && narrationState === 'muted') {
      var portion = cue.text.slice(0,Math.floor(cue.progress*cue.text.length));
      cueOffset = Math.max(0,portion.lastIndexOf(' ')+1);
    }
    cancelNarrationUtterance();
    cueClock = null;
    advanceNarration();
  });

  function resetBoardRecording(){if(dictation && dictation.board)endDictation(true);}
  wbMicBtn.addEventListener('click',function(){toggleDictation(true);});

  /* ---------- download a standalone copy of the board ---------- */
  function inlineImagesInClone(clone) {
    var imgs = Array.prototype.slice.call(clone.querySelectorAll('img'));
    return Promise.all(imgs.map(function (img) {
      var src = img.getAttribute('src') || '';
      if (!src || src.indexOf('data:') === 0) { return Promise.resolve(); }
      return fetch(src)
        .then(function (res) { return res.ok ? res.blob() : null; })
        .then(function (blob) {
          if (!blob) { return; }
          return new Promise(function (resolve) {
            var reader = new FileReader();
            reader.onload = function () { img.setAttribute('src', String(reader.result || '')); resolve(); };
            reader.onerror = function () { resolve(); };
            reader.readAsDataURL(blob);
          });
        })
        .catch(function () {});
    }));
  }

  function downloadBoard() {
    if (!lastSheet || !sheetCanvas) { return; }
    var clone = sheetCanvas.cloneNode(true);
    clone.style.width = '';
    clone.style.transform = '';
    inlineImagesInClone(clone)
      .then(function () {
        return Promise.all(['css/chat-settings-lessons-v1.css', 'css/whiteboard-notebook-v2.css', 'css/whiteboard-ink-v1.css'].map(function (file) {
          return fetch(file).then(function (res) { return res.ok ? res.text() : ''; })
            .catch(function () { return ''; });
        })).then(function (styles) { return styles.join('\n'); });
      })
      .then(function (css) {
        var title = String(lastSheet.label || 'Lysna lesson');
        var safeTitle = title.replace(/[&<>"]/g, '');
        var dir = document.documentElement.getAttribute('dir') || 'ltr';
        var assetsRoot = new URL('fonts/', document.baseURI).href;
        css = css.replace(/\.\.\/fonts\//g, assetsRoot);
        var page = '<!DOCTYPE html><html lang="' + document.documentElement.lang + '" dir="' + dir + '"><head>'
          + '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
          + '<title>' + safeTitle + '</title>'
          + '<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Noto+Sans+Arabic:wght@400;500;600;700&family=Patrick+Hand&family=Harmattan:wght@400;600&display=swap" rel="stylesheet">'
          + '<style>' + css + '</style>'
          + '<style>body.wb-export{overflow:auto;background:var(--wb-paper);color:var(--wb-text);padding:28px 16px}.sheet-canvas{position:static !important;transform:none !important;width:100% !important;max-width:1180px;margin:0 auto;padding-top:20px !important}.sheet-num,.sheet-step p{animation:none !important;opacity:1 !important;clip-path:none !important}.wb-menu,.wb-pill,.wb-follow-hud,.wb-caption,.wb-tutor,.wb-cluster-right,.wb-chat,.wb-composer{display:none !important}</style>'
          + '</head><body class="wb-export">' + clone.outerHTML + '</body></html>';
        var blob = new Blob([page], { type: 'text/html;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = (title.replace(/[^\w\u0600-\u06FF -]+/g, '').trim().slice(0, 60) || 'lysna-board') + '.html';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
        showToast(T('chat.wbDownloaded'));
      });
  }
  document.getElementById('wbDownload').addEventListener('click', downloadBoard);

  /* ---------- fullscreen: toggles chrome only, never the zoom ---------- */
  var wbFullscreenBtn = document.getElementById('wbFullscreen');
  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function syncFullscreenBtn() {
    if (wbFullscreenBtn) { wbFullscreenBtn.setAttribute('aria-pressed', fullscreenElement() ? 'true' : 'false'); }
  }
  if (wbFullscreenBtn) {
    wbFullscreenBtn.addEventListener('click', function () {
      var root = document.documentElement;
      if (fullscreenElement()) {
        if (document.exitFullscreen) { document.exitFullscreen().catch(function () {}); }
        else if (document.webkitExitFullscreen) { document.webkitExitFullscreen(); }
        return;
      }
      if (root.requestFullscreen) {
        root.requestFullscreen().catch(function () { showToast(T('chat.wbFullscreenUnsupported')); });
      } else if (root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
      } else {
        showToast(T('chat.wbFullscreenUnsupported'));
      }
    });
    document.addEventListener('fullscreenchange', syncFullscreenBtn);
    document.addEventListener('webkitfullscreenchange', syncFullscreenBtn);
  }

  var wbCaption = document.getElementById('wbCaption');

  /* Show/hide the standalone teacher text. This only toggles that text
     block: the numbered rows, title, follow pill and spoken narration
     are untouched. The choice is remembered for the session. */
  var wbCaptionToggle = document.getElementById('wbCaptionToggle');
  var wbCaptionVisible = true;
  function renderCaptionState() {
    if (wbCaption) { wbCaption.hidden = !wbCaptionVisible; }
    if (!wbCaptionToggle) { return; }
    /* One shared control for both layouts: pressed feedback plus the slash
       icon state, never touching the numbered rows or the audio. */
    wbCaptionToggle.classList.toggle('is-on', wbCaptionVisible);
    wbCaptionToggle.setAttribute('aria-pressed', wbCaptionVisible ? 'true' : 'false');
    wbCaptionToggle.setAttribute(
      'aria-label',
      T(wbCaptionVisible ? 'chat.wbHideTeacherText' : 'chat.wbShowTeacherText'),
    );
  }
  if (wbCaptionToggle) {
    wbCaptionToggle.addEventListener('click', function () {
      wbCaptionVisible = !wbCaptionVisible;
      renderCaptionState();
    });
  }
  renderCaptionState();

  /* ---------- School curriculum picker ---------- */
  var books = document.getElementById('books');
  var booksTitle = document.getElementById('booksTitle');
  var booksSub = document.getElementById('booksSub');
  var booksBody = document.getElementById('booksBody');
  var booksBack = document.getElementById('booksBack');
  var L = window.LysnaLessons;

  var bookState = {
    tree: null,
    selectedStage: '',
    selectedClass: '',
    selectedSubjectObj: null,
    subjectDetail: null,
    selectedLessonIndex: null,
    requiredStart: false
  };

  function openRequiredLessonPicker() {
    bookState.requiredStart = true;
    openBooks();
    var greet = document.querySelector('.greet-line');
    if (greet) { greet.textContent = T('chat.pickLessonStart'); }
  }

  var catalogRequest = 0;
  function catalogError(retry) {
    booksBody.innerHTML = '';
    booksSub.textContent = pick({ar:'تعذّر تحميل الفهرس',en:'Could not load this catalog',de:'Katalog nicht verfügbar'});
    var button = document.createElement('button');
    button.className = 'btn btn-outline';
    button.type = 'button';
    button.textContent = pick({ar:'إعادة المحاولة',en:'Retry',de:'Erneut versuchen'});
    button.onclick = retry;
    booksBody.appendChild(button);
  }
  async function openSubject(subj) {
    var request = ++catalogRequest;
    bookState.selectedSubjectObj = subj;
    bookState.subjectDetail = null;
    bookState.selectedLessonIndex = null;
    renderBooks();
    var detail = await L.loadSubject(subj.subjectPath);
    if (request !== catalogRequest || books.hidden || bookState.selectedSubjectObj !== subj) return;
    if (!detail) { catalogError(function () { openSubject(subj); }); return; }
    bookState.subjectDetail = detail;
    renderBooks();
  }

  var SUBJ_BG = {
    math: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g fill="currentColor" font-family="Georgia, serif"><text x="12" y="32" font-size="22" font-style="italic">π</text><text x="88" y="26" font-size="17">7</text><text x="50" y="58" font-size="22">Σ</text><text x="16" y="106" font-size="16">3</text><text x="90" y="104" font-size="15">x²</text></g></svg>',
    physics: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2"><circle cx="30" cy="32" r="3" fill="currentColor" stroke="none"/><ellipse cx="30" cy="32" rx="17" ry="6.5"/><ellipse cx="30" cy="32" rx="17" ry="6.5" transform="rotate(60 30 32)"/></g></svg>',
    chemistry: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2"><polygon points="96,14 110,22 110,38 96,46 82,38 82,22"/><circle cx="96" cy="30" r="6"/></g></svg>',
    biology: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2"><circle cx="28" cy="94" r="13"/><circle cx="28" cy="94" r="4" fill="currentColor" stroke="none"/></g></svg>',
    arabic: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g fill="currentColor" font-family="Tahoma, Arial, sans-serif" font-weight="600"><text x="12" y="42" font-size="30">ع</text><text x="62" y="28" font-size="24">ل</text><text x="90" y="76" font-size="28">م</text></g></svg>',
    reading: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M18 86 q20 -8 40 0 q20 -8 40 0"/><circle cx="28" cy="30" r="6"/><path d="M88 26 l4 8 8 4 -8 4 -4 8 -4-8 -8-4 8-4 Z" fill="currentColor" stroke="none"/></g></svg>',
    english: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g fill="currentColor" font-family="Arial, Helvetica, sans-serif" font-weight="600"><text x="14" y="36" font-size="24">A</text><text x="82" y="28" font-size="19">b</text><text x="48" y="62" font-size="21">C</text></g></svg>',
    french: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g fill="currentColor" font-family="Georgia, serif" font-weight="600"><text x="14" y="36" font-size="22">Fr</text><text x="84" y="96" font-size="20">Éé</text></g></svg>',
    kurdish: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M16 92 l22 -30 l16 20 l22 -28 l26 38"/><circle cx="62" cy="28" r="9"/></g></svg>',
    science: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2"><circle cx="90" cy="30" r="10"/><ellipse cx="90" cy="30" rx="18" ry="5" transform="rotate(-20 90 30)"/></g></svg>',
    earth: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M12 88 q28 -10 56 0 t40 -4 M12 102 q28 -10 56 0 t40 -4"/><polygon points="28,44 36,20 44,44"/></g></svg>',
    social: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><circle cx="92" cy="28" r="12"/><path d="M92 18 v20 M82 28 h20 M16 86 q24 -12 46 0 t36 -6"/></g></svg>',
    islamic: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="1.8" fill="none"><polygon points="60,18 68,36 86,36 72,48 78,66 60,55 42,66 48,48 34,36 52,36"/><circle cx="24" cy="92" r="10"/></g></svg>',
    computer: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M14 30 h22 l8 8 h16 M80 86 h22 l-8 -10 h-16"/><circle cx="14" cy="30" r="3" fill="currentColor"/><circle cx="102" cy="86" r="3" fill="currentColor"/><rect x="82" y="18" width="18" height="18" rx="3"/></g></svg>',
    ethics: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M24 34 h72 M60 22 v68 M24 34 l-8 22 h16 Z M96 34 l-8 22 h16 Z"/></g></svg>',
    history: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M20 96 V46 q0 -18 20 -18 t20 18 v50"/><rect x="78" y="24" width="22" height="4" rx="1"/><rect x="78" y="64" width="22" height="4" rx="1"/><path d="M82 28 l14 36 M96 28 l-14 36"/></g></svg>',
    geography: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><circle cx="88" cy="34" r="18"/><ellipse cx="88" cy="34" rx="8" ry="18"/><path d="M70 34 h36"/></g></svg>',
    economics: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M18 96 V58 M14 92 h76 M28 84 l18 -16 l14 8 l24 -26"/><circle cx="92" cy="92" r="10"/></g></svg>',
    philosophy: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><circle cx="30" cy="34" r="11"/><path d="M22 44 q8 10 16 0 M78 88 q14 -14 28 0"/></g></svg>',
    sociology: '<svg viewBox="0 0 120 120" direction="ltr" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2" fill="none"><circle cx="30" cy="30" r="7"/><circle cx="90" cy="30" r="7"/><circle cx="60" cy="88" r="7"/><path d="M36 34 l20 48 M84 34 l-20 48 M38 30 h44"/></g></svg>'
  };
  var SUBJ_ART = {
    math: '<img src="images/subj-math.webp" alt="">',
    physics: '<img src="images/subj-physics.webp" alt="">',
    chemistry: '<img src="images/subj-chemistry.webp" alt="">',
    biology: '<img src="images/subj-biology.webp" alt="">',
    arabic: '<img src="images/subj-arabic.webp" alt="">',
    reading: '<img src="images/subj-reading.webp" alt="">',
    english: '<img src="images/subj-english.webp" alt="">',
    french: '<img src="images/subj-french.webp" alt="">',
    kurdish: '<img src="images/subj-kurdish.webp" alt="">',
    science: '<img src="images/subj-science.webp" alt="">',
    earth: '<img src="images/subj-earth.webp" alt="">',
    social: '<img src="images/subj-social.webp" alt="">',
    islamic: '<img src="images/subj-islamic.webp" alt="">',
    computer: '<img src="images/subj-computer.webp" alt="">',
    ethics: '<img src="images/subj-ethics.webp" alt="">',
    history: '<img src="images/subj-history.webp" alt="">',
    geography: '<img src="images/subj-geography.webp" alt="">',
    economics: '<img src="images/subj-economics.webp" alt="">',
    philosophy: '<img src="images/subj-philosophy.webp" alt="">',
    sociology: '<img src="images/subj-sociology.webp" alt="">'
  };

  function resolveSubjectArtKey(subj) {
    var name = String((subj && subj.subject) || '').trim();
    var path = String((subj && subj.subjectPath) || '').trim();
    var text = (name + ' ' + path).toLowerCase();
    if (/الرياضيات|math/.test(text)) { return 'math'; }
    if (/الفيزياء|physics/.test(text)) { return 'physics'; }
    if (/الكيمياء|chemistry/.test(text)) { return 'chemistry'; }
    if (/الأحياء|الاحياء|biology/.test(text)) { return 'biology'; }
    if (/علم الأرض|علم الارض|earth/.test(text)) { return 'earth'; }
    if (/العلوم|science/.test(text)) { return 'science'; }
    if (/التربية الإسلامية|التربيه الاسلاميه|islamic/.test(text)) { return 'islamic'; }
    if (/التربية الأخلاقية|التربيه الاخلاقيه|أخلاقية|ethics/.test(text)) { return 'ethics'; }
    if (/الحاسوب|computer/.test(text)) { return 'computer'; }
    if (/الاجتماعيات|social/.test(text)) { return 'social'; }
    if (/علم الاجتماع|sociology/.test(text)) { return 'sociology'; }
    if (/التاريخ|history/.test(text)) { return 'history'; }
    if (/الجغرافية|جغرافية|geography/.test(text)) { return 'geography'; }
    if (/الاقتصاد|economics/.test(text)) { return 'economics'; }
    if (/الفلسفة|philosophy/.test(text)) { return 'philosophy'; }
    if (/القراءة|قراءتي|reading/.test(text)) { return 'reading'; }
    if (/اللغة الإنكليزية|انكليزية|english/.test(text)) { return 'english'; }
    if (/اللغة الفرنسية|فرنسية|french/.test(text)) { return 'french'; }
    if (/اللغة الكردية|كردية|kurdish/.test(text)) { return 'kurdish'; }
    if (/اللغة العربية|قواعد اللغة العربية|عربية|arabic/.test(text)) { return 'arabic'; }
    var cat = (subj && subj.category) || 'math';
    return SUBJ_ART[cat] ? cat : 'math';
  }

  function openBooks() {
    if (accountState && accountState.level === 'university') {
      showToast(T('chat.curriculaUnavailable'));
      return;
    }
    var request = ++catalogRequest;
    booksBack.hidden = true;
    bookState.selectedSubjectObj = null;
    bookState.subjectDetail = null;
    bookState.selectedLessonIndex = null;
    books.classList.remove('is-subject-detail');
    books.hidden = false;
    app.classList.add('books-open');
    modes.forEach(function (o, i) { o.classList.toggle('is-active', i === 2); });

    /* No confirmed curriculum: send the student to onboarding instead of
       showing any catalogue (the server would refuse it anyway). */
    if (!accountState) {
      booksTitle.textContent = T('chat.modeBooks');
      booksSub.textContent = T('chat.booksLoading');
      booksBody.innerHTML = '';
      return;
    }
    if (!accountState.onboarded) {
      booksTitle.textContent = T('chat.modeBooks');
      booksSub.textContent = '';
      booksBody.innerHTML = '';
      var onboardingNote = document.createElement('p');
      onboardingNote.className = 'book-empty';
      onboardingNote.textContent = T('chat.onboardingRequired');
      var onboardingLink = document.createElement('a');
      onboardingLink.className = 'book-pdf-link';
      onboardingLink.href = signInHref();
      onboardingLink.textContent = T('chat.openOnboarding');
      booksBody.appendChild(onboardingNote);
      booksBody.appendChild(onboardingLink);
      return;
    }

    if (bookState.tree && Date.now() - bookState.loadedAt < 60000) { renderBooks(); return; }
    booksTitle.textContent = T('chat.modeBooks');
    booksSub.textContent = T('chat.booksLoading');
    booksBody.innerHTML = '';
    L.loadCurriculum().then(function (tree) {
      if (books.hidden || request !== catalogRequest) return;
      bookState.tree = tree;
      if (!tree) { catalogError(openBooks); return; }
      bookState.loadedAt = Date.now();
      bookState.selectedStage = tree.locked.stage;
      bookState.selectedClass = tree.locked.className;
      renderBooks();
    });
  }

  function closeBooks() {
    ++catalogRequest;
    bookState.requiredStart = false;
    books.hidden = true;
    app.classList.remove('books-open');
    var cur = app.getAttribute('data-mode');
    modes.forEach(function (o, i) { o.classList.toggle('is-active', cur === 'board' ? i === 1 : i === 0); });
  }
  document.getElementById('booksModeBtn').addEventListener('click', openBooks);
  document.getElementById('booksClose').addEventListener('click', closeBooks);
  booksBack.addEventListener('click', function () {
    ++catalogRequest;
    bookState.selectedSubjectObj = null;
    bookState.subjectDetail = null;
    bookState.selectedLessonIndex = null;
    renderBooks();
  });

  function renderBooks() {
    booksBody.innerHTML = '';
    booksBack.hidden = !bookState.selectedSubjectObj;
    books.classList.toggle('is-subject-detail', Boolean(bookState.selectedSubjectObj));

    if (!bookState.selectedSubjectObj) {
      booksTitle.textContent = bookState.requiredStart ? T('chat.pickLessonStart') : T('chat.modeBooks');
      var stObj = null;
      var clObj = null;
      if (bookState.tree && Array.isArray(bookState.tree.stages) && bookState.tree.stages.length) {
        stObj = bookState.tree.stages.find(function (s) { return s.stage === bookState.selectedStage; }) || bookState.tree.stages[0];
        clObj = stObj && Array.isArray(stObj.classes)
          ? (stObj.classes.find(function (c) { return c.className === bookState.selectedClass; }) || stObj.classes[0])
          : null;
      }
      if (stObj && clObj) {
        booksSub.textContent = gradeLabel(clObj.grade, CL('stage', stObj.stage) + ' · ' + CL('className', clObj.className))
          + ' · ' + T('chat.booksSubjects').replace('{n}', (clObj.subjects || []).length);

        booksSub.classList.add('is-locked');
        var grid = document.createElement('div');
        grid.className = 'book-grid';
        (clObj.subjects || []).forEach(function (subj) {
          var cat = subj.category || 'math';
          var artKey = resolveSubjectArtKey(subj);
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'book-tile subj-' + cat;
          b.innerHTML = '<span class="subj-art">' + (SUBJ_ART[artKey] || SUBJ_ART.math) + '</span>';
          b.insertAdjacentHTML('afterbegin', (SUBJ_BG[artKey] || SUBJ_BG[cat] || SUBJ_BG.math).replace('<svg', '<svg class="subj-bg"'));
          var s = document.createElement('strong');
          s.textContent = CL('subject', subj.subject);
          b.appendChild(s);
          /* Arabic UI: keep the Arabic title and add the existing English
             translation as a small spaced subtitle. English UI: the title is
             already English, so no duplicate. */
          var enLabel = CLang('en', 'subject', subj.subject);
          if (enLabel && enLabel !== subj.subject && enLabel !== s.textContent) {
            var ensub = document.createElement('span');
            ensub.className = 'book-sub';
            ensub.textContent = enLabel;
            b.appendChild(ensub);
          }
          var sm = document.createElement('small');
          sm.className = 'book-count';
          sm.textContent = subj.lessonCount;
          b.appendChild(sm);
          b.addEventListener('click', function () { openSubject(subj); });
          grid.appendChild(b);
        });
        booksBody.appendChild(grid);
      } else {
        catalogError(openBooks);
      }
    } else {
      var selSubj = bookState.selectedSubjectObj;
      booksTitle.textContent = CL('subject', selSubj.subject);
      booksSub.textContent = '';
      if (!bookState.subjectDetail) { booksSub.textContent = T('chat.booksLoading'); return; }

      if (bookState.subjectDetail) {
        var det = bookState.subjectDetail;
        var metaCard = document.createElement('div');
        metaCard.className = 'book-meta-card';
        var leftMeta = document.createElement('div');
        var mTitle = document.createElement('strong');
        mTitle.textContent = (gradeLabel(det.grade, '') ? gradeLabel(det.grade, '') + ' — ' : '')
          + CL('subject', selSubj.subject);
        var mSub = document.createElement('span');
        var pageTotal = (det.books || [det.book]).reduce(function(n,b){return n + (b.pdfPageCount || 0);},0);
        mSub.textContent = (pageTotal ? pageTotal + ' ' + T('chat.booksPage') + ' · ' : '')
          + (det.lessons ? T('chat.booksExtracted').replace('{n}', det.lessons.length) : '');
        leftMeta.appendChild(mTitle);
        leftMeta.appendChild(mSub);
        metaCard.appendChild(leftMeta);

        if (det.book && det.book.pdfUrl) {
          var pdfLink = document.createElement('a');
          pdfLink.className = 'book-pdf-link';
          pdfLink.href = det.book.pdfUrl;
          pdfLink.target = '_blank';
          pdfLink.rel = 'noopener';
          pdfLink.textContent = T('chat.booksOpenPdf');
          metaCard.appendChild(pdfLink);
        }
        booksBody.appendChild(metaCard);
      }

      var wrap = document.createElement('div');
      wrap.className = 'book-topic';
      var tInput = document.createElement('input');
      tInput.className = 'book-topic-input';
      tInput.type = 'text';
      tInput.placeholder = pick({ar:'ابحث بعنوان الدرس أو رقم صفحة PDF',en:'Search by lesson or PDF page',de:'Lektion oder PDF-Seite suchen'});
      tInput.setAttribute('aria-label',tInput.placeholder);
      var rows = [], requestedPage = 0;

      if (bookState.subjectDetail && Array.isArray(bookState.subjectDetail.lessons) && bookState.subjectDetail.lessons.length) {
        var list = document.createElement('div');
        list.className = 'book-lessons-list';
        var parts = det.books && det.books.length > 1;
        det.lessons.slice().sort(function(a,b){return Number(a.bookId || 0)-Number(b.bookId || 0) || Number(a.sourcePdfPage)-Number(b.sourcePdfPage) || Number(a.pageOnly)-Number(b.pageOnly);}).forEach(function (les) {
          var item = document.createElement('button');
          item.type = 'button';
          item.className = 'book-lesson-item' + (bookState.selectedLessonIndex === les.index ? ' is-selected' : '');
          var pg = document.createElement('span');
          pg.className = 'book-lesson-pg';
          pg.textContent = T('chat.booksPage') + ' ' + les.sourcePdfPage +
            (les.sourcePages.length>1 ? '–' + les.sourcePages[les.sourcePages.length-1] : '');
          var nm = document.createElement('span');
          var lessonTitle = catalogLabel(les.lessonPageName) || T('chat.booksPage') + ' ' + les.sourcePdfPage;
          var partTitle = catalogLabel(les.part);
          nm.textContent = (parts && partTitle && partTitle !== lessonTitle ? partTitle + ' · ' : '') + lessonTitle;
          rows.push({el:item, text:nm.textContent, pages:les.sourcePages});
          item.appendChild(pg);
          item.appendChild(nm);
          item.addEventListener('click', function () {
            bookState.selectedLessonIndex = les.index;
            c.disabled = d.disabled = false;
            var focus = requestedPage && les.sourcePages.includes(requestedPage) ? requestedPage : 0;
            if(les.pdfUrl && pdfLink) pdfLink.href=les.pdfUrl+'#page='+(focus || les.sourcePdfPage);
            tInput.value = focus ? pick({ar:'صفحة ',en:'Page ',de:'Seite '})+focus+' · '+les.part : les.lessonPageName;
            list.querySelectorAll('.book-lesson-item').forEach(function (el) { el.classList.remove('is-selected'); });
            item.classList.add('is-selected');
          });
          list.appendChild(item);
        });
        wrap.classList.add('has-lessons');
        wrap.appendChild(list);
      } else if (bookState.subjectDetail) {
        var noLessons = document.createElement('p');
        noLessons.className = 'book-empty';
        noLessons.textContent = T('chat.booksNoLessons');
        wrap.appendChild(noLessons);
      }

      var btns = document.createElement('div');
      btns.className = 'book-topic-btns';
      var c = document.createElement('button');
      c.className = 'btn btn-primary';
      c.type = 'button';
      c.textContent = T('chat.startChat');
      c.addEventListener('click', function () { startLesson('chat', tInput.value); });
      var d = document.createElement('button');
      d.className = 'btn btn-outline';
      d.type = 'button';
      d.textContent = T('chat.startBoard');
      d.addEventListener('click', function () { startLesson('board', tInput.value); });
      c.disabled = d.disabled = true;
      function searchKey(value) {
        return value.trim().toLowerCase().normalize('NFKC').replace(/[أإآ]/g,'ا').replace(/[ً-ٟ]/g,'')
          .replace(/[٠-٩۰-۹]/g,function (n) {return String(n.charCodeAt(0) & 15);});
      }
      var empty = document.createElement('p');
      empty.className = 'book-empty';
      empty.textContent = pick({ar:'ماكو نتيجة. جرّب رقم صفحة من الكتاب.',en:'No match. Try a PDF page number.',de:'Keine Treffer. PDF-Seite eingeben.'});
      empty.hidden = true;
      wrap.appendChild(empty);
      tInput.addEventListener('input', function () {
        bookState.selectedLessonIndex = null;
        c.disabled = d.disabled = true;
        var q = searchKey(tInput.value);
        var number = /^(?:(?:ال)?صفح[ةه]|ص|page|seite)?\s*(\d+)$/.exec(q);
        requestedPage = number ? Number(number[1]) : 0;
        var count = 0;
        rows.forEach(function (row) {
          row.el.classList.remove('is-selected');
          var match = number ? row.pages.includes(Number(number[1])) : searchKey(row.text).includes(q);
          row.el.style.display = match ? '' : 'none';
          if (match) count++;
        });
        empty.hidden = count !== 0;
        if (list) list.scrollTop = 0;
      });
      tInput.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        if (!c.disabled) startLesson('chat', tInput.value);
        else {
          var shown = rows.filter(function(row){return row.el.style.display !== 'none';});
          if (shown.length === 1) shown[0].el.click();
        }
      });
      btns.appendChild(c);
      btns.appendChild(d);
      wrap.appendChild(tInput);
      wrap.appendChild(btns);
      booksBody.appendChild(wrap);
      tInput.focus();
    }
  }

  function startLesson(where, typed) {
    var selSubj = bookState.selectedSubjectObj || { subject: '', subjectPath: '' };
    var chosenLessonIdx = bookState.selectedLessonIndex;
    if (!selSubj.subjectPath || !chosenLessonIdx) {
      showToast(T('chat.pickLessonRequired'));
      return;
    }
    invalidateTurn();
    sessionLoadRequest++;
    resetDrill();
    if (selSubj.subjectPath !== sessionState.subjectPath || chosenLessonIdx !== sessionState.lessonIndex) sessionState.sessionId=null;
    var topicName = (typed || '').trim() || sessionState.lessonTopic || selSubj.subject;
    sessionState.subjectPath = selSubj.subjectPath || '';
    sessionState.subject = selSubj.subject || '';
    sessionState.className = bookState.selectedClass || '';
    sessionState.stage = bookState.selectedStage || '';
    sessionState.lessonIndex = chosenLessonIdx || null;
    sessionState.lessonTopic = topicName;
    bookState.requiredStart = false;
    showLessonZoneChip();
    closeBooks();

    var onBoard = where === 'board';
    if (tutorMode===2 && window.LysnaApi && window.LysnaApi.practice) {
      if (!onBoard) addMsg('user',topicName);
      dispatchAiChat(topicName, {onBoard:onBoard});
      return;
    }
    var userPrompt = T('chat.lessonUser').replace('{topic}', topicName);
    var typing = null;
    if (!onBoard) {
      addMsg('user', userPrompt);
      typing = addTyping();
    }

    var profile = getSignupProfile();
    if (!window.LysnaApi || !window.LysnaApi.startLesson) {
      if (typing) { typing.remove(); }
      if (!onBoard) { addMsg('tutor', T('chat.lessonReply').replace('{topic}', topicName)); }
      return;
    }

    var liveMsg = null;
    var lessonToken=conversationGeneration;
    var activeLesson=lessonController=new AbortController();
    function paintLessonReply(replyText) {
      if (onBoard) return;
      if (!liveMsg) {
        if (typing) { typing.remove(); typing = null; }
        liveMsg = addMsg('tutor', '');
      }
      var clean=sanitizeTutorText(replyText) || '';
      if(liveMsg.textContent!==clean){liveMsg.textContent=clean;scrollMsgs();}
    }

    window.LysnaApi.startLesson({
      sessionId: sessionState.sessionId || undefined,
      subject: selSubj.subject,
      subjectPath: selSubj.subjectPath || undefined,
      className: bookState.selectedClass || undefined,
      topic: topicName,
      lessonIndex: chosenLessonIdx || undefined,
      mode: where === 'board' ? 0 : tutorMode,
      lang: lang(),
      email: profile.email || undefined,
      level: profile.level || undefined,
      grade: profile.grade || undefined
    }, activeLesson.signal, {
      onMeta: function (meta) {
        if(lessonToken!==conversationGeneration || activeLesson.signal.aborted)return;
        if (meta && meta.sessionId) sessionState.sessionId = meta.sessionId;
      },
      onReply: function (ev) {
        if (lessonToken===conversationGeneration && ev && typeof ev.text === 'string') paintLessonReply(ev.text);
      }
    }).then(function (res) {
      if (typing) { typing.remove(); typing = null; }
      if(lessonToken!==conversationGeneration || activeLesson.signal.aborted){if(liveMsg)liveMsg.remove();return;}
      lessonController=null;
      if (res && res.ok && res.data && res.data.ok) {
        if (res.data.sessionId) { sessionState.sessionId = res.data.sessionId; }
        var sheetData = buildSheetDataFromResponse(topicName, res.data);
        if (onBoard) {
          /* Whiteboard lessons never route through the chat thread. */
          openSheet(sheetData);
          return;
        }
        var finalReply = res.data.reply || T('chat.lessonReply').replace('{topic}', topicName);
        if (liveMsg) {
          paintLessonReply(finalReply);
          var source = sheetData.source && sheetData.source.matchedLessons && sheetData.source.matchedLessons[0];
          if (source) {
            var tag = document.createElement('small');
            tag.className='msg-source-meta';
            tag.textContent=source.lessonPageName+pageLabel(source);
            liveMsg.appendChild(tag);
          }
          if (sheetData) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'msg-board-btn';
            b.textContent = T('chat.sheetReopen');
            b.addEventListener('click', function () { openSheet(sheetData); });
            liveMsg.appendChild(b);
          }
        } else {
          addTutorMessage(finalReply, sheetData);
        }
        return;
      }
      if (res && res.data && res.data.needLesson) {
        bookState.tree = null;
        openRequiredLessonPicker();
      }
      var errMsg = (res && res.data && res.data.error) || pick({ar:'تعذّر فتح الدرس. أعد المحاولة.',en:'Could not start this lesson. Retry.',de:'Lektion erneut öffnen.'});
      if (onBoard) { showToast(errMsg); }
      else if (liveMsg) { liveMsg.textContent = errMsg; }
      else { addMsg('tutor', errMsg); }
    });
  }

  /* ---------- study timer ---------- */
  var timerBtn = document.getElementById('timerBtn');
  var timerBadge = document.getElementById('timerBadge');
  var timerPop = document.getElementById('timerPop');
  var timerBackdrop = document.getElementById('timerBackdrop');
  var timerIdle = document.getElementById('timerIdle');
  var timerRunning = document.getElementById('timerRunning');
  var timerRemaining = document.getElementById('timerRemaining');
  var timerDoneWrap = document.getElementById('timerDoneWrap');
  var timerIv = null, timerSecs = 0, timerMin = 0, timerPaused = false;
  var timerPauseBtn = document.getElementById('timerPause');

  function fmtT(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function openTimerPop() {
    timerPop.hidden = false;
    timerBackdrop.hidden = false;
    timerIdle.hidden = timerSecs > 0;
    timerRunning.hidden = timerSecs <= 0;
    if (timerSecs > 0) {
      timerRemaining.textContent = fmtT(timerSecs);
      timerPauseBtn.textContent = T(timerPaused ? 'chat.timerResume' : 'chat.timerPause');
    }
  }
  function closeTimerPop() { timerPop.hidden = true; timerBackdrop.hidden = true; }
  timerBtn.addEventListener('click', function () { timerPop.hidden ? openTimerPop() : closeTimerPop(); });
  timerBackdrop.addEventListener('click', closeTimerPop);
  timerPauseBtn.addEventListener('click', function () {
    if (timerSecs <= 0) { return; }
    timerPaused = !timerPaused;
    timerPauseBtn.textContent = T(timerPaused ? 'chat.timerResume' : 'chat.timerPause');
  });
  /* ---------- study timer ring (drag to set) ---------- */
  var TIMER_DIAL_MAX = 60;
  var TIMER_MIN = 1;        /* same minimum as the old number input */
  var TIMER_DEFAULT = 25;   /* matches the 25:00 the timer UI already showed */
  var TIMER_CIRC = 2 * Math.PI * 100;
  var timerRing = document.getElementById('timerRing');
  var timerRingProgress = document.getElementById('timerRingProgress');
  var timerKnob = document.getElementById('timerKnob');
  var timerRingTime = document.getElementById('timerRingTime');
  var timerMinutesInput = document.getElementById('timerMinutes');
  var timerPresets = Array.prototype.slice.call(document.querySelectorAll('.timer-preset'));
  var timerSelected = TIMER_DEFAULT;

  function timerDialValue() {
    return Math.min(TIMER_DIAL_MAX, Math.max(TIMER_MIN, timerSelected));
  }

  function renderTimerRing() {
    var dial = timerDialValue();
    var frac = dial / TIMER_DIAL_MAX;
    if (timerRingProgress) {
      timerRingProgress.style.strokeDasharray = (frac * TIMER_CIRC).toFixed(2) + ' ' + TIMER_CIRC.toFixed(2);
    }
    if (timerKnob) {
      var rad = (frac * 360 - 90) * Math.PI / 180;
      timerKnob.setAttribute(
        'transform',
        'translate(' + (120 + 100 * Math.cos(rad)).toFixed(2) + ' ' + (120 + 100 * Math.sin(rad)).toFixed(2) + ')',
      );
    }
    if (timerRingTime) {
      timerRingTime.textContent = String(timerSelected).padStart(2, '0') + ':00';
    }
    if (timerRing) {
      timerRing.setAttribute('aria-valuenow', String(dial));
      timerRing.setAttribute('aria-valuetext', String(timerSelected));
    }
    timerPresets.forEach(function (chip) {
      var minutes = Number(chip.getAttribute('data-min'));
      chip.classList.toggle('is-active', minutes === timerSelected);
      chip.disabled = minutes < TIMER_MIN;
    });
    if (timerMinutesInput && document.activeElement !== timerMinutesInput) {
      timerMinutesInput.value = String(timerSelected);
    }
  }

  function setTimerMinutes(value) {
    var n = Math.round(Number(value));
    if (!isFinite(n)) { return; }
    timerSelected = Math.max(TIMER_MIN, Math.min(9999, n));
    renderTimerRing();
  }

  function timerAngle(e) {
    var rect = timerRing.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var deg = Math.atan2(e.clientX - cx, -(e.clientY - cy)) * 180 / Math.PI;
    return (deg + 360) % 360;
  }

  if (timerRing) {
    /* Accumulate the unwrapped angle while dragging: at 12 o'clock the
       minimum and 60 overlap, and clamping (instead of wrapping) keeps
       the value from jumping between them. */
    var timerDrag = null;
    timerRing.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) { return; }
      e.preventDefault();
      timerDrag = { last: timerAngle(e), acc: timerDialValue() / TIMER_DIAL_MAX * 360 };
      try { timerRing.setPointerCapture(e.pointerId); } catch (err) {}
      timerRing.focus();
    });
    timerRing.addEventListener('pointermove', function (e) {
      if (!timerDrag) { return; }
      e.preventDefault();
      var a = timerAngle(e);
      var delta = a - timerDrag.last;
      if (delta > 180) { delta -= 360; }
      if (delta < -180) { delta += 360; }
      timerDrag.last = a;
      timerDrag.acc = Math.min(360, Math.max(TIMER_MIN / TIMER_DIAL_MAX * 360, timerDrag.acc + delta));
      setTimerMinutes(Math.round(timerDrag.acc / 360 * TIMER_DIAL_MAX));
    });
    function endTimerDrag(e) {
      if (!timerDrag) { return; }
      timerDrag = null;
      try { timerRing.releasePointerCapture(e.pointerId); } catch (err) {}
    }
    timerRing.addEventListener('pointerup', endTimerDrag);
    timerRing.addEventListener('pointercancel', endTimerDrag);

    timerRing.addEventListener('keydown', function (e) {
      var step = e.shiftKey ? 5 : 1;
      var next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { next = timerDialValue() + step; }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { next = timerDialValue() - step; }
      else if (e.key === 'PageUp') { next = timerDialValue() + 5; }
      else if (e.key === 'PageDown') { next = timerDialValue() - 5; }
      else if (e.key === 'Home') { next = TIMER_MIN; }
      else if (e.key === 'End') { next = TIMER_DIAL_MAX; }
      if (next === null) { return; }
      e.preventDefault();
      setTimerMinutes(next);
    });
  }
  timerPresets.forEach(function (chip) {
    chip.addEventListener('click', function () { setTimerMinutes(Number(chip.getAttribute('data-min'))); });
  });
  if (timerMinutesInput) {
    timerMinutesInput.addEventListener('input', function () {
      if (timerMinutesInput.value.trim() === '') { return; }
      setTimerMinutes(timerMinutesInput.value);
    });
  }
  renderTimerRing();

  function startTimer(mins) {
    var m = Number(mins);
    if (!isFinite(m) || m <= 0) { return; }
    timerPaused = false;
    timerPauseBtn.textContent = T('chat.timerPause');
    timerMin = Math.max(1, Math.round(m));
    timerSecs = Math.max(1, Math.round(m * 60));
    timerBadge.textContent = fmtT(timerSecs);
    timerBadge.hidden = false;
    timerBtn.classList.add('is-running');
    closeTimerPop();
    if (timerIv) { window.clearInterval(timerIv); }
    timerIv = window.setInterval(function () {
      if (timerPaused) { return; }
      timerSecs -= 1;
      if (timerSecs <= 0) {
        window.clearInterval(timerIv);
        timerIv = null;
        timerSecs = 0;
        timerBadge.hidden = true;
        timerBtn.classList.remove('is-running');
        document.getElementById('timerDoneBody').textContent = timerMin === 1
          ? T('chat.timerDoneOne')
          : T('chat.timerDoneBody').replace('{min}', String(timerMin));
        timerDoneWrap.hidden = false;
      } else {
        timerBadge.textContent = fmtT(timerSecs);
        timerRemaining.textContent = fmtT(timerSecs);
      }
    }, 1000);
  }
  document.getElementById('timerStart').addEventListener('click', function () {
    startTimer(timerSelected);
  });
  document.getElementById('timerCancel').addEventListener('click', function () {
    if (timerIv) { window.clearInterval(timerIv); timerIv = null; }
    timerSecs = 0;
    timerPaused = false;
    timerBadge.hidden = true;
    timerBtn.classList.remove('is-running');
    closeTimerPop();
  });
  document.getElementById('timerDoneOk').addEventListener('click', function () { timerDoneWrap.hidden = true; });
  timerDoneWrap.addEventListener('click', function (e) { if (e.target === timerDoneWrap) { timerDoneWrap.hidden = true; } });

  /* ---------- language ---------- */
  var langParam = lang();
  if (langParam && langParam !== 'ar') {
    document.querySelectorAll('a[href="index.html"]').forEach(function (a) {
      a.setAttribute('href', 'index.html?lang=' + encodeURIComponent(langParam));
    });
  }

  if (window.LysnaI18n) { window.LysnaI18n.applyFromUrl(); }

  /* Keep the mobile composer above the on-screen keyboard: the visual
     viewport shrinks while the sheet stays anchored to the layout viewport.
     Exposed as a css variable so the composer, toggle and caption move
     together, while board zoom/pan/follow keep working untouched. */
  function syncKeyboardInset() {
    var vv = window.visualViewport;
    var inset = 0;
    if (vv && !desktopMq.matches) {
      inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      if (inset < 80) { inset = 0; } /* ignore browser-chrome wobble */
    }
    sheet.style.setProperty('--wb-kb-inset', inset + 'px');
    sheet.classList.toggle('has-board-keyboard', inset > 0);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncKeyboardInset);
    window.visualViewport.addEventListener('scroll', syncKeyboardInset);
  }
  window.addEventListener('orientationchange', syncKeyboardInset);
  if (wbChatInput) {
    wbChatInput.addEventListener('focus', function () { window.setTimeout(syncKeyboardInset, 300); });
    wbChatInput.addEventListener('blur', function () { window.setTimeout(syncKeyboardInset, 150); });
  }
  syncKeyboardInset();
  setNarrationState('idle');

  /* Every board node exists now: place the shared chat controls for the
     current layout, and re-place them when crossing the desktop breakpoint. */
  layoutBoardControls();
  if (desktopMq.addEventListener) {
    desktopMq.addEventListener('change', layoutBoardControls);
  } else if (desktopMq.addListener) {
    desktopMq.addListener(layoutBoardControls);
  }
})();
