/* LYSNA chat page behaviour: live AI tutor via OpenRouter + R2 curricula + D1 sessions,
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
  function lang() { return (window.LysnaI18n && LysnaI18n.current) || 'en'; }
  function pick(obj) { return obj[lang()] || obj.en || obj.ar; }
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
    if (!window.LysnaApi || !window.LysnaApi.me) { return; }
    window.LysnaApi.me().then(function (res) {
      if (res && res.ok && res.data && res.data.account) {
        accountState = res.data.account;
        applyAccountAccess();
      }
    });
  }
  loadAccount();

  var sessionState = {
    sessionId: null,
    subjectPath: '',
    subject: '',
    className: '',
    stage: '',
    pendingImageDataUrl: null,
    pendingImageName: ''
  };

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
  var sessionLoadRequest = 0;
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
    }).catch(function () {
      if (request === sessionLoadRequest) { showToast('Could not load chat session.'); }
    });
  }

  /* ---------- messaging ---------- */
  function scrollMsgs() { msgsView.scrollTop = msgsView.scrollHeight; }
  function addMsg(kind, text) {
    var div = document.createElement('div');
    div.className = 'msg ' + kind;
    div.textContent = text;
    msgsView.appendChild(div);
    showChat();
    scrollMsgs();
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
        + l.lessonPageName + (l.sourcePdfPage ? ' (ص.' + l.sourcePdfPage + ')' : '');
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
      source: data.source || null
    };
  }

  function dispatchAiChat(text, opts) {
    opts = opts || {};
    var onBoard = Boolean(opts.onBoard);
    var boardToken = boardSessionToken;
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
      imageDataUrl: opts.imageDataUrl || undefined,
      fileName: opts.fileName || undefined,
      fileText: opts.fileText || undefined
    };

    var typing = onBoard ? null : addTyping();
    if (!window.LysnaApi || !window.LysnaApi.sendChat) {
      if (typing) { typing.remove(); }
      if (!onBoard) { addMsg('tutor', T('chat.reply1')); }
      if (opts.onComplete) { opts.onComplete(false); }
      return;
    }

    Promise.resolve().then(function () {
      return window.LysnaApi.sendChat(payload, opts.signal);
    }).then(function (res) {
      if (typing) { typing.remove(); }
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
          openSheet(sheetData);
          if (opts.onComplete) { opts.onComplete(true); }
          return;
        }
        /* Chat surface: the answer stays in the thread. The board opens
           only from the explicit "Open the board" button. */
        addTutorMessage(res.data.reply || T('chat.sheetOpen'), sheetData);
        return;
      }
      var errMsg = (res && res.data && res.data.error) || (lang() === 'ar'
        ? 'تعذر الاتصال بالمعلم الذكي حالياً، حاول مرة أخرى.'
        : 'Could not reach the AI tutor right now. Please try again.');
      if (opts.onComplete) { opts.onComplete(false, res); return; }
      if (!onBoard) { addMsg('tutor', errMsg); }
      showToast(errMsg);
    }).catch(function () {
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
    refreshSend();
  }
  function refreshSend() {
    sendBtn.hidden = input.value.trim() === '' && !sessionState.pendingImageDataUrl;
  }
  /* The home dock has two surfaces: Chat and Whiteboard. */
  function isBoardSurface() { return app.getAttribute('data-mode') === 'board'; }
  function sendNow() {
    var text = input.value.trim();
    var imgData = sessionState.pendingImageDataUrl;
    var imgName = sessionState.pendingImageName;
    if ((!text && !imgData) || boardStartPending) { return; }

    var promptLabel = text || (lang() === 'ar' ? 'حل المسألة في هذه الصورة' : 'Solve the problem in this image');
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
      }, 90000);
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
  }
  input.addEventListener('input', refreshSend);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { sendNow(); } });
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

  /* mic: Web Speech API voice recognition when supported, graceful fallback */
  var recording = false;
  var savedPlaceholder = '';
  var speechRec = null;
  micBtn.addEventListener('click', function () {
    var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!recording) {
      recording = true;
      promptBox.classList.add('recording');
      savedPlaceholder = input.placeholder;
      input.placeholder = T('chat.recording');
      if (SpeechRec) {
        speechRec = new SpeechRec();
        speechRec.lang = lang() === 'ar' ? 'ar-IQ' : lang() === 'de' ? 'de-DE' : 'en-US';
        speechRec.interimResults = true;
        speechRec.onresult = function (ev) {
          var transcript = Array.prototype.map.call(ev.results, function (r) { return r[0].transcript; }).join(' ');
          input.value = transcript;
          refreshSend();
        };
        speechRec.onend = function () {
          if (recording) {
            recording = false;
            promptBox.classList.remove('recording');
            input.placeholder = savedPlaceholder;
            if (input.value.trim()) { sendNow(); }
          }
        };
        try { speechRec.start(); } catch (e) {}
      } else {
        input.disabled = true;
      }
    } else {
      recording = false;
      promptBox.classList.remove('recording');
      input.placeholder = savedPlaceholder;
      input.disabled = false;
      if (speechRec) {
        try { speechRec.stop(); } catch (e) {}
        speechRec = null;
      } else if (input.value.trim()) {
        sendNow();
      }
    }
  });

  /* new chat: clear conversation, start fresh D1 session */
  var newChat = document.querySelector('.new-chat');
  if (newChat) {
    newChat.addEventListener('click', function () {
      sessionLoadRequest++;
      leaveBoardForSessionChange();
      sessionState.sessionId = null;
      sessionState.pendingImageDataUrl = null;
      msgsView.innerHTML = '';
      chipsBar.innerHTML = '';
      chipsBar.hidden = true;
      refreshSend();
      closeSide();
      showChat();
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
  document.getElementById('voiceRow').addEventListener('click', function () {
    voiceIdx = (voiceIdx + 1) % voices.length;
    voiceValue.textContent = T(voices[voiceIdx]);
  });

  /* account: go to sign-up flow (the row is a div with role="button",
     so keyboard activation must be wired up explicitly) */
  var accountRow = document.querySelector('.set-account');
  function openAccountFlow() {
    var p = new URLSearchParams(window.location.search).get('lang');
    window.location.href = 'signup.html' + (p && p !== 'en' ? '?lang=' + encodeURIComponent(p) : '');
  }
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
        window.location.href = 'index.html' + (p && p !== 'en' ? '?lang=' + encodeURIComponent(p) : '');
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

  /* ---------- lesson sheet: dynamic AI whiteboard + diagrams + R2 images ---------- */
  var sheet = document.getElementById('sheet');
  var sheetCardLabel = document.getElementById('sheetCardLabel');
  var sheetCardBody = document.getElementById('sheetCardBody');
  var sheetSteps = document.getElementById('sheetSteps');
  var sheetMetaChips = document.getElementById('sheetMetaChips');
  var wbRail = document.getElementById('wbRail');
  var wbSubjectChip = document.getElementById('wbSubjectChip');
  var wbDrawing = document.getElementById('wbDrawing');
  var wbLessonContent = document.getElementById('wbLessonContent');
  var lastSheet = null;
  var FILE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none"><path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9l-6-6Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13 3v6h6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';

  function sheetStepsFor(kind) {
    return kind === 'photo'
      ? [T('chat.sheetEq1'), T('chat.sheetEq2'), T('chat.sheetEq3'), T('chat.sheetEq4')]
      : [T('chat.sheetGen1'), T('chat.sheetGen2'), T('chat.sheetGen3'), T('chat.sheetGen4')];
  }

  /* Escape model-provided text before interpolating it into SVG markup,
     so a label like "<3" renders as text instead of breaking the markup. */
  function escapeSvgText(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderDiagramSvg(diagram) {
    if (!diagram || !diagram.kind) { return null; }
    var labels = Array.isArray(diagram.labels) ? diagram.labels : [];
    var values = Array.isArray(diagram.values) ? diagram.values : [];
    var title = diagram.title ? String(diagram.title).slice(0, 34) : '';
    var inner = '';

    if (diagram.kind === 'number_line') {
      inner += '<line x1="36" y1="95" x2="284" y2="95" stroke="var(--wb-draw-blue, #3563ba)" stroke-width="3" stroke-linecap="round"/>';
      var pts = labels.length ? labels : ['-2', '-1', '0', '1', '2'];
      pts.slice(0, 7).forEach(function (lbl, idx) {
        var x = 52 + idx * (216 / Math.max(1, pts.length - 1));
        inner += '<line x1="' + x + '" y1="86" x2="' + x + '" y2="104" stroke="var(--wb-draw-axis, #657683)" stroke-width="2.2"/>';
        inner += '<circle cx="' + x + '" cy="95" r="4" fill="var(--wb-draw-teal, #197a65)"/>';
        inner += '<text x="' + x + '" y="126" text-anchor="middle" font-size="13" font-weight="700" fill="var(--wb-text, #17212d)">' + escapeSvgText(String(lbl).slice(0, 8)) + '</text>';
      });
    } else if (diagram.kind === 'triangle') {
      function sideLabel(value, symbol) {
        var label = String(value == null ? '' : value).trim();
        if (!label) { return symbol; }
        /* Numeric lengths get a display marker; preserve labels the lesson names. */
        return /^[0-9٠-٩۰-۹]/.test(label) ? symbol + ': ' + label : label;
      }
      var localSymbols = lang() === 'ar' ? ['ج', 'أ', 'ب'] : ['a', 'b', 'c'];
      /* A short leader pairs each side with its source-provided symbol. */
      inner += '<g class="wb-tri-a">'
        + '<path class="wb-tri-edge" d="M54 148 Q97 94 144 39" stroke="currentColor"/>'
        + '<path class="wb-tri-leader" d="M100 92 H37" stroke="currentColor"/>'
        + '<text x="50" y="82" text-anchor="middle" fill="currentColor">' + escapeSvgText(sideLabel(labels[1], localSymbols[1])) + '</text></g>';
      inner += '<g class="wb-tri-b">'
        + '<path class="wb-tri-edge" d="M144 39 Q205 93 266 148" stroke="currentColor"/>'
        + '<path class="wb-tri-leader" d="M205 92 H290" stroke="currentColor"/>'
        + '<text x="264" y="82" text-anchor="middle" fill="currentColor">' + escapeSvgText(sideLabel(labels[2], localSymbols[2])) + '</text></g>';
      inner += '<g class="wb-tri-c">'
        + '<path class="wb-tri-edge" d="M54 148 Q156 150 266 148" stroke="currentColor"/>'
        + '<path class="wb-tri-leader" d="M160 148 V157" stroke="currentColor"/>'
        + '<text x="160" y="174" text-anchor="middle" fill="currentColor">' + escapeSvgText(sideLabel(labels[0], localSymbols[0])) + '</text></g>';
    } else if (diagram.kind === 'atom') {
      inner += '<circle cx="160" cy="95" r="16" fill="var(--wb-draw-blue, #3563ba)" opacity="0.2" stroke="var(--wb-draw-blue, #3563ba)" stroke-width="2"/>';
      inner += '<ellipse cx="160" cy="95" rx="68" ry="24" stroke="var(--wb-draw-secondary, #a7601d)" stroke-width="2" fill="none"/>';
      inner += '<ellipse cx="160" cy="95" rx="68" ry="24" transform="rotate(60 160 95)" stroke="var(--wb-draw-teal, #197a65)" stroke-width="2" fill="none"/>';
      inner += '<ellipse cx="160" cy="95" rx="68" ry="24" transform="rotate(120 160 95)" stroke="var(--wb-draw-axis, #657683)" stroke-width="2" fill="none"/>';
      inner += '<text x="160" y="99" text-anchor="middle" font-size="12" font-weight="700" fill="var(--wb-text, #17212d)">' + escapeSvgText(labels[0] || 'Nucleus') + '</text>';
    } else if (diagram.kind === 'flow') {
      var nodes = (labels.length ? labels : ['Step 1', 'Step 2', 'Result']).slice(0, 3);
      nodes.forEach(function (lbl, idx) {
        var x = 24 + idx * 96;
        inner += '<rect x="' + x + '" y="68" width="80" height="48" rx="12" fill="var(--wb-accent-soft, #eaf0fc)" stroke="var(--wb-draw-axis, #657683)" stroke-width="2"/>';
        inner += '<text x="' + (x + 40) + '" y="96" text-anchor="middle" font-size="11" font-weight="700" fill="var(--wb-text, #17212d)">' + escapeSvgText(String(lbl).slice(0, 14)) + '</text>';
        if (idx < nodes.length - 1) {
          inner += '<path d="M' + (x + 82) + ' 92 H' + (x + 94) + '" stroke="var(--wb-draw-blue, #3563ba)" stroke-width="2.4" stroke-linecap="round"/>';
        }
      });
    } else {
      inner += '<path d="M56 144 V42 M52 140 H276" stroke="var(--wb-draw-axis, #657683)" stroke-width="2.5" stroke-linecap="round"/>';
      if (values.length >= 2) {
        var maxV = Math.max.apply(null, values.map(function (v) { return Math.abs(Number(v) || 1); })) || 1;
        var ptsStr = values.slice(0, 6).map(function (v, idx) {
          var px = 76 + idx * 36;
          var py = 136 - Math.min(82, Math.max(8, (Number(v) / maxV) * 78));
          return px + ',' + py;
        }).join(' ');
        inner += '<polyline points="' + ptsStr + '" fill="none" stroke="var(--wb-draw-blue, #3563ba)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
      } else {
        inner += '<path d="M84 62 Q160 170 236 62" stroke="var(--wb-draw-secondary, #a7601d)" stroke-width="3" stroke-linecap="round"/>';
      }
      if (labels[0]) {
        inner += '<text x="166" y="160" text-anchor="middle" font-size="12" font-weight="700" fill="var(--wb-text, #17212d)">' + escapeSvgText(String(labels[0]).slice(0, 26)) + '</text>';
      }
    }
    if (title) {
      inner += '<text x="160" y="30" text-anchor="middle" font-size="13" font-weight="700" fill="var(--wb-draw-blue, #3563ba)">' + escapeSvgText(title) + '</text>';
    }
    var wrap = document.createElement('span');
    wrap.innerHTML = '<svg class="illus-svg" viewBox="0 0 320 180" fill="none" role="img" aria-label="Lesson diagram">' + inner + '</svg>';
    return wrap.firstChild;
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

  function buildSheet(data) {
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
        sp.textContent = data.source.subjectPath + (lessonInfo && lessonInfo.sourcePdfPage ? ' · ص.' + lessonInfo.sourcePdfPage : '');
        sheetMetaChips.appendChild(sp);
      }
      if (data.source.pdfUrl) {
        var pdfA = document.createElement('a');
        pdfA.className = 'wb-meta-chip is-pdf';
        pdfA.href = data.source.pdfUrl;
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

    var matchedLesson = data.source && data.source.matchedLessons && data.source.matchedLessons[0];
    var matchedImgUrl = matchedLesson && matchedLesson.imageUrl;
    var matchedImgAlt = (matchedLesson && matchedLesson.lessonPageName) || 'Textbook page';
    var diagramBlock = Array.isArray(data.blocks)
      ? data.blocks.find(function (b) { return b && b.type === 'diagram' && b.diagram; })
      : null;

    /* Keep source images in their existing rail/mirror; only an actual
       lesson diagram gets the distinct ruled drawing area. */
    if (wbRail) {
      if (matchedImgUrl) {
        wbRail.appendChild(buildRailCard('img', matchedImgUrl, matchedImgAlt, T('chat.wbBookPage'), 'is-page'));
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
    wbDrawing.replaceChildren();
    var diagramNode = diagramBlock && renderDiagramSvg(diagramBlock.diagram);
    wbDrawing.hidden = !diagramNode;
    wbLessonContent.classList.toggle('has-drawing', !!diagramNode);
    if (diagramNode) {
      var drawingTile = mediaTile(diagramNode);
      drawingTile.classList.add('wb-drawing-tile');
      wbDrawing.appendChild(drawingTile);
    }
    if (media.children.length > 0) {
      sheetCardBody.appendChild(media);
    }

    sheetSteps.innerHTML = '';
    var blocks = Array.isArray(data.blocks) && data.blocks.length ? data.blocks : null;
    if (blocks) {
      var stepCounter = 0;
      blocks.forEach(function (blk) {
        if (blk.type === 'diagram') { return; }
        stepCounter += 1;
        var d = document.createElement('div');
        d.className = 'sheet-step';
        d.style.setProperty('--d', stepCounter - 1);
        var n = document.createElement('span');
        n.className = 'sheet-num';
        n.textContent = String(stepCounter);
        var bodyWrap = document.createElement('div');
        bodyWrap.style.flex = '1';

        if (blk.type === 'formula' && blk.formula) {
          var fEl = document.createElement('div');
          fEl.className = 'wb-formula' + (blk.isFinal ? ' is-final' : '');
          fEl.textContent = sanitizeTutorText(blk.formula);
          bodyWrap.appendChild(fEl);
          var formulaSpeech = sanitizeTutorText(blk.speech);
          if (formulaSpeech) {
            var spP = document.createElement('p');
            spP.textContent = formulaSpeech;
            bodyWrap.appendChild(spP);
          }
        } else if (blk.type === 'table' && blk.table && Array.isArray(blk.table.headers)) {
          var tw = document.createElement('div');
          tw.className = 'wb-table-wrap';
          var tbl = document.createElement('table');
          tbl.className = 'wb-table';
          var thead = document.createElement('thead');
          var hr = document.createElement('tr');
          blk.table.headers.forEach(function (h) {
            var th = document.createElement('th');
            th.textContent = sanitizeTutorText(h);
            hr.appendChild(th);
          });
          thead.appendChild(hr);
          tbl.appendChild(thead);
          var tbody = document.createElement('tbody');
          (blk.table.rows || []).forEach(function (row) {
            var tr = document.createElement('tr');
            (row || []).forEach(function (cell) {
              var td = document.createElement('td');
              td.textContent = sanitizeTutorText(cell);
              tr.appendChild(td);
            });
            tbody.appendChild(tr);
          });
          tbl.appendChild(tbody);
          tw.appendChild(tbl);
          bodyWrap.appendChild(tw);
        } else {
          var p = document.createElement('p');
          p.textContent = sanitizeTutorText(blk.text || blk.speech || '');
          bodyWrap.appendChild(p);
        }
        d.appendChild(n);
        d.appendChild(bodyWrap);
        sheetSteps.appendChild(d);
      });
    } else {
      (data.steps || []).forEach(function (step, i) {
        var d = document.createElement('div');
        d.className = 'sheet-step';
        d.style.setProperty('--d', i);
        var n = document.createElement('span');
        n.className = 'sheet-num';
        n.textContent = String(i + 1);
        var p = document.createElement('p');
        p.textContent = step;
        d.appendChild(n);
        d.appendChild(p);
        sheetSteps.appendChild(d);
      });
    }

    var captionP = wbCaption ? wbCaption.querySelector('p') : null;
    if (captionP) {
      captionP.textContent = sanitizeTutorText(data.introSpeech || data.replySpeech || '');
      captionP.hidden = !captionP.textContent;
    }
  }

  // Web Speech has no duration or currentTime. Show narration text progress
  // from actual boundary/end events, never from a timer or a guessed duration.
  var narrationUtterance = null;
  var narrationText = '';
  var narrationCues = [];
  var narrationOffset = 0;
  var narrationState = 'idle';
  var narrationStartWatch = null;
  var narrationLabel = document.getElementById('wbAudioLabel');
  var narrationMeter = document.getElementById('wbAudioMeter');
  var narrationProgress = document.getElementById('wbAudioProgress');
  var narrationValue = document.getElementById('wbAudioValue');
  var narrationAnnouncement = document.getElementById('wbAudioAnnouncement');
  function narrationCopy(a, e, d) { return lang() === 'ar' ? a : lang() === 'de' ? d : e; }
  function paintNarrationProgress() {
    var percent = narrationText.length ? Math.floor(100 * narrationOffset / narrationText.length) : 0;
    if (narrationState !== 'done') { percent = Math.min(99, percent); }
    narrationProgress.value = percent;
    narrationValue.textContent = narrationState === 'error' ? narrationCopy('الصوت غير متاح','Audio unavailable','Ton nicht verfügbar') :
      narrationState === 'ready' ? narrationCopy('اضغط تشغيل','Tap Play','Play antippen') :
      narrationState === 'muted' ? narrationCopy('الصوت مكتوم','Audio muted','Ton stumm') : percent + '%';
  }
  function syncNarrationButton() {
    if (!wbPauseBtn) { return; }
    var stopped = wbPaused || ['ready','done','error','muted'].indexOf(narrationState) >= 0 || (narrationState === 'idle' && !boardIsWriting());
    wbPauseBtn.innerHTML = stopped ? PLAY_SVG : PAUSE_SVG;
    wbPauseBtn.disabled = !narrationText && !boardIsWriting();
    wbPauseBtn.classList.toggle('is-on', stopped && !!narrationText);
    var label = narrationState === 'done' ? narrationCopy('إعادة الشرح الصوتي','Replay narration','Erklärung erneut abspielen') :
      stopped ? narrationCopy('تشغيل الشرح الصوتي','Play narration','Erklärung abspielen') :
      narrationCopy('إيقاف الشرح الصوتي مؤقتًا','Pause narration','Erklärung pausieren');
    wbPauseBtn.setAttribute('aria-label', label);
  }
  function setNarrationState(state) {
    narrationState = state;
    narrationMeter.dataset.state = state;
    var base = narrationCopy('تقدّم الشرح الصوتي','Narration progress','Fortschritt der Sprachausgabe');
    var status = state === 'error' ? narrationCopy('تعذّر تشغيل الصوت','Audio unavailable','Audio nicht verfügbar') :
      state === 'ready' ? narrationCopy('اضغط تشغيل لبدء الصوت','Tap Play to start audio','Zum Starten Play antippen') :
      state === 'idle' ? narrationCopy('لا يتوفر شرح صوتي','No narration available','Keine Sprachausgabe verfügbar') :
      state === 'muted' ? narrationCopy('الصوت مكتوم','Audio muted','Audio stumm') :
      state === 'paused' ? narrationCopy('الصوت متوقف مؤقتًا','Audio paused','Audio pausiert') : '';
    narrationLabel.textContent = status || base;
    narrationAnnouncement.textContent = ['error','ready'].indexOf(state) >= 0 ? status : '';
    narrationMeter.hidden = state === 'idle';
    narrationProgress.hidden = ['error','ready','muted'].indexOf(state) >= 0;
    narrationMeter.title = status || base;
    paintNarrationProgress();
    syncNarrationButton();
  }
  function cancelNarrationUtterance() {
    clearTimeout(narrationStartWatch);
    var active = narrationUtterance;
    narrationUtterance = null;
    if (active) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  }
  function stopNarration() {
    cancelNarrationUtterance();
    narrationText = '';
    narrationCues = [];
    narrationOffset = 0;
    setNarrationState('idle');
  }
  function advanceNarration() {
    if (!narrationText || wbPaused || sheet.hidden || narrationUtterance) { return; }
    if (narrationOffset >= narrationText.length) {
      setNarrationState('done');
      if (writing.length) { followWriting(true); }
      return;
    }
    var volume = Number(wbVolRange ? wbVolRange.value : 80) / 100;
    if (volume <= 0) { setNarrationState('muted'); return; }
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { setNarrationState('error'); return; }
    var start = narrationOffset;
    while (/\s/.test(narrationText.charAt(start))) { start++; }
    var remaining = narrationText.slice(start);
    if (!remaining) { narrationOffset = narrationText.length; setNarrationState('done'); return; }
    // Short, whole-word chunks also report progress on engines that omit word boundaries.
    var split = remaining.match(/^.{18,85}?[.!?؟؛،,:](?:\s+|$)/u) || remaining.match(/^.{1,85}\s+/u);
    var segment = remaining.length > 85 ? (split ? split[0] : Array.from(remaining).slice(0, 85).join('')) : remaining;
    try {
      var utter = new SpeechSynthesisUtterance(segment.trim());
      narrationUtterance = utter;
      var speechLang = lang();
      var preferred = speechLang === 'ar' ? 'ar-IQ' : speechLang === 'de' ? 'de-DE' : 'en-US';
      var voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      var voice = voices.find(function (v) { return v.lang.replace('_','-').toLowerCase() === preferred.toLowerCase(); }) ||
        voices.find(function (v) { return v.lang.toLowerCase().split(/[-_]/)[0] === speechLang; });
      if (voice) { utter.voice = voice; }
      utter.lang = voice ? voice.lang : preferred;
      utter.volume = Math.max(0, Math.min(1, volume));
      utter.onstart = function () {
        if (narrationUtterance === utter) {
          clearTimeout(narrationStartWatch);
          if (start === 0 && !desktopMq.matches) { setTutorControls(false); }
          setNarrationState('playing');
          setActiveWritingFromNarration(start);
          startWritingFollowLoop();
        }
      };
      utter.onboundary = function (event) {
        if (narrationUtterance !== utter || !Number.isFinite(event.charIndex) || event.charIndex < 0) { return; }
        narrationOffset = Math.max(narrationOffset, start + Math.min(utter.text.length, event.charIndex));
        paintNarrationProgress();
        setActiveWritingFromNarration(narrationOffset);
        followWriting(false);
        startWritingFollowLoop();
      };
      utter.onend = function () {
        if (narrationUtterance !== utter) { return; }
        clearTimeout(narrationStartWatch);
        narrationUtterance = null;
        narrationOffset = start + segment.length;
        setActiveWritingFromNarration(narrationOffset);
        advanceNarration();
      };
      utter.onerror = function (event) {
        if (narrationUtterance !== utter) { return; }
        clearTimeout(narrationStartWatch);
        narrationUtterance = null;
        setNarrationState(event && event.error === 'not-allowed' ? 'ready' : 'error');
      };
      setNarrationState('starting');
      narrationStartWatch = setTimeout(function () {
        if (narrationUtterance !== utter || narrationState !== 'starting') { return; }
        cancelNarrationUtterance();
        setNarrationState('ready');
      }, 5000);
      window.speechSynthesis.speak(utter);
    } catch (e) {
      narrationUtterance = null;
      setNarrationState('error');
    }
  }
  function speakSheetIntro(data) {
    cancelNarrationUtterance();
    var blocks = data && Array.isArray(data.blocks) ? data.blocks : [];
    var sources = [];
    if (data && data.introSpeech) { sources.push({ text: data.introSpeech, stepIndex: 0 }); }
    if (blocks.length) {
      var rowIndex = 0;
      blocks.forEach(function (block) {
        var text = block && (block.speech || block.text || block.formula);
        var stepIndex = block && block.type === 'diagram' ? Math.max(0, rowIndex - 1) : rowIndex++;
        if (text) { sources.push({ text: text, stepIndex: stepIndex }); }
      });
    } else {
      (data && data.steps || []).forEach(function (text, index) {
        if (text) { sources.push({ text: text, stepIndex: index }); }
      });
    }
    if (!sources.length && data && data.replySpeech) { sources.push({ text: data.replySpeech, stepIndex: 0 }); }

    var seen = [];
    var cursor = 0;
    narrationCues = [];
    sources.forEach(function (source) {
      var text = sanitizeTutorText(source.text).trim().replace(/\s+/g, ' ');
      if (!text || seen.indexOf(text) >= 0) { return; }
      if (narrationCues.length) { cursor += 2; }
      narrationCues.push({ start: cursor, end: cursor + text.length, stepIndex: source.stepIndex, text: text });
      seen.push(text);
      cursor += text.length;
    });
    narrationText = narrationCues.map(function (cue) { return cue.text; }).join('. ');
    narrationOffset = 0;
    if (writing.length) { activeWriting = 0; }
    setNarrationState('idle');
    if (narrationText) { advanceNarration(); }
  }

  var sheetBody = document.getElementById('sheetBody');
  var sheetSizer = document.getElementById('sheetSizer');
  var sheetCanvas = document.getElementById('sheetCanvas');
  var wbFollowPill = document.getElementById('wbFollowPill');
  var boardZoom = 1, autoFollow = true;
  var writing = [], writingFrame = 0, activeWriting = 0;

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
  function setActiveWritingFromNarration(offset) {
    if (!writing.length || !narrationCues.length) { return; }
    var cue = narrationCues[0];
    for (var i = 0; i < narrationCues.length; i++) {
      if (offset < narrationCues[i].start) { break; }
      cue = narrationCues[i];
      if (offset < cue.end) { break; }
    }
    activeWriting = Math.max(0, Math.min(writing.length - 1, cue.stepIndex));
    var entry = writing[activeWriting];
    entry.narrationProgress = Math.max(0, Math.min(1, (offset - cue.start) / Math.max(1, cue.end - cue.start)));
  }
  function followWriting(force) {
    var entry = writing[activeWriting];
    if (!autoFollow || !entry || sheet.hidden) { return; }
    var view = sheetBody.getBoundingClientRect();
    var line = entry.el.getBoundingClientRect();
    var narrationActive = narrationCues.length && ['starting','playing'].indexOf(narrationState) >= 0;
    var progress = narrationActive && Number.isFinite(entry.narrationProgress) ? entry.narrationProgress :
      (entry.animation ? entry.animation.effect.getComputedTiming().progress : 1);
    var rowHeight = Math.min(line.height, 28 * boardZoom);
    var edge = line.top + Math.max(rowHeight, line.height * (progress == null ? 0 : progress));
    var toolbar = document.querySelector('.wb-follow-hud').getBoundingClientRect();
    var dock = document.getElementById('wbLessonDock').getBoundingClientRect();
    var topSafe = Math.max(view.top + (innerWidth < 900 ? 8 : 42), toolbar.bottom + 12);
    var bottomSafe = Math.max(topSafe + 40, Math.min(view.bottom - 28, dock.top - 18));
    var target = Math.max(topSafe + 24, bottomSafe - Math.min(108, (bottomSafe - topSafe) * .3));
    var dy = edge > target ? edge - target : (edge < topSafe + rowHeight ? edge - topSafe - rowHeight : 0);
    var dx = 0;
    if (force) {
      if (line.width > view.width - 24) {
        dx = document.documentElement.dir === 'rtl' ? line.right - view.right + 14 : line.left - view.left - 14;
      } else if (line.right > view.right - 12) { dx = line.right - view.right + 12; }
      else if (line.left < view.left + 12) { dx = line.left - view.left - 12; }
    }
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      var ease = force || prefersReducedMotion() ? 1 : .22;
      moveCamera(dx * ease, dy * ease);
    }
  }
  function stopWriting() {
    if (writingFrame) { cancelAnimationFrame(writingFrame); writingFrame = 0; }
    writing.forEach(function (entry) { if (entry.animation) { entry.animation.cancel(); } });
    writing = [];
    activeWriting = 0;
  }
  function tickWriting() {
    writingFrame = 0;
    if (sheet.hidden || !writing.length || wbPaused) { return; }
    var narrationDriven = narrationCues.length && ['starting','playing'].indexOf(narrationState) >= 0;
    if (narrationDriven) { setActiveWritingFromNarration(narrationOffset); }
    else {
      while (activeWriting < writing.length - 1 && writing[activeWriting + 1].animation &&
        writing[activeWriting + 1].animation.currentTime >= writing[activeWriting + 1].delay) { activeWriting++; }
    }
    followWriting(false);
    var animationRunning = writing.some(function (entry) { return entry.animation && entry.animation.playState === 'running'; });
    if (animationRunning || narrationDriven) { writingFrame = requestAnimationFrame(tickWriting); }
    else { followWriting(true); syncNarrationButton(); }
  }
  function startWritingFollowLoop() {
    if (!writingFrame && !sheet.hidden && !wbPaused && writing.length) { writingFrame = requestAnimationFrame(tickWriting); }
  }
  function scheduleWritingFollow() {
    var delay = 480;
    var reduce = prefersReducedMotion();
    writing = Array.from(sheetSteps.querySelectorAll('.sheet-step')).map(function (el) {
      var content = el.lastElementChild;
      var lineHeight = parseFloat(getComputedStyle(content).lineHeight) || 24;
      var lines = Math.max(1, Math.round(content.offsetHeight / lineHeight));
      var duration = Math.min(3600, 360 + 180 * lines);
      var animation = !reduce && el.animate ? el.animate([
        { clipPath: 'inset(0 -5px 100% -5px)', opacity: 0 },
        { clipPath: 'inset(0 -5px 0% -5px)', opacity: 1 }
      ], { delay: delay, duration: duration, fill: 'both', easing: 'steps(' + Math.max(1, lines) + ', jump-start)' }) : null;
      var entry = { el: el, animation: animation, delay: delay };
      delay += duration + 110;
      return entry;
    });
    if (!reduce && writing.length) { writingFrame = requestAnimationFrame(tickWriting); }
  }
  function boardIsWriting() {
    return writing.some(function (entry) { return entry.animation && entry.animation.playState !== 'finished'; });
  }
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
    followWriting(true);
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
  sheetBody.addEventListener('wheel', function (e) {
    if (sheet.hidden) { return; }
    e.preventDefault();
    pauseAutoFollow();
    if (!e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
      moveCamera(e.deltaX || e.deltaY, e.shiftKey ? 0 : e.deltaY);
      return;
    }
    var delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 90 : 1);
    setBoardZoom(boardZoom * Math.exp(-delta * (e.ctrlKey ? .01 : .0018)), e.clientX, e.clientY);
  }, { passive: false });
  sheetBody.addEventListener('keydown', function (e) {
    if (e.target !== sheetBody || e.ctrlKey || e.metaKey || e.altKey) { return; }
    if (['+','=','-','_','0'].indexOf(e.key) !== -1) {
      e.preventDefault();
      pauseAutoFollow();
      if (e.key === '0') { resetCamera(); }
      else { setBoardZoom(boardZoom * (e.key === '+' || e.key === '=' ? 1.2 : 1 / 1.2)); }
    } else if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End',' '].indexOf(e.key) !== -1) { pauseAutoFollow(); }
  });
  if (window.ResizeObserver) {
    new ResizeObserver(function () { if (!sheet.hidden) { syncBoardLayout(); } }).observe(sheetCanvas);
  }
  window.addEventListener('resize', function () { if (!sheet.hidden) { syncBoardLayout(); } });

  function openSheet(data) {
    if (data) { lastSheet = data; }
    if (!lastSheet) { return; }
    stopWriting();
    autoFollow = true;
    setBoardPaused(false);
    setFollowPill();
    buildSheet(lastSheet);
    setTutorControls(false);
    sheet.hidden = false;
    resetCamera();
    scheduleWritingFollow();
    speakSheetIntro(lastSheet);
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
  }
  tutorApply(tutorGet());
  wbAvatarBtn.addEventListener('click', function () {
    var t = tutorGet() === 'girl' ? 'boy' : 'girl';
    try { window.localStorage.setItem('lysna-tutor', t); } catch (e) {}
    tutorApply(t);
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
    wbChatSendBtn.disabled = Boolean(followUp || attachmentLoading);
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
  function paintFollowUp(state) {
    wbSendStatus.hidden = !state;
    wbSendStatus.dataset.state = state === 'loading' || state === 'slow' ? 'pending' : (state ? 'error' : '');
    wbSendStatus.textContent = state ? pick(boardStartMessages[state]) : '';
    sheet.classList.toggle('is-awaiting-answer', !!followUp);
    wbChatInput.readOnly = Boolean(followUp);
    paintBoardAttachment();
    wbMicBtn.disabled = Boolean(followUp);
  }
  function resetFollowUp() {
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
    var text = wbChatInput.value.trim();
    var attachment = boardAttachment;
    if ((!text && !attachment) || attachmentLoading || followUp || sheet.hidden) { return; }
    var question = text || (attachment.imageDataUrl
      ? narrationCopy('اشرح لي ما في هذه الصورة.', 'Explain what is in this image.', 'Erkläre mir den Inhalt dieses Bildes.')
      : narrationCopy('اشرح لي محتوى هذا الملف.', 'Explain the contents of this file.', 'Erkläre mir den Inhalt dieser Datei.'));
    var controller = new AbortController();
    var pending = { controller: controller, token: boardSessionToken };
    followUp = pending;
    wbChatInput.blur();
    paintFollowUp('loading');
    pending.slow = setTimeout(function () { if (followUp === pending) { paintFollowUp('slow'); } }, 12000);
    pending.deadline = setTimeout(function () {
      if (followUp !== pending) { return; }
      followUp = null;
      clearTimeout(pending.slow);
      controller.abort();
      paintFollowUp('timeout');
    }, 90000);
    dispatchAiChat(question, {
      onBoard: true,
      imageDataUrl: attachment && attachment.imageDataUrl,
      fileName: attachment && attachment.fileName,
      fileText: attachment && attachment.fileText,
      signal: controller.signal,
      onComplete: function (ok, res) {
        if (followUp !== pending || pending.token !== boardSessionToken) { return; }
        followUp = null;
        clearTimeout(pending.slow);
        clearTimeout(pending.deadline);
        if (ok && wbChatInput.value.trim() === text) { wbChatInput.value = ''; }
        if (ok && attachment === boardAttachment) { clearBoardAttachment(); }
        paintFollowUp(ok ? null : (res && res.data && res.data.signIn ? 'auth' : 'error'));
      }
    });
  }
  wbChatSendBtn.addEventListener('click', wbChatSendNow);
  wbChatInput.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { wbChatSendNow(); } });
  wbChatInput.addEventListener('input', function () { if (!followUp && !wbSendStatus.hidden) { paintFollowUp(null); } });
  var PAUSE_SVG = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none"><path d="M9 5.5v13M15 5.5v13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var PLAY_SVG = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none"><path d="M8.5 5.5v13l10-6.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  var wbPauseBtn = document.getElementById('wbPause');
  var wbPaused = false;
  /* Single source of truth for the paused state: the button icon, the css
     animation freeze (css: .sheet-steps.is-paused) and the voice. */
  function setBoardPaused(paused) {
    wbPaused = paused;
    wbPauseBtn.innerHTML = paused ? PLAY_SVG : PAUSE_SVG;
    wbPauseBtn.classList.toggle('is-on', paused);
    if (sheetSteps) { sheetSteps.classList.toggle('is-paused', paused); }
    writing.forEach(function (entry) {
      if (!entry.animation || entry.animation.playState === 'finished') { return; }
      if (paused) { entry.animation.pause(); } else { entry.animation.play(); }
    });
    if (!paused && !writingFrame && boardIsWriting()) { writingFrame = requestAnimationFrame(tickWriting); }
    syncNarrationButton();
  }
  wbPauseBtn.addEventListener('click', function () {
    if (wbPaused || ['ready','done','error','muted'].indexOf(narrationState) >= 0) {
      setBoardPaused(false);
      if (narrationState === 'done') { narrationOffset = 0; }
      advanceNarration();
      followWriting(false);
      return;
    }
    setBoardPaused(true);
    cancelNarrationUtterance();
    if (narrationText) { setNarrationState('paused'); }
  });

  var wbVolPop = document.getElementById('wbVolPop');
  var wbVolRange = document.getElementById('wbVolRange');
  try { wbVolRange.value = window.localStorage.getItem('lysna-volume') || '80'; } catch (e) {}
  var wbVolValue = document.getElementById('wbVolValue');
  wbVolValue.textContent = wbVolRange.value + '%';
  var volumeButton = document.getElementById('wbVolume');
  function setVolumeOpen(open) {
    wbVolPop.hidden = !open;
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
    try { window.localStorage.setItem('lysna-volume', wbVolRange.value); } catch (e) {}
  });
  wbVolRange.addEventListener('change', function () {
    if (!wbPaused && ['playing','starting','muted'].indexOf(narrationState) >= 0) {
      cancelNarrationUtterance();
      advanceNarration();
    }
  });

  var wbRecording = false;
  var activeBoardRecognition = null;
  function resetBoardRecording() {
    var pending = activeBoardRecognition;
    activeBoardRecognition = null;
    wbRecording = false;
    wbMicBtn.classList.remove('is-on');
    wbChatInput.placeholder = T('chat.wbChatPlaceholder');
    if (pending) { try { pending.abort(); } catch (e) {} }
  }
  wbMicBtn.addEventListener('click', function () {
    /* The composer is always visible now, so the mic just fills its input. */
    var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!wbRecording) {
      wbRecording = true;
      wbMicBtn.classList.add('is-on');
      wbChatInput.placeholder = T('chat.recording');
      if (SpeechRec) {
        var rec = new SpeechRec();
        var recordingToken = boardSessionToken;
        activeBoardRecognition = rec;
        rec.lang = lang() === 'ar' ? 'ar-IQ' : lang() === 'de' ? 'de-DE' : 'en-US';
        rec.onresult = function (ev) {
          if (recordingToken !== boardSessionToken || activeBoardRecognition !== rec) { return; }
          wbChatInput.value = Array.prototype.map.call(ev.results, function (r) { return r[0].transcript; }).join(' ');
        };
        rec.onend = function () {
          if (activeBoardRecognition !== rec) { return; }
          activeBoardRecognition = null;
          wbRecording = false;
          wbMicBtn.classList.remove('is-on');
          wbChatInput.placeholder = T('chat.wbChatPlaceholder');
          if (recordingToken === boardSessionToken && wbChatInput.value.trim()) { wbChatSendNow(); }
        };
        try { rec.start(); } catch (e) {}
      }
    } else {
      wbRecording = false;
      wbMicBtn.classList.remove('is-on');
      wbChatInput.placeholder = T('chat.wbChatPlaceholder');
      if (wbChatInput.value.trim()) { wbChatSendNow(); }
    }
  });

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
        return Promise.all(['css/chat-settings-lessons-v1.css', 'css/whiteboard-notebook-v2.css'].map(function (file) {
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

  /* ---------- R2 curricula picker ---------- */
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
    selectedLessonIndex: null
  };

  function signupGrade() {
    var saved = getSignupProfile();
    return saved && saved.grade ? saved.grade : '';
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
    bookState.selectedSubjectObj = null;
    bookState.subjectDetail = null;
    bookState.selectedLessonIndex = null;
    books.classList.remove('is-subject-detail');
    books.hidden = false;
    app.classList.add('books-open');
    modes.forEach(function (o, i) { o.classList.toggle('is-active', i === 2); });

    /* No confirmed curriculum: send the student to onboarding instead of
       showing any catalogue (the server would refuse it anyway). */
    if (!accountState || !accountState.onboarded) {
      booksTitle.textContent = T('chat.modeBooks');
      booksSub.textContent = '';
      booksBody.innerHTML = '';
      var onboardingNote = document.createElement('p');
      onboardingNote.className = 'book-empty';
      onboardingNote.textContent = T('chat.onboardingRequired');
      var onboardingLink = document.createElement('a');
      onboardingLink.className = 'book-pdf-link';
      onboardingLink.href = 'signup.html';
      onboardingLink.textContent = T('chat.openOnboarding');
      booksBody.appendChild(onboardingNote);
      booksBody.appendChild(onboardingLink);
      return;
    }

    if (!bookState.tree) {
      booksTitle.textContent = T('chat.modeBooks');
      booksSub.textContent = T('chat.booksLoading');
      booksBody.innerHTML = '';
      L.loadCurriculum().then(function (tree) {
        bookState.tree = tree;
        if (tree && tree.stages && tree.stages.length) {
          var target = L.r2TargetForGrade(signupGrade());
          var st = target
            ? tree.stages.find(function (s) { return s.stage === target.stage; })
            : null;
          st = st || tree.stages[0];
          bookState.selectedStage = st.stage;
          var cl = target && st.classes
            ? st.classes.find(function (c) { return c.className === target.className; })
            : null;
          cl = cl || (st.classes && st.classes[0]);
          bookState.selectedClass = cl ? cl.className : '';
        }
        renderBooks();
      });
    } else {
      renderBooks();
    }
  }

  function closeBooks() {
    books.hidden = true;
    app.classList.remove('books-open');
    var cur = app.getAttribute('data-mode');
    modes.forEach(function (o, i) { o.classList.toggle('is-active', cur === 'board' ? i === 1 : i === 0); });
  }
  document.getElementById('booksModeBtn').addEventListener('click', openBooks);
  document.getElementById('booksClose').addEventListener('click', closeBooks);
  booksBack.addEventListener('click', function () {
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
      booksTitle.textContent = T('chat.modeBooks');
      var stObj = null;
      var clObj = null;
      if (bookState.tree && Array.isArray(bookState.tree.stages) && bookState.tree.stages.length) {
        stObj = bookState.tree.stages.find(function (s) { return s.stage === bookState.selectedStage; }) || bookState.tree.stages[0];
        clObj = stObj && Array.isArray(stObj.classes)
          ? (stObj.classes.find(function (c) { return c.className === bookState.selectedClass; }) || stObj.classes[0])
          : null;
      }
      if (stObj && clObj) {
        booksSub.textContent = CL('stage', stObj.stage) + ' · ' + CL('className', clObj.className)
          + ' · ' + T('chat.booksSubjects').replace('{n}', (clObj.subjects || []).length);

        /* A locked account gets a read-only label and no switchers. */
        var lockedSel = L.getLockedSelection ? L.getLockedSelection() : null;
        booksSub.classList.toggle('is-locked', Boolean(lockedSel));
        if (!lockedSel) {
        var tabs = document.createElement('div');
        tabs.className = 'books-tabs';
        bookState.tree.stages.forEach(function (s) {
          var tb = document.createElement('button');
          tb.type = 'button';
          tb.className = 'books-tab' + (s.stage === stObj.stage ? ' is-active' : '');
          tb.textContent = CL('stage', s.stage);
          tb.addEventListener('click', function () {
            bookState.selectedStage = s.stage;
            bookState.selectedClass = s.classes[0] ? s.classes[0].className : '';
            renderBooks();
          });
          tabs.appendChild(tb);
        });
        booksBody.appendChild(tabs);

        var clsWrap = document.createElement('div');
        clsWrap.className = 'books-classes';
        stObj.classes.forEach(function (c) {
          var cp = document.createElement('button');
          cp.type = 'button';
          cp.className = 'books-class-pill' + (c.className === clObj.className ? ' is-active' : '');
          cp.textContent = CL('className', c.className);
          cp.addEventListener('click', function () {
            bookState.selectedClass = c.className;
            renderBooks();
          });
          clsWrap.appendChild(cp);
        });
        booksBody.appendChild(clsWrap);
        }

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
          b.addEventListener('click', function () {
            bookState.selectedSubjectObj = subj;
            bookState.subjectDetail = null;
            bookState.selectedLessonIndex = null;
            renderBooks();
            if (window.LysnaApi && window.LysnaApi.getSubjectDetail) {
              window.LysnaApi.getSubjectDetail(subj.subjectPath).then(function (res) {
                if (res && res.ok && res.data && res.data.ok) {
                  bookState.subjectDetail = res.data;
                  renderBooks();
                }
              });
            }
          });
          grid.appendChild(b);
        });
        booksBody.appendChild(grid);
      } else {
        /* Fallback static tiles if offline */
        var stageFallback = L.stageForGrade(signupGrade());
        booksSub.textContent = T('chat.stageGeneric');
        var fGrid = document.createElement('div');
        fGrid.className = 'book-grid';
        var ids = stageFallback ? L.stages[stageFallback] : ['math', 'physics', 'chemistry', 'biology', 'arabic', 'english'];
        ids.forEach(function (id) {
          var subj = L.subjects[id];
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'book-tile subj-' + subj.icon;
          b.innerHTML = '<span class="subj-art">' + (SUBJ_ART[subj.icon] || SUBJ_ART.math) + '</span>';
          b.insertAdjacentHTML('afterbegin', (SUBJ_BG[subj.icon] || SUBJ_BG.math).replace('<svg', '<svg class="subj-bg"'));
          var s = document.createElement('strong');
          s.textContent = pick(subj.name);
          b.appendChild(s);
          if (subj.name && subj.name.en && subj.name.en !== s.textContent) {
            var fsub = document.createElement('span');
            fsub.className = 'book-sub';
            fsub.textContent = subj.name.en;
            b.appendChild(fsub);
          }
          b.addEventListener('click', function () {
            bookState.selectedSubjectObj = { subject: pick(subj.name), subjectPath: '', category: id };
            renderBooks();
          });
          fGrid.appendChild(b);
        });
        booksBody.appendChild(fGrid);
      }
    } else {
      var selSubj = bookState.selectedSubjectObj;
      booksTitle.textContent = CL('subject', selSubj.subject);
      booksSub.textContent = selSubj.subjectPath || T('chat.typeTopic');

      if (bookState.subjectDetail) {
        var det = bookState.subjectDetail;
        var metaCard = document.createElement('div');
        metaCard.className = 'book-meta-card';
        var leftMeta = document.createElement('div');
        var mTitle = document.createElement('strong');
        mTitle.textContent = (det.label && det.label.className ? CL('className', det.label.className) + ' — ' : '')
          + CL('subject', selSubj.subject);
        var mSub = document.createElement('span');
        mSub.textContent = (det.book && det.book.pdfPageCount ? det.book.pdfPageCount + ' ' + T('chat.booksPage') + ' · ' : '')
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
      tInput.placeholder = T('chat.topicPlaceholder');

      if (bookState.subjectDetail && Array.isArray(bookState.subjectDetail.lessons) && bookState.subjectDetail.lessons.length) {
        var list = document.createElement('div');
        list.className = 'book-lessons-list';
        bookState.subjectDetail.lessons.forEach(function (les) {
          var item = document.createElement('button');
          item.type = 'button';
          item.className = 'book-lesson-item' + (bookState.selectedLessonIndex === les.index ? ' is-selected' : '');
          var pg = document.createElement('span');
          pg.className = 'book-lesson-pg';
          pg.textContent = T('chat.booksPage') + (les.sourcePdfPage || les.index);
          var nm = document.createElement('span');
          nm.textContent = les.lessonPageName;
          item.appendChild(pg);
          item.appendChild(nm);
          item.addEventListener('click', function () {
            bookState.selectedLessonIndex = les.index;
            tInput.value = les.lessonPageName;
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
      tInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { startLesson('chat', tInput.value); } });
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
    var topicName = (typed || '').trim() || selSubj.subject;
    var chosenLessonIdx = bookState.selectedLessonIndex;
    sessionState.subjectPath = selSubj.subjectPath || '';
    sessionState.subject = selSubj.subject || '';
    sessionState.className = bookState.selectedClass || '';
    sessionState.stage = bookState.selectedStage || '';
    closeBooks();

    var onBoard = where === 'board';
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
    }).then(function (res) {
      if (typing) { typing.remove(); }
      if (res && res.ok && res.data && res.data.ok) {
        if (res.data.sessionId) { sessionState.sessionId = res.data.sessionId; }
        var sheetData = buildSheetDataFromResponse(topicName, res.data);
        if (onBoard) {
          /* Whiteboard lessons never route through the chat thread. */
          openSheet(sheetData);
          return;
        }
        addTutorMessage(res.data.reply || T('chat.lessonReply').replace('{topic}', topicName), sheetData);
        return;
      }
      var errMsg = (res && res.data && res.data.error) || T('chat.lessonReply').replace('{topic}', topicName);
      if (onBoard) { showToast(errMsg); } else { addMsg('tutor', errMsg); }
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
  var langParam = new URLSearchParams(window.location.search).get('lang');
  if (langParam && langParam !== 'en') {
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
