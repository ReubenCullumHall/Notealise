/* Tutorials page. A new guide needs a card here (C) and `python3 tools/tutorials-index.py` for the search. */

(function() {
  var $ = function(i2) {
    return document.getElementById(i2);
  }, red = NL.red, GR = ["#1f5a48", "#e6f3ec"], PA = ["#f8f5ee", "#221d18"], BL = ["#2c539f", "#eaf0ff"], PE = ["#e9b8a0", "#3a160a"], TE = ["#cf6a43", "#fff4ec"], PL = ["#6b2f52", "#fbe6f1"], SG = ["#c3dccd", "#14382b"];
  function wv(c) {
    var s = "";
    for (var i2 = 0; i2 < 30; i2++) s += '<i style="--i:' + i2 + ";height:" + Math.round(14 + Math.abs(Math.sin(i2 * 1.5) * Math.cos(i2 * 0.4)) * 84) + '%"' + (c && i2 > 10 && i2 < 19 ? ' class="x"' : "") + "></i>";
    return s;
  }
  var C = {
    format: ["Format bar and / commands", "The bar above a note, its keys, and the / list of commands.", PE, '<span class="tv-bar"><i><b style="font-size:19px">B</b></i><i style="font-style:italic">I</i><i><u>U</u></i><i>H1</i></span><span class="tv-t">Show it, <em>don’t tell it</em></span>'],
    colours: ["Colours", "Highlights, text colours, colours of your own, and a colour for every heading.", PA, '<span class="tv-c"><em style="--h:#f2a68c">Coral</em> for terms, <em style="--h:#97d9d3">teal</em> for causes, <em style="--h:#bfe08f">lime</em> for dates.</span>'],
    blocks: ["Maths, tables and toggles", "Formulas, tables and toggle lists, and how to change each one.", BL, '<span class="tv-g"><p><u></u>Area of a circle</p><p>A = πr²</p></span>'],
    voice: ["Voice notes", "Recording, listening, and linking to a moment.", GR, '<span class="tv-w a">' + wv() + "</span>"],
    "voice-editing": ["Editing and transcribing", "Turn a voice note into text, and trim or tidy the recording.", PL, '<span class="tv-w b">' + wv(1) + "</span>"],
    linking: ["Linking your notes", "Every kind of [[link]] and how to make each one.", SG, '<span class="tv-l">[[Waves]]</span><span>Waves</span><span class="pp">Waves<br><span style="opacity:.6;font-size:16px">How energy travels</span></span>'],
    tabs: ["Tabs and columns", "Several notes open at once, side by side, and changing space.", TE, '<span class="pp tv-p1">Lecture</span><span class="pp tv-p2">My summary</span>'],
    moving: ["Moving things around", "Dragging lines, notes and files to where they belong.", PL, '<span class="pp tv-m">Write the essay</span><span class="pp tv-m">Check the sources</span><span class="pp tv-m">Plan the argument</span>'],
    archive: ["Archive and earlier versions", "Putting notes away, getting them back from the archive or the Bin, and seeing what a note used to say.", SG, '<span class="pp tv-a">Year 12</span><span class="tv-b">Archive</span>']
  };
  function card(k) {
    var c = C[k];
    return '<a class="tc" href="tutorials/' + k + '.html" style="--b:' + c[2][0] + ";--c:" + c[2][1] + '"><span class="v" aria-hidden="true">' + c[3] + "</span><b>" + c[0] + "</b><span>" + c[1] + "</span></a>";
  }
  $("tug").innerHTML = "<h2>Writing in a note</h2>" + ["format", "colours", "blocks"].map(card).join("") + '<div class="duo"><h2>Voice notes</h2>' + ["voice", "voice-editing"].map(card).join("") + "<h2>Links between notes</h2>" + card("linking") + "</div><h2>Organising your notes</h2>" + ["tabs", "moving", "archive"].map(card).join("");
  if (innerWidth >= 992) {
    var d = document.querySelector(".duo"), h = d.querySelectorAll("h2")[1];
    d.insertBefore(h, d.children[1]);
  }
  var T = [].slice.call(document.querySelectorAll(".tc")), i = 0;
  T.forEach(function(t) {
    t.addEventListener("pointerenter", function() {
      t.classList.toggle("go");
    });
    t.addEventListener("focus", function() {
      t.classList.add("go");
    });
    var vis = NL.seen(t);
    if (red) t.classList.add("go");
    else setInterval(function() {
      if (vis.on && !document.hidden && !t.matches(":hover")) t.classList.toggle("go");
    }, 2900 + T.indexOf(t) % 4 * 430);
  });
  var F = window.FIND, Q = $("tuq"), U = $("tur"), m = false, tm = 0, W = { photo: "picture image", delete: "bin remove", undo: "version undo", colour: "highlight colour", color: "colour", maths: "formula maths", equation: "formula", record: "record voice", transcribe: "text transcribe", split: "side column", find: "open", move: "drag move", bring: "back", table: "table" }, stop = /^(a|an|the|my|to|do|how|i|in|of|make|add|put|is|it|and|note|notes)$/;
  function score(f, ws) {
    var a = f[0].toLowerCase(), b = f[2].toLowerCase(), c = f[3] || "", s = 0;
    ws.forEach(function(w) {
      var v = [w].concat((W[w] || "").split(" ").filter(Boolean)), r = 0;
      v.forEach(function(x, k) {
        var y = x.replace(/(ing|s)$/, "");
        if (y.length < 2) return;
        if (a.indexOf(y) >= 0) r = Math.max(r, k ? 2.5 : 4);
        else if (c.indexOf(y) >= 0) r = Math.max(r, k ? 1 : 2);
        else if (b.indexOf(y) >= 0) r = Math.max(r, 0.5);
      });
      s += r;
    });
    return s;
  }
  function find() {
    var ws = Q.value.toLowerCase().split(/\W+/).filter(function(w) {
      return w && !stop.test(w);
    }), r = ws.length ? F.map(function(f) {
      return [score(f, ws), f];
    }).filter(function(x) {
      return x[0] > 0;
    }).sort(function(a, b) {
      return b[0] - a[0];
    }).slice(0, 4).map(function(x) {
      return x[1];
    }) : F.filter(function(f, i2) {
      return i2 % 11 === 3;
    }).slice(0, 4);
    U.innerHTML = "";
    (r.length ? r : []).forEach(function(f) {
      var l = document.createElement("li"), a = document.createElement("a"), s = document.createElement("span");
      a.href = f[1];
      a.textContent = f[0];
      s.textContent = f[2];
      a.appendChild(s);
      l.appendChild(a);
      U.appendChild(l);
    });
    if (!r.length) U.innerHTML = '<li style="padding:18px 0;font:400 17px/1.5 var(--face);color:var(--soft)">No guide for that yet. Try another word, or look through the guides below.</li>';
  }
  Q.addEventListener("input", function() {
    m = true;
    clearInterval(tm);
    find();
  });
  Q.addEventListener("focus", function() {
    if (!m) {
      m = true;
      clearInterval(tm);
      Q.value = "";
      find();
    }
  });
  var A = ["make a table", "link to a heading", "cut the silences", "get a note back", "open two side by side", "highlight a word"], n = -1;
  function play() {
    n = (n + 1) % A.length;
    var k = 0, t = A[n];
    clearInterval(tm);
    if (red) {
      Q.value = t;
      find();
      return;
    }
    tm = setInterval(function() {
      Q.value = t.slice(0, ++k);
      if (k >= t.length) {
        clearInterval(tm);
        find();
      }
    }, 58);
  }
  Q.value = A[0];
  find();
  n = 0;
  NL.every(Q, 4200, play, function() {
    return m;
  });
})();
