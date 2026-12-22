/* Shared by every page but Home (pages.css): the scraps that click onto the grid, and the questions. */

/* Scraps, timers and room-keeping (window.NL) */
(function() {
  var root = document.documentElement;
  var G = 24, red = matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.NL = { G, red };
  NL.seen = function(el, f, t) {
    var o = { on: false };
    new IntersectionObserver(function(e) {
      var w = o.on;
      o.on = e[0].isIntersecting;
      if (o.on && !w && f) f();
    }, { threshold: t || 0.3 }).observe(el);
    return o;
  };
  NL.every = function(el, ms, f, stop) {
    var s = NL.seen(el);
    if (!red) setInterval(function() {
      if (s.on && !document.hidden && !(stop && stop())) f();
    }, ms);
  };
  NL.room = function(el, f) {
    var w = 0, go = function() {
      if (el.clientWidth !== w) {
        w = el.clientWidth;
        f();
      }
    };
    new ResizeObserver(go).observe(el);
    if (document.fonts) document.fonts.ready.then(function() {
      w = 0;
      go();
    });
  };
  NL.tidy = function(el, items, o) {
    o = o || {};
    var S = [], loose = true, W = 0, seen = true, raf = 0, t0 = performance.now(), snap = 0, small = false, mine = false, n0 = 0;
    function add(it, x, y) {
      var i = n0++, m = document.createElement("div");
      m.className = "mk";
      el.appendChild(m);
      var e = document.createElement("div");
      e.className = "sc" + (it.k ? " " + it.k : "");
      e.style.cssText = "--b:" + it.c[0] + ";--c:" + it.c[1];
      e.innerHTML = it.h;
      el.appendChild(e);
      var a = i * 137.5 % 360 * Math.PI / 180, s = { e, m, it, x: x || 0, y: y || 0, r: 0, vx: 0, vy: 0, vr: 0, f: i * 1.9, q: [Math.cos(a), Math.sin(a), i * 53 % 23 - 11], on: x !== void 0 };
      S.push(s);
      drag(s);
      return s;
    }
    function place() {
      W = el.clientWidth;
      small = W < (o.cols || 26) * G;
      var cols = small ? 15 : o.cols || 26, off = Math.max(0, Math.round((W - cols * G) / 2 / G) * G), h = 0;
      S.forEach(function(s) {
        var g = small ? s.it.p || s.it.d : s.it.d;
        if (s.free) g = [0, 0, g[2], g[3]];
        s.hid = small && s.it.p === null;
        s.e.style.display = s.m.style.display = s.hid ? "none" : "";
        if (s.hid) return;
        s.w = g[2] * G;
        s.h = g[3] * G;
        if (!s.free) {
          var ex = o.spread && !small ? Math.floor(W / G) - cols : 0;
          s.gx = (o.spread && !small ? 0 : off) + (g[0] + Math.round(g[0] / 33 * ex)) * G + 1;
          s.gy = g[1] * G + 1;
          if (!s.mine) {
            s.tx = s.gx;
            s.ty = s.gy;
          }
          h = Math.max(h, (g[1] + g[3]) * G);
        }
        s.e.style.width = s.w + "px";
        s.e.style.height = s.h + "px";
        s.m.style.width = s.w + 16 + "px";
        s.m.style.height = s.h + 16 + "px";
        if (!s.on) {
          s.on = 1;
          s.x = s.gx + s.q[0] * 30;
          s.y = s.gy + s.q[1] * 26;
          s.r = s.q[2];
        }
      });
      if (!o.fixed) el.style.height = h + G + "px";
      kick();
    }
    function tm(s, k) {
      return "translate(" + (s.tx - 8) + "px," + (s.ty - 8) + "px) scale(" + k + ")";
    }
    function step(now) {
      raf = 0;
      var t = (now - t0) / 1e3, go = false;
      S.forEach(function(s, j) {
        if (s.hid) return;
        var L = loose && !s.mine && !s.free;
        if (now - snap < (L ? j * 26 : j * 70)) {
          go = true;
          return;
        }
        var a = small ? 0.45 : 1, tx = s.hold ? s.hx : L ? s.gx + s.q[0] * 30 * a + Math.sin(t * 0.55 + s.f) * 6 : s.tx, ty = s.hold ? s.hy : L ? s.gy + s.q[1] * 24 * a + Math.cos(t * 0.47 + s.f) * 7 : s.ty, tr = s.hold ? 2 : L ? s.q[2] * a + Math.sin(t * 0.4 + s.f) * 2 : 0, k = s.hold ? 0.3 : L ? 0.035 : 0.16, d = s.hold ? 0.55 : L ? 0.84 : 0.66;
        s.vx = (s.vx + (tx - s.x) * k) * d;
        s.vy = (s.vy + (ty - s.y) * k) * d;
        s.vr = (s.vr + (tr - s.r) * k) * d;
        s.x += s.vx;
        s.y += s.vy;
        s.r += s.vr;
        if (red && !s.hold) {
          s.x = s.tx;
          s.y = s.ty;
          s.r = 0;
        }
        var home = !L && !s.hold && Math.abs(s.x - s.tx) + Math.abs(s.y - s.ty) < 0.6;
        if (home && Math.abs(s.vx) + Math.abs(s.vy) < 0.1) {
          s.x = s.tx;
          s.y = s.ty;
          s.r = 0;
        } else go = true;
        if (home && !s.home && !red) s.m.animate([{ opacity: 0, transform: tm(s, 1.06) }, { opacity: 0.9, transform: tm(s, 1), offset: 0.25 }, { opacity: 0, transform: tm(s, 1) }], { duration: 1100, easing: "ease-out" });
        s.home = home;
        s.e.classList.toggle("loose", L || !!s.hold);
        s.e.style.transform = "translate(" + s.x.toFixed(2) + "px," + s.y.toFixed(2) + "px) rotate(" + s.r.toFixed(2) + "deg)";
      });
      if (seen && (go || loose) && !red) raf = requestAnimationFrame(step);
    }
    function kick() {
      if (!raf) raf = requestAnimationFrame(step);
    }
    function drag(s) {
      var ox, oy;
      s.e.addEventListener("pointerdown", function(e) {
        if (e.button) return;
        s.hold = true;
        mine = true;
        ox = e.clientX - s.x;
        oy = e.clientY - s.y;
        s.hx = s.x;
        s.hy = s.y;
        s.e.setPointerCapture(e.pointerId);
        s.e.style.zIndex = 99;
        kick();
      });
      s.e.addEventListener("pointermove", function(e) {
        if (s.hold) {
          s.hx = e.clientX - ox;
          s.hy = e.clientY - oy;
          kick();
        }
      });
      function up() {
        if (!s.hold) return;
        s.hold = false;
        s.mine = true;
        s.home = false;
        s.tx = Math.max(1, Math.min(Math.round((s.hx - 1) / G) * G + 1, Math.floor((W - s.w + 8) / G) * G + 1));
        s.ty = Math.max(1, Math.min(Math.round((s.hy - 1) / G) * G + 1, Math.floor((el.clientHeight - s.h) / G) * G + 1));
        s.e.style.zIndex = ++z;
        kick();
      }
      s.e.addEventListener("pointerup", up);
      s.e.addEventListener("pointercancel", up);
    }
    var z = 20;
    function set(l) {
      if (loose === l) return;
      loose = l;
      snap = performance.now();
      kick();
    }
    items.forEach(function(i) {
      add(i);
    });
    new ResizeObserver(place).observe(el);
    place();
    new IntersectionObserver(function(e) {
      seen = e[0].isIntersecting;
      if (seen) kick();
    }).observe(el);
    if (red) loose = false;
    else {
      setTimeout(function() {
        set(false);
      }, 1500);
      setInterval(function() {
        if (seen && !mine && !document.hidden) set(!loose);
      }, 6800);
    }
    return { S, set, own: function() {
      mine = true;
      set(false);
    }, put: function(it, fx, fy, tx, ty) {
      var s = add(it, fx, fy);
      s.free = s.mine = true;
      s.on = 1;
      place();
      s.tx = Math.max(1, Math.min(Math.round((tx - 1) / G) * G + 1, Math.floor((W - s.w + 8) / G) * G + 1));
      s.ty = Math.max(1, Math.min(Math.round((ty - 1) / G) * G + 1, Math.floor((el.clientHeight - s.h) / G) * G + 1));
      s.e.style.zIndex = ++z;
      kick();
      return s;
    } };
  };
})();

