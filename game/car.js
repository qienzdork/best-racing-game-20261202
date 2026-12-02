// car.js — one race car: arcade physics, drift, skid marks, smoke, and the
// top-down drawing of the car itself. No game state lives here except the
// car's own; the race (laps, positions) lives in main.js.

const Car = (() => {
  'use strict';

  const ENGINE_ACCEL = 560;      // world units / s^2 at full throttle
  const BRAKE_DECEL = 980;
  const REVERSE_MAX = 150;
  const DRAG = 0.00042;          // quadratic drag coefficient
  const ROLLING = 26;
  const GRASS_DRAG = 0.0016;     // extra drag off the asphalt
  const GRASS_MAX = 300;         // grass caps speed hard
  const CAR_LENGTH = 46;
  const CAR_WIDTH = 24;

  // Shared skid-mark and smoke buffers, drawn under the cars.
  const skidMarks = [];
  const smoke = [];
  const MAX_SKIDS = 900;
  const MAX_SMOKE = 240;

  function makeCar(opts) {
    const start = Track.sampleAt(opts.startIndex || 0);
    const lateral = opts.lateral || 0;
    const nx = -Math.sin(start.angle), ny = Math.cos(start.angle);
    return {
      name: opts.name,
      number: opts.number,
      color: opts.color,
      accent: opts.accent,
      x: start.x + nx * lateral,
      y: start.y + ny * lateral,
      heading: start.angle,
      speed: 0,
      drift: 0,            // lateral slip angle, grows in a hard turn
      steer: 0,            // smoothed steering input -1..1
      trackIndex: opts.startIndex || 0,
      offTrack: false,
      finished: false,
      finishTime: 0,
      lapTimes: [],
      isPlayer: !!opts.isPlayer,
      // Rear wheel positions from the last frame, for skid segments.
      prevRearLeft: null,
      prevRearRight: null,
    };
  }

  function update(car, input, dt) {
    // input: { throttle 0..1, brake 0..1, steer -1..1 }
    const s = Track.sampleAt(car.trackIndex);
    const lat = Track.lateralOffset(car.x, car.y, car.trackIndex);
    const halfRoad = Track.TRACK_WIDTH / 2;
    car.offTrack = Math.abs(lat) > halfRoad + 6;

    // Steering: less turn at high speed, none at a standstill.
    const speedFactor = Math.min(1, Math.abs(car.speed) / 140);
    const targetSteer = input.steer;
    car.steer += (targetSteer - car.steer) * Math.min(1, dt * 10);
    const grip = car.offTrack ? 0.55 : 1;
    const turnRate = car.steer * (2.9 - Math.min(1.7, Math.abs(car.speed) * 0.0021)) * speedFactor * grip;
    car.heading += turnRate * dt * (car.speed >= 0 ? 1 : -1);

    // Drift: hard steering at speed builds slip; slip scrubs speed and
    // leaves marks. Easing off the wheel lets the car grip again.
    const wantDrift = Math.abs(car.steer) > 0.72 && Math.abs(car.speed) > 320;
    const driftTarget = wantDrift ? car.steer * 0.34 : 0;
    car.drift += (driftTarget - car.drift) * Math.min(1, dt * (wantDrift ? 5 : 8));

    // Longitudinal forces.
    let accel = input.throttle * ENGINE_ACCEL * (car.offTrack ? 0.42 : 1);
    if (input.brake > 0) {
      accel -= (car.speed > 8 ? BRAKE_DECEL : ENGINE_ACCEL * 0.55) * input.brake;
    }
    accel -= DRAG * car.speed * Math.abs(car.speed);
    accel -= Math.sign(car.speed) * ROLLING;
    if (car.offTrack) {
      accel -= GRASS_DRAG * car.speed * Math.abs(car.speed);
      if (car.speed > GRASS_MAX) car.speed = Math.max(GRASS_MAX, car.speed - 500 * dt);
    }
    if (Math.abs(car.drift) > 0.12) accel -= Math.abs(car.drift) * 320;
    car.speed += accel * dt;
    const maxSpeed = car.offTrack ? GRASS_MAX + 60 : 640;
    if (car.speed > maxSpeed) car.speed = maxSpeed;
    if (car.speed < -REVERSE_MAX) car.speed = -REVERSE_MAX;
    if (Math.abs(car.speed) < 4 && input.throttle === 0 && input.brake === 0) car.speed = 0;

    // Move along heading + drift (velocity direction lags the nose).
    const velAngle = car.heading + car.drift;
    car.x += Math.cos(velAngle) * car.speed * dt;
    car.y += Math.sin(velAngle) * car.speed * dt;

    // Soft outer wall: the runoff ends in a tyre wall that bounces the car.
    const idx = Track.nearestIndex(car.x, car.y, car.trackIndex);
    car.trackIndex = idx;
    const lat2 = Track.lateralOffset(car.x, car.y, idx);
    const wallAt = halfRoad + Track.RUNOFF;
    if (Math.abs(lat2) > wallAt) {
      const smp = Track.sampleAt(idx);
      const nx = -Math.sin(smp.angle), ny = Math.cos(smp.angle);
      const over = Math.abs(lat2) - wallAt;
      const side = Math.sign(lat2);
      car.x -= nx * side * over;
      car.y -= ny * side * over;
      car.speed *= 0.55;
      car.drift *= 0.4;
    }

    // Skid marks from the rear wheels while drifting or braking hard.
    const drifting = Math.abs(car.drift) > 0.1 && Math.abs(car.speed) > 200;
    const braking = input.brake > 0.6 && Math.abs(car.speed) > 260;
    if (drifting || braking) {
      const rear = rearWheels(car);
      if (car.prevRearLeft) {
        addSkid(car.prevRearLeft, rear.left);
        addSkid(car.prevRearRight, rear.right);
      }
      car.prevRearLeft = rear.left;
      car.prevRearRight = rear.right;
      if (drifting && Math.random() < 0.55) {
        addSmoke((rear.left.x + rear.right.x) / 2, (rear.left.y + rear.right.y) / 2);
      }
    } else {
      car.prevRearLeft = null;
      car.prevRearRight = null;
    }
    if (car.offTrack && Math.abs(car.speed) > 120 && Math.random() < 0.3) {
      addSmoke(car.x, car.y, '#8a6f4d');
    }
  }

  function rearWheels(car) {
    const back = -CAR_LENGTH / 2 + 4;
    const c = Math.cos(car.heading + car.drift), s = Math.sin(car.heading + car.drift);
    const px = -s, py = c; // perpendicular
    return {
      left: { x: car.x + c * back + px * (CAR_WIDTH / 2 - 3), y: car.y + s * back + py * (CAR_WIDTH / 2 - 3) },
      right: { x: car.x + c * back - px * (CAR_WIDTH / 2 - 3), y: car.y + s * back - py * (CAR_WIDTH / 2 - 3) },
    };
  }

  function addSkid(a, b) {
    skidMarks.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, life: 1 });
    if (skidMarks.length > MAX_SKIDS) skidMarks.splice(0, skidMarks.length - MAX_SKIDS);
  }

  function addSmoke(x, y, color) {
    smoke.push({ x, y, r: 5 + Math.random() * 6, life: 1, color: color || '#cfd4d6' });
    if (smoke.length > MAX_SMOKE) smoke.splice(0, smoke.length - MAX_SMOKE);
  }

  function updateEffects(dt) {
    for (let i = skidMarks.length - 1; i >= 0; i--) {
      skidMarks[i].life -= dt * 0.055;
      if (skidMarks[i].life <= 0) skidMarks.splice(i, 1);
    }
    for (let i = smoke.length - 1; i >= 0; i--) {
      const p = smoke[i];
      p.life -= dt * 1.4;
      p.r += dt * 26;
      if (p.life <= 0) smoke.splice(i, 1);
    }
  }

  function drawEffects(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const m of skidMarks) {
      ctx.strokeStyle = `rgba(18, 18, 20, ${0.5 * m.life})`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2); ctx.stroke();
    }
    for (const p of smoke) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.28 * p.life;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // A car told apart by silhouette: each car gets its own body shape,
  // spoiler and number plate, drawn in its own colours.
  function drawCar(ctx, car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    roundRect(ctx, -CAR_LENGTH / 2 + 2, -CAR_WIDTH / 2 + 3, CAR_LENGTH, CAR_WIDTH, 8);
    ctx.fill();
    // Body.
    ctx.fillStyle = car.color;
    roundRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 8);
    ctx.fill();
    ctx.fillStyle = car.accent;
    roundRect(ctx, -CAR_LENGTH / 2 + 3, -CAR_WIDTH / 2 + 3, CAR_LENGTH - 6, 5, 3);
    ctx.fill();
    roundRect(ctx, -CAR_LENGTH / 2 + 3, CAR_WIDTH / 2 - 8, CAR_LENGTH - 6, 5, 3);
    ctx.fill();
    // Cabin + windshield.
    ctx.fillStyle = '#10151c';
    roundRect(ctx, -6, -CAR_WIDTH / 2 + 5, 20, CAR_WIDTH - 10, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(140, 200, 235, 0.85)';
    roundRect(ctx, 8, -CAR_WIDTH / 2 + 7, 7, CAR_WIDTH - 14, 3);
    ctx.fill();
    // Rear spoiler.
    ctx.fillStyle = '#16181c';
    roundRect(ctx, -CAR_LENGTH / 2 - 3, -CAR_WIDTH / 2 - 1, 6, CAR_WIDTH + 2, 3);
    ctx.fill();
    // Headlights.
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(CAR_LENGTH / 2 - 3, -CAR_WIDTH / 2 + 3, 3, 4);
    ctx.fillRect(CAR_LENGTH / 2 - 3, CAR_WIDTH / 2 - 7, 3, 4);
    // Number plate on the roof.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), 0, 0.5);
    // Player marker: a small chevron above the car so the eye finds it.
    if (car.isPlayer) {
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath();
      ctx.moveTo(0, -CAR_WIDTH / 2 - 14);
      ctx.lineTo(-7, -CAR_WIDTH / 2 - 24);
      ctx.lineTo(7, -CAR_WIDTH / 2 - 24);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function kmh(car) {
    return Math.round(Math.abs(car.speed) * 0.45);
  }

  return { makeCar, update, updateEffects, drawEffects, drawCar, kmh, CAR_LENGTH, CAR_WIDTH };
})();
