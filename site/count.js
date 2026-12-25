/* Counts visits with Vercel Web Analytics: no cookies, nobody identified. The privacy page ("Counting visits")
   says exactly what is recorded, so change both together.
   - Never load this on a page whose address carries someone's own words (after a # or a ?).
   - Only the page's path is ever sent. Anything after a ? or # is cut off first.
   - Only on the real site, and never for someone who pressed "Don't count my visits" (nl-no-count). */
(function () {
  if (!/^(www\.)?notealise\.com$/.test(location.hostname) || location.hash.length > 60) return;
  function saidNo() { try { return localStorage.getItem("nl-no-count") === "1"; } catch (e) { return false; } }
  if (saidNo()) return;
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.va("beforeSend", function (event) {
    if (saidNo()) return null;
    try { var u = new URL(event.url); event.url = u.origin + u.pathname; } catch (e) { return null; }
    return event;
  });
  var s = document.createElement("script");
  s.defer = true;
  s.src = "/_vercel/insights/script.js";
  document.head.appendChild(s);
})();
