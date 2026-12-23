(function () {
  'use strict';
  var sheet = document.getElementById('sheet');
  if (!sheet || !window.PointerEvent) { return; }
  var labels = {
    sheetClose: ['القائمة', 'Menu', 'Menü'],
    wbDownload: ['تنزيل', 'Download', 'Herunterladen'],
    wbFullscreen: ['ملء الشاشة', 'Fullscreen', 'Vollbild'],
    wbAvatarBtn: ['المعلّم', 'Tutor', 'Lehrkraft'],
    wbChat: ['الدردشة', 'Chat', 'Chat'],
    wbPause: ['إيقاف مؤقت', 'Pause', 'Pause'],
    wbVolume: ['الصوت', 'Volume', 'Lautstärke'],
    wbCaptionToggle: ['النص', 'Text', 'Text'],
    wbMic: ['الميكروفون', 'Microphone', 'Mikrofon'],
    wbChatSend: ['إرسال', 'Send', 'Senden']
  };
  var label = document.createElement('span');
  label.className = 'wb-hover-label';
  // These labels duplicate the controls' existing accessible names.
  label.setAttribute('aria-hidden', 'true');
  label.dir = 'auto';
  label.hidden = true;
  sheet.appendChild(label);
  var hovered = null;
  var sourceTop = { sheetClose: true, wbDownload: true, wbFullscreen: true };
  function hide() {
    hovered = null;
    label.hidden = true;
  }
  function show(button) {
    var text = labels[button.id];
    if (button.id === 'wbPause' && button.classList.contains('is-on')) {
      text = ['استئناف', 'Resume', 'Fortsetzen'];
    } else if (button.id === 'wbFullscreen' && button.getAttribute('aria-pressed') === 'true') {
      text = ['خروج من ملء الشاشة', 'Exit fullscreen', 'Vollbild beenden'];
    } else if (button.id === 'wbMic' && button.classList.contains('is-on')) {
      text = ['إيقاف التسجيل', 'Stop recording', 'Aufnahme stoppen'];
    }
    var lang = (document.documentElement.lang || '').split('-')[0];
    label.textContent = text[lang === 'ar' ? 0 : lang === 'de' ? 2 : 1];
    // Position relative to the board, not the button, to avoid clipping on avatar and edges.
    var buttonRect = button.getBoundingClientRect();
    var sheetRect = sheet.getBoundingClientRect();
    label.hidden = false;
    var half = label.offsetWidth / 2;
    var middle = (buttonRect.left + buttonRect.right) / 2 - sheetRect.left;
    if (window.innerWidth < 900 && button.closest('.wb-cluster')) { label.hidden = true; return; }
    label.style.left = Math.max(6, Math.min(middle - half, sheet.clientWidth - 6 - label.offsetWidth)) + 'px';
    var meter = button.closest('.wb-cluster') && document.getElementById('wbAudioMeter');
    var meterRect = meter && meter.getClientRects().length && meter.getBoundingClientRect();
    var buttonCenter = (buttonRect.left + buttonRect.right) / 2;
    var overlapsMeter = meterRect && buttonCenter + half > meterRect.left && buttonCenter - half < meterRect.right;
    var labelAnchor = overlapsMeter ? meterRect : buttonRect;
    var compactToolbar = window.innerWidth < 900 && button.closest('.wb-cluster');
    label.style.top = (sourceTop[button.id] || compactToolbar ? buttonRect.bottom - sheetRect.top + 6 : labelAnchor.top - sheetRect.top - label.offsetHeight - 6) + 'px';
  }
  var watcher = new MutationObserver(function () {
    if (sheet.hidden) { hide(); }
    else if (hovered) { show(hovered); }
  });
  watcher.observe(sheet, { attributes: true, attributeFilter: ['hidden'] });
  Object.keys(labels).forEach(function (id) {
    var button = document.getElementById(id);
    if (!button || !sheet.contains(button)) { return; }
    button.addEventListener('pointerenter', function (event) {
      if (event.pointerType !== 'mouse' || sheet.hidden) { return; }
      hovered = button;
      show(button);
    });
    button.addEventListener('pointerleave', function () {
      if (hovered === button) { hide(); }
    });
    if (id === 'wbPause' || id === 'wbMic' || id === 'wbFullscreen') {
      watcher.observe(button, { attributes: true, attributeFilter: ['class', 'aria-pressed'] });
    }
  });
  sheet.addEventListener('pointerdown', function (event) { if (event.pointerType !== 'mouse') { hide(); } });
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') { hide(); } });
})();
