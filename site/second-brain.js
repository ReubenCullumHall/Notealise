/* Second brain page. */

(function() {
  var $ = function(i2) {
    return document.getElementById(i2);
  }, el = function(h) {
    var d = document.createElement("div");
    d.innerHTML = h;
    return d.firstElementChild;
  }, red = NL.red, esc = function(s) {
    return s.replace(/[&<>]/g, function(c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c];
    });
  };
  var GR = ["#1f5a48", "#e6f3ec"], PA = ["#f8f5ee", "#221d18"], BL = ["#2c539f", "#eaf0ff"], PE = ["#e9b8a0", "#3a160a"], TE = ["#cf6a43", "#fff4ec"], PL = ["#6b2f52", "#fbe6f1"], SG = ["#c3dccd", "#14382b"], AL = [PA, GR, PE, BL, SG, PL, TE];
  var wv = "";
  for (var i = 0; i < 34; i++) wv += '<i style="height:' + Math.round(14 + Math.abs(Math.sin(i * 1.3) * Math.cos(i * 0.45)) * 82) + '%"></i>';
  var desk = NL.tidy($("desk"), [
    { c: PA, d: [0, 0, 11, 5], p: [0, 0, 7, 8], h: '<h4 style="--f:Fraunces">A first line</h4><p>“Nobody tells you the last day is the last day.”</p>' },
    { c: BL, d: [12, 0, 9, 4], p: [8, 0, 7, 5], h: "<h4>Look this up</h4><p>Why do we forget dreams?</p>" },
    { c: TE, d: [12, 5, 9, 5], p: [8, 6, 7, 7], h: '<p>Chorus, hummed</p><div class="wv">' + wv + "</div>" },
    { c: SG, d: [33, 0, 9, 5], p: [0, 9, 7, 6], h: "<h4>Zine, eight pages</h4><p>One sheet of A4, folded.</p>" },
    { c: PL, d: [33, 6, 9, 6], p: null, h: '<h4 style="--f:Fraunces">Short film, one room</h4><p>Two people, one key, and nobody says why.</p>' },
    { c: PE, d: [0, 11, 11, 4], p: null, h: '<h4 style="--f:Fraunces"><i>What if the whole film was one shot?</i></h4>' },
    { c: GR, d: [0, 6, 8, 4], p: null, h: "<h4>Practise next</h4><p>Shading, then hands</p>" }
  ], { cols: 42, spread: 1 });
  var sl = [[22, 1], [22, 6], [22, 11], [12, 11], [33, 13], [9, 15]], sp = [[8, 14], [0, 16]], cn = 0, capi = $("capi"), cm = false, typing = 0;
  NL.room($("desk"), function() {
    $("desk").style.minHeight = $("desk").clientWidth < 1008 ? "600px" : "456px";
  });
  function keep(t) {
    t = t.trim();
    if (!t) return;
    var D = $("desk"), a = $("cap").getBoundingClientRect(), b = D.getBoundingClientRect(), sm = D.clientWidth < 1008, q = (sm ? sp : sl)[cn % (sm ? 2 : 6)], ex = sm ? 0 : Math.floor(D.clientWidth / 24) - 42, off = sm ? Math.max(0, Math.round((D.clientWidth - 360) / 48) * 24) : 0, w = sm ? 7 : t.length > 44 ? 10 : 9, h = Math.min(8, Math.max(3, Math.ceil(t.length / (sm ? 14 : 19)) + 2));
    var c = AL[(cn + 1) % 7], s = desk.put({ c, d: [0, 0, w, h], h: '<p style="font:600 18px/24px Geist;letter-spacing:-.02em">' + esc(t) + "</p>" }, a.left - b.left + 30, a.top - b.top + 10, off + (q[0] + Math.round(q[0] / 33 * ex) + (cn > 5 ? 1 : 0)) * 24 + 1, (q[1] + (cn > 5 ? 1 : 0)) * 24 + 1);
    cn++;
    s.vr = -6;
  }
  $("cap").addEventListener("submit", function(e) {
    e.preventDefault();
    clearInterval(typing);
    if (!cm) {
      cm = true;
    }
    keep(capi.value || capi.placeholder);
    capi.value = "";
    desk.set(false);
  });
  capi.addEventListener("focus", function() {
    if (!cm) {
      cm = true;
      clearInterval(typing);
      capi.value = "";
    }
  });
  var AU = ["A story told only in voice notes", "Essay angle: who gets left out?", "Learn three chords this week"], an = 0;
  if (!red) setTimeout(function go() {
    if (cm || an >= AU.length) return;
    var t = AU[an++], k = 0;
    typing = setInterval(function() {
      if (cm) return clearInterval(typing);
      capi.value = t.slice(0, ++k);
      if (k >= t.length) {
        clearInterval(typing);
        setTimeout(function() {
          if (cm) return;
          keep(t);
          capi.value = "";
          setTimeout(go, 2600);
        }, 700);
      }
    }, 46);
  }, 2300);
  var pot = '<svg viewBox="0 0 400 210" aria-hidden="true"><rect width="400" height="210" fill="#e9b8a0"/><path d="M0 158h400v52H0z" fill="#cf6a43"/><ellipse cx="204" cy="172" rx="92" ry="10" fill="#8c3f22" opacity=".45"/><path d="M130 112c0-40 34-56 74-56s74 16 74 56-28 60-74 60-74-20-74-60Z" fill="#2c539f"/><path d="M134 124c-30-6-38-30-58-42l14-10c22 8 38 22 50 28Z" fill="#2c539f"/><path d="M274 92c44-20 58 54 2 56" fill="none" stroke="#2c539f" stroke-width="13"/><path d="M166 62c8-16 68-16 76 0Z" fill="#1f3d78"/><circle cx="204" cy="44" r="9" fill="#1f3d78"/><path d="M150 100c4-16 16-24 30-28" fill="none" stroke="#eaf0ff" stroke-width="5" stroke-linecap="round" opacity=".7"/></svg>';
  var Q = [["Say it", "Record a voice note and press Transcribe. The words are written out on your own computer.", "#1f5a48"], ["Paste it", "Paste a link and it turns into the title of the page, so you know what it was.", "#2c539f"], ["Drop it", "A photo, a PDF, a set of slides. Drop it on the note and it stays with the note.", "#6b2f52"]], qn = $("qc").querySelector(".qc-n"), qs = $("qc").querySelector(".qc-s"), qp = qs.firstElementChild, qi = -1, qm = false, tk = [];
  function later(f, t) {
    tk.push(setTimeout(f, red ? 0 : t));
  }
  function words(p, t, d) {
    t.split(" ").forEach(function(w, i2) {
      later(function() {
        p.append((i2 ? " " : "") + w);
      }, d + i2 * 150);
    });
  }
  var SC = [
    function() {
      qp.innerHTML = '<h4>Walking home</h4><div class="qc-w">' + wv.replace(/ style="[^"]*"/g, "") + "</div><p></p>";
      [].forEach.call(qp.querySelectorAll(".qc-w i"), function(b, i2) {
        later(function() {
          b.style.transition = "height .2s";
          b.style.height = 18 + Math.abs(Math.sin(i2 * 1.3) * Math.cos(i2 * 0.45)) * 80 + "%";
        }, 250 + i2 * 55);
      });
      words(qp.lastChild, "What if the person telling the story is lying, and the reader works it out before anyone else does?", 2300);
    },
    function() {
      qp.innerHTML = '<h4>Animation</h4><p class="qc-a" style="opacity:.8;font-weight:400">https://youtube.com/watch?v=7hQk2</p><p></p>';
      var a = qp.children[1];
      later(function() {
        if (!red) a.animate([{ filter: "blur(0)" }, { filter: "blur(7px)", opacity: 0.1, offset: 0.5 }, { filter: "blur(0)" }], { duration: 640 });
        later(function() {
          a.textContent = "How animators show weight";
          a.style.cssText = "font-size:23px";
        }, 320);
      }, 1300);
      words(qp.lastChild, "Heavy things start slowly and stop slowly. Practise it with a bouncing ball first.", 2300);
    },
    function() {
      qp.innerHTML = '<h4>Drawing practice</h4><div class="qc-ph">' + pot + '</div><p style="margin-top:16px"></p>';
      if (!red) qp.children[1].animate([{ transform: "translate(70px,-420px) rotate(14deg)" }, { transform: "none" }], { duration: 900, easing: "cubic-bezier(.3,1.25,.4,1)", delay: 350, fill: "backwards" });
      words(qp.lastChild, "Squint at it first, then draw the shadows before the outline.", 1500);
    }
  ];
  function qg(n) {
    qi = n;
    tk.forEach(clearTimeout);
    tk = [];
    [].forEach.call(qn.children, function(b, i2) {
      b.setAttribute("aria-pressed", String(i2 === n));
    });
    qs.style.setProperty("--k", Q[n][2]);
    SC[n]();
  }
  Q.forEach(function(q, i2) {
    var b = el('<button type="button"><b>' + q[0] + "</b><span><i><em>" + q[1] + "</em></i></span></button>");
    b.onclick = function() {
      qm = true;
      qg(i2);
    };
    qn.appendChild(b);
  });
  NL.room(qn, function() {
    var E = [].slice.call(qn.querySelectorAll("em")), m = 0;
    E.forEach(function(e) {
      e.style.minHeight = "";
      m = Math.max(m, e.offsetHeight);
    });
    E.forEach(function(e) {
      e.style.minHeight = m + "px";
    });
  });
  qg(0);
  NL.every($("qc"), 7200, function() {
    qg((qi + 1) % 3);
  }, function() {
    return qm;
  });
  var F = "Fraunces", T = [
    [["Physics, resonance", "Push a swing at the right moment each time and it goes higher and higher.", BL], ["Short film, one room", "Two people, one key, and nobody says why.", PA, F], ["Sounds I like", "A fridge switching off. Rain on a car roof.", PL]],
    [["Poetry, line breaks", "End the line early and the reader leans in to see what comes next.", GR], ["Verse two", "Counting windows, one of them is yours.", PE, F], ["Chords", "Am, F, C, G. The F is getting better.", TE]],
    [["Biology, camouflage", "Moths survive by matching the bark they land on.", SG], ["Jacket sketches", "Six designs so far, all of them loud.", TE], ["Street photos", "People waiting, seen from behind.", PL]],
    [["History, printing", "Ideas spread faster once copies were cheap to make.", PA, F], ["Zine, eight pages", "One sheet of A4, folded, with one cut in the middle.", BL], ["Nobody explains this", "Payslips. Renting. How to email a teacher.", GR]],
    [["Why the sky is blue", "Short waves of light scatter most, so blue comes from everywhere.", BL], ["From my window", "5.12 in the morning. Not blue at all. Pink, then grey.", PE, F], ["Watercolours", "Twelve colours, barely touched since August.", SG]]
  ], WI = ["What if a sound gives the secret away?", "What if every line stopped a word too soon?", "What if the jackets vanished into the city?", "What if the zine explained all of it?", "What if I painted the same window every morning?"], dl = $("dl"), wi = $("wi"), dn = -1, dm = false, wt = 0;
  NL.room(wi.parentNode, function() {
    var v = wi.value, m = 0;
    wi.style.minHeight = "";
    WI.forEach(function(t) {
      wi.value = t;
      wi.style.height = "auto";
      m = Math.max(m, wi.scrollHeight);
    });
    wi.value = v;
    wi.style.minHeight = m + "px";
    grow();
  });
  function grow() {
    wi.style.height = "auto";
    wi.style.height = wi.scrollHeight + "px";
  }
  function deal(n) {
    dn = n;
    var old = [].slice.call(dl.children), sm = dl.clientWidth < 900;
    old.forEach(function(o, i2) {
      if (red || sm) return o.remove();
      o.animate([{ transform: "none" }, { transform: "translate(" + (-160 - i2 * 50) + "px,60px) rotate(" + (-7 + i2 * 3) + "deg)", opacity: 0 }], { duration: 360, easing: "ease-in", delay: i2 * 50, fill: "both" }).finished.then(function() {
        o.remove();
      });
    });
    T[n].forEach(function(t, i2) {
      var a = el('<article style="--b:' + t[2][0] + ";--c:" + t[2][1] + (t[3] ? ";--f:" + t[3] : "") + '"><h3>' + t[0] + "</h3><p>" + t[1] + "</p></article>");
      if (!sm) a.style.left = "calc((100% + 24px)/3*" + i2 + ")";
      dl.appendChild(a);
      if (!red) a.animate([{ transform: "translate(" + dl.clientWidth * (1.05 - i2 / 3) + "px,-50px) rotate(" + (16 - i2 * 4) + "deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 820, delay: (old.length && !sm ? 320 : 0) + i2 * 130, easing: "cubic-bezier(.25,1.12,.35,1)", fill: "backwards" });
    });
    clearInterval(wt);
    wi.value = "";
    if (red) {
      wi.value = WI[n];
      grow();
      return;
    }
    var k = 0;
    setTimeout(function() {
      if (dn !== n) return;
      wt = setInterval(function() {
        wi.value = WI[n].slice(0, ++k);
        grow();
        if (k >= WI[n].length) clearInterval(wt);
      }, 38);
    }, 1300);
  }
  $("deal").onclick = function() {
    dm = true;
    deal((dn + 1) % T.length);
  };
  wi.addEventListener("focus", function() {
    dm = true;
    clearInterval(wt);
  });
  wi.addEventListener("input", grow);
  wi.value = WI[0];
  grow();
  deal(0);
  var df = false;
  NL.seen(dl, function() {
    if (!df && !dm) {
      df = true;
      deal(0);
    }
  }, 0.4);
  NL.every(dl, 7600, function() {
    deal((dn + 1) % T.length);
  }, function() {
    return dm;
  });
  addEventListener("resize", grow);
  var N = [["Revision that works", "Test yourself, space it out, and get enough sleep."], ["A first line", "“Nobody tells you the last day is the last day.”"], ["Essay paragraphs", "Point, evidence, explain, then link to the question."], ["Short film, one room", "Two people, one key, and nobody says why."], ["Verse two", "Counting windows, one of them is yours."], ["Golden hour", "Soft light just after sunrise and just before sunset."], ["Photosynthesis", "Light goes in, glucose gets made, oxygen comes out."], ["Writing a scene", "Everyone in it should want something."], ["Korean, daily", "Five words out loud before breakfast."], ["Why the sky is blue", "Short waves of light scatter the most."], ["Dream, Tuesday", "A library with no doors. Use it in the film."], ["Citing sources", "Author, year, title, page. Do it as you go."], ["Drawing hands", "Start with a mitten shape, then add the fingers."], ["Chorus, first go", "Am, F, C, G. Too happy for the words."], ["Focus", "Twenty-five minutes on, five off, phone elsewhere."], ["Learning from films", "Watch once for the story and once for the editing."], ["Personal statement", "Say what I did about it, not that I’m passionate."], ["Song structure", "Verse, chorus, verse, chorus, bridge, chorus."], ["Memory", "Sleep helps the brain keep what it learned that day."], ["Essay feedback", "Answer the question first, then be clever."]], fd = $("fd"), fdi = $("fdi"), fm = false, ft = 0;
  var A = N.map(function(n, i2) {
    var c = AL[i2 % 7], a = el('<article style="--b:' + c[0] + ";--c:" + c[1] + '"><h3></h3><p></p></article>');
    fd.appendChild(a);
    return a;
  });
  function mk(s, q) {
    if (!q) return esc(s);
    var r = "", l = s.toLowerCase(), i2 = 0, k;
    while ((k = l.indexOf(q, i2)) >= 0) {
      r += esc(s.slice(i2, k)) + "<mark>" + esc(s.slice(k, k + q.length)) + "</mark>";
      i2 = k + q.length;
    }
    return r + esc(s.slice(i2));
  }
  function find() {
    var q = fdi.value.trim().toLowerCase(), W = fd.clientWidth, c = W < 620 ? 2 : W < 1e3 ? 4 : 5, g = c < 3 ? 10 : 14, w = (W - g * (c - 1)) / c, h = c < 3 ? 138 : 128, hit = [], no = [];
    N.forEach(function(n, i2) {
      (!q || (n[0] + " " + n[1]).toLowerCase().indexOf(q) >= 0 ? hit : no).push(i2);
    });
    hit.concat(no).forEach(function(i2, k) {
      var a = A[i2], lim = c < 3 && k > 11;
      a.style.width = w + "px";
      a.style.height = h + "px";
      a.style.transform = "translate(" + k % c * (w + g) + "px," + Math.floor(k / c) * (h + g) + "px)";
      a.className = no.indexOf(i2) >= 0 ? "no" : "";
      a.style.visibility = lim ? "hidden" : "";
      a.children[0].innerHTML = mk(N[i2][0], q);
      a.children[1].innerHTML = mk(N[i2][1], q);
    });
    fd.style.height = Math.ceil((c < 3 ? 12 : N.length) / c) * (h + g) - g + "px";
    $("fdo").textContent = q ? hit.length === 1 ? "1 note" : hit.length + " notes" : "";
  }
  function ty(w) {
    clearInterval(ft);
    if (red) {
      fdi.value = w;
      find();
      return;
    }
    var k = 0;
    fdi.value = "";
    ft = setInterval(function() {
      fdi.value = w.slice(0, ++k);
      find();
      if (k >= w.length) clearInterval(ft);
    }, 105);
  }
  var FW = ["sleep", "film", "light", "chorus", "essay"], fw = -1;
  FW.forEach(function(w) {
    var b = el('<button type="button" class="tbtn">' + w + "</button>");
    b.onclick = function() {
      fm = true;
      ty(w);
    };
    $("fdt").appendChild(b);
  });
  fdi.addEventListener("focus", function() {
    if (!fm) {
      fm = true;
      clearInterval(ft);
      fdi.value = "";
      find();
    }
  });
  fdi.addEventListener("input", find);
  find();
  new ResizeObserver(find).observe(fd);
  NL.seen(fd, function() {
    if (!fm && fw < 0) {
      fw = 0;
      setTimeout(function() {
        if (!fm) ty(FW[0]);
      }, 500);
    }
  }, 0.3);
  NL.every(fd, 4600, function() {
    if (fw >= 0) {
      fw = (fw + 1) % FW.length;
      ty(FW[fw]);
    }
  }, function() {
    return fm;
  });
  var V = [["Sunday, 21.04", ["Streetlights hum a tune,", "I walk home every night,", "counting all the windows."]], ["Monday, 08.12", ["Streetlights hum the bassline,", "I walk home every night,", "counting windows, one is yours."]], ["Monday, 22.47", ["Streetlights hum the bassline,", "I’ve been walking home the long way,", "counting windows, one of them is yours."]], ["Tuesday, 00.31", ["Neon sings the bassline,", "I am running down the highway,", "every window is a door."]], ["Tuesday, 00.58", ["Neon! Neon! Neon!", "(something about a highway)", "help."]]], vz = $("vz"), vm = vz.querySelector(".vz-m"), vr = vz.querySelector("input"), vb = vz.querySelector(".tbtn"), vp = vz.querySelectorAll(".vz-p"), vv = false, vd = -1;
  function ver(n, hi) {
    var o = V[n - 1], flat = o ? o[1].join(" ").split(" ") : null;
    vm.innerHTML = "<small>" + V[n][0] + (n === V.length - 1 ? ", now" : "") + "</small>" + V[n][1].map(function(l) {
      return "<p>" + l.split(" ").map(function(w) {
        return "<span" + (flat && flat.indexOf(w) < 0 ? ' class="new"' : "") + ">" + w + "</span>";
      }).join(" ") + "</p>";
    }).join("");
    vr.max = V.length - 1;
    vr.value = n;
    vr.setAttribute("aria-valuetext", V[n][0]);
    vb.style.visibility = n === V.length - 1 ? "hidden" : "";
    var k = V.length - 1 - n;
    [].forEach.call(vp, function(p, i2) {
      var d = 2 - i2;
      p.style.transform = "translate(" + d * (k % 2 ? 5 : -4) + "px," + -d * (10 + Math.min(k, 3) * 1.5) + "px) rotate(" + d * (k % 2 ? 0.7 : -0.5) + "deg)";
    });
  }
  NL.room(vz, function() {
    var n = +vr.value, m = 0;
    vm.style.minHeight = "0";
    vm.style.height = "auto";
    V.forEach(function(_, i2) {
      ver(i2);
      m = Math.max(m, vm.offsetHeight);
    });
    vm.style.height = "";
    vm.style.minHeight = Math.max(m, innerWidth < 992 ? 290 : 380) + "px";
    [].forEach.call(vp, function(p) {
      p.style.height = vm.offsetHeight + "px";
    });
    ver(n);
  });
  ver(4);
  vr.addEventListener("input", function() {
    vv = true;
    ver(+vr.value);
  });
  vb.onclick = function() {
    vv = true;
    V.push(["Just now", V[+vr.value][1]]);
    if (V.length > 7) V.splice(3, 1);
    ver(V.length - 1);
    if (!red) vm.animate([{ transform: "translateY(-46px) rotate(-1.6deg)" }, { transform: "none" }], { duration: 620, easing: "cubic-bezier(.3,1.5,.4,1)" });
  };
  NL.every(vz, 1500, function() {
    var n = +vr.value;
    if (vd < 0 && n <= 2) {
      vd = 1;
    } else if (vd > 0 && n >= V.length - 1) vd = -1;
    ver(n + vd);
  }, function() {
    return vv;
  });
  var FL = ["Citing sources", "Essay feedback", "Essay plan", "Lecture nine", "A first line", "Short film", "Sounds I like", "Verse two"], AQ = [["Quiz me on lecture nine.", "First question: why are there usually two high tides a day, and not one? Have a go before you look at your note.", [3]], ["What feedback do I keep getting?", "To answer the question sooner. It comes up twice in your essay feedback, and your latest plan still leaves it until the third paragraph.", [1, 2]], ["Which of my ideas fit together?", "Short film and Sounds I like. You wrote them months apart, and both are about a room that isn’t as quiet as it looks.", [5, 6]]], af = $("ai").querySelector(".ai-f"), aq = $("ai").querySelector(".ai-q"), aa = $("ai").querySelector(".ai-a"), ax = -1, am = false, at = 0;
  FL.forEach(function(f, i2) {
    af.appendChild(el('<div style="--b:' + AL[(i2 + 1) % 7][0] + ";--c:" + AL[(i2 + 1) % 7][1] + '">' + f + ".md</div>"));
  });
  NL.room(aa, function() {
    var h = aa.innerHTML, m = 0;
    aa.style.minHeight = "0";
    AQ.forEach(function(q) {
      aa.innerHTML = "<p>" + q[1] + "</p><small>From " + q[2].map(function(i2) {
        return FL[i2];
      }).join(", ") + ". An example, with made-up notes.</small>";
      m = Math.max(m, aa.offsetHeight);
    });
    aa.innerHTML = h;
    aa.style.minHeight = m + "px";
  });
  function ask(n) {
    ax = n;
    clearInterval(at);
    [].forEach.call(aq.children, function(b, i2) {
      b.setAttribute("aria-pressed", String(i2 === n));
    });
    [].forEach.call(af.children, function(d, i2) {
      var k2 = AQ[n][2].indexOf(i2);
      d.classList.toggle("on", k2 >= 0);
      d.style.transitionDelay = k2 > 0 ? k2 * 0.12 + "s" : "";
    });
    aa.innerHTML = "<p></p><small></small>";
    var w = AQ[n][1].split(" "), k = 0, s = function() {
      aa.lastChild.textContent = "From " + AQ[n][2].map(function(i2) {
        return FL[i2];
      }).join(", ") + ". An example, with made-up notes.";
    };
    if (red) {
      aa.firstChild.textContent = AQ[n][1];
      s();
      return;
    }
    at = setInterval(function() {
      aa.firstChild.textContent = w.slice(0, ++k).join(" ");
      if (k >= w.length) {
        clearInterval(at);
        s();
      }
    }, 55);
  }
  AQ.forEach(function(q, i2) {
    var b = el('<button type="button">' + q[0] + "</button>");
    b.onclick = function() {
      am = true;
      ask(i2);
    };
    aq.appendChild(b);
  });
  ask(0);
  NL.every($("ai"), 6400, function() {
    ask((ax + 1) % 3);
  }, function() {
    return am;
  });
})();
