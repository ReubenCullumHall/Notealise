/* Students page. The maths is drawn by KaTeX (katex/), the same as the app. */

(function() {
  var $ = function(i2) {
    return document.getElementById(i2);
  }, el = function(h) {
    var d = document.createElement("div");
    d.innerHTML = h;
    return d.firstElementChild;
  }, red = NL.red;
  var GR = ["#1f5a48", "#e6f3ec"], PA = ["#f8f5ee", "#221d18"], BL = ["#2c539f", "#eaf0ff"], PE = ["#e9b8a0", "#3a160a"], TE = ["#cf6a43", "#fff4ec"], PL = ["#6b2f52", "#fbe6f1"], SG = ["#c3dccd", "#14382b"];
  var tex = function(t, d) {
    try {
      return katex.renderToString(t, { displayMode: !!d, throwOnError: true });
    } catch (e) {
      return null;
    }
  };
  var wv = "";
  for (var i = 0; i < 30; i++) wv += '<i style="height:' + Math.round(16 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 78) + '%"></i>';
  NL.tidy($("desk"), [
    { c: BL, d: [1, 1, 10, 5], p: [0, 0, 7, 6], h: "<h4>Differentiation</h4><p>Bring the power down, then take one off it.</p>" },
    { c: PA, d: [12, 0, 11, 6], p: [8, 0, 7, 7], h: '<h4 style="--f:Fraunces">Before Friday</h4><p class="k x"><i></i>Enzymes lab</p><p class="k"><i></i>Past paper</p><p class="k"><i></i>Mia’s calculator</p>' },
    { c: SG, d: [1, 7, 10, 6], p: [0, 7, 7, 8], h: "<h4>Say it simply</h4><p>If I can’t explain it to a ten-year-old, I don’t know it yet.</p>" },
    { c: TE, d: [12, 7, 11, 6], p: [8, 8, 7, 7], h: '<p>Dr Osei, lecture nine</p><div class="wv">' + wv + "</div><p>12:40, on tides</p>" },
    { c: PL, d: [1, 14, 13, 4], p: [0, 16, 15, 4], h: "<h4>감사합니다</h4><p>Thank you, said politely</p>" },
    { c: PE, d: [15, 14, 8, 4], p: null, h: '<h4 style="--f:Fraunces"><i>v = fλ</i></h4><p>Ask me on Thursday</p>' }
  ], { cols: 23 });
  var B = [
    ["Biology", "#1f5a48", "lined", [["Cell structure", ["Mitochondria release energy.", "Ribosomes make proteins.", "The nucleus holds the DNA.", "Water moves in by osmosis.", "Plant cells also have a wall."]], ["Enzymes", ["Each one fits one substrate.", "Too hot and the shape is lost for good.", "Too cold and it only slows down."]], ["The heart", ["Right side to the lungs.", "Left side to everywhere else.", "The left wall is thicker, because it pushes further."]]]],
    ["Maths", "#2c539f", "graph", [["Differentiation", ["$y = x^3 - 4x$", "$\\frac{dy}{dx} = 3x^2 - 4$", "Zero at the turning points, so solve for x."]], ["Integration", ["$\\int x^2\\,dx = \\frac{x^3}{3} + c$", "Do not forget the c.", "Lost two marks for it in October."]], ["Vectors", ["$|\\mathbf{a}| = \\sqrt{x^2 + y^2}$", "Length first, then direction.", "Draw it, even when it looks easy."]]]],
    ["Physics", "#3b3f4a", "night", [["Waves", ["Speed is frequency times wavelength.", "Light needs nothing to travel through.", "Sound does."]], ["Circuits", ["In series, the current is the same everywhere.", "In parallel, the voltage is.", "Voltmeter across, ammeter in line."]], ["Moments", ["Force times distance from the pivot.", "Balanced means both sides are equal.", "That is why door handles are far from hinges."]]]],
    ["Korean", "#a84a72", "soft", [["Greetings", ["안녕하세요, hello", "반갑습니다, nice to meet you", "안녕히 가세요, goodbye, to someone leaving"]], ["At the café", ["커피 주세요, coffee please", "얼마예요? how much is it?", "감사합니다, thank you"]], ["Numbers", ["하나, 둘, 셋: one, two, three", "Use these for counting things.", "Dates and money use the other set."]]]],
    ["English", "#cf6a43", "plain", [["Macbeth, ambition", ["“Vaulting ambition, which o’erleaps itself.”", "He knows it is wrong before he does it.", "Compare with Banquo, who hears the same promise."]], ["Unseen poems", ["Read it twice before writing a word.", "Who is speaking, and to whom?", "Then: where does it turn?"]], ["Essay paragraphs", ["Make one point.", "Give the evidence, usually a short quotation.", "Explain what it shows.", "Link it back to the question."]]]],
    ["Study skills", "#6b2f52", "sage", [["Spacing it out", ["Day 1: learn it.", "Day 3: write down what you remember.", "Day 7: answer questions on it.", "Day 14: only the bits you missed."]], ["Focus", ["Pick one task and write it down.", "Twenty-five minutes on, five minutes off.", "Phone in another room.", "Stop while you still know what comes next."]], ["Checking a source", ["Who wrote it, and what do they know?", "When was it written?", "Why was it written?", "Does anyone else say the same?"]]]]
  ];
  var logo = document.querySelector(".topbar-brand img").src, bk = $("bk"), tabs = bk.children[0], mark = tabs.children[0], op = bk.children[1], cur = -1, bmine = false, top = 1, TB = [], SL = [];
  function note(b, n, quiet) {
    var s = SL[b], pg = s.children[1], t = B[b][3][n];
    [].forEach.call(s.querySelectorAll(".bk-list button"), function(q, i2) {
      q.setAttribute("aria-pressed", String(i2 === n));
    });
    pg.innerHTML = "<h4>" + t[0] + "</h4>" + t[1].map(function(l) {
      return "<p>" + l.replace(/\$(.+?)\$/g, function(m, x) {
        return tex(x) || x;
      }) + "</p>";
    }).join("");
    if (!red && !quiet) [].forEach.call(pg.children, function(c, i2) {
      c.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: i2 * 35, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
    });
  }
  B.forEach(function(b, i2) {
    var q = el('<button type="button" aria-pressed="false">' + b[0] + "</button>"), s = el('<div class="bk-s" style="--k:' + b[1] + '"><div class="bk-list' + (b[2] === "night" ? " night" : "") + '"><h3><img src="' + logo + '" alt="">' + b[0] + '</h3><div class="bk-sr" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>Search titles</div>' + b[3].map(function(t) {
      return '<button type="button"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M13 3v6h6"/></svg><span><b>' + t[0] + "</b><small>" + t[1].filter(function(l) {
        return l.indexOf("$") < 0;
      }).join(" ") + "</small></span></button>";
    }).join("") + '</div><div class="bk-page pg-' + b[2] + '"></div></div>');
    q.onclick = function() {
      bmine = true;
      open(i2);
    };
    tabs.appendChild(q);
    op.appendChild(s);
    TB.push(q);
    SL.push(s);
    [].forEach.call(s.querySelectorAll(".bk-list button"), function(k, n) {
      k.onclick = function() {
        bmine = true;
        note(i2, n);
      };
    });
    note(i2, 0, true);
    s.inert = true;
  });
  function under() {
    var q = TB[cur];
    mark.style.width = q.offsetWidth + "px";
    mark.style.height = q.offsetHeight + "px";
    mark.style.transform = "translate(" + q.offsetLeft + "px," + q.offsetTop + "px)";
    mark.style.setProperty("--k", B[cur][1]);
  }
  function open(b) {
    if (b === cur) return;
    var was = cur, s = SL[b], o = SL[was], T = { duration: 620, easing: "cubic-bezier(.32,.72,.16,1)", fill: "both" };
    cur = b;
    TB.forEach(function(q, i2) {
      q.setAttribute("aria-pressed", String(i2 === b));
    });
    SL.forEach(function(x, i2) {
      x.inert = i2 !== b;
    });
    under();
    s.classList.add("show");
    s.style.zIndex = ++top;
    if (!o || red) {
      SL.forEach(function(x) {
        if (x !== s) x.classList.remove("show");
      });
      return;
    }
    var d = b > was ? 1 : -1, from = getComputedStyle(o).transform;
    [s, o].forEach(function(x) {
      x.getAnimations().forEach(function(a) {
        a.cancel();
      });
    });
    o.animate([{ transform: from === "none" ? "translateX(0)" : from }, { transform: "translateX(" + -22 * d + "%)" }], T);
    s.animate([{ transform: "translateX(" + 100 * d + "%)" }, { transform: "translateX(0)" }], T).finished.then(function() {
      if (cur !== b) return;
      SL.forEach(function(x) {
        if (x !== s) {
          x.classList.remove("show");
          x.getAnimations().forEach(function(a) {
            a.cancel();
          });
        }
      });
    }, function() {
    });
  }
  open(0);
  new ResizeObserver(under).observe(tabs);
  if (document.fonts) document.fonts.ready.then(under);
  NL.every(bk, 5200, function() {
    open((cur + 1) % B.length);
  }, function() {
    return bmine;
  });
  var F = [["Quadratic formula", "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}"], ["Photosynthesis", "\\ce{6CO2 + 6H2O -> C6H12O6 + 6O2}"], ["An integral", "\\int_0^1 x \\, dx = \\frac{1}{2}"], ["Waves", "v = f\\lambda"], ["Iron ions", "\\ce{Fe^2+ -> Fe^3+ + e-}"]];
  var inp = $("mxi"), out = $("mx").firstElementChild, set = document.querySelector(".mx-set"), tm = 0, fi = -1, mm = false;
  function show() {
    var h = tex(inp.value, true);
    if (h) out.innerHTML = h;
    fit();
  }
  function fit() {
    var k = out.querySelector(".katex-html");
    out.style.fontSize = "";
    if (k) {
      var w = k.getBoundingClientRect().width, W = out.clientWidth - 40;
      if (w > W) out.style.fontSize = Math.max(12, parseFloat(getComputedStyle(out).fontSize) * W / w) + "px";
    }
  }
  function play(n) {
    clearInterval(tm);
    fi = n;
    [].forEach.call(set.children, function(q, i2) {
      q.setAttribute("aria-pressed", String(i2 === n));
    });
    var t = F[n][1], k = 0;
    if (red) {
      inp.value = t;
      show();
      return;
    }
    inp.value = "";
    tm = setInterval(function() {
      k += 1;
      inp.value = t.slice(0, k);
      show();
      if (k >= t.length) clearInterval(tm);
    }, 42);
  }
  F.forEach(function(f, i2) {
    var q = el('<button type="button" class="tbtn">' + f[0] + "</button>");
    q.onclick = function() {
      mm = true;
      play(i2);
    };
    set.appendChild(q);
  });
  inp.addEventListener("focus", function() {
    mm = true;
    clearInterval(tm);
  });
  inp.addEventListener("input", function() {
    [].forEach.call(set.children, function(q) {
      q.setAttribute("aria-pressed", "false");
    });
    show();
  });
  inp.value = F[0][1];
  show();
  NL.seen($("mx"), function() {
    if (!mm && fi < 0) play(0);
  }, 0.5);
  NL.every($("mx"), 6200, function() {
    play((fi + 1) % F.length);
  }, function() {
    return mm;
  });
  addEventListener("resize", fit);
  var Q = [["What do mitochondria do?", "Release energy in respiration.", GR], ["Differentiate y = x².", tex("\\frac{dy}{dx} = 2x") || "dy/dx = 2x", BL], ["What is the wave speed equation?", (tex("v = f\\lambda") || "v = fλ") + ", frequency times wavelength.", TE], ["How do you say thank you, formally?", '<span lang="ko">감사합니다.</span>', PL]], fq = $("fq");
  Q.forEach(function(q) {
    var b = el('<button type="button" aria-expanded="false" style="--b:' + q[2][0] + ";--c:" + q[2][1] + '"><span class="q">' + q[0] + '</span><span class="a"><span>' + q[1] + '</span></span><span class="f"></span></button>');
    b.lastChild.previousSibling.setAttribute("aria-hidden", "true");
    b.onclick = function() {
      var o = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(o));
      b.children[1].setAttribute("aria-hidden", String(!o));
      fqm = true;
    };
    fq.appendChild(b);
  });
  var fqm = false;
  $("fqall").onclick = function() {
    fqm = true;
    [].forEach.call(fq.children, function(b, i2) {
      setTimeout(function() {
        b.setAttribute("aria-expanded", "false");
        b.children[1].setAttribute("aria-hidden", "true");
      }, i2 * 90);
    });
  };
  NL.seen(fq, function() {
    if (!fqm) setTimeout(function() {
      if (!fqm) fq.children[0].click();
    }, 900);
  }, 0.5);
  (function() {
    var T = "Plants make their own food in the chloroplasts, using light trapped by chlorophyll. Carbon dioxide comes in through the stomata and water comes up from the roots. Out of that they build glucose, and let oxygen go. On a dull day light is the limiting factor, on a cold one it is temperature.", CN = { coral: [14, "90% 88%", "68% 48%"], amber: [40, "90% 85%", "62% 38%"], lime: [96, "58% 82%", "48% 33%"], sage: [140, "55% 83%", "46% 36%"], teal: [178, "62% 80%", "66% 32%"], sky: [205, "88% 86%", "72% 42%"], slate: [218, "30% 87%", "18% 44%"], indigo: [250, "74% 91%", "54% 56%"], violet: [273, "72% 90%", "52% 54%"], rose: [342, "88% 90%", "62% 48%"] }, CK = Object.keys(CN), hpt = $("hpt"), bar = $("cbb"), layer = 0, sa = -1, sb = -1, pm = false, drag = false;
    function col(n, l) {
      var c = CN[n];
      return c ? "hsl(" + c[0] + " " + c[l + 1] + ")" : n;
    }
    hpt.innerHTML = T.split(/(\s+|[.,])/).filter(Boolean).map(function(w) {
      return "<span>" + w + "</span>";
    }).join("");
    var W = [].slice.call(hpt.children), isW = function(i2) {
      return W[i2] && /\w/.test(W[i2].textContent);
    };
    bar.innerHTML = '<button type="button" class="ly" aria-pressed="true" aria-label="Highlight"><i></i></button><button type="button" class="ly" aria-pressed="false" aria-label="Text colour">A</button><hr>' + CK.map(function(n) {
      return '<button type="button" class="sw" data-n="' + n + '" aria-label="' + n[0].toUpperCase() + n.slice(1) + '"></button>';
    }).join("") + '<label class="sw any" style="--s:#d8805f"><svg width="13" height="13" viewBox="0 0 13 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6.5 1.5v10M1.5 6.5h10"/></svg><input type="color" value="#d8805f" aria-label="Any colour"></label><button type="button" class="no" aria-label="Remove colour"><svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg></button>';
    var LY = bar.querySelectorAll(".ly"), SW = [].slice.call(bar.querySelectorAll("button.sw")), any = bar.querySelector("input");
    function lay(l) {
      layer = l;
      [].forEach.call(LY, function(b, i2) {
        b.setAttribute("aria-pressed", String(i2 === l));
      });
      SW.forEach(function(b) {
        b.style.setProperty("--s", col(b.dataset.n, l));
      });
    }
    lay(0);
    function sel(a, b) {
      sa = Math.min(a, b);
      sb = Math.max(a, b);
      W.forEach(function(s, i2) {
        s.classList.toggle("sel", sa >= 0 && i2 >= sa && i2 <= sb);
      });
    }
    function show2(v) {
      bar.classList.toggle("on", v);
      if (!v || sa < 0) return;
      var h = hpt.parentNode, H = h.getBoundingClientRect(), q = W[sb].getClientRects(), e = q[q.length - 1], f = W[sa].getClientRects()[0], l = f.top < e.top - 4 ? e.left - 60 : (f.left + e.right) / 2 - bar.offsetWidth / 2;
      bar.style.left = Math.round(Math.max(8, Math.min(l - (l === e.left - 60 ? 0 : H.left), H.width - bar.offsetWidth - 8))) + "px";
      bar.style.top = Math.round(e.bottom - H.top + 9) + "px";
    }
    function paint(n) {
      if (sa < 0) return;
      for (var i2 = sa; i2 <= sb; i2++) W[i2].style[layer ? "color" : "backgroundColor"] = n ? col(n, layer) : "";
      W.forEach(function(s) {
        s.classList.remove("sel");
      });
    }
    function near(x, y) {
      var i2 = W.indexOf(document.elementFromPoint(x, y));
      return i2;
    }
    hpt.addEventListener("pointerdown", function(e) {
      var i2 = near(e.clientX, e.clientY);
      pm = true;
      if (i2 < 0) {
        sel(-1, -1);
        show2(false);
        return;
      }
      drag = true;
      show2(false);
      sel(i2, i2);
      if (e.pointerType === "mouse") e.preventDefault();
    });
    addEventListener("pointermove", function(e) {
      if (!drag) return;
      var i2 = near(e.clientX, e.clientY);
      if (i2 >= 0) sel(drag === true ? (drag = { a: sa }).a : drag.a, i2);
    });
    function up() {
      if (!drag) return;
      drag = false;
      while (sa < sb && !isW(sa)) sa++;
      while (sb > sa && !isW(sb)) sb--;
      if (!isW(sa)) {
        sel(-1, -1);
        return;
      }
      sel(sa, sb);
      show2(true);
    }
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    document.addEventListener("pointerdown", function(e) {
      if (pm && !hpt.parentNode.contains(e.target)) {
        sel(-1, -1);
        show2(false);
      }
    });
    addEventListener("keydown", function(e) {
      if (e.key === "Escape" && bar.classList.contains("on")) {
        sel(-1, -1);
        show2(false);
      }
    });
    [].forEach.call(LY, function(b, i2) {
      b.onclick = function() {
        pm = true;
        lay(i2);
      };
    });
    SW.forEach(function(b) {
      b.onclick = function() {
        pm = true;
        paint(b.dataset.n);
      };
    });
    any.addEventListener("input", function() {
      pm = true;
      any.parentNode.style.setProperty("--s", any.value);
      paint(any.value);
    });
    any.addEventListener("click", function() {
      pm = true;
    });
    bar.querySelector(".no").onclick = function() {
      pm = true;
      if (sa < 0) return;
      for (var i2 = sa; i2 <= sb; i2++) {
        W[i2].style.color = "";
        W[i2].style.backgroundColor = "";
      }
      W.forEach(function(s) {
        s.classList.remove("sel");
      });
    };
    var at = function(w) {
      return W.findIndex(function(s) {
        return s.textContent === w;
      });
    }, PL2 = [["chloroplasts", 1, "lime"], ["Carbon", 3, "sky"], ["water", 1, "sky"], ["stomata", 1, "lime"], ["glucose", 1, "teal"], ["oxygen", 1, "teal"], ["limiting", 3, "lime"]], pn = 0, ps = 0;
    function pick(k) {
      SW.forEach(function(b) {
        b.classList.toggle("hit", b.dataset.n === k);
      });
    }
    if (red) {
      PL2.forEach(function(p) {
        sel(at(p[0]), at(p[0]) + p[1] - 1);
        paint(p[2]);
      });
      sel(-1, -1);
    }
    NL.every(hpt, 760, function() {
      var p = PL2[pn];
      if (!p) {
        if (ps++ > 5) {
          W.forEach(function(s) {
            s.style.backgroundColor = "";
          });
          pn = ps = 0;
        } else if (ps === 2) {
          sel(-1, -1);
          show2(false);
        }
        return;
      }
      if (ps === 0) {
        pick("");
        sel(at(p[0]), at(p[0]) + p[1] - 1);
        show2(true);
        ps = 1;
      } else if (ps === 1) {
        pick(p[2]);
        ps = 2;
      } else {
        paint(p[2]);
        ps = 0;
        pn++;
      }
    }, function() {
      if (pm) pick("");
      return pm;
    });
    addEventListener("resize", function() {
      if (bar.classList.contains("on")) show2(true);
    });
  })();
  var J = [["Waves", "A wave carries energy from place to place. When two of them meet, you get", "Interference", GR, 0, 0], ["Interference", "Peaks meeting peaks add up. Peaks meeting dips cancel out. Trap that on a string and you get", "Standing waves", BL, 11, 7], ["Standing waves", "Some points never move at all. The number of still points gives you the", "Harmonics", PA, 23, 1], ["Harmonics", "Halve the string and the note goes up an octave. That is most of", "How a guitar works", PE, 34, 9], ["How a guitar works", "Lots of harmonics at once, each a little quieter than the last. That is the topic done.", "", PL, 21, 15]], jn = $("jn"), jm = false, ji = 0;
  jn.innerHTML = '<svg aria-hidden="true">' + J.slice(1).map(function() {
    return '<path pathLength="1"/>';
  }).join("") + "</svg>";
  var pa = jn.querySelectorAll("path");
  var A = J.map(function(j, i2) {
    var a = el('<article style="--b:' + j[3][0] + ";--c:" + j[3][1] + '"><h3>' + j[0] + "</h3><p>" + j[1] + (j[2] ? ' <button type="button">' + j[2] + "</button>." : ' <button type="button">Start again</button>') + "</p></article>");
    jn.appendChild(a);
    a.querySelector("button").onclick = function() {
      jm = true;
      jgo(i2 + 1);
    };
    return a;
  });
  function jgo(n) {
    ji = n >= J.length ? 0 : n;
    A.forEach(function(a, i2) {
      a.classList.toggle("on", i2 <= ji);
      a.classList.toggle("now", i2 === ji);
      a.inert = i2 > ji;
    });
    [].forEach.call(pa, function(p, i2) {
      p.classList.toggle("on", i2 < ji);
    });
  }
  function jl() {
    var W = jn.clientWidth, k = Math.max(0, W - 288) / (34 * 24);
    J.forEach(function(j, i3) {
      A[i3].style.left = Math.round(j[4] * k) * 24 + "px";
      A[i3].style.top = j[5] * 24 + "px";
    });
    for (var i2 = 0; i2 < 4; i2++) {
      var a = A[i2], b = A[i2 + 1], x = a.offsetLeft + 144, y = a.offsetTop + a.offsetHeight / 2, X = b.offsetLeft + 144, Y = b.offsetTop + b.offsetHeight / 2;
      pa[i2].setAttribute("d", i2 === 3 ? "M" + x + " " + (a.offsetTop + a.offsetHeight) + "V" + Y + "H" + (b.offsetLeft + 288) : "M" + x + " " + (Y > y ? a.offsetTop + a.offsetHeight : a.offsetTop) + "V" + Y + "H" + b.offsetLeft);
    }
  }
  jgo(0);
  jl();
  new ResizeObserver(jl).observe(jn);
  if (document.fonts) document.fonts.ready.then(jl);
  NL.every(jn, 2600, function() {
    jgo(ji + 1);
  }, function() {
    return jm;
  });
  var ln = function(a) {
    return a.map(function(w) {
      return '<span class="ln" style="width:' + w + '%"></span>';
    }).join("");
  };
  var C = [
    ["Tables", "Type <kbd>/table</kbd>. Add rows and columns from the + bars at their edges.", SG, '<table><tr><td>Wave</td><td>Speed</td></tr><tr><td>Sound</td><td>340 m/s</td></tr><tr class="nr"><td>Light</td><td>3 × 10⁸</td></tr></table>'],
    ["Checklists", "Coursework deadlines, ticked off right in the note.", PA, '<div class="ck"><span><i></i>Choose a question</span><span><i></i>First draft</span><span><i></i>Hand it in</span></div>'],
    ["Lecture slides in the note", "Drop in a PDF or a PowerPoint. It’s saved beside the note, and a click opens it in its own app.", BL, '<div class="slide">Lecture 9' + ln([90, 60]) + '</div><div class="pg" style="left:22%;right:22%;top:26px;height:170px">' + ln([60]) + "</div>"],
    ["Two notes side by side", "Open up to three notes in columns: the lecture on one side, your summary on the other.", PE, '<div class="pg sd" style="left:20px;width:calc(50% - 26px);top:26px;height:170px">Lecture' + ln([90, 96, 70, 88, 50]) + '</div><div class="pg sd2" style="right:20px;width:calc(50% - 26px);top:26px;height:170px">Mine' + ln([80, 40]) + "</div>"],
    ["An easier reading font", "Turn on the Easier reading font for any space that needs it.", PL, '<div class="er a">Read it once, slowly.</div><div class="er b">Read it once, slowly.</div>'],
    ["Bring last year with you", "Notes from Notion, Google Keep, Apple Notes or Word come across, into a space of their own.", TE, '<div class="pg" style="left:26px;top:30px;width:92px;height:112px">Year 12' + ln([90, 70, 86, 50]) + '</div><div class="pg mv" style="right:26px;top:30px;width:92px;height:112px">Year 13' + ln([90, 40]) + "</div>"],
    ["Archive a finished module", "Out of the way, still searchable, ready to put back when the exam comes round.", GR, '<div class="pg mod">Module 1' + ln([90, 70, 80]) + '</div><div class="bx">Archive</div>'],
    ["Revision videos in the note", "Paste a YouTube link and it becomes the video’s title. Switch on Player view and it plays right there.", SG, '<div class="pl"></div>']
  ], pc = $("pc");
  C.forEach(function(c) {
    var l = el('<li><div class="v" aria-hidden="true" style="--b:' + c[2][0] + ";--c:" + c[2][1] + '">' + c[3] + "</div><h3>" + c[0] + "</h3><p>" + c[1] + "</p></li>");
    pc.appendChild(l);
    l.addEventListener("pointerenter", function() {
      l.classList.toggle("go");
    });
  });
  if (red) [].forEach.call(pc.children, function(l) {
    l.classList.add("go");
  });
  var pi = 0;
  NL.every(pc, 1100, function() {
    pc.children[pi * 3 % 8].classList.toggle("go");
    pi++;
  });
})();
