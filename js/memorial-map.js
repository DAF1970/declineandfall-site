/* DeclineAndFall.net memorial map (MapLibre GL JS). Local preview build. */
(function () {
  'use strict';
  var root = document.querySelector('[data-memorial-map]');
  if (!root) return;
  var BASE = root.getAttribute('data-base') || '.';
  var mapEl = root.querySelector('.map');
  var statusEl = root.querySelector('.map-status');
  var panel = root.querySelector('.map-panel');
  var DESC_CHUNK = 200;
  var descCache = {};
  var DATA = null, CATS = [], STATES = [], REGIONS = {}, ALL = [], LINES = null;
  var active = {}; var regionSel = root.querySelector('#f-region'); var stateSel = root.querySelector('#f-state');
  function status(t) { statusEl.textContent = t || ''; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

  // ---- basemap: OpenFreeMap "Liberty" vector style + open terrain hillshade (no API key) ----
  function buildStyle() {
    return fetch('https://tiles.openfreemap.org/styles/liberty').then(function (r) { return r.json(); }).then(function (st) {
      st.sources.terrain = { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13,
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles: Mapzen, USGS, NASA SRTM and others</a>' };
      var idx = st.layers.findIndex(function (l) { return /^(water|waterway)/.test(l.id); });
      if (idx < 0) idx = 3;
      st.layers.splice(idx, 0, { id: 'hillshade', type: 'hillshade', source: 'terrain',
        paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#5a4632', 'hillshade-highlight-color': '#fffaf0', 'hillshade-accent-color': '#6b5a44' } });
      return st;
    });
  }

  function featureFor(r) {
    var c = CATS[r[3]];
    return { type: 'Feature', id: r[0], geometry: { type: 'Point', coordinates: [r[1], r[2]] },
      properties: { id: r[0], n: r[5], c: c[0], icon: c[0], s: STATES[r[4]], v1: r[6] } };
  }
  function passesPlace(st) {
    var rg = regionSel.value, s = stateSel.value;
    if (s && st !== s) return false;
    if (rg && REGIONS[st] !== rg) return false;
    return true;
  }
  var map, clusterView = null;
  function applyFilters() {
    var feats = [], counts = {};
    CATS.forEach(function (c) { counts[c[0]] = 0; });
    for (var i = 0; i < ALL.length; i++) {
      var r = ALL[i], st = STATES[r[4]];
      if (!passesPlace(st)) continue;
      var k = CATS[r[3]][0]; counts[k]++;
      if (active[k]) feats.push(featureFor(r));
    }
    var lf = LINES.features.filter(function (f) { return passesPlace(f.properties.s); });
    counts.trail = lf.length;
    if (map && map.getSource('markers')) {
      clusterView.setNormal(feats);
      map.getSource('trails').setData({ type: 'FeatureCollection', features: active.trail ? lf : [] });
    }
    root.querySelectorAll('[data-count]').forEach(function (el) { el.textContent = (counts[el.getAttribute('data-count')] || 0).toLocaleString(); });
    var n = feats.length + (active.trail ? lf.length : 0);
    root.querySelector('.showing').textContent = 'Showing ' + n.toLocaleString() + ' of ' + (ALL.length + LINES.features.length).toLocaleString() + ' markers';
  }

  function buildPanel() {
    var fs = root.querySelector('fieldset.types');
    var html = '<legend>Incident type</legend>';
    CATS.forEach(function (c) {
      var id = 't-' + c[0];
      var ico = c[2] ? '<img src="' + BASE + '/assets/icons/' + c[2] + '" alt="">' : '<span class="sw" aria-hidden="true"></span>';
      html += '<div class="type-row"><input type="checkbox" id="' + id + '" value="' + c[0] + '"' + (active[c[0]] ? ' checked' : '') + '>' +
        ico + '<label for="' + id + '">' + esc(c[1]) + '</label><span class="c" data-count="' + c[0] + '"></span></div>';
    });
    fs.innerHTML = html;
    fs.addEventListener('change', function (e) { active[e.target.value] = e.target.checked; applyFilters(); });
    root.querySelectorAll('.quick button').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-q');
        CATS.forEach(function (c) { active[c[0]] = m === 'all' ? true : m === 'none' ? false : c[0] === 'killing'; });
        fs.querySelectorAll('input').forEach(function (i) { i.checked = !!active[i.value]; });
        applyFilters();
      });
    });
    var regs = []; STATES.forEach(function (s) { if (regs.indexOf(REGIONS[s]) < 0) regs.push(REGIONS[s]); });
    regs.sort();
    regionSel.innerHTML = '<option value="">All regions</option>' + regs.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('');
    function fillStates() {
      var rg = regionSel.value;
      stateSel.innerHTML = '<option value="">All states</option>' + STATES.filter(function (s) { return !rg || REGIONS[s] === rg; })
        .map(function (s) { return '<option value="' + s + '">' + esc(STATE_NAMES[s] || s) + '</option>'; }).join('');
    }
    fillStates();
    regionSel.addEventListener('change', function () { fillStates(); applyFilters(); });
    stateSel.addEventListener('change', applyFilters);
    var hd = panel.querySelector('.hd'), tg = panel.querySelector('.panel-toggle');
    tg.addEventListener('click', function () { var c = panel.classList.toggle('collapsed'); tg.setAttribute('aria-expanded', String(!c)); tg.textContent = c ? 'Show' : 'Hide'; });
    if (window.matchMedia('(max-width: 860px)').matches) { panel.classList.add('collapsed'); tg.setAttribute('aria-expanded', 'false'); tg.textContent = 'Show'; }
  }

  // ---- search ----
  function setupSearch() {
    var input = root.querySelector('#f-search'), list = root.querySelector('.results');
    var idx = ALL.map(function (r) { return r[5].toLowerCase(); });
    var sel = -1, hits = [];
    function render() {
      list.innerHTML = hits.map(function (r, i) {
        var c = CATS[r[3]];
        return '<li role="option" id="sr-' + i + '" aria-selected="' + (i === sel) + '" data-i="' + i + '"><img src="' + BASE + '/assets/icons/' + c[2] + '" alt="' + esc(c[1]) + '">' + esc(r[5]) + '<span class="st">' + STATES[r[4]] + '</span></li>';
      }).join('');
      input.setAttribute('aria-expanded', hits.length ? 'true' : 'false');
      if (sel >= 0) input.setAttribute('aria-activedescendant', 'sr-' + sel); else input.removeAttribute('aria-activedescendant');
    }
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase(); sel = -1; hits = [];
      if (q.length >= 2) {
        var toks = q.split(/\s+/);
        for (var i = 0; i < ALL.length && hits.length < 60; i++) {
          var n = idx[i], ok = true;
          for (var t = 0; t < toks.length; t++) if (n.indexOf(toks[t]) < 0) { ok = false; break; }
          if (ok) hits.push(ALL[i]);
        }
      }
      render();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); render(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
      else if (e.key === 'Enter' && hits.length) { go(hits[Math.max(sel, 0)]); e.preventDefault(); }
      else if (e.key === 'Escape') { hits = []; render(); }
    });
    list.addEventListener('click', function (e) { var li = e.target.closest('li'); if (li) go(hits[+li.getAttribute('data-i')]); });
    function go(r) { hits = []; render(); map.flyTo({ center: [r[1], r[2]], zoom: Math.max(map.getZoom(), 12) }); openPopup(featureFor(r).properties, [r[1], r[2]]); }
  }

  // ---- popups ----
  function getDesc(id) {
    var k = Math.floor(id / DESC_CHUNK);
    if (!descCache[k]) descCache[k] = fetch(BASE + '/data/desc/' + k + '.json').then(function (r) { return r.json(); });
    return descCache[k].then(function (d) { return d[id] || { d: '', u: [] }; });
  }
  var popup = null;
  function openPopup(p, ll) {
    var cat = CATS.find(function (c) { return c[0] === p.c; }) || CATS[0];
    if (popup) popup.remove();
    var head = '<div class="pop"><h3>' + esc(p.n || '(unnamed)') + '</h3><div class="kind">' + (cat[2] ? '<img src="' + BASE + '/assets/icons/' + cat[2] + '" alt="">' : '') +
      '<span>' + esc(cat[1]) + ' &middot; ' + esc(STATE_NAMES[p.s] || p.s) + '</span>' + (p.v1 ? ' <span class="v1">Volume 1</span>' : '') + '</div>';
    popup = new maplibregl.Popup({ maxWidth: 'min(380px, calc(100vw - 32px))', focusAfterOpen: false }).setLngLat(ll).setHTML(head + '<div class="story">Loading&hellip;</div></div>').addTo(map);
    if (window.__memorialClusters) window.__memorialClusters.fitPopup(popup);
    getDesc(p.id).then(function (d) {
      var story = window.DOMPurify ? DOMPurify.sanitize(d.d || '', { ADD_ATTR: ['target', 'rel'], FORBID_TAGS: ['style', 'form', 'input'], ALLOWED_URI_REGEXP: /^https?:/i }) : esc(d.d || '');
      var src = (d.u && d.u.length) ? '<div class="src"><strong>Sources</strong><ul>' + d.u.map(function (u) { return '<li><a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(u.replace(/^https?:\/\//, '').slice(0, 70)) + '</a></li>'; }).join('') + '</ul></div>' : '';
      var fix = '<a class="fix" href="' + BASE + '/memorial.html?marker=' + p.id + '#corrections">Suggest a correction to this marker</a>';
      popup.setHTML(head + '<div class="story">' + (story || '<em>No story recorded for this marker yet.</em>') + '</div>' + src + fix + '</div>');
      var pc = popup.getElement() && popup.getElement().querySelector('.maplibregl-popup-content'); if (pc) pc.scrollTop = 0;
      if (window.__memorialClusters) window.__memorialClusters.fitPopup(popup);
    }).catch(function () { popup.setHTML(head + '<div class="story"><em>Story could not be loaded.</em></div></div>'); });
  }

  var STATE_NAMES = {AL:'Alabama',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',MX:'Mexico',OT:'Other / unassigned'};

  status('Loading the memorial\u2026');
  Promise.all([
    fetch(BASE + '/data/markers.json').then(function (r) { return r.json(); }),
    fetch(BASE + '/data/lines.geojson').then(function (r) { return r.json(); }),
    buildStyle()
  ]).then(function (res) {
    DATA = res[0]; LINES = res[1]; CATS = DATA.cats; STATES = DATA.states; REGIONS = DATA.regions; ALL = DATA.f;
    CATS.forEach(function (c) { active[c[0]] = !!c[3]; });
    buildPanel(); setupSearch();
    map = new maplibregl.Map({ container: mapEl, style: res[2], center: [-98.5, 37.5], zoom: 3.4, minZoom: 2, maxZoom: 17,
      attributionControl: { compact: false, customAttribution: 'Memorial data &copy; Eric D. Ausmus' }, cooperativeGestures: root.hasAttribute('data-cooperative') });
    window.__memorialMap = map;
    if (window.matchMedia('(min-width: 861px)').matches && mapEl.clientWidth > 700) map.jumpTo({ center: [-98.5, 37.5], zoom: 3.4, padding: { left: 300, top: 0, right: 0, bottom: 0 } });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
    map.addControl(new maplibregl.FullscreenControl(), 'top-right');
    map.on('load', function () {
      var loads = CATS.filter(function (c) { return c[2]; }).map(function (c) {
        return map.loadImage(BASE + '/assets/icons/' + c[2]).then(function (img) { map.addImage(c[0], img.data); });
      });
      Promise.all(loads).then(function () {
        map.addSource('trails', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'trails', type: 'line', source: 'trails', paint: { 'line-color': '#7b3f8f', 'line-width': 2.2, 'line-opacity': 0.8 } });
        map.addSource('markers', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'clusters', type: 'circle', source: 'markers', filter: ['has', 'point_count'],
          paint: { 'circle-color': ['step', ['get', 'point_count'], '#b8894a', 25, '#8f4a2a', 150, '#6b1e1e'],
                   'circle-radius': ['step', ['get', 'point_count'], 14, 25, 19, 150, 25, 600, 31],
                   'circle-stroke-width': 2, 'circle-stroke-color': '#fff8ea', 'circle-opacity': 0.9 } });
        map.addLayer({ id: 'cluster-count', type: 'symbol', source: 'markers', filter: ['has', 'point_count'],
          layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 12 },
          paint: { 'text-color': '#fff' } });
        map.addLayer({ id: 'points', type: 'symbol', source: 'markers', filter: ['!', ['has', 'point_count']],
          layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.75, 13, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
        map.on('click', 'clusters', function (e) {
          var f = e.features[0];
          map.getSource('markers').getClusterExpansionZoom(f.properties.cluster_id).then(function (z) { map.easeTo({ center: f.geometry.coordinates, zoom: z }); });
        });
        map.on('click', 'points', function (e) { var f = e.features[0]; openPopup(f.properties, f.geometry.coordinates.slice()); });
        map.on('click', 'trails', function (e) { var p = e.features[0].properties; openPopup({ id: p.id, n: p.n, c: 'trail', s: p.s }, e.lngLat); });
        ['clusters', 'points', 'trails'].forEach(function (l) {
          map.on('mouseenter', l, function () { map.getCanvas().style.cursor = 'pointer'; });
          map.on('mouseleave', l, function () { map.getCanvas().style.cursor = ''; });
        });
        ['clusters', 'cluster-count', 'points'].forEach(function (l) { map.setLayoutProperty(l, 'visibility', 'none'); });
        clusterView = window.MemorialClusters.create({ map: map, root: root, cats: CATS, base: BASE, open: openPopup });
        applyFilters(); status('');
        var m = new URLSearchParams(location.search).get('marker');
        if (m && root.hasAttribute('data-open-param')) { var r = ALL.find(function (x) { return String(x[0]) === m; }); if (r) { map.jumpTo({ center: [r[1], r[2]], zoom: 12 }); openPopup(featureFor(r).properties, [r[1], r[2]]); } }
        map.once('idle', function () { root.setAttribute('data-ready', '1'); });
      });
    });
  }).catch(function (err) { console.error(err); status('The map could not be loaded. Please check your connection and reload.'); });
})();
