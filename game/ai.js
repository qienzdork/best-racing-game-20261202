// ai.js — the rival drivers. Each one chases a point ahead on the racing
// line, brakes for the corner it can see coming, and has its own pace and
// line, so the field stays close and the cars play differently.

const AI = (() => {
  'use strict';

  // Three rivals, distinct colours, numbers and temperaments.
  const RIVALS = [
    { name: 'Vera', number: 12, color: '#d3352b', accent: '#7d1a14', skill: 0.99, line: -22, aggression: 0.9 },
    { name: 'Knox', number: 44, color: '#0f8a7a', accent: '#065049', skill: 0.96, line: 18, aggression: 0.7 },
    { name: 'Mira', number: 88, color: '#e09a1f', accent: '#8a5c0c', skill: 0.93, line: 4, aggression: 0.8 },
  ];

  // A racing line: hug the inside of a corner. The offset shifts with the
  // curvature a little way ahead, so rivals cut in early and run wide out.
  function racingLineOffset(index, base) {
    const ahead = Track.sampleAt(index + 26);
    const bend = ahead.curve;
    return base - Math.max(-26, Math.min(26, bend * 320));
  }

  // Drive one car for a frame. Returns the same {throttle, brake, steer}
  // shape the player input produces, so cars and AI share Car.update.
  function drive(car, profile, dt, raceProgress) {
    const idx = car.trackIndex;
    const look = 26 + Math.abs(car.speed) * 0.075;
    const targetIndex = Math.floor(idx + look);
    const target = Track.sampleAt(targetIndex);
    const offset = racingLineOffset(targetIndex, profile.line);
    const nx = -Math.sin(target.angle), ny = Math.cos(target.angle);
    const tx = target.x + nx * offset;
    const ty = target.y + ny * offset;

    // Steer toward the target point.
    const dx = tx - car.x, dy = ty - car.y;
    const wantAngle = Math.atan2(dy, dx);
    let diff = wantAngle - car.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    let steer = Math.max(-1, Math.min(1, diff * 2.4));
    // Ease the wheel when nearly straight, so rivals do not saw at it.
    if (Math.abs(diff) < 0.02) steer *= 0.4;

    // Pace: flat-out on the straight, lift (or brake) for the bend ahead.
    const bendAhead = Track.curvatureAhead(idx, 70);
    const bendFar = Track.curvatureAhead(idx + 40, 60);
    const bend = Math.max(bendAhead, bendFar * 0.9);
    let targetSpeed = 640;
    if (bend > 0.06) targetSpeed = 470;
    if (bend > 0.12) targetSpeed = 360;
    if (bend > 0.2) targetSpeed = 270;
    if (bend > 0.3) targetSpeed = 210;
    targetSpeed *= profile.skill;

    // Rubber band: a rival far behind the leader finds a little extra pace,
    // one far ahead eases off, so the field stays close for a whole race.
    const gap = raceProgress.leader - raceProgress.of(car);
    if (gap > 700) targetSpeed *= 1.06;
    else if (gap < -700) targetSpeed *= 0.96;

    let throttle = 0, brake = 0;
    if (car.speed < targetSpeed) throttle = 0.85 + 0.15 * profile.aggression;
    else if (car.speed > targetSpeed + 40) brake = 0.9;
    else if (car.speed > targetSpeed) throttle = 0.25;

    // A stuck car (against the wall, spun) reverses out, then carries on.
    if (Math.abs(car.speed) < 12 && Math.abs(diff) > 1.2) {
      throttle = 0; brake = 1; steer = -steer;
    }
    return { throttle, brake, steer };
  }

  // Autopilot for the player car (demo mode / attract mode): a steady,
  // mid-pack driver so screenshots show a real race without input.
  function autopilot(car, dt, raceProgress) {
    return drive(car, { skill: 0.97, line: -6, aggression: 0.8 }, dt, raceProgress);
  }

  return { RIVALS, drive, autopilot };
})();
