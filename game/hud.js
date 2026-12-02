// hud.js — everything drawn over the road: the race HUD (lap, speed, time,
// position), the minimap, the start lights, and the title / pause / finish
// screens. The interface stays off the road: panels live at the edges.

const HUD = (() => {
  'use strict';

  // On-screen pedals and steering buttons for mouse / touch play. main.js
  // asks for their hit boxes each pointer event.
  const buttons = {
    left: { x: 0, y: 0, r: 46, label: '◀' },
    right: { x: 0, y: 0, r: 46, label: '▶' },
    brake: { x: 0, y: 0, r: 46, label: '▼' },
    gas: { x: 0, y: 0, r: 54, label: '▲' },
  };

  function fmtTime(ms) {
    if (!isFinite(ms) || ms <= 0) return '--:--.---';
    const total = Math.floor(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    const milli = Math.floor(ms % 1000);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
  }

  function ordinal(n) {
    return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
  }

  function panel(ctx, x, y, w, h, alpha) {
    ctx.save();
    ctx.fillStyle = `rgba(10, 14, 18, ${alpha || 0.78})`;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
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

  // The live race HUD. `race` carries lap, times, position and speed.
  function drawRaceHud(ctx, W, H, race, player) {
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // Top-left: lap + race clock + best lap.
    panel(ctx, 16, 14, 250, 96);
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAP ${Math.min(race.lap, race.totalLaps)}/${race.totalLaps}`, 32, 50);
    ctx.fillStyle = '#ffffff';
    ctx.font = '20px sans-serif';
    ctx.fillText(`TIME  ${fmtTime(race.elapsed)}`, 32, 80);
    ctx.fillStyle = '#9fb4c8';
    ctx.font = '15px sans-serif';
    ctx.fillText(`BEST  ${fmtTime(race.bestLap)}`, 32, 102);

    // Top-centre: position, big.
    const pos = race.position;
    panel(ctx, W / 2 - 90, 14, 180, 64);
    ctx.fillStyle = pos === 1 ? '#ffd23e' : '#ffffff';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${ordinal(pos)} / ${race.fieldSize}`, W / 2, 60);

    // Top-right: speed, the number the eye checks in a corner.
    panel(ctx, W - 216, 14, 200, 96);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(Car.kmh(player)), W - 84, 62);
    ctx.fillStyle = '#9fb4c8';
    ctx.font = '16px sans-serif';
    ctx.fillText('km/h', W - 32, 62);
    ctx.fillStyle = player.offTrack ? '#ff7a5c' : '#7ee787';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(player.offTrack ? 'OFF TRACK — SLOW' : 'ON TRACK', W - 32, 92);

    // Last lap time, under the lap panel, when one exists.
    if (race.lastLap > 0) {
      ctx.fillStyle = '#9fb4c8';
      ctx.font = '15px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`LAST LAP  ${fmtTime(race.lastLap)}`, 32, 132);
    }

    drawMinimap(ctx, W, H, race.cars);
    drawPedals(ctx, W, H, race.touch);
    ctx.restore();
  }

  function drawMinimap(ctx, W, H, cars) {
    const mw = 220, mh = 150;
    const x0 = W - mw - 16, y0 = H - mh - 16;
    panel(ctx, x0, y0, mw, mh, 0.72);
    const b = Track.bounds;
    const sx = (mw - 24) / (b.maxX - b.minX);
    const sy = (mh - 24) / (b.maxY - b.minY);
    const s = Math.min(sx, sy);
    const ox = x0 + 12 + ((mw - 24) - (b.maxX - b.minX) * s) / 2;
    const oy = y0 + 12 + ((mh - 24) - (b.maxY - b.minY) * s) / 2;
    const mapX = (x) => ox + (x - b.minX) * s;
    const mapY = (y) => oy + (y - b.minY) * s;
    ctx.save();
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(mapX(Track.samples[0].x), mapY(Track.samples[0].y));
    for (let i = 1; i < Track.COUNT; i++) ctx.lineTo(mapX(Track.samples[i].x), mapY(Track.samples[i].y));
    ctx.closePath();
    ctx.stroke();
    for (const car of cars) {
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(mapX(car.x), mapY(car.y), car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0b1410';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#9fb4c8';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('EMBER CIRCUIT', x0 + 12, y0 + mh - 8);
  }

  function drawPedals(ctx, W, H, touch) {
    if (!touch || !touch.enabled) return;
    const cy = H - 86;
    buttons.left.x = 86; buttons.left.y = cy;
    buttons.right.x = 196; buttons.right.y = cy;
    buttons.brake.x = W - 196; buttons.brake.y = cy;
    buttons.gas.x = W - 86; buttons.gas.y = cy;
    for (const key of ['left', 'right', 'brake', 'gas']) {
      const b = buttons[key];
      const active = touch.held[key];
      ctx.save();
      ctx.globalAlpha = active ? 0.95 : 0.55;
      ctx.fillStyle = '#0a0e12';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${b.r > 50 ? 30 : 26}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x, b.y + 1);
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STEER', 141, cy + 66);
    ctx.fillText('PEDALS', W - 141, cy + 66);
    ctx.restore();
  }

  function hitButton(x, y) {
    for (const key of ['left', 'right', 'brake', 'gas']) {
      const b = buttons[key];
      if (Math.hypot(x - b.x, y - b.y) <= b.r + 8) return key;
    }
    return null;
  }

  // Start lights: three red lamps, then green. The start has to feel like a start.
  function drawCountdown(ctx, W, H, step) {
    ctx.save();
    const cx = W / 2, cy = H * 0.32;
    ctx.fillStyle = 'rgba(10, 14, 18, 0.8)';
    roundRect(ctx, cx - 150, cy - 44, 300, 88, 14);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      const lx = cx - 84 + i * 84;
      const lit = step > i;
      ctx.fillStyle = lit ? '#ff2e1f' : '#3a2020';
      ctx.beginPath(); ctx.arc(lx, cy, 26, 0, Math.PI * 2); ctx.fill();
      if (lit) {
        ctx.fillStyle = 'rgba(255, 46, 31, 0.35)';
        ctx.beginPath(); ctx.arc(lx, cy, 33, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (step >= 3) {
      ctx.fillStyle = '#39d353';
      ctx.font = 'bold 64px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('GO!', cx, cy + 130);
    }
    ctx.restore();
  }

  function drawTitle(ctx, W, H, bestLap) {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 8, 0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText('EMBER CIRCUIT', W / 2, H * 0.3);
    ctx.fillStyle = '#ffffff';
    ctx.font = '26px sans-serif';
    ctx.fillText('Three laps. Three rivals. One hairpin that bites.', W / 2, H * 0.3 + 48);
    ctx.fillStyle = '#9fb4c8';
    ctx.font = '19px sans-serif';
    ctx.fillText('Arrow keys / WASD to drive  •  SPACE brake  •  P pause  •  M mute  •  R restart', W / 2, H * 0.3 + 92);
    if (bestLap > 0) {
      ctx.fillStyle = '#7ee787';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(`YOUR BEST LAP  ${fmtTime(bestLap)}`, W / 2, H * 0.3 + 128);
    }
    // Start button, clickable with the mouse.
    const bw = 260, bh = 64;
    const bx = W / 2 - bw / 2, by = H * 0.3 + 168;
    ctx.fillStyle = '#ffd23e';
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('START RACE', W / 2, by + 42);
    ctx.restore();
    return { x: bx, y: by, w: bw, h: bh };
  }

  function drawPaused(ctx, W, H) {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 8, 0.66)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, H / 2 - 10);
    ctx.fillStyle = '#9fb4c8';
    ctx.font = '20px sans-serif';
    ctx.fillText('P or Esc to resume  •  R to restart the race', W / 2, H / 2 + 34);
    ctx.restore();
  }

  function drawFinish(ctx, W, H, results, player) {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 8, 0.78)';
    ctx.fillRect(0, 0, W, H);
    const pw = 560, ph = 380;
    const px = W / 2 - pw / 2, py = H / 2 - ph / 2;
    panel(ctx, px, py, pw, ph, 0.95);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText(player.position === 1 ? 'YOU WIN!' : 'RACE COMPLETE', W / 2, py + 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(`You finished ${ordinal(player.position)} of ${results.length}  •  ${fmtTime(player.finishTime)}`, W / 2, py + 100);
    ctx.textAlign = 'left';
    ctx.font = '20px sans-serif';
    let y = py + 150;
    for (const r of results) {
      ctx.fillStyle = r.isPlayer ? '#ffd23e' : '#ffffff';
      ctx.fillText(`${ordinal(r.position)}`, px + 36, y);
      ctx.fillText(`${r.name}  #${r.number}`, px + 110, y);
      ctx.textAlign = 'right';
      ctx.fillText(r.finished ? fmtTime(r.time) : '— racing —', px + pw - 36, y);
      ctx.textAlign = 'left';
      y += 34;
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fb4c8';
    ctx.font = '18px sans-serif';
    ctx.fillText('Press R or click to race again', W / 2, py + ph - 28);
    ctx.restore();
  }

  function drawCornerWarning(ctx, W, H, bend) {
    if (bend < 0.18) return;
    ctx.save();
    ctx.fillStyle = bend > 0.28 ? '#ff7a5c' : '#ffd23e';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bend > 0.28 ? 'HAIRPIN — BRAKE NOW' : 'TIGHT CORNER AHEAD', W / 2, 132);
    ctx.restore();
  }

  return {
    buttons, fmtTime, ordinal, drawRaceHud, drawCountdown, drawTitle,
    drawPaused, drawFinish, drawCornerWarning, hitButton,
  };
})();
