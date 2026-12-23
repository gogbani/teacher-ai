/* ==========================================================================
   LYSNA main.js
   All page behaviour lives here. No dependencies, no build step.
   ========================================================================== */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ----------------------------------------------------------------------
     1. Hero photo per visit
     The photo NEVER changes while the page is open. On the first-ever
     visit the first photo (hero-0) shows; on later visits a different
     random photo is picked (never the same one twice in a row, thanks
     to localStorage). If storage is unavailable the first photo shows.
     ---------------------------------------------------------------------- */
  var photos = Array.prototype.slice.call(document.querySelectorAll('#heroMedia .hero-photo'));

  if (photos.length) {
    var chosen = 0;
    var last = null;
    try { last = window.localStorage.getItem('lysna-last-hero'); } catch (e) {}
    if (last !== null && photos.length > 1) {
      do {
        chosen = Math.floor(Math.random() * photos.length);
      } while (String(chosen) === last);
    }
    photos.forEach(function (photo, i) {
      photo.classList.toggle('is-active', i === chosen);
    });
    try { window.localStorage.setItem('lysna-last-hero', String(chosen)); } catch (e) {}
  }

  /* ----------------------------------------------------------------------
     2. Rotating comment popup
     The single .float-card in the hero cycles through the sample student
     comments with a smooth fade/slide every few seconds. Texts and
     avatars come from js/i18n.js (window.LysnaI18n.comments) so Arabic
     can slot in later. The status-message set (LysnaI18n.messages) is
     still there if a status card is added back.
     ---------------------------------------------------------------------- */
  var ICONS = {
    board: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><rect x="3" y="4" width="18" height="12" rx="2" stroke="currentColor" stroke-width="2"/><path d="M8 20h8M12 16v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 9c2-2 4 2 6 0s3-1 4 1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="m8.5 12.2 2.4 2.4 4.6-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    book: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M4 19V6a1 1 0 0 1 1-1h6v15H5.5A1.5 1.5 0 0 1 4 18.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M20 19V6a1 1 0 0 0-1-1h-6v15h5.5A1.5 1.5 0 0 0 20 18.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    chart: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M4 20V4M4 20h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8 16v-5M12 16V8M16 16v-3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    clipboard: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><rect x="5" y="4" width="14" height="17" rx="2" stroke="currentColor" stroke-width="2"/><path d="M9 4.5V3h6v1.5M9 12.5l2 2 4-4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  var FALLBACK_MESSAGES = [
    { icon: 'board', title: 'Tutor is explaining', sub: 'on the whiteboard · live', live: true },
    { icon: 'check', title: 'Problem solved ✓', sub: 'Quadratic equation · every step shown', green: true },
    { icon: 'book', title: 'New lesson ready', sub: 'Pick up where you left off' },
    { icon: 'chart', title: 'Quiz score updated', sub: 'Your latest results are in' },
    { icon: 'clipboard', title: 'Homework check done ✓', sub: 'Every answer reviewed', green: true }
  ];

  var FALLBACK_COMMENTS = [
    { avatar: 'images/avatar-maya.webp', name: 'Maya', time: '2m ago', text: 'Can you explain this step again?' },
    { avatar: 'images/avatar-omar.webp', name: 'Omar', time: '4m ago', text: 'Now it makes sense' },
    { avatar: 'images/avatar-sara.webp', name: 'Sara', time: '6m ago', text: 'The drawing on the board helped a lot' },
    { avatar: 'images/avatar-yusuf.webp', name: 'Yusuf', time: '9m ago', text: 'One more example, please' },
    { avatar: 'images/avatar-lina.webp', name: 'Lina', time: '12m ago', text: 'I finally get fractions' }
  ];

  function currentMessages() {
    var L = window.LysnaI18n;
    var lang = document.documentElement.lang;
    if (L && L.messages && L.messages[lang] && L.messages[lang].length) {
      return L.messages[lang];
    }
    return (L && L.messages && L.messages.en) || FALLBACK_MESSAGES;
  }

  function currentComments() {
    var L = window.LysnaI18n;
    var lang = document.documentElement.lang;
    if (L && L.comments && L.comments[lang] && L.comments[lang].length) {
      return L.comments[lang];
    }
    return (L && L.comments && L.comments.en) || FALLBACK_COMMENTS;
  }

  function renderComment(card, comment) {
    var avatar = card.querySelector('.float-avatar');
    var name = card.querySelector('.float-name');
    var time = card.querySelector('.float-time');
    var text = card.querySelector('small');
    if (avatar) avatar.src = comment.avatar;
    if (name) name.textContent = comment.name;
    if (time) time.textContent = '\u00b7 ' + comment.time;
    if (text) text.textContent = comment.text;
  }

  function renderCard(card, message) {
    var icon = card.querySelector('.float-icon');
    var title = card.querySelector('strong');
    var sub = card.querySelector('small');
    var dot = card.querySelector('.float-dot');
    icon.innerHTML = ICONS[message.icon] || ICONS.board;
    icon.classList.toggle('is-green', !!message.green);
    title.textContent = message.title;
    sub.textContent = message.sub;
    if (dot) dot.style.visibility = message.live ? 'visible' : 'hidden';
  }

  var cards = Array.prototype.slice.call(document.querySelectorAll('.float-card[data-rotate]'));

  function poolFor(card) {
    return card.getAttribute('data-kind') === 'comment' ? currentComments() : currentMessages();
  }

  function paint(card, idx) {
    if (card.getAttribute('data-kind') === 'comment') {
      var comments = currentComments();
      renderComment(card, comments[idx % comments.length]);
    } else {
      var messages = currentMessages();
      renderCard(card, messages[idx % messages.length]);
    }
  }

  cards.forEach(function (card) {
    var idx = parseInt(card.getAttribute('data-rotate'), 10) || 0;
    paint(card, idx);

    if (reduceMotion) return;

    window.setInterval(function () {
      card.classList.add('is-switching');
      window.setTimeout(function () {
        idx = (idx + 1) % poolFor(card).length;
        paint(card, idx);
        card.classList.remove('is-switching');
      }, 300);
    }, 4200);
  });

  // Re-render cards if the language changes (see js/i18n.js)
  window.addEventListener('lysna:lang', function () {
    cards.forEach(function (card) {
      var idx = parseInt(card.getAttribute('data-rotate'), 10) || 0;
      paint(card, idx);
    });
  });

  /* ----------------------------------------------------------------------
     3. Sticky header: switch from transparent-over-photo to glass white
     once the hero scrolls out of view.
     ---------------------------------------------------------------------- */
  var header = document.getElementById('siteHeader');
  var hero = document.getElementById('hero');

  function onScroll() {
    var threshold = hero.offsetHeight - header.offsetHeight - 40;
    header.classList.toggle('scrolled', window.scrollY > threshold);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ----------------------------------------------------------------------
     4. Mobile menu
     ---------------------------------------------------------------------- */
  var toggle = document.getElementById('navToggle');
  var navLinks = document.getElementById('navLinks');

  toggle.addEventListener('click', function () {
    var open = header.classList.toggle('menu-open');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });

  // Close the menu after tapping a link
  navLinks.addEventListener('click', function (event) {
    if (event.target.closest('a')) {
      header.classList.remove('menu-open');
      toggle.setAttribute('aria-expanded', 'false');
    }
  });

  /* ----------------------------------------------------------------------
     5. Reveal-on-scroll for sections (skipped if reduced motion)
     ---------------------------------------------------------------------- */
  var revealTargets = document.querySelectorAll(
    '.step, .uc-card, .pricing-card, .faq-item'
  );

  if (!reduceMotion && 'IntersectionObserver' in window) {
    revealTargets.forEach(function (el) { el.classList.add('reveal'); });
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    revealTargets.forEach(function (el) { observer.observe(el); });
  }

  /* ----------------------------------------------------------------------
     7. FAQ accordion: one answer open at a time, smooth height animation.
     ---------------------------------------------------------------------- */
  var faqButtons = Array.prototype.slice.call(document.querySelectorAll('.faq-q'));
  faqButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var wasOpen = btn.getAttribute('aria-expanded') === 'true';
      faqButtons.forEach(function (other) {
        other.setAttribute('aria-expanded', 'false');
        var otherPanel = document.getElementById(other.getAttribute('aria-controls'));
        if (otherPanel) otherPanel.style.maxHeight = '0px';
      });
      if (!wasOpen) {
        btn.setAttribute('aria-expanded', 'true');
        var panel = document.getElementById(btn.getAttribute('aria-controls'));
        if (panel) panel.style.maxHeight = panel.scrollHeight + 'px';
      }
    });
  });

  /* ----------------------------------------------------------------------
     7b. University strip: tap toggles the brand-color mark + name on
     touch devices (hover covers desktop). Only one stays open at a time.
     ---------------------------------------------------------------------- */
  var mqItems = document.querySelectorAll('.mq-item');
  mqItems.forEach(function (item) {
    item.addEventListener('click', function () {
      var wasActive = item.classList.contains('is-active');
      mqItems.forEach(function (other) { other.classList.remove('is-active'); });
      if (!wasActive) item.classList.add('is-active');
    });
  });

  /* ----------------------------------------------------------------------
     8. Carry the non-default language choice over to the sign-in page.
     Arabic is the default, so only en/de need ?lang=.
     ---------------------------------------------------------------------- */
  var langParam = (window.LysnaI18n && LysnaI18n.current)
    || (window.LysnaI18nResolve && LysnaI18nResolve.resolve && LysnaI18nResolve.resolve())
    || new URLSearchParams(window.location.search).get('lang')
    || 'ar';
  if (langParam && langParam !== 'ar') {
    document.querySelectorAll('a[href="signin.html"]').forEach(function (a) {
      a.setAttribute('href', 'signin.html?lang=' + encodeURIComponent(langParam));
    });
  }

  /* ----------------------------------------------------------------------
     9. Language layer (see js/i18n.js + js/i18n-resolve.js).
     Default Arabic; browser language used when a translation exists.
     ---------------------------------------------------------------------- */
  if (window.LysnaI18n) {
    window.LysnaI18n.applyFromUrl();
  }
})();
