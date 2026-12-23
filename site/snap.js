/* Home's moving parts (snap.css). Each block stands alone: no library, nothing fetched. */

/* 02 the page that turns over */
(function() {
  var box = document.getElementById("turn"), cv = document.getElementById("turnc");
  if (!box) return;
  var gl = cv.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) return;
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, TW = 768, TH = 1e3, word = "";
  var N = window.NL_SHEETS || [
    { bg: "#f6eddd", ink: "#2f2119", f: "Fraunces", p: "l", l: "Journal › Tuesday", t: "Tuesday", r: ["Handed in the *first draft*.", "Twelve pages, two days early.", "", "Still need to ==check my sources==.", "Who wrote them, when, and why?", "", "x Explain it out loud to Mia", "o Return the library books"], hl: "#f3cf8f" },
    { bg: "#dfe5ea", ink: "#33465c", f: "Geist", p: "g", l: "Research › Sleep", t: "Sleep and memory", r: ["Does a short nap help", "as much as a full night?", "", "o Ask about dreams"] },
    { bg: "#e3e8dc", ink: "#3b4f3e", f: "Geist", p: "d", l: "Garden › March", t: "Garden log", r: ["Tomatoes in, finally."] },
    { bg: "#efdfd2", ink: "#5a3d2c", f: "Fraunces", p: "n", l: "Recipes", t: "Gran’s lasagne", r: [] },
    { bg: "#e9e4ee", ink: "#4a4058", f: "Fraunces", p: "l", l: "Songs", t: "Verse two", r: [] },
    { bg: "#efe9dc", ink: "#4a4234", f: "Geist", p: "n", l: "Trips", t: "Lisbon", r: [] }
  ];
  function face(c, n, back) {
    var x = c.getContext("2d"), G = 54, m = 70, i2, y;
    x.fillStyle = n.bg;
    x.fillRect(0, 0, TW, TH);
    x.fillStyle = n.ink;
    if (!back) {
      x.globalAlpha = 0.15;
      if (n.p === "l" || n.p === "g") for (y = G * 3 - 6; y < TH; y += G) x.fillRect(0, y, TW, 2);
      if (n.p === "g") for (i2 = m - 14; i2 < TW; i2 += G) x.fillRect(i2, 0, 2, TH);
      if (n.p === "d") for (y = G * 2 - 6; y < TH; y += G) for (i2 = m - 14; i2 < TW; i2 += G) {
        x.beginPath();
        x.arc(i2, y, 3.4, 0, 7);
        x.fill();
      }
    }
    for (i2 = 0; i2 < 4200; i2++) {
      x.globalAlpha = 0.022;
      x.fillStyle = i2 % 2 ? "#fff" : "#000";
      x.fillRect(Math.random() * TW, Math.random() * TH, 1 + Math.random() * 7, 1.3);
    }
    x.globalAlpha = 1;
    x.fillStyle = n.ink;
    var B = function(k) {
      return G * (3 + k) - 6 - 15;
    }, t = n === N[0] && word || n.t;
    if (back) {
      x.font = '500 25px "Geist Mono"';
      x.globalAlpha = 0.6;
      x.fillText(("Journal/" + t.replace(/[<>:"\/\\|?*#]/g, "-")).slice(0, 38) + ".md", m, B(-1));
      x.globalAlpha = 1;
      y = 1;
      x.font = '500 27px "Geist Mono"';
      ["# " + t, ""].concat(n.r.map(function(r) {
        return r.replace(/\*(.+?)\*/, "**$1**").replace(/==(.+?)==/, '<mark class="hl-amber">$1</mark>').replace(/^x /, "- [x] ").replace(/^o /, "- [ ] ");
      })).forEach(function(l2) {
        while (l2.length > 38) {
          var k = l2.lastIndexOf(" ", 38);
          if (k < 4) k = 38;
          x.fillText(l2.slice(0, k), m, B(y++));
          l2 = l2.slice(k + 1);
        }
        x.fillText(l2, m, B(y++));
      });
      return;
    }
    x.globalAlpha = 0.62;
    x.font = "500 23px Geist";
    x.fillText(n === N[0] && word ? "Journal › " + word : n.l, m, B(-1), TW - 2 * m);
    x.globalAlpha = 1;
    var s = 70;
    x.font = "600 " + s + "px " + n.f;
    while (x.measureText(t).width > TW - 2 * m && s > 34) {
      s -= 2;
      x.font = "600 " + s + "px " + n.f;
    }
    x.fillText(t, m, B(1) + 4);
    y = 3;
    var body = (n.f === "Fraunces" ? "400 33px " : "500 30px ") + n.f, bold = body.replace(/^\d+/, "700");
    n.r.forEach(function(r) {
      var X = m, q2 = r;
      if (/^[xo] /.test(r)) {
        x.lineWidth = 2.6;
        x.strokeStyle = n.ink;
        x.strokeRect(m + 1, B(y) - 23, 25, 25);
        if (r[0] === "x") {
          x.beginPath();
          x.moveTo(m + 7, B(y) - 11);
          x.lineTo(m + 12, B(y) - 5);
          x.lineTo(m + 21, B(y) - 17);
          x.stroke();
          x.globalAlpha = 0.55;
        }
        q2 = r.slice(2);
        X = m + 44;
      }
      q2.split(/(\*[^*]+\*|==[^=]+==)/).forEach(function(k) {
        if (!k) return;
        var h = /^==/.test(k), b = /^\*/.test(k);
        k = k.replace(/^(\*|==)|(\*|==)$/g, "");
        x.font = b ? bold : body;
        var w = x.measureText(k).width;
        if (h) {
          x.fillStyle = n.hl || "rgba(255,255,255,.3)";
          x.fillRect(X - 4, B(y) - 29, w + 8, 40);
          x.fillStyle = n.ink;
        }
        x.fillText(k, X, B(y));
        X += w;
      });
      x.globalAlpha = 1;
      y++;
    });
  }
  var VS = "#version 300 es\nin vec2 a;uniform vec3 P;uniform vec2 S;uniform float Y,C,Rz,As,Sh;out vec2 v;out vec3 n,w;const float F=2.9;vec3 bend(vec2 p){float d=p.x*.86+p.y*.5;float z=C*(.30*d*d+.10*sin(d*2.2));return vec3(p.x-C*C*.05*d*d*d,p.y,z);}vec3 rot(vec3 q){float c=cos(Y),s=sin(Y);q=vec3(c*q.x+s*q.z,q.y,-s*q.x+c*q.z);c=cos(Rz);s=sin(Rz);return vec3(c*q.x-s*q.y,s*q.x+c*q.y,q.z);}void main(){vec2 p=(a-.5)*S*(1.+Sh*.30);vec3 b=bend(p);if(Sh>.5)b.z=0.;float e=.01;n=rot(normalize(cross(bend(p+vec2(e,0))-b,bend(p+vec2(0,e))-b)));w=rot(b)+P;v=vec2(a.x,1.-a.y);float z=10.-w.z;gl_Position=vec4(w.x*F/As,w.y*F,z*1.2222-6.6667,z);}";
  var FS = "#version 300 es\nprecision highp float;in vec2 v;in vec3 n,w;uniform sampler2D A,B;uniform float Sh,Al;out vec4 o;void main(){if(Sh>.5){vec2 q=abs(v-.5)*2.;float d=(1.-smoothstep(.45,1.,q.x))*(1.-smoothstep(.45,1.,q.y));o=vec4(0,0,0,d*Al);return;}bool f=gl_FrontFacing;vec3 c=f?texture(A,v).rgb:texture(B,vec2(1.-v.x,v.y)).rgb;vec3 N=normalize(n)*(f?1.:-1.);float d=dot(N,normalize(vec3(-.42,.6,.86)));float k=min(.52+.62*max(d,0.)+.08*max(-d,0.),1.02);o=vec4(c*k,1.);}";
  function sh(t, s) {
    var x = gl.createShader(t);
    gl.shaderSource(x, s);
    gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x));
    return x;
  }
  var p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(p);
  gl.useProgram(p);
  var M = 40, V = [], I = [], i, j;
  for (j = 0; j <= M; j++) for (i = 0; i <= M; i++) V.push(i / M, j / M);
  for (j = 0; j < M; j++) for (i = 0; i < M; i++) {
    var q = j * (M + 1) + i;
    I.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW);
  var l = gl.getAttribLocation(p, "a");
  gl.enableVertexAttribArray(l);
  gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  var U = {};
  ["P", "S", "Y", "C", "Rz", "As", "Sh", "A", "B", "Al"].forEach(function(k) {
    U[k] = gl.getUniformLocation(p, k);
  });
  gl.uniform1i(U.A, 0);
  gl.uniform1i(U.B, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  function tex(c, t) {
    t = t || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    var x = gl.getExtension("EXT_texture_filter_anisotropic");
    if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  var T = [], turn = 0, from = 0, to = 0, t0 = 0, raf = 0, W = 1, Hh = 1, ready = false;
  function draw(now) {
    raf = 0;
    if (!ready) return;
    var k = to === from ? 1 : Math.min(1, (now - t0) / 1500), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    turn = from + (to - from) * e;
    var as = W / Hh, f = (turn % 1 + 1) % 1, b = Math.sin(Math.PI * f), h = 5.75 / 1.48, w = h * TW / TH, lim = 2 * (10 / 2.9) * as * 0.92 / 1.28;
    if (w > lim) {
      h *= lim / w;
      w = lim;
    }
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(U.As, as);
    gl.uniform2f(U.S, w, h);
    for (var s = N.length - 1; s >= 0; s--) {
      var top = s === 0, z = top ? 0.02 + b * (w * 0.5 + 0.22) : -s * 0.05, rz = top ? 0 : [0, -0.052, 0.075, -0.105, 0.032, 0.13][s], x = top ? -b * 0.35 : [0, -0.1, 0.13, -0.04, 0.2, -0.16][s], y = top ? b * 0.12 : [0, 0.05, -0.03, -0.09, 0.1, -0.05][s];
      gl.uniform3f(U.P, x + 0.05 + b * (top ? 0.1 : 0), y - 0.17 - (top ? b * 0.3 : 0), top ? -5e-3 : z - 0.02);
      gl.uniform1f(U.Y, 0);
      gl.uniform1f(U.C, 0);
      gl.uniform1f(U.Rz, rz);
      gl.uniform1f(U.Sh, 1);
      gl.uniform1f(U.Al, (top ? 0.24 + 0.1 * b : 0.13) * (light() ? 0.55 : 1));
      gl.depthMask(false);
      gl.drawElements(gl.TRIANGLES, I.length, gl.UNSIGNED_SHORT, 0);
      gl.depthMask(true);
      gl.uniform1f(U.Sh, 0);
      gl.uniform3f(U.P, x, y, z);
      gl.uniform1f(U.Y, top ? Math.PI * turn : 0);
      gl.uniform1f(U.C, top ? b * 0.62 * (Math.floor(turn) % 2 ? -1 : 1) : 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, T[s][1]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, T[s][0]);
      gl.drawElements(gl.TRIANGLES, I.length, gl.UNSIGNED_SHORT, 0);
    }
    if (k < 1) raf = requestAnimationFrame(draw);
    else from = to;
  }
  function kick() {
    if (!raf) raf = requestAnimationFrame(draw);
  }
  var sw = document.querySelectorAll("[data-side-of]"), auto = 0, mine = false, seen = false;
  function go(n) {
    if (n === to) return;
    from = turn;
    to = n;
    t0 = performance.now();
    if (reduce) t0 -= 5e3;
    for (var k = 0; k < sw.length; k++) sw[k].setAttribute("aria-pressed", String(+sw[k].getAttribute("data-side-of") === (to % 2 + 2) % 2));
    kick();
  }
  box.addEventListener("click", function() {
    mine = true;
    go(to + 1);
  });
  box.addEventListener("keydown", function(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      mine = true;
      go(to + 1);
    }
  });
  for (i = 0; i < sw.length; i++) sw[i].addEventListener("click", function() {
    mine = true;
    if (to % 2 !== +this.getAttribute("data-side-of")) go(to + 1);
  });
  if (!reduce) setInterval(function() {
    if (seen && !mine && !document.hidden) go(to + 1);
  }, 4600);
  new IntersectionObserver(function(e) {
    seen = e[0].isIntersecting;
  }, { threshold: 0.35 }).observe(box);
  function size() {
    var r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    if (!r.width) return;
    W = r.width;
    Hh = r.height;
    cv.width = W * d;
    cv.height = Hh * d;
    kick();
  }
  new ResizeObserver(size).observe(box);
  var cs = N.map(function() {
    return [0, 1].map(function() {
      var c = document.createElement("canvas");
      c.width = TW;
      c.height = TH;
      return c;
    });
  });
  Promise.all(["600 60px Fraunces", "400 30px Fraunces", "700 30px Fraunces", "600 60px Geist", "500 30px Geist", '500 27px "Geist Mono"'].map(function(f) {
    return document.fonts.load(f);
  })).catch(function() {
  }).then(function() {
    N.forEach(function(n, k) {
      face(cs[k][0], n);
      face(cs[k][1], n, true);
      T[k] = [tex(cs[k][0]), tex(cs[k][1])];
    });
    ready = true;
    size();
  });
  function light() {
    var t = document.documentElement.getAttribute("data-theme");
    return t ? t === "light" : !matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function redraw() {
    setTimeout(kick, 30);
  }
  var mq = matchMedia("(prefers-color-scheme: dark)");
  if (mq.addEventListener) mq.addEventListener("change", redraw);
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  window.nlWord = function(t) {
    word = t;
    if (!ready) return;
    face(cs[0][0], N[0]);
    face(cs[0][1], N[0], true);
    tex(cs[0][0], T[0][0]);
    tex(cs[0][1], T[0][1]);
    kick();
  };
})();

/* 04 the import folder */
(function() {
  var m = document.getElementById("mach");
  if (!m) return;
  var C = window.NL_COLS || ["#e5b68f", "#d6907f", "#dcc99f", "#c3a6d4", "#9eb5d3", "#a9c9b4"];
  var S = [
    ["Notion", 214, ["Pages", "become notes, in the same folders"], ["Pictures and links", "come with them, and links point at your notes"], ["Import Report", "says which links couldn’t be matched"]],
    ["Google Keep", 96, ["Checklists", "stay as tick boxes you can tick"], ["Labels", "become folders"], ["Import Report", "lists notes that had more than one label"]],
    ["Apple Notes", 143, ["Folders", "keep their subfolders"], ["Dates", "each note keeps the day you last edited it"], ["Import Report", "names notes whose pictures stayed behind"]],
    ["Word", 31, ["Headings, tables and lists", "stay as they were"], ["Highlighter", "stays, in the nearest colour"], ["Import Report", "says if a picture won’t show"]],
    ["HTML", 58, ["Pages", "become notes"], ["Pictures", "are copied in beside them"], ["Import Report", "lists anything it couldn’t copy"]],
    ["Markdown", 320, ["Notes", "come across as they are"], ["Folders and pictures", "stay together"], ["Import Report", "counts the notes and folders brought in"]]
  ];
  var srcs = m.querySelector(".srcs"), svg = m.querySelector(".wires"), fold = m.querySelector(".fold"), num = fold.querySelector(".front b"), lab = fold.querySelector(".front span"), outs = fold.querySelectorAll(".out");
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, cur = -1, run = 0, seen = false, mine = false, paths = [];
  srcs.innerHTML = S.map(function(s, i) {
    return '<button type="button" aria-pressed="false" data-i="' + i + '">' + s[0] + "</button>";
  }).join("");
  svg.innerHTML = S.map(function() {
    return "<path/>";
  }).join("");
  paths = [].slice.call(svg.querySelectorAll("path"));
  var btns = [].slice.call(srcs.children);
  function wires() {
    var b = m.getBoundingClientRect(), f = fold.getBoundingClientRect(), narrow = f.top > srcs.getBoundingClientRect().bottom - 4;
    svg.setAttribute("viewBox", "0 0 " + b.width + " " + b.height);
    btns.forEach(function(x, i) {
      var r = document.createRange();
      r.selectNodeContents(x);
      var t = r.getBoundingClientRect(), d;
      if (narrow) {
        var ex = f.left + f.width / 2 - b.left, ey = f.top - b.top + 190, y = t.top + t.height / 2 - b.top, side = i % 2 ? 1 : -1, x = (side < 0 ? t.right + 14 : t.left - 14) - b.left, k = 36;
        d = "M" + x + " " + y + " H" + (ex + side * k) + " C" + (ex + side * k * 0.4) + " " + y + " " + ex + " " + (y + k * 0.4) + " " + ex + " " + (y + k) + " V" + ey;
      } else {
        var x0 = t.right - b.left + 18, y0 = t.top + t.height / 2 - b.top, x1 = f.left - b.left + 54, y1 = f.bottom - b.top - 120, s = srcs.getBoundingClientRect().right - b.left;
        d = "M" + x0 + " " + y0 + " H" + s + " C" + (s + (x1 - s) * 0.5) + " " + y0 + " " + (s + (x1 - s) * 0.42) + " " + y1 + " " + x1 + " " + y1;
      }
      paths[i].setAttribute("d", d);
    });
  }
  function wait(ms) {
    return new Promise(function(r) {
      setTimeout(r, ms);
    });
  }
  function fill(s) {
    for (var k = 0; k < 3; k++) outs[k].innerHTML = s[k + 2][0] + "<small>" + s[k + 2][1] + "</small>";
    lab.textContent = "notes from " + s[0] + ", in a space of their own";
  }
  function play(i) {
    var id = ++run, s = S[i];
    cur = i;
    m.style.setProperty("--mc", C[i % C.length]);
    btns.forEach(function(b, j) {
      b.setAttribute("aria-pressed", String(i === j));
    });
    paths.forEach(function(p2, j) {
      p2.classList.toggle("on", i === j);
    });
    if (i < paths.length) svg.appendChild(paths[i]);
    fold.classList.remove("open");
    [].forEach.call(m.querySelectorAll(".sheetlet"), function(x) {
      x.remove();
    });
    if (reduce) {
      fill(s);
      num.textContent = s[1];
      fold.classList.add("open");
      return;
    }
    var p = paths[i], n = 9, got = 0;
    num.textContent = "0";
    wait(420).then(function() {
      if (id !== run) return;
      fill(s);
      var L = p.getTotalLength();
      for (var k = 0; k < n; k++) (function(k2) {
        var e = document.createElement("i");
        e.className = "sheetlet";
        m.appendChild(e);
        var t0 = performance.now() + k2 * 170, D = 1150 + Math.random() * 160, tw = (Math.random() - 0.5) * 26;
        (function step(t) {
          if (id !== run) {
            e.remove();
            return;
          }
          var q = (t - t0) / D;
          if (q < 0) {
            requestAnimationFrame(step);
            return;
          }
          if (q >= 1) {
            e.remove();
            got++;
            num.textContent = Math.round(s[1] * got / n);
            fold.classList.remove("gulp");
            void fold.offsetWidth;
            fold.classList.add("gulp");
            if (got === n) wait(380).then(function() {
              if (id === run) fold.classList.add("open");
            });
            return;
          }
          var u = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2, a = p.getPointAtLength(L * u);
          e.style.opacity = Math.min(1, q * 9, (1 - q) * 11);
          e.style.transform = "translate(" + a.x + "px," + a.y + "px) rotate(" + tw * Math.sin(q * 5) + "deg)";
          requestAnimationFrame(step);
        })(performance.now());
      })(k);
    });
    wait(9200).then(function() {
      if (id === run && !mine) seen ? play((i + 1) % S.length) : cur = (i + 1) % S.length - 6;
    });
  }
  btns.forEach(function(b, i) {
    b.addEventListener("click", function() {
      mine = true;
      play(i);
    });
  });
  fold.addEventListener("click", function() {
    mine = true;
    fold.classList.toggle("open");
  });
  // the names and the folder can move without the whole block changing size, so each one is watched too
  var ro = new ResizeObserver(wires);
  [m, srcs, fold].concat(btns).forEach(function(x) {
    ro.observe(x);
  });
  addEventListener("resize", function() {
    requestAnimationFrame(wires);
  });
  if (document.fonts) document.fonts.ready.then(wires);
  m.style.setProperty("--mc", C[0]);
  fill(S[0]);
  wires();
  new IntersectionObserver(function(e) {
    var was = seen;
    seen = e[0].isIntersecting;
    if (seen && !was && !mine && cur < 0) play(cur < -1 ? cur + 6 : 0);
  }, { threshold: 0.35 }).observe(m);
})();

/* The scraps at the top */
(function() {
  var hero = document.getElementById("shero"), box = document.getElementById("scraps"), G = 24, reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var SE = '"Fraunces",serif', wv = "";
  for (var i = 0; i < 34; i++) wv += "<i></i>";
  var D = [
    ["#1f5a48", "#e6f3ec", 10, 6, '<p>Chorus, hummed on the bus</p><div class="wv">' + wv + "</div><p>0:48</p>"],
    ["#f8f5ee", "#221d18", 10, 6, '<h4 style="--f:Fraunces">Essay plan</h4><p class="k x"><i></i>Pick the question</p><p class="k"><i></i>One-line argument</p><p class="k"><i></i>Three quotations</p>'],
    ["#2c539f", "#eaf0ff", 10, 5, '<h4>How black holes form</h4><p>youtube.com</p><p style="opacity:.75">Plays in the note</p>'],
    ["#e9b8a0", "#3a160a", 10, 4, '<h4 style="--f:Fraunces"><i>one of them is yours.</i></h4><p>Verse two, last line</p>'],
    ["#cf6a43", "#fff4ec", 10, 6, "<h4>Learning a topic</h4><table><tr><td>Mon</td><td>read it</td></tr><tr><td>Wed</td><td>recall it</td></tr><tr><td>Sun</td><td>test it</td></tr></table>"],
    ["#f8f5ee", "#221d18", 10, 4, '<p style="font:italic 400 25px/40px Fraunces;text-align:center">I &prop; 1 / &lambda;<sup style="font-size:.6em">4</sup></p><p style="text-align:center;opacity:.75">Why the sky is blue</p>'],
    ["#6b2f52", "#fbe6f1", 10, 5, '<h4 style="--f:Fraunces">Short film, one room</h4><p>Two people, one key, and nobody says why.</p>'],
    ["#c3dccd", "#14382b", 10, 6, '<h4>Portfolio</h4><p class="k x"><i></i>Six finished pieces</p><p class="k"><i></i>Sketchbook pages</p><p class="k"><i></i>One that went wrong</p>']
  ];
  var S = D.map(function(d, i2) {
    var m = document.createElement("div");
    m.className = "mk";
    box.appendChild(m);
    var e = document.createElement("div");
    e.className = "sc";
    e.style.cssText = "--b:" + d[0] + ";--c:" + d[1];
    e.innerHTML = d[4];
    box.appendChild(e);
    return { e, m, d, x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0, tx: 0, ty: 0, lx: 0, ly: 0, lr: 0, f: i2 * 1.9, hold: false, mine: false };
  });
  var API = window.snapAPI = { S, G, box, hero, reduce, set: function(l) {
    set(l);
  }, mine: function() {
    mine = true;
  } };
  var W = 0, H = 0, loose = true, seen = true, raf = 0, t0 = performance.now(), last = 0, mine = false, wide = true, snapAt = 0;
  var rnd = [[0.6, -0.7, -11], [-0.9, 0.5, 8], [0.8, 0.9, -7], [-0.5, -0.4, 13], [-0.7, -0.8, 10], [0.9, 0.4, -9], [-0.6, 0.8, 7], [0.7, -0.5, -12]];
  function place() {
    W = hero.clientWidth;
    wide = W >= 1240;
    box.style.height = "";
    var h = hero.clientHeight, i2;
    if (wide) {
      hero.style.paddingBottom = "";
      h = hero.clientHeight;
      var cols = [[0, 1, 2, 3], [4, 5, 6, 7]];
      cols.forEach(function(c, k) {
        var tot = c.reduce(function(a, j) {
          return a + D[j][3] + 1;
        }, -1), y = Math.round(((h + 30) / G - tot) / 2), x = k ? Math.floor((W - 48) / G) - 10 : 2;
        c.forEach(function(j, n) {
          var s = S[j];
          s.w = 10 * G;
          s.h = D[j][3] * G;
          s.gx = x * G + 1;
          s.gy = Math.max(3, y) * G + 1;
          s.gx += (n % 2 ? k ? -1 : 1 : 0) * 0;
          y += D[j][3] + 1;
        });
      });
    } else {
      var cw = Math.floor((W - 40 - G) / 2 / G), two = cw >= 6, use = two ? [1, 4, 0, 7, 2, 6] : [1, 4, 0, 7], st = hero.querySelector(".hero-stats"), y0 = Math.ceil((st.offsetTop + st.offsetHeight + 44) / G), ys = [y0, y0];
      cw = Math.min(cw, 11);
      var x0 = Math.round((W - (cw * 2 + 1) * G) / 2 / G) * G + 1;
      S.forEach(function(s, j) {
        var n = use.indexOf(j);
        s.e.style.display = s.m.style.display = n < 0 ? "none" : "";
        if (n < 0) return;
        var k = n % 2, hh;
        s.w = cw * G;
        s.e.style.width = s.w + "px";
        s.e.style.height = "auto";
        hh = Math.ceil(s.e.scrollHeight / G);
        s.h = hh * G;
        s.gx = x0 + k * (cw + 1) * G;
        s.gy = ys[k] * G + 1;
        ys[k] += hh + 1;
      });
      hero.style.paddingBottom = (Math.max(ys[0], ys[1]) - y0 + 3) * G + "px";
    }
    S.forEach(function(s, j) {
      if (wide) s.e.style.display = s.m.style.display = "";
      if (!s.w) return;
      s.e.style.width = s.w + "px";
      s.e.style.height = s.h + "px";
      s.m.style.width = s.w + 16 + "px";
      s.m.style.height = s.h + 16 + "px";
      var q = rnd[j], a = wide ? 46 : 9;
      s.lx = s.gx + q[0] * a;
      s.ly = s.gy + q[1] * (wide ? 34 : 14);
      s.lr = wide ? q[2] : q[2] * 0.45;
      if (!s.mine) {
        s.tx = s.gx;
        s.ty = s.gy;
      }
      if (!s.on) {
        s.on = 1;
        s.x = s.lx;
        s.y = s.ly;
        s.r = s.lr;
      }
    });
    kick();
  }
  function set(l) {
    if (loose === l) return;
    loose = l;
    snapAt = performance.now();
    if (l) S.forEach(function(s) {
      s.mine = false;
      s.tx = s.gx;
      s.ty = s.gy;
    });
    kick();
  }
  function step(now) {
    raf = 0;
    var t = (now - t0) / 1e3, go = false;
    S.forEach(function(s, j) {
      if (!s.w) return;
      var dv = API.drive && !s.hold ? API.drive(s, j, t) : null;
      if (dv) {
        go = true;
        s.vx = (s.vx + (dv.x - s.x) * dv.k) * 0.62;
        s.vy = (s.vy + (dv.y - s.y) * dv.k) * 0.62;
        s.x += s.vx;
        s.y += s.vy;
        s.r += (dv.r - s.r) * 0.3;
        s.z = (s.z === void 0 ? 1 : s.z) + (dv.s - (s.z === void 0 ? 1 : s.z)) * 0.2;
        s.e.style.opacity = dv.o;
        s.home = true;
        s.e.classList.remove("loose");
        s.e.style.transform = "translate(" + s.x.toFixed(2) + "px," + s.y.toFixed(2) + "px) rotate(" + s.r.toFixed(2) + "deg) scale(" + s.z.toFixed(3) + ")";
        return;
      }
      if (s.z && s.z !== 1) {
        s.z += (1 - s.z) * 0.2;
        if (Math.abs(1 - s.z) < 4e-3) s.z = 1;
        s.e.style.opacity = "";
        go = true;
      }
      var L = loose && !s.mine, wait = now - snapAt < (L ? j * 28 : j * 85), tx = L ? s.lx + Math.sin(t * 0.55 + s.f) * 7 : s.tx, ty = L ? s.ly + Math.cos(t * 0.47 + s.f) * 9 : s.ty, tr = L ? s.lr + Math.sin(t * 0.4 + s.f) * 2 : 0;
      if (s.hold) {
        tx = s.hx;
        ty = s.hy;
        tr = 2;
      } else if (wait) {
        go = true;
        return;
      }
      var k = s.hold ? 0.3 : L ? 0.035 : 0.17, dm = s.hold ? 0.55 : L ? 0.84 : 0.66;
      s.vx = (s.vx + (tx - s.x) * k) * dm;
      s.vy = (s.vy + (ty - s.y) * k) * dm;
      s.vr = (s.vr + (tr - s.r) * k) * dm;
      s.x += s.vx;
      s.y += s.vy;
      s.r += s.vr;
      if (reduce) {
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
      if (L || s.hold) go = true;
      if (home && !s.home && API.land) API.land(s, j);
      if (home && !s.home) s.m.animate([{ opacity: 0, transform: tm(s, 1.06) }, { opacity: 0.9, transform: tm(s, 1), offset: 0.25 }, { opacity: 0, transform: tm(s, 1) }], { duration: 1100, easing: "ease-out" });
      s.home = home;
      s.e.classList.toggle("loose", L || s.hold);
      s.e.style.transform = "translate(" + (s.x + (s.ox || 0)).toFixed(2) + "px," + (s.y + (s.oy || 0)).toFixed(2) + "px) rotate(" + (s.r + (s.or || 0)).toFixed(2) + "deg)" + (s.z && s.z !== 1 ? " scale(" + s.z.toFixed(3) + ")" : "");
    });
    if (now - last > 70) {
      last = now;
      for (var b = S[0].e.querySelectorAll(".wv i"), i2 = 0; i2 < b.length; i2++) b[i2].style.height = 14 + 80 * Math.abs(Math.sin(i2 * 1.7) * Math.cos(i2 * 0.45 + t * 0.9) * (0.6 + 0.4 * Math.sin(t * 3 + i2))) + "%";
    }
    if ((seen || API.always) && !reduce) raf = requestAnimationFrame(step);
  }
  function tm(s, k) {
    return "translate(" + (s.tx - 8) + "px," + (s.ty - 8) + "px) scale(" + k + ")";
  }
  function kick() {
    if (!raf) raf = requestAnimationFrame(step);
  }
  S.forEach(function(s) {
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
      s.e.style.zIndex = 9;
      kick();
    });
    s.e.addEventListener("pointermove", function(e) {
      if (s.hold) {
        s.hx = e.clientX - ox;
        s.hy = e.clientY - oy;
      }
    });
    function up() {
      if (!s.hold) return;
      s.hold = false;
      s.mine = true;
      s.home = false;
      s.tx = Math.max(1, Math.min(Math.round((s.hx - 1) / G) * G + 1, Math.floor((W - s.w) / G) * G + 1));
      s.ty = Math.max(1, Math.min(Math.round((s.hy - 1) / G) * G + 1, Math.floor((hero.clientHeight - s.h) / G) * G + 1));
      setTimeout(function() {
        s.e.style.zIndex = "";
      }, 400);
    }
    s.e.addEventListener("pointerup", up);
    s.e.addEventListener("pointercancel", up);
  });
  function on(id, l) {
    var b = document.getElementById(id);
    if (!b) return;
    var f = function() {
      mine = true;
      set(l);
    };
    b.addEventListener("pointerenter", f);
    b.addEventListener("click", f);
    b.addEventListener("focus", f);
  }
  if (document.querySelector(".shint") && matchMedia("(hover: none)").matches) document.querySelector(".shint").firstChild.textContent = "Tap ";
  on("mess", true);
  on("tidy", false);
  document.getElementById("tagline").addEventListener("pointerover", function(e) {
    var w = e.target.closest(".tl-w");
    if (!w) return;
    var n = [].indexOf.call(this.querySelectorAll(".tl-w"), w);
    if (n === 3 || n === 5) {
      mine = true;
      set(n === 3);
    }
  });
  new ResizeObserver(place).observe(hero);
  place();
  if (document.fonts) document.fonts.ready.then(place);
  new IntersectionObserver(function(e) {
    seen = e[0].isIntersecting;
    if (seen) kick();
  }).observe(hero);
  function begin() {
    t0 = performance.now();
    setTimeout(function() {
      if (!mine) set(false);
      API.ready = true;
    }, 2600);
    setInterval(function() {
      if (seen && !mine && !document.hidden) set(!loose);
    }, 6500);
  }
  if (reduce) loose = false;
  else if (document.documentElement.classList.contains("nl-gate-on")) document.addEventListener("nl-reveal", begin, { once: true });
  else begin();
})();

/* 01 the four spaces, and 03 the paper */
(function() {
  var sp = document.getElementById("sp");
  if (!sp) return;
  var red = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var RM = [["Journal", "Soft and wide"], ["Research", "Tight and dark"], ["Ideas", "For making things"], ["Revision", "Plain and quick"]];
  sp.innerHTML = RM.map(function(r, i) {
    return '<div class="rm r' + i + '"><b>' + r[0] + "</b><small>" + r[1] + "</small></div>";
  }).join("");
  var N = [["What went well", "Explained osmosis out loud without looking.", 0], ["Does sleep help memory?", "Yes. Study first, then sleep on it.", 1], ["Short film, one room", "Two people, one key, nobody says why.", 2], ["Spacing it out", "Go over it on day 1, day 3 and day 7.", 3], ["Sunday", "Choose three things for this week, not ten.", 0], ["Checking a source", "Who wrote it, when, and why?", 1], ["Chorus, first go", "Am, F, C, G. Hum it before writing words.", 2], ["Titration", "Stop at the first lasting pink.", 3]];
  var rooms = [].slice.call(sp.children), R = [], small = false, mine = false, seen = false;
  var C = N.map(function(n, i) {
    var e = document.createElement("article");
    e.className = "nt";
    e.tabIndex = 0;
    e.dataset.r = n[2];
    e.innerHTML = "<h3>" + n[0] + "</h3><p>" + n[1] + "</p>";
    e.setAttribute("aria-label", n[0] + ", in " + RM[n[2]][0] + ". Left and right arrows move it to another space.");
    sp.appendChild(e);
    return { e, r: n[2], o: i, x: 0, y: 0 };
  });
  function lay() {
    C.forEach(function(c) {
      if (c.held) return;
      var b = R[c.r], m = C.filter(function(q) {
        return q.r === c.r && !q.held;
      }).sort(function(a, z) {
        return a.o - z.o;
      }), i = m.indexOf(c), ch = small ? 84 : 108, y0 = small ? 76 : 92, st = Math.min(ch + 12, (b.h - y0 - 14 - ch) / Math.max(1, m.length - 1));
      c.x = b.x + (small ? 9 : 14);
      c.y = b.y + y0 + i * st;
      c.e.style.width = b.w - (small ? 18 : 28) + "px";
      c.e.style.zIndex = c.fly ? 8 : 2 + i;
      c.e.style.transform = "translate(" + c.x + "px," + c.y + "px)";
    });
  }
  function size() {
    var s = sp.getBoundingClientRect();
    small = innerWidth < 992;
    R = rooms.map(function(r) {
      return { x: r.offsetLeft, y: r.offsetTop, w: r.offsetWidth, h: r.offsetHeight };
    });
    lay();
  }
  function dress(c, r) {
    if (+c.e.dataset.r === r) return;
    [].forEach.call(c.e.children, function(k) {
      k.animate([{ opacity: 1 }, { opacity: 0, filter: "blur(4px)", offset: 0.45 }, { opacity: 0, filter: "blur(4px)", offset: 0.55 }, { opacity: 1 }], { duration: 460 });
    });
    setTimeout(function() {
      c.e.dataset.r = r;
    }, red ? 0 : 215);
    c.e.setAttribute("aria-label", c.e.querySelector("h3").textContent + ", in " + RM[r][0] + ". Left and right arrows move it to another space.");
  }
  var top = 100;
  function send(c, r) {
    c.r = r;
    c.o = ++top;
    c.fly = 1;
    dress(c, r);
    lay();
    if (!red) c.e.animate([{ rotate: "0deg", scale: 1 }, { rotate: (Math.random() < 0.5 ? -5 : 5) + "deg", scale: 1.06, offset: 0.4 }, { rotate: "0deg", scale: 1 }], { duration: 640, easing: "ease-out" });
    setTimeout(function() {
      c.fly = 0;
      lay();
    }, 640);
  }
  function at(x, y) {
    var best = 0, d = 1e9;
    R.forEach(function(b, i) {
      var q = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
      if (q < d) {
        d = q;
        best = i;
      }
    });
    return best;
  }
  C.forEach(function(c) {
    var ox, oy, ov = -1;
    c.e.addEventListener("pointerdown", function(e) {
      if (e.button) return;
      mine = true;
      c.held = true;
      ox = e.clientX - c.x;
      oy = e.clientY - c.y;
      c.e.setPointerCapture(e.pointerId);
      c.e.classList.add("held");
      c.e.style.zIndex = 9;
      ov = c.r;
    });
    c.e.addEventListener("pointermove", function(e) {
      if (!c.held) return;
      c.x = e.clientX - ox;
      c.y = e.clientY - oy;
      c.e.style.transform = "translate(" + c.x + "px," + c.y + "px) rotate(-2.5deg)";
      var s = sp.getBoundingClientRect(), n = at(e.clientX - s.left, e.clientY - s.top);
      if (n !== ov) {
        ov = n;
        dress(c, n);
        lay();
      }
      rooms.forEach(function(r, i) {
        r.classList.toggle("over", i === n);
      });
    });
    function up() {
      if (!c.held) return;
      c.held = false;
      c.e.classList.remove("held");
      rooms.forEach(function(r) {
        r.classList.remove("over");
      });
      if (ov !== c.r) c.o = ++top;
      c.r = ov;
      lay();
    }
    c.e.addEventListener("pointerup", up);
    c.e.addEventListener("pointercancel", up);
    c.e.addEventListener("keydown", function(e) {
      var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? 3 : 0;
      if (d) {
        e.preventDefault();
        mine = true;
        send(c, (c.r + d) % 4);
      }
    });
  });
  var M = [[1, 3], [2, 0], [0, 3], [3, 1], [5, 3], [1, 1], [2, 2], [0, 0], [6, 0], [3, 3], [5, 1], [6, 2]], mi = 0;
  if (!red) setInterval(function() {
    if (!seen || mine || document.hidden) return;
    var m = M[mi++ % M.length];
    send(C[m[0]], m[1]);
  }, 2300);
  new IntersectionObserver(function(e) {
    seen = e[0].isIntersecting;
  }, { threshold: 0.35 }).observe(sp);
  new ResizeObserver(size).observe(sp);
  size();
})();
(function() {
  var sec = document.getElementById("pap");
  if (!sec) return;
  var red = matchMedia("(prefers-reduced-motion: reduce)").matches, bg = sec.querySelector(".pp-bg"), w = document.getElementById("ppw"), dr = document.getElementById("ppd"), note = sec.querySelector(".pp-note"), sh = sec.querySelector(".pp-sheets"), ik = sec.querySelector(".pp-inks");
  var P = [["none", "Plain"], ["lined", "Lined"], ["grid", "Grid"], ["dots", "Dot grid"], ["graph", "Graph"], ["grain", "Grain"]], INK = [["none", "No colour", "#f6f3ec", 0], ["amber", "Amber", "#d9a441", 26], ["sage", "Sage", "#5fae7c", 24], ["sky", "Sky", "#5a9bd6", 24], ["rose", "Rose", "#d3738f", 24]];
  var T = { none: ["big", "<p>What if the whole film was one shot?</p>"], lined: ["", "<h3>Tuesday</h3><p>Handed in the first draft. Twelve pages, two days early.</p><p>Explained osmosis to Mia without looking, so I think I’ve got it.</p><p>Read the essay back tomorrow with fresh eyes.</p>"], grid: ["sans", "<h3>The film set, roughly</h3>"], dots: ["sans", "<h3>This week</h3>"], graph: ["sans", "<h3>y = x² − 3</h3>"], grain: ["it", "<h3>Verse two</h3><p>Streetlights hum the bassline,</p><p>I’ve been walking home the long way,</p><p>counting windows, one of them is yours.</p>"] };
  var cur = "", wash = 0, U = 44, wrote = false, seen = false, mine = false;
  sh.innerHTML = P.map(function(p, i) {
    return '<button type="button" class="ps" data-p="' + p[0] + '" aria-pressed="false" style="--t:' + [-5, 3, -2, 4, -3, 5][i] + 'deg"><span>' + p[1] + "</span></button>";
  }).join("");
  ik.innerHTML = INK.map(function(k, i) {
    return '<button type="button" aria-label="' + k[1] + '" aria-pressed="' + (i === 0) + '" style="--w:' + k[2] + '"></button>';
  }).join("");
  var S = [].slice.call(sh.children), I = [].slice.call(ik.children);
  function line(d, c, n, sw) {
    return '<path class="dr" pathLength="1" d="' + d + '" stroke="' + c + '" stroke-width="' + (sw || 3) + '" style="--n:' + n + '"/>';
  }
  function draw(p) {
    var u = U, W = note.clientWidth, s = "", c = Math.floor(W / u);
    if (p === "grid") {
      var a = Math.min(6, Math.floor(c * 0.55)), b = Math.min(c - a, 5), y = 2 * u;
      s = line("M0 " + y + "H" + (a + b) * u + "V" + (y + 7 * u) + "H0Z", "#2d4f86", 0, 4) + line("M" + a * u + " " + y + "V" + (y + 2 * u) + "M" + a * u + " " + (y + 3 * u) + "V" + (y + 7 * u), "#2d4f86", 3) + line("M" + a * u + " " + (y + 4 * u) + "H" + (a + b) * u, "#2d4f86", 4) + line("M" + a * u + " " + (y + 2 * u) + "a" + u + " " + u + " 0 0 0 " + u + " " + u, "#c9562c", 6, 2) + line("M" + u + " " + (y + 5 * u) + "H" + 3 * u + "V" + (y + 6 * u) + "H" + u + "V" + (y + 5 * u), "#c9562c", 7, 2) + '<text x="' + u * 0.5 + '" y="' + (y + u * 1.1) + '">Kitchen</text><text x="' + (a + 0.5) * u + '" y="' + (y + u * 1.1) + '">Bed</text><text x="' + (a + 0.5) * u + '" y="' + (y + u * 5.1) + '">Bath</text><text x="' + u * 1.25 + '" y="' + (y + u * 5.65) + '" fill="#c9562c" style="font-size:.8em">sofa?</text>';
    }
    if (p === "dots") {
      var R = [["Recall, ten minutes", [1, 1, 0, 1, 1, 1, 0]], ["Draw something", [0, 1, 0, 1, 0, 0, 1]], ["Read", [1, 0, 0, 1, 0, 0, 1]], ["Bed by eleven", [0, 0, 1, 0, 0, 0, 1]]], x0 = Math.min(5, Math.max(4, c - 8)) * u, st = Math.min(u, (W - x0) / 7), n = 0;
      st = Math.floor(st / (u / 2)) * (u / 2) || u / 2;
      "MTWTFSS".split("").forEach(function(q, i) {
        s += '<text text-anchor="middle" x="' + (x0 + i * st) + '" y="' + 2.15 * u + '" opacity=".65">' + q + "</text>";
      });
      R.forEach(function(r, j) {
        var y2 = (3 + j * 1.5) * u;
        s += '<text x="0" y="' + (y2 + 6) + '">' + r[0] + "</text>";
        r[1].forEach(function(o, i) {
          s += '<circle class="pop" style="--n:' + n++ + '" cx="' + (x0 + i * st) + '" cy="' + y2 + '" r="' + Math.min(u * 0.27, st * 0.38) + '" fill="' + (o ? ["#2f7a5c", "#c9562c", "#3d6cb0", "#8a4a72"][j] : "none") + '" stroke="' + ["#2f7a5c", "#c9562c", "#3d6cb0", "#8a4a72"][j] + '" stroke-width="2" ' + (o ? "" : 'opacity=".45"') + "/>";
        });
      });
    }
    if (p === "graph") {
      var ox = Math.round(Math.min(c - 3, 5) / 1) * u, oy = 7 * u, k = u * 0.8, d = "";
      for (var x = -2.75; x <= 2.76; x += 0.125) d += (d ? "L" : "M") + (ox + x * k).toFixed(1) + " " + (oy - (x * x - 3) * k).toFixed(1);
      s = line("M" + (ox - 4 * u * (c < 9 ? 0.8 : 1.1)) + " " + oy + "H" + (ox + 4 * u * (c < 9 ? 0.8 : 1.1)), "currentColor", 0, 2) + line("M" + ox + " " + (oy + 3 * u) + "V" + 1.6 * u, "currentColor", 1, 2) + line(d, "#c9562c", 3, 4) + [[-1.732, 0], [1.732, 0], [0, -3]].map(function(q, i) {
        return '<circle class="pop" style="--n:' + (26 + i * 5) + '" cx="' + (ox + q[0] * k) + '" cy="' + (oy - q[1] * k) + '" r="6.5" fill="#2d4f86"/>';
      }).join("") + '<text x="' + (ox + 1.732 * k + 12) + '" y="' + (oy - 10) + '">√3</text><text x="' + (ox + 14) + '" y="' + (oy + 3 * k + 6) + '">−3</text>';
    }
    dr.innerHTML = s ? '<svg width="' + W + '" height="' + 10 * u + '">' + s + "</svg>" : "";
  }
  function fit() {
    U = parseFloat(getComputedStyle(sec).getPropertyValue("--u"));
    var a = bg.getBoundingClientRect(), b = note.getBoundingClientRect(), y = b.top - a.top, x = b.left - a.left;
    var o = cur === "dots" ? -1.8 : 0;
    bg.style.setProperty("--oy", (y + o + (cur === "lined" ? U * 0.8 : 0)) % (U * 2) + "px");
    bg.style.setProperty("--ox", (x + o) % (U * 2) + "px");
  }
  function pick(p, from) {
    if (p === cur) return;
    cur = p;
    S.forEach(function(b) {
      b.setAttribute("aria-pressed", String(b.dataset.p === p));
    });
    var n = document.createElement("i");
    n.dataset.p = p;
    fit();
    var old = bg.lastElementChild;
    bg.appendChild(n);
    if (old && !red) {
      var a = bg.getBoundingClientRect(), f = (from || S[0]).getBoundingClientRect(), x = f.left + f.width / 2 - a.left, y = f.top + f.height / 2 - a.top, r = Math.hypot(Math.max(x, a.width - x), Math.max(y, a.height - y));
      n.animate([{ clipPath: "circle(0px at " + x + "px " + y + "px)" }, { clipPath: "circle(" + r + "px at " + x + "px " + y + "px)" }], { duration: 1050, easing: "cubic-bezier(.5,0,.15,1)" }).finished.then(function() {
        while (bg.firstElementChild !== n && bg.contains(n)) bg.firstElementChild.remove();
      });
    } else if (old) old.remove();
    if (!wrote) {
      var go = function() {
        w.className = "pp-w " + T[p][0];
        w.innerHTML = T[p][1];
        draw(p);
      };
      if (red || !old) go();
      else {
        note.animate([{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: 760 });
        setTimeout(go, 340);
      }
    } else dr.innerHTML = "";
  }
  function tint(i) {
    wash = i;
    sec.style.setProperty("--w", INK[i][2]);
    sec.style.setProperty("--wm", INK[i][3] + "%");
    I.forEach(function(b, j) {
      b.setAttribute("aria-pressed", String(i === j));
    });
  }
  S.forEach(function(b) {
    b.addEventListener("click", function() {
      mine = true;
      pick(b.dataset.p, b);
    });
  });
  I.forEach(function(b, i) {
    b.addEventListener("click", function() {
      mine = true;
      tint(i);
    });
  });
  w.addEventListener("focus", function() {
    mine = true;
  });
  w.addEventListener("input", function() {
    wrote = true;
    dr.innerHTML = "";
    if (!w.textContent.trim() && !w.querySelector("p")) w.innerHTML = "<p><br></p>";
  });
  w.addEventListener("paste", function(e) {
    e.preventDefault();
    document.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").slice(0, 400));
  });
  var A = [["graph", 0], ["grain", 4], ["dots", 2], ["grid", 0], ["lined", 1], ["none", 3], ["lined", 0]], ai = 0;
  tint(0);
  pick("lined");
  if (!red) setInterval(function() {
    if (!seen || mine || document.hidden) return;
    var a = A[ai++ % A.length];
    pick(a[0], S.filter(function(b) {
      return b.dataset.p === a[0];
    })[0]);
    tint(a[1]);
  }, 4300);
  new IntersectionObserver(function(e) {
    seen = e[0].isIntersecting;
  }, { threshold: 0.4 }).observe(sec);
  var lw = 0;
  new ResizeObserver(function() {
    fit();
    if (note.clientWidth !== lw) {
      lw = note.clientWidth;
      if (!wrote) draw(cur);
    }
  }).observe(sec);
  if (document.fonts) document.fonts.ready.then(fit);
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
