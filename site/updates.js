/* What's new: one dot for each change. It reads the cards tools/whats-new.py writes into updates.html,
   so a release needs nothing here. */

(function() {
  var $ = function(i) {
    return document.getElementById(i);
  }, R = [].map.call(document.querySelectorAll("#rels .rel"), function(a) {
    return { v: a.getAttribute("data-version"), d: a.querySelector("time").textContent, i: [].map.call(a.querySelectorAll("li p"), function(p) {
      return p.innerHTML;
    }) };
  }).reverse(), K = ["#cf6a43", "#2c7a5f", "#4a74c9", "#b0578a", "#d99a78", "#5f9e86"], red = NL.red, ch = $("ch"), cur = -1, q = "";
  var txt = function(h) {
    var d = document.createElement("div");
    d.innerHTML = h;
    return d.textContent;
  }, X = R.map(function(r) {
    return r.i.map(txt);
  }), lead = function(t) {
    t = t.split(/ — |\. /)[0].replace(/\.$/, "");
    return t.length > 110 ? t.slice(0, 108).replace(/\s\S*$/, "") + "…" : t;
  };
  ch.innerHTML = R.map(function(r, i) {
    return '<button type="button" aria-pressed="false" aria-label="' + r.d + ", " + r.i.length + ' changes" style="--k:' + K[i % 6] + '"><span class="dts">' + r.i.map(function() {
      return "<i></i>";
    }).join("") + '</span><span class="lb"><b>' + r.d.replace(/ \d{4}$/, "").replace(/(\d+ \w{3})\w*/, "$1") + "</b>" + r.v + "</span></button>";
  }).join("");
  var B = [].slice.call(ch.children), D = B.map(function(b) {
    return [].slice.call(b.querySelectorAll("i"));
  });
  function size() {
    var sm = innerWidth < 992, s = sm ? 13 : Math.max(9, Math.min(16, Math.floor((ch.clientWidth / R.length - 12) / 4) - 3));
    ch.style.setProperty("--s", s + "px");
    ch.style.setProperty("--n", 4);
  }
  function rows(a) {
    $("rdl").innerHTML = a.map(function(p) {
      return '<li style="--k:' + K[p[0] % 6] + '"><div><p>' + R[p[0]].i[p[1]] + "</p>" + (q ? "<small>" + R[p[0]].d + "</small>" : "") + "</div></li>";
    }).join("");
  }
  function pick(n, j) {
    q = "";
    $("uf").value = "";
    $("ufo").textContent = "";
    ch.classList.remove("q");
    cur = n;
    B.forEach(function(b, i) {
      b.setAttribute("aria-pressed", String(i === n));
    });
    $("rdt").textContent = R[n].d.replace(/ \d{4}$/, "");
    $("rdp").textContent = "Version " + R[n].v + (n === R.length - 1 ? ", the latest" : "") + ". " + R[n].i.length + " changes.";
    $("old").disabled = n === 0;
    $("new").disabled = n === R.length - 1;
    rows(R[n].i.map(function(_, i) {
      return [n, i];
    }));
    if (j !== void 0) {
      var l = $("rdl").children[j];
      l.scrollIntoView({ block: "center", behavior: red ? "auto" : "smooth" });
      l.classList.add("lit");
      setTimeout(function() {
        l.classList.remove("lit");
      }, 1900);
    }
  }
  function find() {
    q = $("uf").value.trim().toLowerCase();
    if (q.length < 2) {
      ch.classList.remove("q");
      q = "";
      if (cur >= 0) var k2 = $("uf").value, _ = pick(cur);
      $("uf").value = k2 || "";
      return;
    }
    var h = [];
    X.forEach(function(r, i) {
      r.forEach(function(t, j) {
        var ok = t.toLowerCase().indexOf(q) >= 0;
        D[i][j].classList.toggle("hit", ok);
        if (ok) h.push([i, j]);
      });
    });
    ch.classList.add("q");
    h.reverse();
    $("ufo").textContent = h.length === 1 ? "1 change" : h.length + " changes";
    B.forEach(function(b) {
      b.setAttribute("aria-pressed", "false");
    });
    $("rdt").textContent = h.length ? "“" + $("uf").value.trim() + "”" : "Nothing yet";
    $("rdp").textContent = h.length ? "Newest first." : "No update has mentioned that. Try a shorter word.";
    $("old").disabled = $("new").disabled = true;
    rows(h);
  }
  $("uf").addEventListener("input", find);
  $("old").onclick = function() {
    pick(cur - 1);
  };
  $("new").onclick = function() {
    pick(cur + 1);
  };
  B.forEach(function(b, i) {
    b.addEventListener("click", function(e) {
      var j = D[i].indexOf(e.target);
      if (j >= 0) pick(i, j);
      else pick(i);
    });
    b.addEventListener("pointerover", function(e) {
      var j = D[i].indexOf(e.target);
      say(i, j);
    });
  });
  function say(i, j) {
    $("chl").textContent = j >= 0 ? lead(X[i][j]) : R[i].d + ", " + R[i].i.length + " changes";
  }
  size();
  pick(R.length - 1);
  say(R.length - 1, 0);
  new ResizeObserver(size).observe(ch);
  if (!red) D.forEach(function(d, i) {
    d.forEach(function(e, j) {
      var a = (i * 31 + j * 137.5) * Math.PI / 180, r = 90 + j * 53 % 130;
      e.animate([{ transform: "translate(" + Math.cos(a) * r + "px," + (Math.sin(a) * r - 60) + "px)", opacity: 0 }, { transform: "translate(" + Math.cos(a) * r * 0.55 + "px," + (Math.sin(a) * r * 0.55 - 30) + "px)", opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }], { duration: 1150, delay: i * 70 + j * 9, easing: "cubic-bezier(.5,0,.15,1.2)", fill: "backwards" });
    });
  });
  var m = false, k = 0;
  ch.addEventListener("pointerover", function() {
    m = true;
    D.forEach(function(d) {
      d.forEach(function(e) {
        e.classList.remove("hot");
      });
    });
  });
  var L = R.length - 1, hot;
  NL.every(ch, 2400, function() {
    if (q) return;
    if (hot) hot.classList.remove("hot");
    k++;
    var i = (L * 7 - k * 5 + R.length * 99) % R.length, j = k * 3 % D[i].length;
    hot = D[i][j];
    hot.classList.add("hot");
    say(i, j);
  }, function() {
    return m;
  });
  $("total").textContent = R.reduce(function(n, r) {
    return n + r.i.length;
  }, 0);
})();
