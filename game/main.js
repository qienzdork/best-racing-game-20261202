// main.js — Ember Circuit's game loop: states (title, countdown, racing,
// paused, finished), keyboard + mouse input, lap and position logic, the
// follow camera, and the demo modes the screenshots use (?demo=race/finish).

(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const statusEl = document.getElementById('status');
  const params = new URLSearchParams(window.location.search);
  const DEMO = params.get('demo') || '';
  const TOTAL_LAPS = 3;

  // Fit the canvas to the window; the game renders at the canvas size.
  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- race state ------------------------------------------------------------
  const state = {
    screen: 'title',        // title | countdown | racing | paused | finished
    cars: [],
    player: null,
    lap: 1,
    elapsed: 0,             // ms since GO
    lapStart: 0,
    lastLap: 0,
    bestLap: 0,
    checkpoints: [false, false, false],
    countdownT: 0,
    countdownStep: 0,
    finishResults: null,
    touch: { enabled: false, held: { left: false, right: false, brake: false, gas: false } },
    camera: { x: 0, y: 0, zoom: 1 },
    startButton: null,
    muted: false,
  };

  // Best lap persists across visits (guarded: file:// can refuse storage).
  try {
    const saved = window.localStorage.getItem('ember-circuit-best-lap');
    if (saved) state.bestLap = Number(saved) || 0;
  } catch (e) { /* storage unavailable; best lap just resets */ }

  function saveBestLap() {
    try { window.localStorage.setItem('ember-circuit-best-lap', String(state.bestLap)); } catch (e) {}
  }

  function buildField() {
    const cars = [];
    const slots = [-26, 26, -26, 26]; // two rows behind the line
    const rows = [0, 0, -70, -70];
    const playerCar = Car.makeCar({
      name: 'You', number: 7, color: '#1f9dff', accent: '#0b4d8a',
      isPlayer: true, startIndex: 0, lateral: slots[0],
    });
    playerCar.x -= 0; playerCar.y += 0;
    // Stagger the grid behind the line along the road.
    playerCar.trackIndex = 0;
    placeOnGrid(playerCar, 0, slots[0], rows[0]);
    cars.push(playerCar);
    AI.RIVALS.forEach((r, i) => {
      const c = Car.makeCar({
        name: r.name, number: r.number, color: r.color, accent: r.accent,
        startIndex: 0, lateral: slots[i + 1],
      });
      placeOnGrid(c, i + 1, slots[i + 1], rows[i + 1]);
      c.profile = r;
      cars.push(c);
    });
    state.cars = cars;
    state.player = playerCar;
    return cars;
  }

  // Put a car on the grid: a few samples back from the line, on its slot.
  function placeOnGrid(car, slotIndex, lateral, back) {
    const idx = (((Math.round(back / 4)) % Track.COUNT) + Track.COUNT) % Track.COUNT;
    const s = Track.sampleAt(idx);
    const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
    car.x = s.x + nx * lateral;
    car.y = s.y + ny * lateral;
    car.heading = s.angle;
    car.trackIndex = idx;
    car.speed = 0;
    car.drift = 0;
  }

  function startRace(demoFinish) {
    buildField();
    state.lap = 1;
    state.elapsed = 0;
    state.lapStart = 0;
    state.lastLap = 0;
    state.checkpoints = [false, false, false];
    state.finishResults = null;
    if (demoFinish) {
      // Demo: lap 3, just past the line, with the clock seeded to two
      // believable laps already run, so the finish screen reads like a
      // real three-lap race instead of a one-second sprint.
      state.lap = TOTAL_LAPS;
      const idx = 60;
      const s = Track.sampleAt(idx);
      const p = state.player;
      p.x = s.x; p.y = s.y; p.heading = s.angle; p.trackIndex = idx;
      p.speed = 300;
      state.elapsed = 40120;
      state.lapStart = 40120;
      state.lastLap = 20110;
      state.checkpoints = [false, false, false];
      state.cars.forEach((c, i) => { if (!c.isPlayer) { c.trackIndex = (((idx - 60 - i * 40) % Track.COUNT) + Track.COUNT) % Track.COUNT; const q = Track.sampleAt(c.trackIndex); c.x = q.x; c.y = q.y; c.heading = q.angle; c.speed = 400; } });
    }
    state.screen = 'countdown';
    state.countdownT = 0;
    state.countdownStep = 0;
    AudioEngine.ensure();
    AudioEngine.resume();
    AudioEngine.countdownBeeps();
    announce('Race starting. Three, two, one, go.');
  }

  function announce(text) {
    if (statusEl) statusEl.textContent = text;
  }

  // ---- input -----------------------------------------------------------------
  const keys = {};
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys[e.key.toLowerCase()] = true;
    AudioEngine.ensure();
    AudioEngine.resume();
    if (e.key === 'Enter' && state.screen === 'title') startRace(false);
    if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape') && (state.screen === 'racing' || state.screen === 'paused')) {
      state.screen = state.screen === 'racing' ? 'paused' : 'racing';
    }
    if ((e.key === 'r' || e.key === 'R') && state.screen !== 'title') startRace(false);
    if (e.key === 'm' || e.key === 'M') state.muted = AudioEngine.toggleMute();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    state.touch.enabled = true;
    AudioEngine.ensure();
    AudioEngine.resume();
    const p = pointerPos(e);
    if (state.screen === 'title' && state.startButton) {
      const b = state.startButton;
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { startRace(false); return; }
    }
    if (state.screen === 'finished') { startRace(false); return; }
    const hit = HUD.hitButton(p.x, p.y);
    if (hit) state.touch.held[hit] = true;
  });
  const releasePointer = (e) => {
    const p = pointerPos(e);
    const hit = HUD.hitButton(p.x, p.y);
    if (hit) state.touch.held[hit] = false;
  };
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('pointerleave', () => {
    state.touch.held.left = state.touch.held.right = false;
    state.touch.held.brake = state.touch.held.gas = false;
  });

  function playerInput() {
    let steer = 0, throttle = 0, brake = 0;
    if (keys['arrowleft'] || keys['a'] || state.touch.held.left) steer -= 1;
    if (keys['arrowright'] || keys['d'] || state.touch.held.right) steer += 1;
    if (keys['arrowup'] || keys['w'] || state.touch.held.gas) throttle = 1;
    if (keys['arrowdown'] || keys['s'] || keys[' '] || state.touch.held.brake) brake = 1;
    // Down / S while slow reverses; brake() in Car.update handles the split.
    if ((keys['arrowdown'] || keys['s']) && Math.abs(state.player.speed) < 10) throttle = -0.6;
    return { steer, throttle, brake };
  }

  // ---- race logic ------------------------------------------------------------
  function raceProgress(car) {
    // Total distance covered in the race: laps completed + progress on this lap.
    const lapBase = car.finished ? TOTAL_LAPS * Track.length : (car.lapDone || 0) * Track.length;
    return lapBase + Track.sampleAt(car.trackIndex).d;
  }

  function progressOf(car) {
    return (car.lapCount || 0) * Track.length + Track.sampleAt(car.trackIndex).d;
  }

  function updateRace(dt) {
    state.elapsed += dt * 1000;
    const player = state.player;
    const progress = { leader: -Infinity, of: (c) => progressOf(c) };
    for (const c of state.cars) progress.leader = Math.max(progress.leader, progressOf(c));

    // Drive everyone.
    for (const car of state.cars) {
      if (car.finished) continue;
      const input = car.isPlayer
        ? (DEMO ? AI.autopilot(car, dt, progress) : playerInput())
        : AI.drive(car, car.profile, dt, progress);
      Car.update(car, input, dt);
    }
    // Car-to-car contact: a simple push-apart so rivals cannot drive
    // through each other in a pack.
    for (let i = 0; i < state.cars.length; i++) {
      for (let j = i + 1; j < state.cars.length; j++) {
        const a = state.cars[i], b = state.cars[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = 44;
        if (d > 0.01 && d < minD) {
          const push = (minD - d) / 2;
          const nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          const avg = (a.speed + b.speed) / 2;
          a.speed += (avg - a.speed) * 0.12;
          b.speed += (avg - b.speed) * 0.12;
        }
      }
    }
    Car.updateEffects(dt);

    // Player lap / checkpoint logic.
    const idx = player.trackIndex;
    for (let i = 0; i < 3; i++) {
      if (!state.checkpoints[i] && idx >= Track.CHECKPOINTS[i] - 40 && idx <= Track.CHECKPOINTS[i] + 40) {
        state.checkpoints[i] = true;
      }
    }
    // Crossed the line with all checkpoints: a lap counts.
    const prevIdx = player.prevTrackIndex === undefined ? idx : player.prevTrackIndex;
    if (prevIdx > Track.COUNT - 60 && idx < 60 && state.checkpoints.every(Boolean)) {
      const lapTime = state.elapsed - state.lapStart;
      state.lastLap = lapTime;
      // Demo modes jump to the line, so their lap times are not real laps
      // and must never become the saved best lap.
      if (!DEMO && (state.bestLap === 0 || lapTime < state.bestLap)) {
        state.bestLap = lapTime;
        saveBestLap();
      }
      state.lapStart = state.elapsed;
      state.checkpoints = [false, false, false];
      if (state.lap >= TOTAL_LAPS) {
        player.finished = true;
        player.finishTime = state.elapsed;
        player.lapCount = TOTAL_LAPS;
        finishRace();
      } else {
        state.lap++;
        player.lapCount = state.lap - 1;
        announce(`Lap ${state.lap} of ${TOTAL_LAPS}.`);
      }
    }
    player.prevTrackIndex = idx;

    // Rivals count laps the same way, on their own checkpoints.
    for (const car of state.cars) {
      if (car.isPlayer || car.finished) continue;
      car.cp = car.cp || [false, false, false];
      const ci = car.trackIndex;
      for (let i = 0; i < 3; i++) {
        if (!car.cp[i] && ci >= Track.CHECKPOINTS[i] - 40 && ci <= Track.CHECKPOINTS[i] + 40) car.cp[i] = true;
      }
      const prev = car.prevTrackIndex === undefined ? ci : car.prevTrackIndex;
      if (prev > Track.COUNT - 60 && ci < 60 && car.cp.every(Boolean)) {
        car.cp = [false, false, false];
        car.lapCount = (car.lapCount || 0) + 1;
        if ((car.lapCount || 0) >= TOTAL_LAPS) {
          car.finished = true;
          car.finishTime = state.elapsed;
        }
      }
      car.prevTrackIndex = ci;
    }

    // Position: finished cars first by time, then by progress.
    const order = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return progressOf(b) - progressOf(a);
    });
    state.cars.forEach((c) => { c.position = order.indexOf(c) + 1; });

    // Engine + skid audio from the player's car.
    AudioEngine.updateEngine(Math.abs(player.speed), Math.abs(player.drift), true);

    // If every car finished, end the race too.
    if (state.cars.every((c) => c.finished)) finishRace();
  }

  function finishRace() {
    if (state.screen === 'finished') return;
    state.screen = 'finished';
    AudioEngine.finishJingle();
    AudioEngine.updateEngine(0, 0, false);
    const order = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return progressOf(b) - progressOf(a);
    });
    state.finishResults = order.map((c, i) => ({
      position: i + 1, name: c.name, number: c.number,
      finished: c.finished, time: c.finished ? c.finishTime : 0, isPlayer: c.isPlayer,
    }));
    const p = state.player;
    p.position = order.indexOf(p) + 1;
    announce(`Race over. You finished ${HUD.ordinal(p.position)} of ${state.cars.length}.`);
  }

  // ---- camera + rendering ----------------------------------------------------
  function updateCamera(dt) {
    const p = state.player || { x: Track.samples[0].x, y: Track.samples[0].y };
    const targetZoom = Math.max(0.62, Math.min(1.05, 1.05 - Math.abs(p.speed || 0) * 0.00045));
    state.camera.zoom += (targetZoom - state.camera.zoom) * Math.min(1, dt * 3);
    state.camera.x += (p.x - state.camera.x) * Math.min(1, dt * 5);
    state.camera.y += (p.y - state.camera.y) * Math.min(1, dt * 5);
  }

  function render() {
    const W = canvas.width, H = canvas.height;
    const cam = state.camera;
    ctx.save();
    ctx.fillStyle = '#22401f';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
    Track.drawGround(ctx);
    Car.drawEffects(ctx);
    for (const car of state.cars) Car.drawCar(ctx, car);
    ctx.restore();

    // Speed streaks at very high speed.
    const sp = state.player ? Math.abs(state.player.speed) : 0;
    if (sp > 480 && state.screen === 'racing') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const y = (i * 97 + state.elapsed * 0.9) % H;
        ctx.beginPath();
        ctx.moveTo(0, y); ctx.lineTo(60, y);
        ctx.moveTo(W, y); ctx.lineTo(W - 60, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (state.screen === 'title') {
      state.startButton = HUD.drawTitle(ctx, W, H, state.bestLap);
    } else if (state.screen === 'countdown') {
      HUD.drawCountdown(ctx, W, H, state.countdownStep);
      drawRaceHudFrame(W, H);
    } else if (state.screen === 'racing') {
      drawRaceHudFrame(W, H);
      const bend = Track.curvatureAhead(state.player.trackIndex, 90);
      HUD.drawCornerWarning(ctx, W, H, bend);
    } else if (state.screen === 'paused') {
      drawRaceHudFrame(W, H);
      HUD.drawPaused(ctx, W, H);
    } else if (state.screen === 'finished') {
      drawRaceHudFrame(W, H);
      HUD.drawFinish(ctx, W, H, state.finishResults, state.player);
    }
  }

  function drawRaceHudFrame(W, H) {
    const race = {
      lap: state.lap,
      totalLaps: TOTAL_LAPS,
      elapsed: state.elapsed,
      bestLap: state.bestLap,
      lastLap: state.lastLap,
      position: state.player ? state.player.position || 4 : 4,
      fieldSize: state.cars.length,
      cars: state.cars,
      touch: state.touch,
    };
    HUD.drawRaceHud(ctx, W, H, race, state.player);
  }

  // ---- main loop ---------------------------------------------------------------
  let last = performance.now();
  function frame(now) {
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state.screen === 'countdown') {
      state.countdownT += dt;
      state.countdownStep = Math.min(3, Math.floor(state.countdownT / 0.7));
      if (state.countdownT >= 2.1) {
        state.screen = 'racing';
        // A demo=finish run seeds the clock to lap 3; keep that seed.
        if (DEMO !== 'finish') {
          state.elapsed = 0;
          state.lapStart = 0;
        }
        state.cars.forEach((c) => { c.prevTrackIndex = c.trackIndex; });
        announce('Go!');
      }
      updateCamera(dt);
    } else if (state.screen === 'racing') {
      updateRace(dt);
      updateCamera(dt);
    } else if (state.screen === 'title' || state.screen === 'finished') {
      // Idle camera: slow drift over the start straight so the title screen
      // shows the track, not a blank.
      if (!state.player) buildField();
      state.camera.x = Track.samples[0].x + Math.sin(now * 0.00008) * 260;
      state.camera.y = Track.samples[0].y;
      state.camera.zoom = 0.85;
    }
    render();
    requestAnimationFrame(frame);
  }

  // ---- boot --------------------------------------------------------------------
  buildField();
  state.camera.x = Track.samples[0].x;
  state.camera.y = Track.samples[0].y;
  if (DEMO === 'race') {
    startRace(false);
  } else if (DEMO === 'finish') {
    startRace(true);
  }
  requestAnimationFrame(frame);
})();
