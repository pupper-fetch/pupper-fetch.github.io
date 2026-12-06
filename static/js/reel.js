// Videos: one player with Previous / Next and a row of thumbnails (the posters). Switching pauses the
// video you leave. Arrow keys work while focus is inside the player. Without JS all videos show, stacked.
(function () {
  var reel = document.querySelector(".reel");
  if (!reel) return;
  var items = Array.prototype.slice.call(reel.querySelectorAll(".reel-item"));
  if (items.length < 2) return;
  reel.classList.add("js");
  var current = 0;

  var nav = document.createElement("div");
  nav.className = "reel-nav";
  var prev = button("Previous", "reel-prev");
  var count = document.createElement("span");
  count.className = "reel-count";
  count.setAttribute("aria-live", "polite");
  var next = button("Next", "reel-next");
  nav.appendChild(prev); nav.appendChild(count); nav.appendChild(next);

  var thumbs = document.createElement("div");
  thumbs.className = "reel-thumbs";
  var thumbButtons = items.map(function (item, i) {
    var v = item.querySelector("video");
    var b = document.createElement("button");
    b.type = "button";
    b.className = "reel-thumb";
    b.setAttribute("aria-label", "Show video " + (i + 1) + ": " + item.querySelector("strong").textContent);
    var img = document.createElement("img");
    img.src = v.getAttribute("poster");
    img.alt = "";
    img.loading = "lazy";
    b.appendChild(img);
    b.addEventListener("click", function () { show(i); });
    thumbs.appendChild(b);
    return b;
  });

  reel.appendChild(nav);
  reel.appendChild(thumbs);

  function button(text, cls) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    return b;
  }

  function show(i) {
    var n = items.length;
    i = (i + n) % n;
    var leaving = items[current].querySelector("video");
    if (i !== current && !leaving.paused) leaving.pause();
    current = i;
    items.forEach(function (item, k) { item.hidden = k !== i; });
    thumbButtons.forEach(function (b, k) { b.setAttribute("aria-current", k === i ? "true" : "false"); });
    count.textContent = (i + 1) + " / " + n;
  }

  prev.addEventListener("click", function () { show(current - 1); });
  next.addEventListener("click", function () { show(current + 1); });
  reel.addEventListener("keydown", function (e) {
    if (e.target.tagName === "VIDEO") return;   // let the player use its own arrow keys
    if (e.key === "ArrowLeft") { show(current - 1); e.preventDefault(); }
    if (e.key === "ArrowRight") { show(current + 1); e.preventDefault(); }
  });

  show(0);
})();
