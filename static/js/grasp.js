// The grasp, step by step: tabs for the six steps (real pictures), and a simulated wrist camera
// that runs the rules of so101_pickup/pick_ball.py with its gains (at 2x speed):
//   center   base + wrist bring the ball to the hover point          (CENTER_KP 2/s, within 25 px for 0.5 s)
//   measure  ONCE per taught poses, not per grasp: test moves of base, wrist, reach -> image Jacobian
//            (NUDGE 5 deg, 5 deg, 0.15), saved to pick_jacobian.json; every pickup loads it
//   approach du = J^-1 (KP * error); the size goal ramps up only while lined up within 35 px
//            (KP 1.5, 1.5, 0.8 /s; APPROACH_RATE 0.15 /s; MAX_RATE 20 deg/s, 20 deg/s, 0.12 /s)
//   grasp    close at 25 units/s; motor 5 behind = contact; squeeze 3 more
//   lift     back toward hover; held if the ball still looks >= ~70% as big
(function () {
  // ---- step tabs
  var steps = document.querySelectorAll(".gsteps > li");
  var grasp = document.querySelector(".grasp");
  if (!grasp) return;
  grasp.classList.add("js");
  function select(i) {
    steps.forEach(function (li, k) {
      li.classList.toggle("on", k === i);
      li.querySelector("button").setAttribute("aria-expanded", k === i ? "true" : "false");
    });
  }
  steps.forEach(function (li, k) {
    li.querySelector("button").addEventListener("click", function () { select(k); });
  });
  select(1);

  // ---- simulated wrist camera
  var sim = grasp.querySelector(".grasp-sim");
  var canvas = sim && sim.querySelector("canvas");
  if (!canvas || !canvas.getContext) return;
  sim.hidden = false;
  var ctx = canvas.getContext("2d");
  var W = canvas.width, H = canvas.height;
  var phaseEl = sim.querySelector(".g-phase");
  var out = {};
  sim.querySelectorAll("[data-r]").forEach(function (el) { out[el.getAttribute("data-r")] = el; });

  var SPEED = 2;
  var HOVER_PT = [340, 220], GOAL = [340, 170];           // pick_ball CENTER_POINT + GOAL_SHIFT_PX (shifted to the middle of this view)
  var S0 = 0, S_GOAL = 1.8;                               // log size at hover / at the taught grasp
  var R0 = 30;                                            // ball radius (px) at hover
  // How the camera sees the controls (the camera is turned 90 deg: base -> up/down, wrist -> sideways).
  var J = [[1.5, 16, -40],    // x  per (pan deg, flex deg, reach)
           [-16, 1.0, 60],    // y
           [0, 0, S_GOAL]];   // log size
  var KP = [1.5, 1.5, 0.8], SCALE = [100, 100, 0.25], MAXR = [20, 20, 0.12];

  var st;
  function reset(bx, by) {
    st = {
      phase: "idle", t: 0, hold: 0,
      u: [0, 0, 0],                       // pan, flex, reach
      w: [bx == null ? 110 + Math.random() * 240 : bx, by == null ? 70 + Math.random() * 250 : by],   // left of the fixed jaw
      sGoal: S0, grip: 100, gripCmd: 100, contact: null, jRows: 0, held: null
    };
    render(); readout();
  }

  function feat(u) {
    u = u || st.u;
    return [st.w[0] + J[0][0] * u[0] + J[0][1] * u[1] + J[0][2] * u[2],
            st.w[1] + J[1][0] * u[0] + J[1][1] * u[1] + J[1][2] * u[2],
            S0 + J[2][2] * u[2]];
  }
  function radius(s) { return R0 * Math.exp(s / 2); }   // log area -> radius

  function solve3(A, b) {   // Cramer's rule, A 3x3
    function det(m) {
      return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    }
    var d = det(A), x = [];
    for (var c = 0; c < 3; c++) {
      var m = A.map(function (row, r) { return row.map(function (v, k) { return k === c ? b[r] : v; }); });
      x.push(det(m) / d);
    }
    return x;
  }
  function clipRate(du, dt) {
    return du.map(function (v, i) { var m = MAXR[i] * dt; return Math.max(-m, Math.min(m, v)); });
  }

  var PHASE_TEXT = {
    idle: "Drag the ball anywhere, then run the pickup.",
    center: "Center: base and wrist bring the ball to the hover point.",
    measure: "Measuring the table (once, not every pickup): test moves of base, wrist and reach.",
    approach: "Approach: the saved table turns the error into joint moves; moving in while lined up.",
    grasp: "Grasp: closing until the motor feels the ball.",
    lift: "Lift: back up, checking the ball is still there.",
    done: "Holding the ball.",
    lost: "Lost the ball: back to hover, try again."
  };
  var PHASE_STEP = { measure: 0, idle: 1, center: 2, approach: 3, grasp: 4, lift: 5, done: 5 };
  function setPhase(p) {
    st.phase = p; st.t = 0; st.hold = 0;
    phaseEl.textContent = PHASE_TEXT[p];
    if (p in PHASE_STEP) select(PHASE_STEP[p]);
  }

  function update(dt) {
    st.t += dt;
    var f = feat(), du;
    if (st.phase === "center") {
      var ex = HOVER_PT[0] - f[0], ey = HOVER_PT[1] - f[1];
      du = solve3([[J[0][0], J[0][1], 0], [J[1][0], J[1][1], 0], [0, 0, 1]], [2.0 * ex * dt, 2.0 * ey * dt, 0]);
      du = clipRate(du, dt);
      st.u[0] += du[0]; st.u[1] += du[1];
      st.hold = Math.hypot(ex, ey) < 25 ? st.hold + dt : 0;
      if (st.hold > 0.5) { st.sGoal = feat()[2]; setPhase("approach"); }   // the saved table: no test moves
    } else if (st.phase === "measure") {
      // three nudges, 1.2 s each: pan, flex, reach out and back
      var k = Math.floor(st.t / 1.2), frac = (st.t % 1.2) / 1.2, nudge = [5, 5, 0.15];
      st.nudge = [0, 0, 0];
      if (k < 3) st.nudge[k] = nudge[k] * Math.sin(Math.PI * frac);
      st.jRows = Math.min(3, k);
      if (k >= 3) { st.nudge = [0, 0, 0]; setPhase("idle"); phaseEl.textContent = "Table measured and saved. Every pickup reuses it: run the pickup."; }
    } else if (st.phase === "approach") {
      var lined = Math.hypot(GOAL[0] - f[0], GOAL[1] - f[1]) < 35;
      if (lined) st.sGoal = Math.min(S_GOAL, st.sGoal + 0.15 * dt);
      var e = [(GOAL[0] - f[0]) / SCALE[0], (GOAL[1] - f[1]) / SCALE[1], (st.sGoal - f[2]) / SCALE[2]];
      var df = e.map(function (v, i) { return KP[i] * v * SCALE[i] * dt; });
      du = clipRate(solve3(J, df), dt);
      st.u = st.u.map(function (v, i) { return v + du[i]; });
      st.u[2] = Math.max(-0.3, Math.min(1.35, st.u[2]));
      f = feat();
      var ok = Math.abs(GOAL[0] - f[0]) < 15 && Math.abs(GOAL[1] - f[1]) < 15 && Math.abs(S_GOAL - f[2]) < 0.07;
      st.hold = ok ? st.hold + dt : 0;
      if (st.hold > 0.4) setPhase("grasp");
    } else if (st.phase === "grasp") {
      var touch = 40;                                     // gripper value where the claws meet the ball
      st.gripCmd -= 25 * dt;
      st.grip = Math.max(st.gripCmd, touch);              // the ball stops the motor
      if (st.contact == null && st.grip - st.gripCmd >= 5) st.contact = st.grip;
      if (st.contact != null && st.gripCmd <= st.contact - 3 - 5) { st.gripCmd = st.contact - 3; st.held = true; setPhase("lift"); }
    } else if (st.phase === "lift") {
      st.liftT = Math.min(1, st.t / 1.5);
      if (st.t > 1.7) {
        // pick_ball's check: a held ball still looks at least ~70% as big as at the grasp (log size within 0.35).
        // Here it rides in the claws, so it keeps its size.
        setPhase(S_GOAL - S_GOAL <= 0.35 ? "done" : "lost");
      }
    }
  }

  // ---- drawing
  var R_GOAL = R0 * Math.exp(S_GOAL / 2);                 // ball radius at the taught grasp
  var TIP_Y = GOAL[1] - 48;                               // finger tips reach just above the ball's middle
  // The SO-101 gripper has one fixed jaw (right, the ball comes up against it) and one moving jaw
  // (left). Open, the moving jaw is swung out of the camera's view; it sweeps in as the gripper closes.
  var LEFT_OPEN_X = -70, LEFT_TOUCH_X = GOAL[0] - R_GOAL;   // moving jaw's inner edge: open (off view) / touching
  function leftEdge(grip) { return LEFT_TOUCH_X - Math.max(0, grip - 40) / 60 * (LEFT_TOUCH_X - LEFT_OPEN_X); }

  function claws(grip, squeeze) {   // fingers rising from the bottom of the wrist view, around the grasp spot
    ctx.save();
    ctx.lineWidth = 2;
    [-1, 1].forEach(function (s) {
      var ix = s > 0 ? GOAL[0] + R_GOAL : leftEdge(grip) + squeeze;   // inner edge
      var ox = ix + s * 46;                               // outer edge at the tip
      var bx = ix + s * 120;                              // outer edge at the bottom (perspective: wider near the lens)
      var g = ctx.createLinearGradient(ix, 0, bx, 0);
      g.addColorStop(0, "#f2c6a2"); g.addColorStop(1, "#c98f69");
      ctx.fillStyle = g; ctx.strokeStyle = "#9c6b4e";
      ctx.beginPath();
      ctx.moveTo(ix + s * 6, H + 4);
      ctx.lineTo(ix, TIP_Y + 18);
      ctx.quadraticCurveTo(ix, TIP_Y, ix + s * 14, TIP_Y);
      ctx.lineTo(ox, TIP_Y + 8);
      ctx.lineTo(bx, H + 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // mounting holes, like the printed claw
      ctx.fillStyle = "rgba(90,55,35,0.55)";
      for (var k = 0; k < 3; k++) {
        ctx.beginPath(); ctx.arc(ix + s * (24 + k * 6), TIP_Y + 70 + k * 58, 4, 0, 2 * Math.PI); ctx.fill();
      }
    });
    ctx.restore();
  }
  function render() {
    var u = st.u.slice();
    if (st.nudge) u = u.map(function (v, i) { return v + st.nudge[i]; });
    var f = feat(u), r = radius(f[2]);
    var held = st.phase === "lift" || st.phase === "done";
    if (held) { f = [GOAL[0], GOAL[1], S_GOAL]; r = R_GOAL; }      // in the claws: it moves with the camera
    var lift = held ? (st.liftT == null ? 1 : st.liftT) : 0;

    // carpet
    ctx.fillStyle = "#26231f"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(255,255,255,0.05)"; ctx.lineWidth = 1;
    var off = (u[0] * 9 + u[1] * 6 + lift * 160) % 24;
    for (var i = -H; i < W + H; i += 24) { ctx.beginPath(); ctx.moveTo(i + off, 0); ctx.lineTo(i + off - H * 0.6, H); ctx.stroke(); }
    ctx.strokeStyle = "rgba(200,60,50,0.55)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(120 + u[1] * 14, -lift * 200); ctx.quadraticCurveTo(160 + u[1] * 14, H / 2 - lift * 200, 90 + u[1] * 14, H - lift * 200); ctx.stroke();
    if (lift) { ctx.fillStyle = "rgba(0,0,0," + (0.35 * lift) + ")"; ctx.fillRect(0, 0, W, H); }   // the floor drops away

    // targets
    var tgt = st.phase === "center" || st.phase === "idle" ? HOVER_PT : GOAL;
    ctx.setLineDash([6, 6]); ctx.strokeStyle = "#5ec8f0"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tgt[0], tgt[1], st.phase === "approach" ? radius(st.sGoal) : 22, 0, 2 * Math.PI); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(tgt[0] - 9, tgt[1]); ctx.lineTo(tgt[0] + 9, tgt[1]); ctx.moveTo(tgt[0], tgt[1] - 9); ctx.lineTo(tgt[0], tgt[1] + 9); ctx.stroke();

    // ball
    var g = ctx.createRadialGradient(f[0] - r * 0.3, f[1] - r * 0.3, r * 0.1, f[0], f[1], r);
    g.addColorStop(0, "#fffaf0"); g.addColorStop(0.75, "#f6e7d0"); g.addColorStop(1, "#d98c3a");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f[0], f[1], r, 0, 2 * Math.PI); ctx.fill();

    // claws: the moving jaw stays out of view until the grasp, then sweeps in until it touches the ball
    var closing = st.phase === "grasp" || held;
    claws(closing ? st.grip : 100, st.contact != null ? 3 : 0);

    // detector box + steering line
    if (!held && st.phase !== "grasp") {
      ctx.strokeStyle = "#4cd07d"; ctx.lineWidth = 2;
      ctx.strokeRect(f[0] - r - 4, f[1] - r - 4, 2 * r + 8, 2 * r + 8);
      ctx.fillStyle = "#4cd07d"; ctx.font = "bold 15px 'Space Mono', monospace";
      ctx.fillText("ball " + Math.round(2 * r) + " px", f[0] - r - 4, f[1] - r - 10);
      ctx.strokeStyle = "#e39b14";
      ctx.beginPath(); ctx.moveTo(f[0], f[1]); ctx.lineTo(tgt[0], tgt[1]); ctx.stroke();
    }

    // label
    ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillRect(12, 12, 250, 30);
    ctx.fillStyle = "#fff"; ctx.font = "bold 16px 'Space Mono', monospace";
    var label = { idle: "READY", center: "CENTER", measure: "MEASURE (ONCE) " + st.jRows + "/3", approach: "APPROACH", grasp: "GRASP", lift: "LIFT", done: "HOLDING", lost: "LOST" }[st.phase];
    ctx.fillText(label, 22, 33);
  }

  function readout() {
    out.pan.textContent = st.u[0].toFixed(1) + "°";
    out.flex.textContent = st.u[1].toFixed(1) + "°";
    out.reach.textContent = st.u[2].toFixed(2);
    out.grip.textContent = Math.round(st.grip) + (st.contact != null ? " (touching)" : "");
  }

  var last = null, raf = null;
  function loop(ts) {
    if (last == null) last = ts;
    var dt = Math.min(0.05, (ts - last) / 1000) * SPEED;
    last = ts;
    update(dt); render(); readout();
    if (st.phase === "done" || st.phase === "lost" || st.phase === "idle") { raf = null; runBtn.textContent = st.phase === "idle" ? "Run the pickup" : "Run again"; return; }
    raf = requestAnimationFrame(loop);
  }

  var runBtn = sim.querySelector(".g-run");
  runBtn.addEventListener("click", function () {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    var keep = st.phase === "idle" ? st.w.slice() : null;
    reset(keep && keep[0], keep && keep[1]);
    setPhase("center");
    runBtn.textContent = "Restart";
    last = null; raf = requestAnimationFrame(loop);
  });
  sim.querySelector(".g-measure").addEventListener("click", function () {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    reset(st.w[0], st.w[1]);
    setPhase("measure");
    runBtn.textContent = "Run the pickup";
    last = null; raf = requestAnimationFrame(loop);
  });
  sim.querySelector(".g-reset").addEventListener("click", function () {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    reset(); setPhase("idle"); runBtn.textContent = "Run the pickup";
  });

  // ---- drag the ball (moves the ball on the floor; the controller has to follow)
  var dragging = false;
  function pos(ev) {
    var b = canvas.getBoundingClientRect();
    return [(ev.clientX - b.left) * W / b.width, (ev.clientY - b.top) * H / b.height];
  }
  canvas.addEventListener("pointerdown", function (ev) {
    if (["grasp", "lift", "done"].indexOf(st.phase) >= 0) return;
    var p = pos(ev), f = feat();
    if (Math.hypot(p[0] - f[0], p[1] - f[1]) > radius(f[2]) + 30) return;
    dragging = true; canvas.setPointerCapture(ev.pointerId); ev.preventDefault();
  });
  canvas.addEventListener("pointermove", function (ev) {
    if (!dragging) return;
    var p = pos(ev), f = feat();
    p[0] = Math.max(20, Math.min(W - 20, p[0])); p[1] = Math.max(20, Math.min(H - 20, p[1]));
    st.w[0] += p[0] - f[0]; st.w[1] += p[1] - f[1];
    if (!raf) render();
  });
  ["pointerup", "pointercancel"].forEach(function (n) { canvas.addEventListener(n, function () { dragging = false; }); });

  // keyboard: arrows move the ball when the canvas has focus
  canvas.tabIndex = 0;
  canvas.addEventListener("keydown", function (ev) {
    var d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[ev.key];
    if (!d || ["grasp", "lift", "done"].indexOf(st.phase) >= 0) return;
    st.w[0] += d[0]; st.w[1] += d[1]; ev.preventDefault();
    if (!raf) render();
  });

  reset();
  setPhase("idle");
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (!raf) render(); });
})();
