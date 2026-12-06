// The state machine diagram: pick a game (fetch / self-play), click a state to see it,
// or play through the game's loop. Without JS every panel simply shows, stacked.
(function () {
  var root = document.querySelector(".fsm");
  if (!root) return;
  var PATHS = { fetch: ["s1", "s2", "s3", "s4a"], play: ["s2", "s3", "s4b"] };
  var modeButtons = root.querySelectorAll(".mode button");
  var stateButtons = root.querySelectorAll("[data-state]");
  var panels = root.querySelectorAll(".panel");
  var playBtn = root.querySelector(".fsm-play");
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mode = "fetch", current = "s1", timer = null;

  root.classList.add("js");
  playBtn.hidden = false;

  function inMode(btn) {
    var holder = btn.hasAttribute("data-modes") ? btn : btn.parentNode;
    return (holder.getAttribute("data-modes") || "").split(" ").indexOf(mode) >= 0;
  }

  function show(id) {
    current = id;
    panels.forEach(function (p) { p.hidden = p.id !== id; });
    stateButtons.forEach(function (b) {
      var on = b.getAttribute("data-state") === id;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function setMode(m) {
    stop();
    mode = m;
    root.setAttribute("data-mode", m);
    modeButtons.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-mode") === m ? "true" : "false"); });
    stateButtons.forEach(function (b) { b.classList.toggle("off", !inMode(b)); });
    show(PATHS[m][0]);
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    playBtn.textContent = "Play through";
    playBtn.setAttribute("aria-pressed", "false");
  }

  function step() {
    var path = PATHS[mode];
    var i = path.indexOf(current);
    show(path[(i + 1) % path.length]);
  }

  modeButtons.forEach(function (b) {
    b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); });
  });
  stateButtons.forEach(function (b) {
    b.addEventListener("click", function () {
      stop();
      var id = b.getAttribute("data-state");
      if (!inMode(b)) setMode(id === "s4b" ? "play" : "fetch");
      show(id);
    });
  });
  playBtn.addEventListener("click", function () {
    if (timer) { stop(); return; }
    playBtn.textContent = "Stop";
    playBtn.setAttribute("aria-pressed", "true");
    if (PATHS[mode].indexOf(current) < 0) show(PATHS[mode][0]);
    timer = setInterval(step, reduce ? 5000 : 3000);
  });

  setMode("fetch");
})();
