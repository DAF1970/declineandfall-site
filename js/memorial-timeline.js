/* DeclineAndFall.net memorial map: chronological timeline playback.
   Years are precomputed offline into data/markers.json ("y", parallel to "f"; 0 = undated / not used). */
(function () {
  'use strict';
  var root = document.querySelector('[data-memorial-map]');
  if (!root) return;
  var BASE = root.getAttribute('data-base') || '.';
  var START = 1520, END = 1910, SPAN = END - START;
  var HOLD_SECONDS = 1.6;           // pause on the 1520 map before the years begin to advance
  var BASE_SECONDS = 80;          // length of a full run at 1x
  var TL_CATS = ['killing', 'wounding', 'captive', 'horse_theft', 'cattle_theft'];
  // Four visitor controls, matching the category timeline video. All checked by default.
  var GROUPS = [
    { key: 'killings', label: 'Killings', sources: ['killing'], color: '#8f2222' },
    { key: 'woundings', label: 'Woundings', sources: ['wounding'], color: '#a6530c' },
    { key: 'thefts', label: 'Thefts', sources: ['horse_theft', 'cattle_theft'], color: '#126d73' },
    { key: 'abductions', label: 'Abductions', sources: ['captive'], color: '#71388f' }
  ];
  var GROUP_OF = {};
  GROUPS.forEach(function (g) { g.sources.forEach(function (s) { GROUP_OF[s] = g.key; }); });

  function waitReady() {
    if (window.__memorialMap && root.getAttribute('data-ready') === '1') return init(window.__memorialMap);
    setTimeout(waitReady, 150);
  }

  function init(map) {
    Promise.all([
      fetch(BASE + '/data/markers.json').then(function (r) { return r.json(); }),
      fetch(BASE + '/data/timeline-scope.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (res) {
      var D = res[0];
      if (!D.y) return;
      build(map, D, res[1]);
    }).catch(function (e) { console.error('timeline data', e); });
  }

  function build(map, D, scope) {
    var CATS = D.cats, ALL = D.f, Y = D.y;
    var catIndex = {}; CATS.forEach(function (c, i) { catIndex[c[0]] = i; });
    var groupOn = {}; GROUPS.forEach(function (g) { groupOn[g.key] = true; });
    var enabled = {};
    function syncEnabled() { TL_CATS.forEach(function (k) { enabled[k] = !!groupOn[GROUP_OF[k]]; }); }
    syncEnabled();
    var inScope = null;
    if (scope && scope.bits && scope.n === ALL.length) {
      var bin = atob(scope.bits);
      inScope = new Uint8Array(ALL.length);
      for (var bi = 0; bi < ALL.length; bi++) inScope[bi] = (bin.charCodeAt(bi >> 3) >> (bi & 7)) & 1;
    }

    // ---- timeline features (built once) ----
    var feats = [], undated = {}, total = {};
    TL_CATS.forEach(function (k) { undated[k] = 0; total[k] = 0; });
    for (var i = 0; i < ALL.length; i++) {
      var r = ALL[i], c = CATS[r[3]];
      if (TL_CATS.indexOf(c[0]) < 0) continue;
      total[c[0]]++;
      // Same set as the category timeline video: dated 1520-1910, contiguous US and its coast, not Mexico.
      if (inScope && !inScope[i]) { undated[c[0]]++; continue; }
      var y = Y[i];
      if (!y) { undated[c[0]]++; continue; }
      if (y < START || y > END) { undated[c[0]]++; continue; } // dated before the timeline begins (1513-1517): kept in the data, not played or counted
      feats.push({ type: 'Feature', id: r[0], geometry: { type: 'Point', coordinates: [r[1], r[2]] },
        properties: { id: r[0], n: r[5], c: c[0], icon: c[0], s: D.states[r[4]], v1: r[6], yr: y } });
    }
    var fc = { type: 'FeatureCollection', features: feats };

    // ---- UI ----
    var launch = document.createElement('button');
    launch.type = 'button'; launch.className = 'tl-launch';
    launch.innerHTML = '<span class="tl-launch-ico" aria-hidden="true">&#9654;</span> Play timeline <span class="tl-launch-yrs">1520&ndash;1910</span>';
    launch.setAttribute('aria-label', 'Play the memorial timeline from 1520 to 1910');
    var mapEl = root.querySelector('.map') || root;
    var setup = document.createElement('div');
    setup.className = 'tl-setup';
    setup.appendChild(launch);
    var pre = document.createElement('div');
    pre.className = 'tl-pre';
    pre.setAttribute('role', 'group');
    pre.setAttribute('aria-label', 'Categories to show in the timeline');
    pre.innerHTML = '<div class="tl-pre-lbl">Show</div>' + toggleHtml();
    setup.appendChild(pre);
    mapEl.appendChild(setup);

    var bar = document.createElement('div');
    bar.className = 'tl-bar'; bar.hidden = true;
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Timeline playback');
    function toggleHtml() {
      return GROUPS.map(function (g) {
        return '<label class="tl-type"><input type="checkbox" data-tl-group="' + g.key + '"' + (groupOn[g.key] ? ' checked' : '') + '>' +
          '<span class="tl-swatch" style="background:' + g.color + '" aria-hidden="true"></span><span>' + g.label + '</span></label>';
      }).join('');
    }
    var toggles = toggleHtml();
    bar.innerHTML =
      '<div class="tl-top">' +
        '<div class="tl-year-wrap"><div class="tl-kicker">Year</div><div class="tl-year" aria-live="off">1520</div></div>' +
        '<div class="tl-counts"><div class="tl-count"><strong class="tl-shown">0</strong> <span class="tl-shown-lbl">markers shown</span></div>' +
        '<div class="tl-break"></div></div>' +
        '<button type="button" class="tl-exit" aria-label="Exit timeline and return to the normal map">&times; Exit timeline</button>' +
      '</div>' +
      '<div class="tl-controls">' +
        '<button type="button" class="tl-btn tl-play" aria-label="Pause">&#10074;&#10074; Pause</button>' +
        '<button type="button" class="tl-btn tl-restart" aria-label="Restart from 1520">&#8634; Restart</button>' +
        '<input type="range" class="tl-scrub" min="0" max="1000" step="1" value="0" aria-label="Timeline position, 1520 to 1910">' +
        '<label class="tl-speed-lbl">Speed <select class="tl-speed" aria-label="Playback speed">' +
          '<option value="0.5">0.5&times;</option><option value="1" selected>1&times;</option><option value="2">2&times;</option><option value="4">4&times;</option></select></label>' +
      '</div>' +
      '<div class="tl-types" role="group" aria-label="Incident types shown in the timeline">' + toggles + '</div>' +
      '<div class="tl-note"></div>';
    root.appendChild(bar);

    var yearEl = bar.querySelector('.tl-year'), shownEl = bar.querySelector('.tl-shown'), breakEl = bar.querySelector('.tl-break');
    var playBtn = bar.querySelector('.tl-play'), scrub = bar.querySelector('.tl-scrub'), speedSel = bar.querySelector('.tl-speed');
    var noteEl = bar.querySelector('.tl-note');

    // ---- state ----
    var active = false, playing = false, t = 0, speed = 1, raf = null, lastTs = null, hold = 0;
    var cum = [], totalW = 1, saved = null, lastYear = null, lastFilterKey = '';

    function rebuildPacing() {
      var perYear = new Array(SPAN + 1).fill(0);
      feats.forEach(function (f) { if (enabled[f.properties.c]) perYear[f.properties.yr - START]++; });
      // Each year gets a small fixed share plus a share that grows with the square root of its events,
      // so sparse centuries pass quickly but stay readable and dense years slow down.
      cum = [0];
      for (var k = 0; k <= SPAN; k++) cum.push(cum[k] + 0.3 + Math.sqrt(perYear[k]));
      totalW = cum[SPAN + 1];
    }
    function yearAt(tt) { // tt in [0,1] -> fractional year
      var w = tt * totalW, lo = 0, hi = SPAN + 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (cum[mid] <= w) lo = mid; else hi = mid; }
      var seg = cum[lo + 1] - cum[lo];
      return START + lo + (seg > 0 ? (w - cum[lo]) / seg : 0);
    }
    function tAtYear(fy) { // inverse, for scrubbing by year
      var k = Math.max(0, Math.min(SPAN, Math.floor(fy - START)));
      var frac = Math.max(0, Math.min(1, fy - START - k));
      return (cum[k] + frac * (cum[k + 1] - cum[k])) / totalW;
    }

    function currentYear() { return Math.min(END, Math.floor(yearAt(t) + 1e-9)); }

    function applyTimelineFilter(force) {
      var yr = currentYear();
      var cats = TL_CATS.filter(function (k) { return enabled[k]; });
      var key = yr + '|' + cats.join(',');
      if (!force && key === lastFilterKey) { updateReadout(yr, cats); return; }
      lastFilterKey = key;
      // Visibility is driven by feature state (paint opacity), not by setFilter: in MapLibre 4.7 each setFilter on a
      // GeoJSON source makes its worker re-tile the data, and when the year (and so the filter) changed every few
      // dozen ms the worker never finished, so nothing was drawn until the pace slowed around the 1640s.
      // Feature-state changes only repaint, so every marker appears as soon as its year arrives.
      if (map.getLayer('tl-points')) {
        for (var i = 0; i < feats.length; i++) {
          var ft = feats[i], p = ft.properties;
          var on = p.yr <= yr && !!enabled[p.c], cur = on && p.yr === yr;
          if (ft._on !== on || ft._cur !== cur) {
            ft._on = on; ft._cur = cur;
            map.setFeatureState({ source: 'tl', id: ft.id }, { show: on, cur: cur });
          }
        }
      }
      if (active && window.__memorialClusters) window.__memorialClusters.setTimeline(feats, timelineOpen, true);
      updateReadout(yr, cats);
    }
    function timelineOpen(p, ll) {
      map.fire('tl-open', {});
      openTlPopup(p, ll);
    }
    function updateReadout(yr, cats) {
      var counts = {}, shown = 0;
      cats.forEach(function (k) { counts[k] = 0; });
      for (var i = 0; i < feats.length; i++) {
        var p = feats[i].properties;
        if (p.yr <= yr && enabled[p.c]) { counts[p.c]++; shown++; }
      }
      yearEl.textContent = yr;
      shownEl.textContent = shown.toLocaleString();
      breakEl.innerHTML = GROUPS.map(function (g) {
        var n = 0;
        g.sources.forEach(function (s) { n += counts[s] || 0; });
        return '<span class="tl-bk' + (groupOn[g.key] ? '' : ' tl-bk-off') + '"><span class="tl-swatch" style="background:' + g.color + '" aria-hidden="true"></span>' +
          '<span class="tl-bk-lbl">' + g.label + '</span> <strong>' + n.toLocaleString() + '</strong></span>';
      }).join('');
      var fy = Math.min(END, yearAt(t));
      var sv = Math.round((fy - START) / SPAN * 1000);
      scrub.value = sv;
      scrub.style.setProperty('--p', (sv / 10) + '%');
      scrub.setAttribute('aria-valuetext', 'Year ' + yr);
    }
    function setPlayLabel() {
      if (playing) playBtn.innerHTML = '&#10074;&#10074; Pause';
      else if (t >= 1) playBtn.innerHTML = '&#8634; Replay';
      else playBtn.innerHTML = '&#9654; Play';
      playBtn.setAttribute('aria-label', playing ? 'Pause' : (t >= 1 ? 'Replay from 1520' : 'Play'));
    }

    function tick(ts) {
      if (!playing) return;
      if (lastTs == null) lastTs = ts;
      var dt = Math.min(0.25, (ts - lastTs) / 1000); lastTs = ts;
      if (hold > 0) { hold -= dt; raf = requestAnimationFrame(tick); return; }
      t = Math.min(1, t + dt * speed / BASE_SECONDS);
      applyTimelineFilter(false);
      if (t >= 1) { playing = false; setPlayLabel(); applyTimelineFilter(true); return; }
      raf = requestAnimationFrame(tick);
    }
    function play() {
      if (t >= 1) t = 0;
      if (t === 0) hold = HOLD_SECONDS;
      playing = true; lastTs = null; setPlayLabel();
      raf = requestAnimationFrame(tick);
    }
    function pause() { hold = 0; playing = false; if (raf) cancelAnimationFrame(raf); setPlayLabel(); }

    function usView(animate) {
      var w = mapEl.clientWidth, h = mapEl.clientHeight;
      var narrow = w <= 600;
      var side = narrow ? 8 : 18;
      // leave a little room for the zoom / fullscreen buttons at the top right and the attribution at the bottom
      var pad = { top: narrow ? 14 : 16, bottom: (narrow ? 26 : 28) + (root.classList.contains('tl-fs') ? bar.offsetHeight : 0), left: side, right: side + (narrow ? 6 : 10) };
      var opts = { padding: pad, maxZoom: 6 };
      try {
        // contiguous United States (Maine to Florida, Pacific coast to the Atlantic)
        var cam = map.cameraForBounds([[-124.85, 24.4], [-66.9, 49.45]], opts);
        if (cam) { if (animate) map.easeTo({ center: cam.center, zoom: cam.zoom, duration: 900 }); else map.jumpTo({ center: cam.center, zoom: cam.zoom }); }
      } catch (e) { map.jumpTo({ center: [-96.5, 37.5], zoom: 3.2 }); }
    }

    function enter() {
      if (active) return;
      active = true;
      saved = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), padding: map.getPadding() };
      // the normal desktop view is shifted right to clear the Search & Filter panel; that offset must not apply now
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      if (!map.getSource('tl')) {
        map.addSource('tl', { type: 'geojson', data: fc });
        var isCur = ['boolean', ['feature-state', 'cur'], false], isShown = ['boolean', ['feature-state', 'show'], false];
        map.addLayer({ id: 'tl-halo', type: 'circle', source: 'tl',
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 5.5, 8, 13], 'circle-color': '#b8894a', 'circle-opacity': ['case', isCur, 0.28, 0],
                   'circle-stroke-color': '#6b1e1e', 'circle-stroke-width': 1.2, 'circle-stroke-opacity': ['case', isCur, 0.55, 0],
                   'circle-opacity-transition': { duration: 0 }, 'circle-stroke-opacity-transition': { duration: 0 } } });
        map.addLayer({ id: 'tl-points', type: 'symbol', source: 'tl',
          layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.44, 6, 0.64, 9, 0.8, 13, 1],
                    'icon-allow-overlap': true, 'icon-ignore-placement': true },
          paint: { 'icon-opacity': ['case', isShown, 1, 0], 'icon-opacity-transition': { duration: 0 } } });
        map.on('click', 'tl-points', function (e) {
          if (!active) return;
          var f = e.features.filter(function (x) { return x.state && x.state.show; })[0];
          if (!f) return;
          map.fire('tl-open', {});
          openTlPopup(f.properties, f.geometry.coordinates.slice());
        });
        map.on('mouseenter', 'tl-points', function () { if (active) map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'tl-points', function () { map.getCanvas().style.cursor = ''; });
      }
      ['clusters', 'cluster-count', 'points', 'trails'].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', 'none'); });
      ['tl-halo', 'tl-points'].forEach(function (l) { map.setLayoutProperty(l, 'visibility', 'none'); });
      closePopups();
      root.classList.add('tl-active');
      bar.hidden = false; setup.hidden = true;
      placeBar();
      map.resize();
      rebuildPacing(); updateNote();
      t = 0; lastFilterKey = '';
      try { root.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      usView(false);
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) usView(true);
      applyTimelineFilter(true);
      play();
    }
    function exit() {
      if (!active) return;
      pause(); active = false;
      closePopups();
      ['tl-halo', 'tl-points'].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', 'none'); });
      ['trails'].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', 'visible'); });
      if (window.__memorialClusters) window.__memorialClusters.exitTimeline();
      root.classList.remove('tl-active');
      bar.hidden = true; setup.hidden = false;
      placeBar();
      map.resize();
      if (saved) map.easeTo({ center: saved.center, zoom: saved.zoom, bearing: saved.bearing, pitch: saved.pitch, padding: saved.padding, duration: 700 });
      launch.focus();
    }
    function closePopups() { root.querySelectorAll('.maplibregl-popup').forEach(function (p) { p.remove(); }); }

    // popups reuse the normal map's popup by simulating a click on the hidden points layer is not possible,
    // so build the same popup content here.
    var tlPopup = null, descCache = {};
    function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
    function openTlPopup(p, ll) {
      var cat = CATS.find(function (c) { return c[0] === p.c; }) || CATS[0];
      closePopups();
      var head = '<div class="pop"><h3>' + esc(p.n || '(unnamed)') + '</h3><div class="kind">' + (cat[2] ? '<img src="' + BASE + '/assets/icons/' + cat[2] + '" alt="">' : '') +
        '<span>' + esc(cat[1]) + ' &middot; ' + esc(p.yr) + '</span>' + (p.v1 ? ' <span class="v1">Volume 1</span>' : '') + '</div>';
      tlPopup = new maplibregl.Popup({ maxWidth: 'min(380px, calc(100vw - 32px))', focusAfterOpen: false }).setLngLat(ll).setHTML(head + '<div class="story">Loading&hellip;</div></div>').addTo(map);
      if (window.__memorialClusters) window.__memorialClusters.fitPopup(tlPopup);
      var k = Math.floor(p.id / 200);
      if (!descCache[k]) descCache[k] = fetch(BASE + '/data/desc/' + k + '.json').then(function (r) { return r.json(); });
      descCache[k].then(function (d) {
        var dd = d[p.id] || { d: '', u: [] };
        var story = window.DOMPurify ? DOMPurify.sanitize(dd.d || '', { ADD_ATTR: ['target', 'rel'], FORBID_TAGS: ['style', 'form', 'input'], ALLOWED_URI_REGEXP: /^https?:/i }) : esc(dd.d || '');
        tlPopup.setHTML(head + '<div class="story">' + (story || '<em>No story recorded for this marker yet.</em>') + '</div></div>');
        if (window.__memorialClusters) window.__memorialClusters.fitPopup(tlPopup);
      }).catch(function () {});
    }

    function updateNote() {
      var n = 0, parts = [];
      TL_CATS.forEach(function (k) { if (enabled[k]) n += undated[k]; });
      noteEl.textContent = 'The timeline counts current markers dated 1520\u20131910, in the contiguous United States or along its coast.' +
        (n ? ' ' + n.toLocaleString() + ' markers of the selected categories are undated, outside those years, or outside that area, and stay on the normal map.' : '');
    }

    // ---- events ----
    launch.addEventListener('click', enter);
    bar.querySelector('.tl-exit').addEventListener('click', exit);
    playBtn.addEventListener('click', function () { if (playing) pause(); else play(); });
    bar.querySelector('.tl-restart').addEventListener('click', function () { t = 0; applyTimelineFilter(true); play(); });
    speedSel.addEventListener('change', function () { speed = parseFloat(speedSel.value) || 1; });
    scrub.addEventListener('input', function () {
      // scrubber is linear in years, so dragging feels even across the centuries
      var fy = START + (parseInt(scrub.value, 10) / 1000) * SPAN;
      t = tAtYear(fy); hold = 0;
      applyTimelineFilter(true);
      if (!playing) setPlayLabel();
    });
    function setGroup(key, on) {
      groupOn[key] = on;
      syncEnabled();
      document.querySelectorAll('[data-tl-group="' + key + '"]').forEach(function (cb) { cb.checked = on; });
      if (!active) return;
      var fy = yearAt(t);
      rebuildPacing(); t = tAtYear(fy);
      updateNote(); applyTimelineFilter(true);
    }
    setup.querySelectorAll('[data-tl-group]').forEach(function (cb) {
      cb.addEventListener('change', function () { setGroup(cb.getAttribute('data-tl-group'), cb.checked); });
    });
    bar.querySelectorAll('[data-tl-group]').forEach(function (cb) {
      cb.addEventListener('change', function () { setGroup(cb.getAttribute('data-tl-group'), cb.checked); });
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && active) exit(); });
    var rzTimer = null, lastSize = '';
    function isMapFullscreen() {
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      return fs === mapEl || mapEl.classList.contains('maplibregl-pseudo-fullscreen');
    }
    // Browser fullscreen displays only the map element, so the control strip moves inside it (as a slim overlay) while fullscreen.
    function placeBar() {
      var want = isMapFullscreen() ? mapEl : root;
      if (bar.parentNode !== want) want.appendChild(bar);
      root.classList.toggle('tl-fs', want === mapEl);
    }
    var lastFs = null;
    function onResize() {
      var fs = isMapFullscreen();
      placeBar();
      if (!active) return;
      clearTimeout(rzTimer);
      rzTimer = setTimeout(function () {
        if (!active) return;
        var key = mapEl.clientWidth + 'x' + mapEl.clientHeight;
        if (key !== lastSize || fs !== lastFs) { lastSize = key; lastFs = fs; map.resize(); usView(false); }
      }, 150);
    }
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onResize);
    document.addEventListener('webkitfullscreenchange', onResize);
    if (window.MutationObserver) new MutationObserver(onResize).observe(mapEl, { attributes: true, attributeFilter: ['class'] });
    if (window.ResizeObserver) { new ResizeObserver(onResize).observe(mapEl); }

    // debug/testing hook
    window.__memorialTimeline = {
      state: function () { return { active: active, playing: playing, t: t, year: currentYear(), speed: speed, groups: Object.assign({}, groupOn), features: feats.length }; },
      seekYear: function (y) { t = tAtYear(y); applyTimelineFilter(true); },
      pause: pause, play: play, enter: enter, exit: exit
    };
    root.setAttribute('data-timeline-ready', '1');
  }
  waitReady();
})();
