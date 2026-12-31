/* Shared small category symbols and spider fans for the memorial map and its timeline.
   Display positions only: the stored coordinates in data/markers.json are never changed here. */
(function () {
  'use strict';
  var COLORS = {
    killing: '#8f2222', wounding: '#a6530c', captive: '#71388f', horse_theft: '#126d73',
    cattle_theft: '#686315', battle: '#303b4b', camp: '#3d6335', fort: '#315d8c',
    stage: '#56518f', treaty: '#176c4b', info: '#24668f', waymarker: '#456b2d', other: '#5d5d5d'
  };
  var FAN_ZOOM = 12;
  var SVGNS = 'http://www.w3.org/2000/svg';

  function color(c) { return COLORS[c] || '#5d5d5d'; }
  function merc(ll) {
    var lat = Math.max(-85.051128, Math.min(85.051128, ll[1]));
    var s = Math.sin(lat * Math.PI / 180);
    return [(ll[0] + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
  }
  function unmerc(x, y) {
    return [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
  }
  function label(n) {
    if (n < 1000) return String(n);
    if (n < 10000) return (Math.floor(n / 100) / 10).toString().replace(/\.0$/, '') + 'k';
    return Math.round(n / 1000) + 'k';
  }

  function create(opts) {
    var map = opts.map, root = opts.root, container = map.getCanvasContainer(), mapBox = map.getContainer();
    var cats = {}; opts.cats.forEach(function (c, i) { cats[c[0]] = { index: i, label: c[1], icon: c[2] }; });
    var cache = {};
    var overlay = document.createElement('div');
    overlay.className = 'mc-overlay';
    overlay.setAttribute('role', 'group');
    overlay.setAttribute('aria-label', 'Memorial markers');
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'mc-lines'); svg.setAttribute('aria-hidden', 'true');
    overlay.appendChild(svg);
    var canvas = document.createElement('canvas');
    canvas.className = 'mc-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    overlay.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    container.appendChild(overlay);
    var symbols = {}, lowHits = [], lowCache = null, hover = null, touchPointer = false;
    // Same colors as the category timeline video (horse and cattle theft share the horse-theft teal).
    var DOTS = { killing: '#8f2222', wounding: '#a6530c', captive: '#71388f', horse_theft: '#126d73', cattle_theft: '#126d73' };
    var keyboard = document.createElement('div');
    keyboard.className = 'mc-keyboard';
    overlay.appendChild(keyboard);

    opts.cats.forEach(function (c) {
      if (!c[2]) return;
      var im = new Image();
      im.onload = function () {
        var pad = 4, d = 2;
        var sp = document.createElement('canvas');
        sp.width = (im.naturalWidth + pad * 2) * d;
        sp.height = (im.naturalHeight + pad * 2) * d;
        var sc = sp.getContext('2d');
        sc.scale(d, d);
        // A fine contour follows the symbol itself and separates it from the terrain.
        sc.shadowColor = 'rgba(255,248,234,.95)';
        sc.shadowBlur = 3 * d;
        sc.drawImage(im, pad, pad);
        sc.shadowColor = 'rgba(40,25,15,.55)';
        sc.shadowBlur = 1.5 * d;
        sc.drawImage(im, pad, pad);
        symbols[c[0]] = { canvas: sp, w: im.naturalWidth, h: im.naturalHeight, pad: pad };
        request();
      };
      im.src = opts.base + '/assets/icons/' + c[2];
    });

    var normal = [], timeline = null, frame = null, lastRendered = [];
    var manual = null, pendingManual = null, pages = {};
    var elements = {};

    function prep(f) {
      var p = f.properties, id = p.id;
      if (!cache[id]) {
        var ll = f.geometry.coordinates, m = merc(ll);
        cache[id] = { p: p, ll: ll, x: m[0], y: m[1] };
      }
      return cache[id];
    }

    function request() {
      if (frame === null) frame = window.requestAnimationFrame(function () { frame = null; render(); });
    }

    function projection() {
      var c = map.getCenter(), m = merc([c.lng, c.lat]), p = map.project(c);
      var scale = 512 * Math.pow(2, map.getZoom());
      var b = (map.getBearing() || 0) * Math.PI / 180, co = Math.cos(b), si = Math.sin(b);
      return {
        scale: scale,
        point: function (x, y) {
          var dx = x - m[0];
          if (dx > .5) dx -= 1; else if (dx < -.5) dx += 1;
          dx *= scale;
          var dy = (y - m[1]) * scale;
          return [p.x + dx * co - dy * si, p.y + dx * si + dy * co];
        },
        inverse: function (x, y) { return map.unproject([x, y]); }
      };
    }

    function mobile() { return mapBox.clientWidth <= 600; }
    function clusterSize(n) {
      var d = 30 + 12.5 * Math.log10(Math.max(2, n)) + 3 * Math.sqrt(Math.log10(Math.max(2, n)));
      d = Math.min(76, d);
      return Math.round(d * (mobile() ? .82 : 1));
    }

    function area() {
      var w = mapBox.clientWidth, h = mapBox.clientHeight;
      var a = { left: 8, top: 8, right: w - 8, bottom: h - 8 };
      var panel = root.querySelector('.map-panel');
      if (!timeline && panel && panel.offsetParent !== null && !mobile()) {
        var mr = container.getBoundingClientRect(), pr = panel.getBoundingClientRect();
        if (pr.right > mr.left && pr.width < w / 2) a.left = Math.max(a.left, pr.right - mr.left + 8);
      }
      return a;
    }

    // Concentric rings leave the recorded location visible in the center.
    function ringLayout(n, paging) {
      var small = mobile(), size = small ? 26 : 28, step = size + 6;
      var out = [], rings = [];
      if (n === 2 && !paging) return { points: [[-step / 2 - 2, 0], [step / 2 + 2, 0]], radius: step / 2 + 2, size: size };
      var r = paging ? (small ? 48 : 52) : (n <= 5 ? 30 : 36);
      while (out.length < n) {
        var cap = Math.max(3, Math.floor(2 * Math.PI * r / step));
        var take = Math.min(cap, n - out.length);
        var start = -Math.PI / 2 + (rings.length % 2 ? Math.PI / Math.max(take, 1) : 0);
        for (var j = 0; j < take; j++) {
          var ang = start + 2 * Math.PI * j / take;
          out.push([Math.cos(ang) * r, Math.sin(ang) * r]);
        }
        rings.push(take);
        r += step;
      }
      return { points: out, radius: Math.max.apply(null, out.map(function (q) { return Math.hypot(q[0], q[1]); }).concat([0])), size: size };
    }

    function capacity() {
      var a = area();
      var maxR = Math.max(75, Math.min(a.right - a.left, a.bottom - a.top) / 2 - 24);
      var small = mobile(), step = (small ? 26 : 28) + 6;
      // Keep fans compact enough for neighboring groups to remain usable.
      maxR = Math.min(maxR, small ? 125 : 165);
      var r = small ? 48 : 52, count = 0;
      while (r <= maxR) { count += Math.max(3, Math.floor(2 * Math.PI * r / step)); r += step; }
      var plain = 0; r = 36;
      while (r <= maxR) { plain += Math.max(3, Math.floor(2 * Math.PI * r / step)); r += step; }
      return { plain: plain, paged: Math.max(6, count) };
    }

    function newGroup(it, x, y) {
      return { items: [it], sx: x, sy: y, x: x, y: y, mx: it.x, my: it.y };
    }
    function add(g, it, x, y) {
      g.items.push(it); g.sx += x; g.sy += y; g.mx += it.x; g.my += it.y;
      g.x = g.sx / g.items.length; g.y = g.sy / g.items.length;
    }
    function combine(a, b) {
      a.items = a.items.concat(b.items);
      a.sx += b.sx; a.sy += b.sy; a.mx += b.mx; a.my += b.my;
      a.x = a.sx / a.items.length; a.y = a.sy / a.items.length;
    }

    function extent(g, high, cap) {
      var n = g.items.length;
      if (n === 1) return mobile() ? 12 : 14;
      if (!high) return clusterSize(n) / 2;
      var paging = n > cap.plain;
      var count = paging ? Math.min(n, cap.paged) : n;
      // Compute outer radius without allocating every position.
      var small = mobile(), size = small ? 26 : 28, step = size + 6;
      if (count === 2 && !paging) return step / 2 + 2 + size / 2;
      var r = paging ? (small ? 48 : 52) : (count <= 5 ? 30 : 36), seen = 0;
      while (seen < count) {
        seen += Math.max(3, Math.floor(2 * Math.PI * r / step));
        if (seen >= count) break;
        r += step;
      }
      return r + size / 2;
    }

    function key(gx, gy) { return gx + ',' + gy; }

    function group(items, positions, scale, high, pr, W, H) {
      var isMobile = mobile(), z = map.getZoom();
      var dist = high ? (isMobile ? 27 : 30) : (isMobile ? (z < 6 ? 46 : 40) : (z < 6 ? 58 : 48));
      // Build in stable world-space grids so panning does not continually regroup the map.
      // First, collect very close markers into small bins.
      var bins = new Map(), binPx = Math.max(8, dist * .5);
      var levelScale = 512 * Math.pow(2, Math.floor(z));
      var ratio = scale / levelScale;
      for (var i = 0; i < items.length; i++) {
        var it = items[i], wx = it.x * levelScale, wy = it.y * levelScale;
        var k = key(Math.floor(wx / binPx), Math.floor(wy / binPx));
        var b = bins.get(k);
        if (!b) { b = { wx: wx, wy: wy, items: [it] }; bins.set(k, b); }
        else b.items.push(it);
      }
      var groups = [], grid = new Map();
      // Large bins seed clusters first, keeping major locations prominent.
      var ordered = Array.from(bins.values());
      ordered.sort(function (a, b) { return b.items.length - a.items.length; });
      ordered.forEach(function (b) {
        var x = b.wx * ratio, y = b.wy * ratio;
        var gx = Math.floor(x / dist), gy = Math.floor(y / dist), best = null, bd = dist * dist;
        for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
          var arr = grid.get(key(gx + dx, gy + dy));
          if (!arr) continue;
          for (var j = 0; j < arr.length; j++) {
            var g = arr[j], ddx = g.seedX - x, ddy = g.seedY - y, d = ddx * ddx + ddy * ddy;
            if (d <= bd) { bd = d; best = g; }
          }
        }
        for (var q = 0; q < b.items.length; q++) {
          var item = b.items[q];
          if (!best) {
            best = newGroup(item, item.x * scale, item.y * scale);
            best.seedX = item.x * scale; best.seedY = item.y * scale;
            groups.push(best);
            var kk = key(Math.floor(best.seedX / dist), Math.floor(best.seedY / dist));
            if (!grid.has(kk)) grid.set(kk, []);
            grid.get(kk).push(best);
          } else add(best, item, item.x * scale, item.y * scale);
        }
      });

      var cap = capacity();
      // Merge displayed groups that would still cover one another.
      groups.forEach(function (g) { g.ext = extent(g, high, cap); });
      for (var pass = 0; pass < (high ? 1 : 5); pass++) {
        var changed = false, hash = new Map(), cell = high ? 100 : 76;
        groups.sort(function (a, b) { return b.items.length - a.items.length; });
        var active = [];
        for (var gi = 0; gi < groups.length; gi++) {
          var g1 = groups[gi], found = null;
          var cx = Math.floor(g1.x / cell), cy = Math.floor(g1.y / cell);
          var reach = Math.ceil((g1.ext + (high ? 240 : 40)) / cell);
          if (reach > 5) reach = 5;
          var minDistBest = Infinity;
          for (var ax = -reach; ax <= reach; ax++) for (var ay = -reach; ay <= reach; ay++) {
            var list = hash.get(key(cx + ax, cy + ay));
            if (!list) continue;
            for (var li = 0; li < list.length; li++) {
              var g2 = list[li];
              var dd = Math.hypot(g1.x - g2.x, g1.y - g2.y);
              if (dd < g1.ext + g2.ext + 2 && dd < minDistBest) {
                if (!high || g1.items.length + g2.items.length <= cap.plain || g1.items.length === 1 || g2.items.length === 1) {
                  // Do not swallow an entire region into one fan.
                  if (!high || (g1.items.length === 1 && g2.items.length === 1 && dd < 27)) { found = g2; minDistBest = dd; }
                }
              }
            }
          }
          if (found) {
            combine(found, g1); found.ext = extent(found, high, cap); changed = true;
          } else {
            active.push(g1);
            var hkey = key(cx, cy);
            if (!hash.has(hkey)) hash.set(hkey, []);
            hash.get(hkey).push(g1);
          }
        }
        groups = active;
        if (!changed) break;
      }

      groups.forEach(function (g) {
        var n = g.items.length;
        var wx = g.mx / n, wy = g.my / n;
        var p = n === 1 ? pr.point(g.items[0].x, g.items[0].y) : pr.point(wx, wy);
        g.ll = n === 1 ? g.items[0].ll : unmerc(wx, wy);
        g.px = p[0]; g.py = p[1];
        g.items.sort(function (a, b) { return a.p.id - b.p.id; });
        g.id = String(g.items[0].p.id);
        g.fan = n > 1 && high;
      });
      return groups;
    }

    function place(el, x, y) {
      el.style.transform = 'translate(' + Math.round(x * 10) / 10 + 'px,' + Math.round(y * 10) / 10 + 'px) translate(-50%,-50%)';
    }

    function button(id, cls, used) {
      var el = elements[id];
      if (!el || el.tagName !== 'BUTTON') {
        el = document.createElement('button'); el.type = 'button';
        elements[id] = el; overlay.appendChild(el);
        el.addEventListener('click', function (e) {
          e.stopPropagation();
          if (el._action) el._action(e);
        });
        el.addEventListener('dblclick', function (e) { e.stopPropagation(); });
      }
      if (el.className !== cls) el.className = cls;
      used[id] = true;
      return el;
    }

    function currentYearItem(it) {
      return timeline && timeline.cur && timeline.cur[it.p.id];
    }

    function openItem(it, x, y) {
      var pr = projection(), ll = pr.inverse(x, y);
      var opener = timeline ? timeline.open : opts.open;
      var props = timeline && timeline.props[it.p.id] ? timeline.props[it.p.id] : it.p;
      opener(props, [ll.lng, ll.lat]);
    }

    function pointButton(it, x, y, used, fanned) {
      var size = mobile() ? 26 : 28;
      var el = button('p' + it.p.id, 'mc-point' + (fanned ? ' mc-fanned' : '') + (currentYearItem(it) ? ' mc-current' : ''), used);
      var c = cats[it.p.c] || {};
      var asDot = !!(timeline && timeline.dots);
      el.classList.toggle('mc-tl-dot', asDot);
      if (asDot) {
        if (el._src !== 'dot:' + it.p.c) {
          el.textContent = '';
          el._src = 'dot:' + it.p.c;
        }
        el.style.background = DOTS[it.p.c] || color(it.p.c);
        el.style.width = '12px';
        el.style.height = '12px';
        el.title = (it.p.n || '(unnamed)') + ' — ' + (c.label || '');
        el.setAttribute('aria-label', el.title);
        el.setAttribute('data-marker-id', it.p.id);
        place(el, x, y);
        el._action = function () { openItem(it, x, y); };
        return el;
      }
      el.style.background = '';
      if (el._src !== it.p.c) {
        el.textContent = '';
        if (c.icon) {
          var im = document.createElement('img');
          im.src = opts.base + '/assets/icons/' + c.icon; im.alt = ''; im.draggable = false;
          el.appendChild(im);
        }
        el._src = it.p.c;
      }
      var sym = symbols[it.p.c];
      var factor = sym ? size / Math.max(28, sym.w, sym.h) : 1;
      el.style.width = (sym ? sym.w * factor : size) + 'px';
      el.style.height = (sym ? sym.h * factor : size) + 'px';
      el.title = (it.p.n || '(unnamed)') + ' — ' + (c.label || '');
      el.setAttribute('aria-label', el.title);
      el.setAttribute('data-marker-id', it.p.id);
      place(el, x, y);
      el._action = function () { openItem(it, x, y); };
    }

    function line(fragments, a, b) {
      var l = document.createElementNS(SVGNS, 'line');
      l.setAttribute('x1', a[0]); l.setAttribute('y1', a[1]);
      l.setAttribute('x2', b[0]); l.setAttribute('y2', b[1]);
      fragments.appendChild(l);
    }

    function expand(g) {
      var z = map.getZoom();
      var minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
      g.items.forEach(function (it) {
        minx = Math.min(minx, it.x); maxx = Math.max(maxx, it.x);
        miny = Math.min(miny, it.y); maxy = Math.max(maxy, it.y);
      });
      var span = Math.hypot(maxx - minx, maxy - miny) * 512;
      var target = span > 0 ? Math.log2((mobile() ? 150 : 210) / span) : 17;
      var center = unmerc((minx + maxx) / 2, (miny + maxy) / 2);
      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (z >= FAN_ZOOM) {
        manual = g.items.slice();
        map.easeTo({ center: g.ll, zoom: z, duration: reduced ? 0 : 350 });
        request();
        return;
      }
      if (target >= FAN_ZOOM - .25) {
        target = Math.max(FAN_ZOOM, Math.min(13, target));
      } else {
        target = Math.max(z + 1.5, Math.min(target, z + 4));
        target = Math.min(FAN_ZOOM, target);
      }
      target = Math.max(target, Math.min(17, z + 1));
      var chosen = target >= FAN_ZOOM ? g.items.slice() : null;
      map.easeTo({ center: center, zoom: target, duration: reduced ? 0 : 650 });
      if (chosen) {
        pendingManual = chosen;
      }
    }

    function iconScale(z) {
      if (z <= 3) return mobile() ? .46 : .6;
      if (z < 6) {
        var a = mobile() ? .46 : .6, b = mobile() ? .58 : .68;
        return a + (b - a) * (z - 3) / 3;
      }
      if (z < 9) {
        var c = mobile() ? .58 : .68;
        return c + (.78 - c) * (z - 6) / 3;
      }
      return Math.min(1, .78 + .22 * (z - 9) / 4);
    }

    // Thin only markers that nearly cover one another. Separate categories remain visible,
    // and every displayed symbol sits at the recorded location of one of its markers.
    function lowGroups(source, z) {
      var level = Math.floor(z * 2) / 2, small = mobile();
      if (lowCache && lowCache.source === source && lowCache.level === level && lowCache.small === small) return lowCache.groups;
      var levelScale = 512 * Math.pow(2, level);
      var dist = (small ? 12 : 15) + Math.max(0, Math.min(6, (level - 3) * .65));
      var bins = new Map(), groups = [], totals = {};
      for (var i = 0; i < source.length; i++) {
        var it = source[i];
        var gx = Math.floor(it.x * levelScale / dist), gy = Math.floor(it.y * levelScale / dist);
        var k = gx + ',' + gy;
        totals[it.p.c] = (totals[it.p.c] || 0) + 1;
        var g = bins.get(k);
        if (!g) {
          g = { items: [it], anchor: it, x: it.x, y: it.y, ll: it.ll, category: it.p.c, gx: gx, gy: gy };
          bins.set(k, g); groups.push(g);
        } else {
          g.items.push(it);
          if (it.p.c !== g.category) g.mixed = true;
        }
      }

      // Mixed locations show one of the categories present. Rotate among the categories
      // so less common incident types remain visible without covering the whole map.
      var represented = {}, desired = {};
      Object.keys(totals).forEach(function (c) { desired[c] = Math.sqrt(totals[c]); represented[c] = 0; });
      groups.forEach(function (g) {
        if (!g.mixed) { represented[g.category]++; return; }
        g.counts = {}; g.anchors = {};
        g.items.forEach(function (it) {
          g.counts[it.p.c] = (g.counts[it.p.c] || 0) + 1;
          if (!g.anchors[it.p.c]) g.anchors[it.p.c] = it;
        });
      });
      var mixed = groups.filter(function (g) { return g.mixed; });
      // Frequencies should reflect displayed area; initialize with a modest baseline.
      var shown = {};
      Object.keys(totals).forEach(function (c) { shown[c] = 0; });
      function assign(g, c) {
        var it = g.anchors[c];
        g.category = c; g.anchor = it; g.x = it.x; g.y = it.y; g.ll = it.ll;
      }
      mixed.forEach(function (g) {
        var best = null, bestScore = -1;
        Object.keys(g.counts).forEach(function (c) {
          var h = Math.sin(g.gx * 127.1 + g.gy * 311.7 + (cats[c] ? cats[c].index : 0) * 74.7) * 43758.5453;
          var jitter = .65 + .7 * (h - Math.floor(h));
          var score = Math.sqrt(g.counts[c] / g.items.length) * Math.pow(desired[c], .65) /
            Math.pow(shown[c] + represented[c] * .35 + 1, .65) * jitter;
          if (score > bestScore) { bestScore = score; best = c; }
        });
        assign(g, best); shown[best]++;
      });
      // Ensure every enabled category has at least one visible symbol.
      Object.keys(totals).forEach(function (c) {
        if (represented[c] || shown[c]) return;
        var counts = {};
        groups.forEach(function (g) { counts[g.category] = (counts[g.category] || 0) + 1; });
        var candidate = mixed.find(function (g) { return g.counts[c] && counts[g.category] > 1; });
        if (candidate) { shown[candidate.category]--; assign(candidate, c); shown[c]++; }
      });

      groups.sort(function (a, b) {
        return (totals[b.category] - totals[a.category]) || (b.items.length - a.items.length);
      });
      lowCache = { source: source, level: level, small: small, groups: groups };
      return groups;
    }

    function describe(g) {
      var c = cats[g.category] || {};
      if (g.items.length === 1) return (g.anchor.p.n || '(unnamed)') + ' — ' + (c.label || '');
      var desc = c.label || g.category || '';
      if (g.mixed) {
        desc = Object.keys(g.counts).sort(function (a, b) { return g.counts[b] - g.counts[a]; })
          .map(function (key) { return g.counts[key].toLocaleString() + ' ' + (cats[key] ? cats[key].label : key); }).join(', ');
      }
      return g.items.length.toLocaleString() + ' markers: ' + desc + '. Select to expand.';
    }

    function activateLow(g) {
      if (g.items.length === 1) {
        var opener = timeline ? timeline.open : opts.open;
        var props = timeline && timeline.props[g.anchor.p.id] ? timeline.props[g.anchor.p.id] : g.anchor.p;
        opener(props, g.ll.slice());
      } else {
        g.px = projection().point(g.x, g.y)[0];
        g.py = projection().point(g.x, g.y)[1];
        expand(g);
      }
    }

    function clearLow() {
      lowHits = [];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      keyboard.replaceChildren();
      if (hover) {
        hover = null;
        map.getCanvas().style.cursor = '';
        map.getCanvas().removeAttribute('title');
      }
    }

    function renderLow(source, pr, z, W, H) {
      var started = performance.now();
      var groups = lowGroups(source, z);
      var dpr = Math.min(window.devicePixelRatio || 1, 3);
      var cw = Math.round(W * dpr), ch = Math.round(H * dpr);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      Object.keys(elements).forEach(function (id) { elements[id].remove(); delete elements[id]; });
      if (svg.firstChild) svg.replaceChildren();

      var center = map.getCenter(), cm = merc([center.lng, center.lat]), cp = map.project(center);
      var bearing = (map.getBearing() || 0) * Math.PI / 180;
      var co = Math.cos(bearing), si = Math.sin(bearing), scale = pr.scale;
      var k = iconScale(z), hits = [], rendered = [];
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i], dx = g.x - cm[0];
        if (dx > .5) dx -= 1; else if (dx < -.5) dx += 1;
        dx *= scale;
        var dy = (g.y - cm[1]) * scale;
        var x = cp.x + dx * co - dy * si, y = cp.y + dx * si + dy * co;
        if (x < -24 || y < -24 || x > W + 24 || y > H + 24) continue;
        var sym = symbols[g.category];
        var w = sym ? sym.w * k : 16, h = sym ? sym.h * k : 16;
        if (timeline && timeline.dots) {
          // Timeline playback: small color-coded dots, as in the category timeline video. Never large circles.
          var dn = g.items.length;
          var radius = 3.1 + (dn > 1 ? 1.05 * Math.log(Math.min(dn, 40)) : 0);
          if (mobile()) radius *= 0.92;
          var dcol = DOTS[g.category] || color(g.category);
          ctx.beginPath(); ctx.arc(x, y, radius + 1.35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(18,13,9,.5)'; ctx.fill();
          ctx.beginPath(); ctx.arc(x, y, radius + 0.85, 0, Math.PI * 2);
          ctx.fillStyle = '#f7eed8'; ctx.fill();
          ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = dcol; ctx.fill();
          w = h = (radius + 1.35) * 2;
        } else if (sym) {
          var pad = sym.pad * k;
          ctx.drawImage(sym.canvas, x - w / 2 - pad, y - h / 2 - pad, w + 2 * pad, h + 2 * pad);
        } else {
          ctx.fillStyle = color(g.category);
          ctx.fillRect(x - 5, y - 5, 10, 10);
        }
        var current = false;
        if (timeline) {
          for (var j = 0; j < g.items.length; j++) {
            if (currentYearItem(g.items[j])) { current = true; break; }
          }
        }
        if (current) {
          ctx.fillStyle = '#f0bd42'; ctx.strokeStyle = '#4d3524'; ctx.lineWidth = .8;
          ctx.beginPath();
          ctx.moveTo(x, y - h / 2 - 5);
          ctx.lineTo(x + 3, y - h / 2 - 2);
          ctx.lineTo(x, y - h / 2 + 1);
          ctx.lineTo(x - 3, y - h / 2 - 2);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        var hit = { g: g, x: x, y: y, w: w, h: h };
        hits.push(hit);
        rendered.push(hit);
      }
      lowHits = hits;
      lastRendered = rendered.map(function (hit) {
        var g = hit.g;
        return { type: g.items.length === 1 ? 'point' : 'group', count: g.items.length,
          ids: g.items.length === 1 ? [g.anchor.p.id] : undefined,
          x: hit.x, y: hit.y, category: g.category, size: Math.max(hit.w, hit.h) };
      });
      keyboard.replaceChildren();
      if (keyboardActive) buildKeyboard();
      lastLowMs = performance.now() - started;
    }

    // Keep keyboard access without maintaining thousands of hidden marker buttons.
    var keyboardActive = false, keyboardStart = document.createElement('button'), lastLowMs = 0;
    keyboardStart.type = 'button';
    keyboardStart.className = 'mc-keyboard-start';
    keyboardStart.textContent = 'Browse visible memorial symbols';
    overlay.insertBefore(keyboardStart, keyboard);
    function buildKeyboard() {
      keyboard.replaceChildren();
      lowHits.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; }).forEach(function (hit) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'mc-keyboard-item';
        b.textContent = describe(hit.g);
        place(b, hit.x, hit.y);
        b.addEventListener('click', function (e) {
          e.stopPropagation(); keyboardActive = false; keyboard.replaceChildren(); activateLow(hit.g);
        });
        keyboard.appendChild(b);
      });
    }
    keyboardStart.addEventListener('click', function (e) {
      e.stopPropagation(); keyboardActive = true; buildKeyboard();
      if (keyboard.firstChild) keyboard.firstChild.focus({ preventScroll: true });
    });
    keyboard.addEventListener('focusout', function (e) {
      if (!keyboard.contains(e.relatedTarget)) {
        keyboardActive = false;
        setTimeout(function () { if (!keyboardActive) keyboard.replaceChildren(); }, 0);
      }
    });

    function hitTest(e, touch) {
      if (!lowHits.length) return null;
      var rect = container.getBoundingClientRect();
      var x = e.clientX - rect.left, y = e.clientY - rect.top;
      var best = null, score = Infinity;
      for (var i = lowHits.length - 1; i >= 0; i--) {
        var h = lowHits[i], dx = Math.abs(x - h.x), dy = Math.abs(y - h.y);
        var rx = Math.max(h.w / 2 + 1, touch ? 12 : 8);
        var ry = Math.max(h.h / 2 + 1, touch ? 12 : 8);
        if (dx > rx || dy > ry) continue;
        // Prefer the symbol whose center is closest to the pointer.
        var d = Math.pow(dx / rx, 2) + Math.pow(dy / ry, 2);
        if (d < score) { score = d; best = h; }
      }
      return best;
    }
    var mapCanvas = map.getCanvas();
    mapCanvas.addEventListener('pointerdown', function (e) { touchPointer = e.pointerType === 'touch'; }, true);
    container.addEventListener('click', function (e) {
      if (e.target !== mapCanvas) return;
      var h = hitTest(e, touchPointer && e.pointerType !== 'mouse');
      if (!h) return;
      e.stopPropagation(); e.preventDefault();
      activateLow(h.g);
    }, true);
    container.addEventListener('dblclick', function (e) {
      if (e.target === mapCanvas && hitTest(e, false)) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    mapCanvas.addEventListener('mousemove', function (e) {
      var h = hitTest(e, false);
      if (h) {
        hover = h;
        mapCanvas.style.cursor = 'pointer';
        var title = describe(h.g);
        if (mapCanvas.getAttribute('title') !== title) mapCanvas.setAttribute('title', title);
      } else if (hover) {
        hover = null; mapCanvas.style.cursor = ''; mapCanvas.removeAttribute('title');
      }
    });
    mapCanvas.addEventListener('mouseleave', function () {
      if (hover) { hover = null; mapCanvas.style.cursor = ''; mapCanvas.removeAttribute('title'); }
    });

    function render() {
      var W = mapBox.clientWidth, H = mapBox.clientHeight;
      if (!W || !H) return;
      var pr = projection(), z = map.getZoom(), high = z >= FAN_ZOOM;
      var source = timeline ? timeline.items : normal;
      keyboardStart.hidden = high;
      if (!high) { renderLow(source, pr, z, W, H); return; }
      if (lowHits.length || keyboard.firstChild) clearLow();
      var visible = [];
      var margin = high ? 80 : 100;
      for (var i = 0; i < source.length; i++) {
        var it = source[i], p = pr.point(it.x, it.y);
        if (p[0] >= -margin && p[0] <= W + margin && p[1] >= -margin && p[1] <= H + margin) visible.push(it);
      }

      if (manual) {
        var manualSet = new Set(manual);
        var still = source.filter(function (it) { return manualSet.has(it); });
        if (still.length < 2) manual = null;
      }
      var groups = group(visible, null, pr.scale, high, pr, W, H);
      var used = {}, frag = document.createDocumentFragment(), rendered = [];
      var cap = capacity(), a = area();

      if (high) {
        // Open fans around the center first. Nearby groups that would collide are joined into
        // the same paginated fan, so every entry remains reachable without covering another.
        var centerPt = map.project(map.getCenter());
        var manualIds = manual ? new Set(manual.map(function (it) { return it.p.id; })) : null;
        groups.forEach(function (g) {
          g.ox = 0; g.oy = 0;
          g.priority = Math.hypot(g.px - centerPt.x, g.py - centerPt.y) / (1 + Math.log2(g.items.length));
          if (manualIds && g.items.some(function (it) { return manualIds.has(it.p.id); })) g.priority -= 100000;
          if (g.items.length === 1) g.priority += 10000;
        });
        groups.sort(function (x, y) { return x.priority - y.priority; });

        function fit(g) {
          var rr = extent(g, true, cap);
          var x = g.px, y = g.py;
          if (g.items.length > 1 && g.px >= a.left && g.px <= a.right && g.py >= a.top && g.py <= a.bottom) {
            if (a.right - a.left >= 2 * rr) x = Math.max(a.left + rr, Math.min(a.right - rr, x));
            if (a.bottom - a.top >= 2 * rr) y = Math.max(a.top + rr, Math.min(a.bottom - rr, y));
          }
          g.fx = x; g.fy = y; g.ext = rr;
        }

        var remaining = groups.slice(), placed = [];
        while (remaining.length) {
          var g = remaining.shift();
          fit(g);
          if (g.items.length > 1) {
            var merged = true, rounds = 0;
            while (merged && rounds < 4) {
              merged = false; rounds++;
              for (var j = remaining.length - 1; j >= 0; j--) {
                var other = remaining[j];
                var otherSize = other.items.length === 1 ? 14 : Math.min(extent(other, true, cap), 45);
                var distance = Math.hypot(other.px - g.fx, other.py - g.fy);
                if (distance < g.ext + otherSize) {
                  // Keep the original anchor of this fan while absorbing nearby overlapping entries.
                  var ax = g.px, ay = g.py, all = g.ll;
                  g.items = g.items.concat(other.items);
                  remaining.splice(j, 1);
                  g.px = ax; g.py = ay; g.ll = all;
                  merged = true;
                }
              }
              if (merged) fit(g);
            }
          }
          g.items.sort(function (x, y) { return x.p.id - y.p.id; });
          g.id = String(g.items[0].p.id);
          g.fan = g.items.length > 1;
          g.ox = g.fx - g.px; g.oy = g.fy - g.py;
          placed.push(g);
        }
        groups = placed;

        // Move any remaining colliding groups apart, keeping the priority fan anchored.
        if (groups.length < 300) {
          for (var iter = 0; iter < 30; iter++) {
            var moved = false;
            for (var u = 0; u < groups.length; u++) for (var v = u + 1; v < groups.length; v++) {
              var A = groups[u], B = groups[v];
              var dx = (B.px + B.ox) - (A.px + A.ox), dy = (B.py + B.oy) - (A.py + A.oy);
              var min = A.ext + B.ext + 2;
              if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
              var d = Math.hypot(dx, dy);
              if (d >= min) continue;
              if (d < .01) { dx = 1; dy = 0; d = 1; }
              var push = min - d;
              var wa = A.fan && !B.fan ? .15 : .5;
              A.ox -= dx / d * push * wa; A.oy -= dy / d * push * wa;
              B.ox += dx / d * push * (1 - wa); B.oy += dy / d * push * (1 - wa);
              moved = true;
            }
            if (!moved) break;
          }
          // Returning fans to the viewport prevents clipping at the edges.
          groups.forEach(function (g) {
            if (!g.fan || g.px < a.left || g.px > a.right || g.py < a.top || g.py > a.bottom) return;
            var rr = g.ext;
            if (a.right-a.left >= 2*rr) g.ox = Math.max(a.left+rr,Math.min(a.right-rr,g.px+g.ox))-g.px;
            if (a.bottom-a.top >= 2*rr) g.oy = Math.max(a.top+rr,Math.min(a.bottom-rr,g.py+g.oy))-g.py;
          });
        }
      }

      // Larger bubbles are drawn later at low zoom so the largest events remain prominent.
      groups.sort(function (g1, g2) { return g1.items.length - g2.items.length; });

      groups.forEach(function (g) {
        var n = g.items.length, x = g.px + (g.ox || 0), y = g.py + (g.oy || 0);
        if (n === 1) {
          pointButton(g.items[0], x, y, used, false);
          rendered.push({ type: 'point', count: 1, ids: [g.items[0].p.id], x: x, y: y });
          return;
        }
        var counts = {}, current = false;
        g.items.forEach(function (it) { counts[it.p.c] = (counts[it.p.c] || 0) + 1; if (currentYearItem(it)) current = true; });
        var parts = Object.keys(counts).sort(function (c1, c2) { return counts[c2] - counts[c1] || cats[c1].index - cats[c2].index; });
        var dominant = parts[0];
        var desc = parts.map(function (c) { return counts[c].toLocaleString() + ' ' + (cats[c] ? cats[c].label : c); }).join(', ');

        if (g.fan) {
          var paging = n > cap.plain;
          var per = paging ? cap.paged : n;
          var pageCount = Math.ceil(n / per);
          var page = Math.min(pages[g.id] || 0, pageCount - 1);
          var shown = g.items.slice(page * per, (page + 1) * per);
          var lay = ringLayout(shown.length, paging);
          // If the recorded point is on screen, bring the fan inside the usable map area.
          if (g.px >= a.left && g.px <= a.right && g.py >= a.top && g.py <= a.bottom) {
            var rr = lay.radius + lay.size / 2 + 3;
            if (a.right - a.left >= 2 * rr) x = Math.max(a.left + rr, Math.min(a.right - rr, x));
            if (a.bottom - a.top >= 2 * rr) y = Math.max(a.top + rr, Math.min(a.bottom - rr, y));
          }
          shown.forEach(function (it, j) {
            var fx = x + lay.points[j][0], fy = y + lay.points[j][1];
            line(frag, [g.px, g.py], [fx, fy]);
            pointButton(it, fx, fy, used, true);
          });
          var dot = document.createElementNS(SVGNS, 'circle');
          dot.setAttribute('cx', g.px); dot.setAttribute('cy', g.py); dot.setAttribute('r', 4);
          dot.setAttribute('class', 'mc-origin'); frag.appendChild(dot);

          if (paging) {
            var pe = button('g' + g.id, 'mc-pager' + (current ? ' mc-current' : ''), used);
            pe.style.background = color(dominant);
            pe.textContent = (page + 1) + '/' + pageCount + ' ›';
            pe.title = n.toLocaleString() + ' markers at this location. Showing ' + (page * per + 1) + '–' + Math.min(n, (page + 1) * per) + '. Click for more.';
            pe.setAttribute('aria-label', pe.title);
            place(pe, x, y);
            pe._action = function () { pages[g.id] = (page + 1) % pageCount; request(); };
          }
          rendered.push({ type: 'fan', count: n, shown: shown.map(function (it) { return it.p.id; }), x: x, y: y, page: page, pages: pageCount });
          return;
        }

      });

      Object.keys(elements).forEach(function (id) {
        if (!used[id]) { elements[id].remove(); delete elements[id]; }
      });
      svg.replaceChildren(frag);
      lastRendered = rendered;
    }

    var startCenter = null;
    function onManualClose() { if (manual) { manual = null; request(); } }
    map.on('move', request);
    map.on('moveend', function () {
      if (pendingManual) { manual = pendingManual; pendingManual = null; request(); }
      else request();
    });
    map.on('resize', request);
    map.on('dragstart', onManualClose);
    map.on('zoomstart', function (e) { if (e.originalEvent) onManualClose(); });
    container.addEventListener('click', function (e) {
      if (e.target === map.getCanvas()) onManualClose();
    });

    // Build the same category key on both map pages.
    var keys = root.querySelectorAll('.cluster-key');
    keys.forEach(function (k) {
      k.textContent = '';
      var intro = document.createElement('div');
      intro.textContent = 'Each symbol shows the type of incident. When zoomed out, one small symbol may represent nearby incidents of the same type. Select a symbol or zoom in to separate them. Close-up, overlapping markers fan out around their recorded location.';
      k.appendChild(intro);
      opts.cats.forEach(function (c) {
        if (!c[2]) return;
        var item = document.createElement('span');
        item.className = 'mc-legend-item';
        var im = document.createElement('img');
        im.src = opts.base + '/assets/icons/' + c[2]; im.alt = '';
        item.appendChild(im); item.appendChild(document.createTextNode(c[1]));
        k.appendChild(item);
      });
    });

    function fitPopup(pop, retry) {
      if (!pop) return;
      window.requestAnimationFrame(function () {
        var el = pop.getElement();
        if (!el || !pop.isOpen()) return;
        var box = map.getContainer().getBoundingClientRect();
        var content = el.querySelector('.maplibregl-popup-content');
        var a = area();
        var left = box.left + a.left, right = box.right - 8;
        var top = box.top + 8, bottom = box.bottom - 8;

        [root.querySelector('.map-panel'), root.querySelector('.tl-launch')].forEach(function (control) {
          if (!control || control.hidden || control.offsetParent === null) return;
          var cr = control.getBoundingClientRect();
          if (mobile() && cr.height) top = Math.max(top, cr.bottom + 6);
        });
        root.querySelectorAll('.maplibregl-ctrl-bottom-left, .maplibregl-ctrl-bottom-right').forEach(function (c) {
          var cr = c.getBoundingClientRect();
          if (cr.height && cr.top > box.top + box.height / 2) bottom = Math.min(bottom, cr.top - 6);
        });
        if (mobile()) {
          // Leave the right-hand navigation controls unobstructed.
          right = box.right - 48;
          el.style.maxWidth = Math.max(200, right - left) + 'px';
          if (content) {
            content.style.maxHeight = Math.max(140, bottom - top - 16) + 'px';
          }
        } else if (content) {
          var r0 = el.getBoundingClientRect();
          if (r0.top < box.top + 155 && r0.right > box.right - 50) right = box.right - 50;
        }

        var r = el.getBoundingClientRect(), dx = 0, dy = 0;
        if (r.width > right - left) dx = (left + right) / 2 - (r.left + r.right) / 2;
        else if (r.left < left) dx = left - r.left;
        else if (r.right > right) dx = right - r.right;
        if (r.height > bottom - top) dy = top - r.top;
        else if (r.top < top) dy = top - r.top;
        else if (r.bottom > bottom) dy = bottom - r.bottom;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) map.panBy([-dx, -dy], { duration: 0 });
      });
    }

    var api = {
      fitPopup: fitPopup,
      setNormal: function (features) { normal = features.map(prep); request(); },
      setTimeline: function (features, open, dots) {
        var items = [], cur = {}, props = {};
        for (var i = 0; i < features.length; i++) {
          var f = features[i];
          if (f._on) { items.push(prep(f)); props[f.properties.id] = f.properties; if (f._cur) cur[f.properties.id] = true; }
        }
        timeline = { items: items, cur: cur, props: props, open: open, dots: !!dots };
        request();
      },
      exitTimeline: function () { timeline = null; manual = null; pendingManual = null; pages = {}; request(); },
      refresh: request, debug: function () { return { zoom: map.getZoom(), timeline: !!timeline, groups: lastRendered, lowRenderMs: lastLowMs }; }
    };
    window.__memorialClusters = api;
    request();
    return api;
  }
  window.MemorialClusters = { create: create, colors: COLORS };
})();
