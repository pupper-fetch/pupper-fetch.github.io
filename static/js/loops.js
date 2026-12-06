// Looping clips (video[data-loop]): a pause/play button on each, no autoplay when the visitor
// asks for reduced motion, and play only while on screen (saves data on phones).
(function () {
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var videos = Array.prototype.slice.call(document.querySelectorAll("video[data-loop]"));

  videos.forEach(function (v) {
    var userPaused = reduce;
    if (reduce) { v.removeAttribute("autoplay"); v.pause(); }

    var wrap = v.parentNode;
    wrap.classList.add("loop");
    var b = document.createElement("button");
    b.type = "button";
    b.className = "loop-toggle";
    function label() {
      var paused = v.paused || userPaused;
      b.textContent = paused ? "Play" : "Pause";
      b.setAttribute("aria-label", (paused ? "Play" : "Pause") + " video: " + (v.getAttribute("aria-label") || ""));
    }
    b.addEventListener("click", function () {
      userPaused = !userPaused;
      if (userPaused) v.pause(); else v.play();
    });
    v.addEventListener("play", label);
    v.addEventListener("pause", label);
    wrap.appendChild(b);
    label();

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting && !userPaused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
          else if (!e.isIntersecting) v.pause();
        });
      }, { threshold: 0.25 }).observe(v);
    }
  });
})();