/* Questions: one open at a time, and nothing under them moves */
(function() {
  var red = matchMedia("(prefers-reduced-motion: reduce)").matches;
  [].forEach.call(document.querySelectorAll(".faq"), function(f) {
    var D = [].slice.call(f.querySelectorAll("details")).map(function(d) {
      var a = document.createElement("div");
      a.className = "fa";
      while (d.children[1]) a.appendChild(d.children[1]);
      d.appendChild(a);
      if (d.open) d.classList.add("on");
      return { d, a };
    });
    function move(x, o) {
      var a = x.a, h = x.d.open ? a.getBoundingClientRect().height : 0;
      if (x.an) x.an.cancel();
      x.d.classList.toggle("on", o);
      x.d.firstElementChild.setAttribute("aria-expanded", String(o));
      if (o) x.d.open = true;
      if (red) {
        x.d.open = o;
        return;
      }
      x.an = a.animate([{ height: h + "px", opacity: o ? Math.min(1, h / 40) : 1 }, { height: (o ? a.scrollHeight : 0) + "px", opacity: o ? 1 : 0 }], { duration: 440, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
      var me = x.an;
      me.onfinish = function() {
        if (x.an !== me) return;
        x.an = null;
        if (!o) x.d.open = false;
        me.cancel();
      };
    }
    D.forEach(function(x) {
      x.d.firstElementChild.addEventListener("click", function(e) {
        e.preventDefault();
        var o = !x.d.classList.contains("on");
        D.forEach(function(y) {
          if (y !== x && y.d.classList.contains("on")) move(y, false);
        });
        move(x, o);
      });
    });
    function room() {
      var t = 0, m = 0;
      D.forEach(function(x) {
        var was = x.d.open;
        x.d.open = true;
        m = Math.max(m, x.a.scrollHeight);
        x.d.open = was;
        t += x.d.firstElementChild.offsetHeight + 1;
      });
      f.style.minHeight = Math.ceil(t + m + 8) + "px";
    }
    var w = 0;
    new ResizeObserver(function() {
      if (f.clientWidth !== w) {
        w = f.clientWidth;
        room();
      }
    }).observe(f);
    if (document.fonts) document.fonts.ready.then(room);
  });
})();
