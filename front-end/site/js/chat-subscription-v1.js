/* ==========================================================================
   LYSNA chat-subscription-v1.js
   Sidebar subscription card + in-sidebar plans panel (UI preview).

   SCOPE: UI only. No plan is stored, no payment is started. The subscribe
   buttons show a preview note instead of charging anything.

   The card orb reuses the exact paint function of the chat typing orb
   (chat-settings-orb-v1.js) so the sidebar orb matches it in color, glow
   and motion. Keep the two copies in sync if the orb ever changes.
   ========================================================================== */
(function () {
  'use strict';

  function T(key) {
    return (window.LysnaI18n && window.LysnaI18n.t) ? window.LysnaI18n.t(key) : key;
  }

  // A procedural glass orb. Identical to paintThinkingOrb in
  // chat-settings-orb-v1.js (the live v45 chat orb).
  function paintSubOrb(canvas) {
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

  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
    var side = document.getElementById('side');
    var backdrop = document.getElementById('backdrop');
    var menuView = document.getElementById('sideMenuView');
    var plansView = document.getElementById('sidePlansView');
    var subOpen = document.getElementById('subOpen');
    var plansBack = document.getElementById('plansBack');
    if (!side || !menuView || !plansView || !subOpen || !plansBack) return;

    function showPlans() { menuView.hidden = true; plansView.hidden = false; }
    function showMenu() { plansView.hidden = true; menuView.hidden = false; }
    function openSide() { side.hidden = false; if (backdrop) backdrop.hidden = false; }

    subOpen.addEventListener('click', showPlans);
    plansBack.addEventListener('click', showMenu);

    // Reset to the menu view whenever the drawer is (re)opened.
    var menuBtn = document.getElementById('menuBtn');
    if (menuBtn) menuBtn.addEventListener('click', showMenu);

    // Preview note instead of payment.
    var toast = null, toastTimer = 0;
    function showPreviewNote() {
      if (!toast) {
        toast = document.createElement('div');
        toast.className = 'sub-toast';
        toast.setAttribute('role', 'status');
        document.body.appendChild(toast);
      }
      toast.textContent = T('sub.previewNote');
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.hidden = true; }, 2600);
    }
    var payBtns = plansView.querySelectorAll('.plan-btn:not([disabled])');
    for (var i = 0; i < payBtns.length; i++) {
      payBtns[i].addEventListener('click', showPreviewNote);
    }

    // The card orb: same orb as the chat typing indicator.
    var orb = document.getElementById('subOrb');
    if (orb) paintSubOrb(orb);

    // Private preview deep links: #sub-side opens the drawer with the card,
    // #sub-plans opens the drawer straight into the plans panel.
    if (location.hash === '#sub-side') { showMenu(); openSide(); }
    else if (location.hash === '#sub-plans') { openSide(); showPlans(); }
  });
})();
