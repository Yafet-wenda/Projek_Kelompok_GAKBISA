/* Hero landing: orbit "live" dengan angka komunitas dari /api/public/landing-stats. */
(function () {
  'use strict';

  var root = document.getElementById('hero-live');
  if (!root) return;

  var bolehGerak = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Butir cahaya yang naik pelan di sekitar orbit. */
  (function () {
    var layer = document.getElementById('hero-sparks');
    if (!layer || !bolehGerak) return;
    var jumlah = window.innerWidth < 700 ? 12 : 24;
    for (var i = 0; i < jumlah; i++) {
      var jauh = Math.random() < 0.45;
      var s = document.createElement('span');
      s.className = 'spark' + (Math.random() < 0.3 ? ' warm' : '') + (Math.random() < 0.25 ? ' tw' : '');
      var ukuran = (jauh ? 1.5 : 3) + Math.random() * (jauh ? 2 : 4);
      var durasi = (5 + Math.random() * 6) * (jauh ? 1.6 : 1);
      s.style.width = ukuran + 'px';
      s.style.height = ukuran + 'px';
      s.style.left = (Math.random() * 96 + 2) + '%';
      s.style.top = (Math.random() * 82 + 8) + '%';
      s.style.setProperty('--blur', (jauh ? 1.4 : 0) + 'px');
      s.style.setProperty('--peak', (0.4 + Math.random() * 0.55).toFixed(2));
      s.style.setProperty('--dx', (Math.random() * 44 - 22).toFixed(0) + 'px');
      s.style.animationDuration = durasi.toFixed(2) + 's';
      s.style.animationDelay = (-Math.random() * durasi).toFixed(2) + 's';
      layer.appendChild(s);
    }
  })();

  /* Orbit ikut bergeser halus mengikuti kursor (hanya perangkat berpointer). */
  (function () {
    var hero = document.querySelector('.landing-hero');
    if (!hero || !bolehGerak) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;
    var px = 0, py = 0, antre = 0;
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      px = ((e.clientX - r.left) / r.width - 0.5) * 20;
      py = ((e.clientY - r.top) / r.height - 0.5) * 14;
      if (antre) return;
      antre = requestAnimationFrame(function () {
        antre = 0;
        root.style.setProperty('--px', px.toFixed(1) + 'px');
        root.style.setProperty('--py', py.toFixed(1) + 'px');
      });
    });
    hero.addEventListener('pointerleave', function () {
      root.style.setProperty('--px', '0px');
      root.style.setProperty('--py', '0px');
    });
  })();

  var elUsers = document.getElementById('stat-active-users');
  var elOffers = document.getElementById('stat-offers');
  var url = root.getAttribute('data-stats-url');
  if (!elUsers || !url) return;

  var core = root.querySelector('.hero-orbit__pill');
  var pertama = true;

  function nilaiLama(el) {
    var digit = el.textContent.replace(/\D/g, '');
    return digit ? parseInt(digit, 10) : 0;
  }

  function tulis(el, nilai) {
    var target = Number(nilai || 0);
    var dari = pertama ? 0 : nilaiLama(el);
    if (!pertama && dari === target) return;
    if (!bolehGerak) {
      el.textContent = target.toLocaleString('id-ID');
      return;
    }
    if (core) core.setAttribute('aria-live', 'off');
    if (el._naik) clearInterval(el._naik);
    var mulai = Date.now();
    el._naik = setInterval(function () {
      var p = Math.min(1, (Date.now() - mulai) / 900);
      var kini = Math.round(dari + (target - dari) * (1 - Math.pow(1 - p, 3)));
      el.textContent = kini.toLocaleString('id-ID');
      if (p < 1) return;
      clearInterval(el._naik);
      el._naik = null;
      if (core) core.setAttribute('aria-live', 'polite');
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }, 40);
  }

  var jeda = 15000, jedaMaks = 300000, jadwal = null;

  function ambil() {
    fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        tulis(elUsers, d.activeUsers);
        if (elOffers) tulis(elOffers, d.offeredSkills);
        pertama = false;
        jeda = 15000;
      })
      .catch(function () {
        /* Jaringan/database bermasalah: biarkan angka terakhir, mundur perlahan. */
        jeda = Math.min(jeda * 2, jedaMaks);
      });
  }

  function jadwalkan() {
    clearTimeout(jadwal);
    jadwal = setTimeout(function () {
      if (!document.hidden) ambil();
      jadwalkan();
    }, jeda);
  }

  ambil();
  jadwalkan();
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    ambil();
    jadwalkan();
  });
})();