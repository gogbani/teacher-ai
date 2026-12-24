/* ==========================================================================
   LYSNA signup.js
   Early-access sign-up flow:
     step 1: email + password; a new email creates the account via
       /api/signup, an existing one signs in via /api/auth/login
     step 2: school stage (tapping an option advances on its own)
     step 3: exact grade, based on the Iraqi system (skipped for
       university, postgraduate and "Other")
     confirm: locks the curriculum once via /api/onboarding/curriculum
     success: summary of the answers
   The browser keeps a local hint under "lysna-signup" as:
     { email, level, grade, at }
   where level is primary | middle | high | university | postgraduate | other
   and grade is e.g. "primary-4", "middle-2", "high-6-lit", "university-3",
   "masters", "phd", or "" when the stage is "other".
   The account and locked curriculum live in the backend D1 database.
   ========================================================================== */
(function () {
  'use strict';

  var loginMode = document.body.dataset.authMode === 'login';
  var STORAGE_KEY = 'lysna-signup';

  // Only non-school choices are local. School labels and branch IDs come from D1.
  var GRADES = {
    primary: [], middle: [], high: [],
    university: [
      ['university-1', 'su.g.u1'], ['university-2', 'su.g.u2'], ['university-3', 'su.g.u3'],
      ['university-4', 'su.g.u4'], ['university-5', 'su.g.u5'], ['university-6', 'su.g.u6']
    ],
    postgraduate: [
      ['masters', 'su.g.g1'], ['phd', 'su.g.g2']
    ]
  };

  /* Stage value -> i18n key for its label (used in the success summary). */
  var LEVEL_KEYS = {
    primary: 'su.level1',
    middle: 'su.level2',
    high: 'su.level3',
    university: 'su.level4',
    postgraduate: 'su.level5',
    other: 'su.level6'
  };

  var steps = [
    document.getElementById('authStep1'),
    document.getElementById('authStep2'),
    document.getElementById('authStep3'),
    document.getElementById('authStepConfirm'),
    document.getElementById('authStep4')
  ];
  var confirmSummary = document.getElementById('authConfirmSummary');
  var confirmNote = document.getElementById('authConfirmSub');
  var confirmError = document.getElementById('authConfirmError');
  var confirmBtn = document.getElementById('authConfirmBtn');
  var confirmBack = document.getElementById('authConfirmBack');
  var confirmSelection = null;
  var dots = Array.prototype.slice.call(document.querySelectorAll('.auth-progress-dot'));
  var stepLabel = document.getElementById('authStepLabel');
  var form = document.getElementById('authEmailForm');
  var emailInput = document.getElementById('authEmail');
  var emailError = document.getElementById('authEmailError');
  var passwordInput = document.getElementById('authPassword');
  var passwordError = document.getElementById('authPasswordError');
  var countryInput = document.getElementById('authCountry');
  var countryError = document.getElementById('authCountryError');
  var levelOptions = Array.prototype.slice.call(document.querySelectorAll('#authStep2 .auth-option'));
  var gradeBox = document.getElementById('authGradeOptions');
  var summaryBox = document.getElementById('authSummary');
  var back2 = document.getElementById('authBack2');
  var back3 = document.getElementById('authBack3');
  var restartBtn = document.getElementById('authRestart');

  var CHECK_SVG = '<svg class="auth-option-check" viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function t(key, fallback) {
    var L = window.LysnaI18n;
    var lang = document.documentElement.lang;
    var dict = (L && L.dictionaries && L.dictionaries[lang] && Object.keys(L.dictionaries[lang]).length)
      ? L.dictionaries[lang]
      : (L && L.dictionaries && L.dictionaries.en) || {};
    return dict[key] || fallback;
  }

  var answers = { email: '', level: '', grade: '' };
  try {
    var saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      answers.email = saved.email || '';
      answers.level = saved.level || '';
      answers.grade = saved.grade || '';
    }
  } catch (e) {}

  function saveAnswers() {
    var lang = document.documentElement.lang || 'en';
    var payload = {
      email: answers.email,
      level: answers.level,
      grade: answers.grade,
      lang: lang,
      at: new Date().toISOString()
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {}
    /* Local hint only - never sent as identity. The curriculum is saved
       once, after confirmation, through POST /api/onboarding/curriculum. */
  }

  function gradeKeyFor(value) {
    var list = GRADES[answers.level] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i][0] === value) return list[i][1];
    }
    return '';
  }

  function showStep(n) {
    steps.forEach(function (stepEl, i) {
      stepEl.classList.toggle('is-active', i === n - 1);
    });
    dots.forEach(function (dot, i) {
      dot.classList.toggle('is-active', i < n);
    });
    stepLabel.textContent = n >= 5
      ? t('su.progDone', 'Done')
      : t('su.prog' + Math.min(n, 3), 'Step ' + Math.min(n, 3) + ' of 3');
    if (n === 5) renderSummary();
    var focusTarget = steps[n - 1].querySelector('input, button, a');
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  /* Build the grade option buttons for the chosen stage. Rebuilt on
     language change too, so the labels follow the active dictionary. */
  function gradeLabel(id) {
    var grade = window.LysnaLessons.gradeById(id);
    return grade ? grade.labels[document.documentElement.lang] || grade.labels.ar : t(gradeKeyFor(id),id);
  }
  var gradeRequest = 0;
  async function buildGradeOptions() {
    var request = ++gradeRequest;
    var level = answers.level;
    var list = GRADES[level] || [];
    if (['primary','middle','high'].includes(level)) {
      gradeBox.textContent = '…';
      var grades = await window.LysnaLessons.loadClasses();
      if (request !== gradeRequest || level !== answers.level) return;
      list = grades.filter(function (g) { return g.level === level; }).map(function (g) { return [g.id]; });
      if (!list.length) {
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'auth-option';
        retry.textContent = ({ar:'تعذّر تحميل الصفوف. أعد المحاولة',de:'Klassen erneut laden'})[document.documentElement.lang] || 'Retry loading classes';
        retry.onclick = buildGradeOptions;
        gradeBox.replaceChildren(retry);
        return;
      }
    }
    gradeBox.innerHTML = '';
    list.forEach(function (entry) {
      var btn = document.createElement('button');
      btn.className = 'auth-option';
      btn.type = 'button';
      btn.setAttribute('data-grade', entry[0]);
      var label = document.createElement('span');
      label.textContent = gradeLabel(entry[0]);
      btn.appendChild(label);
      btn.insertAdjacentHTML('beforeend', CHECK_SVG);
      btn.addEventListener('click', function () {
        Array.prototype.forEach.call(gradeBox.children, function (other) {
          other.classList.remove('is-picked');
        });
        btn.classList.add('is-picked');
        answers.grade = entry[0];
        saveAnswers();
        renderConfirm();
        window.setTimeout(function () { showStep(4); }, 320);
      });
      gradeBox.appendChild(btn);
    });
  }

  function renderSummary() {
    var rows = [
      [t('su.sumEmail', 'Email'), answers.email],
      [t('su.sumLevel', 'School stage'), t(LEVEL_KEYS[answers.level] || '', answers.level)]
    ];
    if (answers.grade) {
      rows.push([t('su.sumGrade', 'Grade'), gradeLabel(answers.grade)]);
    }
    summaryBox.innerHTML = '';
    rows.forEach(function (row) {
      var wrap = document.createElement('div');
      var dt = document.createElement('dt');
      var dd = document.createElement('dd');
      dt.textContent = row[0];
      dd.textContent = row[1];
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      summaryBox.appendChild(wrap);
    });
  }

  /* Confirmation step: show the exact selection and warn that it locks.
     Nothing is written to the account until the student presses Confirm. */
  function renderConfirm() {
    if (!confirmSummary) { return; }
    confirmError.hidden = true;
    confirmSummary.innerHTML = '';
    var isUni = answers.level === 'university' || answers.level === 'postgraduate' || answers.level === 'other';
    var rows = [];
    if (isUni) {
      confirmSelection = { level: 'university' };
      rows.push([t('su.sumLevel', 'School stage'), t(LEVEL_KEYS[answers.level] || '', answers.level)]);
      confirmNote.textContent = t('su.uniNote', 'You will have Chat and the Whiteboard, but school curricula will not appear.');
    } else {
      var target = window.LysnaLessons.gradeById(answers.grade);
      confirmSelection = target && target.level === answers.level
        ? {level:'school', classId:target.id, stage:target.stage, className:target.className} : null;
      rows.push([t('su.sumLevel', 'School stage'), t(LEVEL_KEYS[answers.level] || '', answers.level)]);
      if (answers.grade) { rows.push([t('su.sumGrade', 'Grade'), gradeLabel(answers.grade)]); }
      confirmNote.textContent = t('su.confirmNote', 'This choice cannot be changed by you later.');
    }
    rows.forEach(function (row) {
      var wrap = document.createElement('div');
      var dt = document.createElement('dt');
      var dd = document.createElement('dd');
      dt.textContent = row[0];
      dd.textContent = row[1];
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      confirmSummary.appendChild(wrap);
    });
    confirmBtn.disabled = !confirmSelection;
  }

  if (confirmBtn) {
    confirmBtn.addEventListener('click', function () {
      if (!confirmSelection || !window.LysnaApi || !window.LysnaApi.confirmCurriculum) { return; }
      confirmBtn.disabled = true;
      window.LysnaApi.confirmCurriculum(confirmSelection).then(function (res) {
        confirmBtn.disabled = false;
        if (res && res.ok && res.data && res.data.ok) {
          saveAnswers();
          showStep(5);
          return;
        }
        /* Already locked on the server (repeat sign-up with the same
           email): restore the existing onboarding instead of an error. */
        if (res && res.status === 409 && res.data && res.data.locked) {
          saveAnswers();
          showStep(5);
          return;
        }
        confirmError.hidden = false;
        confirmError.textContent = res && res.status === 401
          ? t('su.signInRequired', 'Please sign in first.')
          : ((res && res.data && res.data.error) || t('su.confirmError', 'Could not save. Please try again.'));
      });
    });
  }
  if (confirmBack) {
    confirmBack.addEventListener('click', function () {
      var uni = answers.level === 'university' || answers.level === 'postgraduate' || answers.level === 'other';
      showStep(uni ? 2 : 3);
    });
  }

  // Step 1: email + password. A new email creates the account; an existing
  // email signs in with the same password, restoring its onboarding.
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function showEmailError(message) {
    emailInput.classList.add('is-error');
    emailError.hidden = false;
    if (message) emailError.textContent = message;
    emailInput.focus();
  }
  function showPasswordError(message) {
    passwordInput.classList.add('is-error');
    passwordError.hidden = false;
    if (message) passwordError.textContent = message;
    passwordInput.focus();
  }
  function afterSignIn(data) {
    var account = data && data.account;
    if (account && account.onboarded) {
      /* This email already finished onboarding: same state, back to chat. */
      window.location.href = authHref('chat.html');
      return;
    }
    if (loginMode) document.querySelector('.auth-progress').hidden = false;
    showStep(2);
  }
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var value = emailInput.value.trim();
    var password = passwordInput.value;
    if (!EMAIL_RE.test(value)) {
      showEmailError();
      return;
    }
    if (!password || password.length < 8) {
      showPasswordError();
      return;
    }
    var country = countryInput ? countryInput.value : '';
    if (!loginMode && (!window.LysnaSignupCountry || !window.LysnaSignupCountry.isValid(country))) {
      if (countryInput) {
        countryInput.classList.add('is-error');
        countryInput.setAttribute('aria-invalid','true');
        if (countryError) countryError.hidden = false;
        countryInput.focus();
      }
      return;
    }
    emailInput.classList.remove('is-error');
    emailError.hidden = true;
    passwordInput.classList.remove('is-error');
    passwordError.hidden = true;
    answers.email = value;
    saveAnswers();

    var submitBtn = form.querySelector('button[type="submit"]');
    if (loginMode) {
      if (!window.LysnaApi || !window.LysnaApi.login) { showEmailError(t('entry.loginUnavailable','Unable to sign in. Please try again.')); return; }
      if (submitBtn) submitBtn.disabled = true;
      window.LysnaApi.login({email: value, password: password}).then(function (res) {
        if (res && res.ok && res.data && res.data.ok) { afterSignIn(res.data); return; }
        if (res && (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404)) {
          showPasswordError(t('entry.loginError','Email or password is incorrect.'));
        } else {
          showEmailError(t('entry.loginUnavailable','Unable to sign in. Please try again.'));
        }
      }).catch(function () {
        showEmailError(t('entry.loginUnavailable','Unable to sign in. Please try again.'));
      }).finally(function () { if (submitBtn) submitBtn.disabled = false; });
      return;
    }
    if (!window.LysnaApi || !window.LysnaApi.signup) {
      showStep(2);
      return;
    }
    if (submitBtn) submitBtn.disabled = true;
    window.LysnaApi.signup({
      email: value,
      password: password,
      country: country,
      lang: document.documentElement.lang || 'en'
    }).then(function (res) {
      if (res && res.ok && res.data && res.data.ok) {
        if (submitBtn) submitBtn.disabled = false;
        afterSignIn(res.data);
        return;
      }
      if (res && res.status === 409) {
        if (submitBtn) submitBtn.disabled = false;
        showEmailError(t('entry.alreadyExists','An account already exists for this email. Select Sign in.'));
        return;
      }
      if (submitBtn) submitBtn.disabled = false;
      showEmailError(t('su.signupError', 'Could not create your account. Please try again.'));
    });
  });
  emailInput.addEventListener('input', function () {
    emailInput.classList.remove('is-error');
    emailError.hidden = true;
  });
  if (countryInput) countryInput.addEventListener('change', function() {
    if (!window.LysnaSignupCountry || !window.LysnaSignupCountry.isValid(countryInput.value)) return;
    countryInput.classList.remove('is-error');
    countryInput.removeAttribute('aria-invalid');
    if (countryError) countryError.hidden = true;
  });
  passwordInput.addEventListener('input', function () {
    passwordInput.classList.remove('is-error');
    passwordError.hidden = true;
  });

  // Step 2: tapping a stage advances automatically (no Next button).
  // "Other" has no grades, so it skips step 3 and goes to the success screen.
  levelOptions.forEach(function (btn) {
    btn.addEventListener('click', function () {
      levelOptions.forEach(function (other) { other.classList.remove('is-picked'); });
      btn.classList.add('is-picked');
      answers.level = btn.getAttribute('data-level');
      answers.grade = '';
      saveAnswers();
      window.setTimeout(function () {
        if (answers.level === 'university' || answers.level === 'postgraduate' || answers.level === 'other') {
          /* No school grade to pick: confirm the (university-style) access. */
          renderConfirm();
          showStep(4);
        } else {
          buildGradeOptions();
          showStep(3);
        }
      }, 320);
    });
  });

  // Back links: step 3 -> step 2, step 2 -> step 1
  back2.addEventListener('click', function () { if (loginMode) document.querySelector('.auth-progress').hidden = true; showStep(1); });
  back3.addEventListener('click', function () { showStep(2); });

  // Success screen: start over
  restartBtn.addEventListener('click', function () {
    answers.email = '';
    answers.level = '';
    answers.grade = '';
    try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    emailInput.value = '';
    levelOptions.forEach(function (other) { other.classList.remove('is-picked'); });
    gradeBox.innerHTML = '';
    showStep(1);
  });

  // Rebuild dynamic labels if the language changes while on the flow
  window.addEventListener('lysna:lang', function () {
    if (answers.level && GRADES[answers.level]) buildGradeOptions();
    if (steps[3].classList.contains('is-active')) renderSummary();
  });

  // Prefill the email if the flow was done before on this device
  if (answers.email) emailInput.value = answers.email;

  // Carry the language choice into site links (?lang=ar)
  var langParam = (window.LysnaI18n && LysnaI18n.current)
    || (window.LysnaI18nResolve && LysnaI18nResolve.resolve && LysnaI18nResolve.resolve())
    || new URLSearchParams(window.location.search).get('lang')
    || 'ar';
  function authHref(path) {
    var supported = (window.LysnaI18nResolve && LysnaI18nResolve.SUPPORTED) || ['ar', 'en', 'de'];
    if (langParam && supported.indexOf(langParam) !== -1 && langParam !== 'ar') {
      return path + '?lang=' + encodeURIComponent(langParam);
    }
    return path;
  }
  document.querySelectorAll('a[href="index.html"], a[href="chat.html"], a[href="signup.html"], a[href="signin.html"]').forEach(function (a) {
    a.setAttribute('href', authHref(a.getAttribute('href')));
  });

  if (window.LysnaI18n) {
    window.LysnaI18n.applyFromUrl();
    stepLabel.textContent = t('su.prog1', 'Step 1 of 3');
  }
})();
