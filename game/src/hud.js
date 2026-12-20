// HUD and screens: airspeed/altitude tapes, heading strip, objective marker,
// engine/fuel/damage readouts, island minimap, and the title, briefing,
// pause, results and crash overlays. Buttons register themselves into
// S.buttons each frame so main.js can route mouse clicks.

import { clamp, headingDeg, speedKt, altitudeFt, heightAboveGround, DEG } from './flight.js';
import { RUNWAY, terrainHeight } from './world.js';
import { roundRect } from './aircraft.js';

const AMBER = '#ffb35c';
const CREAM = '#fff3d6';
const PANEL = 'rgba(13,24,34,0.62)';
const PANEL_EDGE = 'rgba(255,201,120,0.35)';

function panel(ctx, x, y, w, h, r = 10) {
  ctx.fillStyle = PANEL;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 12, colour = 'rgba(255,243,214,0.75)', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

export function drawHud(ctx, W, H, S, project) {
  const plane = S.plane;
  drawHeadingTape(ctx, W, H, plane);
  drawSpeedTape(ctx, W, H, plane);
  drawAltitudeTape(ctx, W, H, plane);
  drawEnginePanel(ctx, W, H, S);
  drawObjectivePanel(ctx, W, H, S);
  drawMinimap(ctx, W, H, S);
  drawObjectiveMarker(ctx, W, H, S, project);
  drawFlightPathMarker(ctx, W, H, plane);
  drawWarnings(ctx, W, H, S);
  if (S.message && S.time < S.message.until) {
    const fade = clamp((S.message.until - S.time) / 0.6, 0, 1);
    ctx.globalAlpha = fade;
    label(ctx, S.message.text, W / 2, H * 0.21, Math.max(19, H * 0.032), CREAM, 'center', 800);
    if (S.message.sub) {
      label(ctx, S.message.sub, W / 2, H * 0.21 + H * 0.038, Math.max(13, H * 0.02),
        'rgba(255,243,214,0.85)', 'center', 600);
    }
    ctx.globalAlpha = 1;
  }
}

function drawHeadingTape(ctx, W, H, plane) {
  const w = Math.min(W * 0.42, 520);
  const x = W / 2 - w / 2;
  const y = 14;
  panel(ctx, x, y, w, 44, 9);
  const hdg = headingDeg(plane);
  const pxPerDeg = w / 90;
  ctx.save();
  roundRect(ctx, x + 2, y + 2, w - 4, 40, 8);
  ctx.clip();
  const cardinals = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -50; d <= 50; d += 5) {
    const value = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
    const offset = ((value - hdg + 540) % 360) - 180;
    const tx = W / 2 + offset * pxPerDeg;
    if (tx < x + 6 || tx > x + w - 6) continue;
    const major = value % 45 === 0;
    ctx.fillStyle = major ? AMBER : 'rgba(255,243,214,0.55)';
    ctx.fillRect(tx - 1, y + (major ? 8 : 12), 2, major ? 12 : 8);
    if (major) label(ctx, cardinals[value], tx, y + 36, 13, CREAM, 'center', 800);
    else if (value % 30 === 0) {
      label(ctx, String(value / 10).padStart(2, '0'), tx, y + 36, 11,
        'rgba(255,243,214,0.7)', 'center', 600);
    }
  }
  ctx.restore();
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(W / 2, y + 46);
  ctx.lineTo(W / 2 - 7, y + 56);
  ctx.lineTo(W / 2 + 7, y + 56);
  ctx.closePath(); ctx.fill();
  panel(ctx, W / 2 - 34, y + 58, 68, 26, 7);
  label(ctx, `${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, y + 76, 16, CREAM, 'center', 800);
}

function tape(ctx, x, y, w, h, value, step, pxPerUnit, format, title, colour) {
  panel(ctx, x, y, w, h, 10);
  label(ctx, title, x + w / 2, y + 18, 11, 'rgba(255,243,214,0.65)', 'center', 800);
  ctx.save();
  roundRect(ctx, x + 2, y + 24, w - 4, h - 28, 8);
  ctx.clip();
  const cy = y + h / 2 + 8;
  const first = Math.floor((value - (h / 2) / pxPerUnit) / step) * step;
  for (let v = first; v < value + (h / 2) / pxPerUnit + step; v += step) {
    if (v < 0) continue;
    const ty = cy - (v - value) * pxPerUnit;
    if (ty < y + 26 || ty > y + h - 4) continue;
    ctx.fillStyle = 'rgba(255,243,214,0.6)';
    ctx.fillRect(x + w - 16, ty - 1, 10, 2);
    label(ctx, format(v), x + w - 21, ty + 4, 12, 'rgba(255,243,214,0.85)', 'right', 600);
  }
  ctx.restore();
  // Current value box with a pointer.
  ctx.fillStyle = '#0d1822';
  roundRect(ctx, x + 5, cy - 17, w - 10, 34, 7);
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  label(ctx, format(Math.round(value)), x + w / 2, cy + 7, 19, CREAM, 'center', 800);
}

function drawSpeedTape(ctx, W, H, plane) {
  const kt = speedKt(plane);
  const h = Math.min(H * 0.42, 300);
  tape(ctx, 16, H / 2 - h / 2, 86, h, kt, 10, 2.1,
    (v) => String(v), 'SPEED kt', plane.stall ? '#ff5040' : AMBER);
  if (plane.stall) {
    label(ctx, 'STALL', 59, H / 2 + h / 2 + 24, 15, '#ff6a5c', 'center', 800);
  }
}

function drawAltitudeTape(ctx, W, H, plane) {
  const ft = altitudeFt(plane);
  const h = Math.min(H * 0.42, 300);
  tape(ctx, W - 102, H / 2 - h / 2, 86, h, ft, 100, 0.34,
    (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)), 'ALT ft', AMBER);
  const agl = heightAboveGround(plane) * 3.28084;
  if (agl < 900 && !plane.onGround) {
    panel(ctx, W - 102, H / 2 + h / 2 + 8, 86, 30, 8);
    label(ctx, `RAD ${Math.max(0, Math.round(agl))}`, W - 59, H / 2 + h / 2 + 28, 13,
      agl < 260 ? '#ff9a5c' : CREAM, 'center', 800);
  }
  const vsi = Math.round(plane.vspeed * 196.85 / 50) * 50;
  label(ctx, `${vsi >= 0 ? '▲' : '▼'} ${Math.abs(vsi)} fpm`, W - 59, H / 2 - h / 2 - 10, 12,
    'rgba(255,243,214,0.8)', 'center', 700);
}

function bar(ctx, x, y, w, frac, colour) {
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  roundRect(ctx, x, y, w, 9, 4); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.01) {
    roundRect(ctx, x, y, Math.max(9, w * clamp(frac, 0, 1)), 9, 4); ctx.fill();
  }
}

function drawEnginePanel(ctx, W, H, S) {
  const plane = S.plane;
  const x = 16; const y = H - 128; const w = 196;
  panel(ctx, x, y, w, 112, 11);
  label(ctx, 'THROTTLE', x + 14, y + 22, 11, 'rgba(255,243,214,0.65)');
  label(ctx, `${Math.round(plane.throttle * 100)}%`, x + w - 14, y + 22, 13, CREAM, 'right', 800);
  bar(ctx, x + 14, y + 29, w - 28, plane.throttle, AMBER);
  label(ctx, 'FUEL', x + 14, y + 56, 11, 'rgba(255,243,214,0.65)');
  label(ctx, `${Math.round(plane.fuel)}%`, x + w - 14, y + 56, 13,
    plane.fuel < 18 ? '#ff9040' : CREAM, 'right', 800);
  bar(ctx, x + 14, y + 63, w - 28, plane.fuel / 100, plane.fuel < 18 ? '#ff7040' : '#57c8a0');
  label(ctx, 'AIRFRAME', x + 14, y + 90, 11, 'rgba(255,243,214,0.65)');
  label(ctx, plane.damage < 5 ? 'SOUND' : `${Math.round(100 - plane.damage)}%`, x + w - 14, y + 90, 13,
    plane.damage > 55 ? '#ff6a5c' : CREAM, 'right', 800);
  bar(ctx, x + 14, y + 97, w - 28, 1 - plane.damage / 100,
    plane.damage > 55 ? '#ff5040' : '#7ab8d8');
  // Gear and flap telltales beside the panel.
  const tags = [
    { text: plane.gear > 0.85 ? 'GEAR ↓' : plane.gear < 0.15 ? 'GEAR ↑' : 'GEAR …',
      on: plane.gear > 0.85, colour: '#57e389' },
    { text: plane.flaps > 0.05 ? 'FLAPS' : 'CLEAN', on: plane.flaps > 0.05, colour: '#ffc94d' },
  ];
  tags.forEach((tag, i) => {
    const tx = x + w + 10;
    const ty = y + i * 40;
    panel(ctx, tx, ty, 84, 32, 8);
    label(ctx, tag.text, tx + 42, ty + 21, 13, tag.on ? tag.colour : 'rgba(255,243,214,0.55)',
      'center', 800);
  });
}

function drawObjectivePanel(ctx, W, H, S) {
  const w = 252;
  const x = W - w - 16;
  const y = H - 128;
  panel(ctx, x, y, w, 112, 11);
  label(ctx, S.mission.title.toUpperCase(), x + 14, y + 23, 12, AMBER);
  const done = S.objectives.filter((o) => o.done).length;
  const total = S.objectives.length;
  let objectiveText;
  if (S.nextObjective >= total) objectiveText = 'All delivered — land on runway 09';
  else {
    const obj = S.objectives[S.nextObjective];
    objectiveText = obj.kind === 'gate'
      ? `Gate ${S.nextObjective + 1} of ${total} — thread the gold ring`
      : `Drop the mail at ${obj.name} (SPACE)`;
  }
  label(ctx, objectiveText, x + 14, y + 45, 13.5, CREAM, 'left', 600);
  // Progress pips.
  S.objectives.forEach((obj, i) => {
    const px = x + 20 + i * 26;
    ctx.beginPath(); ctx.arc(px, y + 66, 8, 0, Math.PI * 2);
    ctx.fillStyle = obj.done ? '#57e389' : i === S.nextObjective ? '#ffc94d' : 'rgba(255,255,255,0.16)';
    ctx.fill();
    label(ctx, obj.kind === 'gate' ? String(i + 1) : '✉', px, y + 70, 10, '#14202a', 'center', 800);
  });
  const mins = Math.floor(S.elapsed / 60);
  const secs = Math.floor(S.elapsed % 60);
  label(ctx, `TIME ${mins}:${String(secs).padStart(2, '0')}`, x + 14, y + 98, 13,
    'rgba(255,243,214,0.8)', 'left', 700);
  if (S.parcelsLeft !== null) {
    label(ctx, `PARCELS ${S.parcelsLeft}`, x + 118, y + 98, 13,
      S.parcelsLeft === 0 ? '#ff9040' : 'rgba(255,243,214,0.8)', 'left', 700);
  }
  label(ctx, `${S.score}`, x + w - 14, y + 98, 17, CREAM, 'right', 800);
  label(ctx, 'SCORE', x + w - 14, y + 84, 9.5, 'rgba(255,243,214,0.55)', 'right', 700);
}

let mapCache = null;
function islandMapCanvas() {
  if (mapCache) return mapCache;
  const size = 148;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  const range = 1750;
  for (let py = 0; py < size; py += 3) {
    for (let px = 0; px < size; px += 3) {
      const wx = (px / size - 0.5) * 2 * range;
      const wz = (0.5 - py / size) * 2 * range;
      const h = terrainHeight(wx, wz);
      g.fillStyle = h < 0 ? 'rgba(24,74,96,0.9)'
        : h < 8 ? '#d8c493' : h < 120 ? '#5d9455' : h < 260 ? '#3f7350'
        : h < 360 ? '#7d8474' : '#e8edf2';
      g.fillRect(px, py, 3, 3);
    }
  }
  mapCache = c;
  return c;
}

function drawMinimap(ctx, W, H, S) {
  const size = 116;
  const x = 16;
  const y = 70;
  panel(ctx, x - 5, y - 5, size + 10, size + 10, 12);
  ctx.save();
  roundRect(ctx, x, y, size, size, 9);
  ctx.clip();
  ctx.drawImage(islandMapCanvas(), x, y, size, size);
  const toMap = (wx, wz) => [
    x + (wx / 3500 + 0.5) * size,
    y + (0.5 - wz / 3500) * size,
  ];
  // Runway strip.
  const [rx0, ry] = toMap(RUNWAY.cx - RUNWAY.length / 2, RUNWAY.cz);
  const [rx1] = toMap(RUNWAY.cx + RUNWAY.length / 2, RUNWAY.cz);
  ctx.fillStyle = '#f4f1e6';
  ctx.fillRect(rx0, ry - 1.5, rx1 - rx0, 3);
  // Objectives.
  S.objectives.forEach((obj, i) => {
    const [ox, oy] = toMap(obj.x, obj.z);
    ctx.beginPath(); ctx.arc(ox, oy, i === S.nextObjective ? 5 : 3.4, 0, Math.PI * 2);
    ctx.fillStyle = obj.done ? '#57e389' : i === S.nextObjective ? '#ffc94d' : '#39d5c0';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,20,30,0.7)'; ctx.lineWidth = 1; ctx.stroke();
  });
  // The plane as a heading arrow.
  const [px, py] = toMap(S.plane.x, S.plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(S.plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6);
  ctx.closePath();
  ctx.fillStyle = '#fff3d6';
  ctx.fill();
  ctx.strokeStyle = '#14202a'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
  ctx.restore();
  label(ctx, 'KESTREL ISLE', x + size / 2, y + size + 20, 10,
    'rgba(255,243,214,0.6)', 'center', 800);
}

function drawObjectiveMarker(ctx, W, H, S, project) {
  let target = null;
  let text = '';
  if (S.nextObjective < S.objectives.length) {
    const obj = S.objectives[S.nextObjective];
    target = { x: obj.x, y: obj.kind === 'gate' ? obj.y : terrainHeight(obj.x, obj.z) + 26, z: obj.z };
    text = obj.kind === 'gate' ? `GATE ${S.nextObjective + 1}` : obj.name.toUpperCase();
  } else if (!S.plane.onGround) {
    target = { x: RUNWAY.cx - 260, y: RUNWAY.elev + 30, z: RUNWAY.cz };
    text = 'RUNWAY 09';
  }
  if (!target) return;
  const p = project(target.x, target.y, target.z);
  const dist = Math.hypot(target.x - S.plane.x, target.z - S.plane.z);
  const behind = p.depth < 0;
  let mx = clamp(p.x, 70, W - 70);
  let my = clamp(p.y, 110, H - 170);
  if (behind) { mx = p.x < W / 2 ? W - 80 : 80; my = H * 0.42; }
  const pulse = 1 + Math.sin(S.time * 4.4) * 0.12;
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = '#ffc94d';
  ctx.lineWidth = 2.4;
  const s = 13 * pulse;
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.restore();
  if (dist > 330) {
    label(ctx, text, mx, my - 24, 12, '#ffd98a', 'center', 800);
    label(ctx, dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`,
      mx, my + 32, 12, 'rgba(255,243,214,0.9)', 'center', 700);
  }
}

function drawFlightPathMarker(ctx, W, H, plane) {
  if (plane.onGround) return;
  const x = W / 2;
  const y = H * 0.47;
  ctx.strokeStyle = 'rgba(140,255,190,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 26, y); ctx.lineTo(x - 12, y);
  ctx.moveTo(x + 12, y); ctx.lineTo(x + 26, y);
  ctx.moveTo(x, y - 20); ctx.lineTo(x, y - 12);
  ctx.stroke();
}

function drawWarnings(ctx, W, H, S) {
  const plane = S.plane;
  const warnings = [];
  const agl = heightAboveGround(plane);
  if (plane.stall && !plane.onGround) warnings.push(['STALL', '#ff5040']);
  if (!plane.onGround && agl < 55 && plane.vspeed < -7) warnings.push(['PULL UP', '#ff5040']);
  else if (!plane.onGround && agl < 38 && plane.speed > 40) warnings.push(['TERRAIN', '#ff9040']);
  if (plane.fuel <= 0) warnings.push(['ENGINE STARVED — GLIDE HER HOME', '#ff9040']);
  else if (plane.fuel < 14) warnings.push(['LOW FUEL', '#ffc94d']);
  if (S.nextObjective >= S.objectives.length && !plane.onGround
    && plane.gear < 0.5 && agl < 220) warnings.push(['GEAR UP — PRESS G', '#ffc94d']);
  warnings.slice(0, 2).forEach(([text, colour], i) => {
    if (Math.sin(S.time * 7) < -0.25 && i === 0) return;
    const w = 320;
    panel(ctx, W / 2 - w / 2, H * 0.3 + i * 42, w, 34, 9);
    label(ctx, text, W / 2, H * 0.3 + i * 42 + 23, 16, colour, 'center', 800);
  });
}

// ---- overlays --------------------------------------------------------------

function button(ctx, S, x, y, w, h, text, action, primary = false) {
  const hover = S.mouse.x >= x && S.mouse.x <= x + w && S.mouse.y >= y && S.mouse.y <= y + h;
  ctx.fillStyle = primary ? (hover ? '#ff8a4a' : '#f06a2e') : hover ? 'rgba(60,90,110,0.85)' : PANEL;
  roundRect(ctx, x, y, w, h, 11);
  ctx.fill();
  ctx.strokeStyle = primary ? 'rgba(255,220,180,0.8)' : PANEL_EDGE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  label(ctx, text, x + w / 2, y + h / 2 + 6, 16, primary ? '#fff7ea' : CREAM, 'center', 800);
  S.buttons.push({ x, y, w, h, action });
}

export function drawTitle(ctx, W, H, S) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(10,22,38,0.42)');
  grad.addColorStop(0.55, 'rgba(10,22,38,0.08)');
  grad.addColorStop(1, 'rgba(10,22,38,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  label(ctx, 'EMBERPOST', W / 2, H * 0.155, Math.min(84, W * 0.075), CREAM, 'center', 800);
  label(ctx, 'Dawn mail over Kestrel Isle — gates, parcels, and one honest runway',
    W / 2, H * 0.155 + 34, Math.max(14, H * 0.022), 'rgba(255,230,200,0.92)', 'center', 600);
  // Ember rule under the title.
  ctx.fillStyle = '#ff7a3c';
  ctx.fillRect(W / 2 - 120, H * 0.155 + 48, 240, 3);

  const cardW = Math.min(330, W * 0.29);
  const cardH = 168;
  const gap = 18;
  const totalW = cardW * 3 + gap * 2;
  const startX = W / 2 - totalW / 2;
  const cardY = H * 0.645;
  S.missions.forEach((mission, i) => {
    const x = startX + i * (cardW + gap);
    const hover = S.mouse.x >= x && S.mouse.x <= x + cardW
      && S.mouse.y >= cardY && S.mouse.y <= cardY + cardH;
    ctx.fillStyle = hover ? 'rgba(24,44,62,0.88)' : 'rgba(13,24,34,0.78)';
    roundRect(ctx, x, cardY, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = hover ? '#ffc94d' : PANEL_EDGE;
    ctx.lineWidth = hover ? 2 : 1.2;
    ctx.stroke();
    const skies = { dawn: ['#2e4d7d', '#ffb36b'], noon: ['#2f6fb4', '#dcefe9'], dusk: ['#1d2347', '#ff7e4a'] };
    const sky = skies[mission.palette];
    const strip = ctx.createLinearGradient(x, cardY, x, cardY + 44);
    strip.addColorStop(0, sky[0]);
    strip.addColorStop(1, sky[1]);
    ctx.save();
    roundRect(ctx, x + 3, cardY + 3, cardW - 6, 42, 11);
    ctx.clip();
    ctx.fillStyle = strip;
    ctx.fillRect(x, cardY, cardW, 48);
    ctx.beginPath(); ctx.arc(x + cardW * 0.78, cardY + 34, 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,240,210,0.95)'; ctx.fill();
    ctx.restore();
    label(ctx, `${i + 1} · ${mission.title}`, x + 16, cardY + 72, 19, CREAM, 'left', 800);
    wrapText(ctx, mission.brief, x + 16, cardY + 96, cardW - 32, 19, 13.5,
      'rgba(255,243,214,0.82)');
    const best = S.bestScores[mission.id];
    label(ctx, best ? `BEST ${best}` : 'NOT FLOWN YET', x + 16, cardY + cardH - 14, 11.5,
      best ? '#ffc94d' : 'rgba(255,243,214,0.5)', 'left', 800);
    S.buttons.push({ x, y: cardY, w: cardW, h: cardH, action: `mission:${i}` });
  });
  label(ctx, 'Mouse or ←→↑↓ steer · SHIFT / CTRL throttle · G gear · F flaps · SPACE drop · C camera · P pause',
    W / 2, H - 26, Math.max(12, H * 0.019), 'rgba(255,243,214,0.85)', 'center', 600);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, size, colour) {
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillStyle = colour;
  const words = text.split(' ');
  let line = '';
  let ly = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, x, ly);
      line = word;
      ly += lineHeight;
    } else line = trial;
  }
  if (line) ctx.fillText(line, x, ly);
}

export function drawBrief(ctx, W, H, S) {
  dim(ctx, W, H, 0.45);
  const w = Math.min(620, W * 0.86);
  const h = 392;
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  label(ctx, S.mission.title, W / 2, y + 54, 32, CREAM, 'center', 800);
  wrapTextCentred(ctx, S.mission.brief, W / 2, y + 88, w - 90, 24, 16,
    'rgba(255,243,214,0.9)');
  const rows = S.mission.id === 'parcel-post'
    ? ['Drop each parcel inside the gold circle — lead the target, mind the wind.',
      'You carry six parcels for four villages. Low and slow drops truest.',
      'Then gear down (G), flaps (F), and land on runway 09.']
    : ['Gold ring is next; centre it for the bonus. The diamond marker guides you.',
      'Bank to turn, throttle for energy — she stalls below 52 kt.',
      'Finish the course, then gear down (G), flaps (F), land on runway 09.'];
  rows.forEach((row, i) => {
    label(ctx, `•  ${row}`, x + 44, y + 168 + i * 30, 14.5, 'rgba(255,243,214,0.85)', 'left', 600);
  });
  label(ctx, 'Steer: mouse or arrow keys · Throttle: SHIFT / CTRL or wheel · Brake: B',
    W / 2, y + 282, 13, 'rgba(255,243,214,0.65)', 'center', 600);
  button(ctx, S, W / 2 - 190, y + h - 72, 180, 48, 'TAKE OFF  ⏎', 'launch', true);
  button(ctx, S, W / 2 + 10, y + h - 72, 180, 48, 'BACK', 'menu');
}

function wrapTextCentred(ctx, text, cx, y, maxWidth, lineHeight, size, colour) {
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  const words = text.split(' ');
  let line = '';
  let ly = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      label(ctx, line, cx, ly, size, colour, 'center', 600);
      line = word;
      ly += lineHeight;
    } else line = trial;
  }
  if (line) label(ctx, line, cx, ly, size, colour, 'center', 600);
}

function dim(ctx, W, H, alpha) {
  ctx.fillStyle = `rgba(8,16,26,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

export function drawPause(ctx, W, H, S) {
  dim(ctx, W, H, 0.5);
  const w = 380; const h = 330;
  const x = W / 2 - w / 2; const y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  label(ctx, 'PAUSED', W / 2, y + 56, 30, CREAM, 'center', 800);
  label(ctx, 'The mail can wait a moment.', W / 2, y + 86, 14,
    'rgba(255,243,214,0.75)', 'center', 600);
  button(ctx, S, W / 2 - 130, y + 116, 260, 46, 'RESUME  (P)', 'resume', true);
  button(ctx, S, W / 2 - 130, y + 174, 260, 46, 'RESTART SORTIE  (R)', 'restart');
  button(ctx, S, W / 2 - 130, y + 232, 260, 46, S.muted ? 'SOUND: OFF  (M)' : 'SOUND: ON  (M)', 'mute');
  button(ctx, S, W / 2 - 130, y + 290 - 14, 260, 40, 'ABANDON TO MENU', 'menu');
}

export function drawResults(ctx, W, H, S) {
  dim(ctx, W, H, 0.34);
  const r = S.results;
  const w = Math.min(560, W * 0.88);
  const h = 430;
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  label(ctx, r.headline, W / 2, y + 52, 29, CREAM, 'center', 800);
  label(ctx, r.sub, W / 2, y + 80, 14.5, 'rgba(255,243,214,0.8)', 'center', 600);
  // Grade stamp.
  ctx.save();
  ctx.translate(x + w - 86, y + 118);
  ctx.rotate(-0.16);
  ctx.strokeStyle = '#ff7a3c';
  ctx.lineWidth = 3;
  roundRect(ctx, -44, -44, 88, 88, 12);
  ctx.stroke();
  label(ctx, r.grade, 0, 24, 58, '#ff8a4a', 'center', 800);
  ctx.restore();
  r.lines.forEach((line, i) => {
    const ly = y + 126 + i * 34;
    label(ctx, line[0], x + 42, ly, 15, 'rgba(255,243,214,0.82)', 'left', 600);
    label(ctx, line[1], x + w - 150, ly, 15, CREAM, 'right', 800);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 42, ly + 10, w - 192, 1);
  });
  const totalY = y + 126 + r.lines.length * 34 + 16;
  label(ctx, 'TOTAL', x + 42, totalY, 17, AMBER, 'left', 800);
  label(ctx, String(r.total), x + w - 150, totalY, 24, CREAM, 'right', 800);
  if (r.isBest) {
    label(ctx, '★ NEW BEST FOR THIS SORTIE', W / 2, totalY + 34, 14, '#ffc94d', 'center', 800);
  }
  button(ctx, S, W / 2 - 196, y + h - 70, 186, 48, 'FLY IT AGAIN  (R)', 'restart', true);
  button(ctx, S, W / 2 + 10, y + h - 70, 186, 48, 'MENU', 'menu');
}

export function drawCrash(ctx, W, H, S) {
  dim(ctx, W, H, 0.42);
  const w = Math.min(540, W * 0.88);
  const h = 320;
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  label(ctx, S.results.headline, W / 2, y + 58, 30, '#ffb09a', 'center', 800);
  wrapTextCentred(ctx, S.results.sub, W / 2, y + 94, w - 90, 24, 15.5,
    'rgba(255,243,214,0.9)');
  label(ctx, `Score banked: ${S.score}`, W / 2, y + 168, 16, CREAM, 'center', 800);
  label(ctx, 'The island keeps the mail. The Kestrel keeps her dignity, mostly.',
    W / 2, y + 198, 13.5, 'rgba(255,243,214,0.65)', 'center', 600);
  button(ctx, S, W / 2 - 196, y + h - 72, 186, 48, 'TRY AGAIN  (R)', 'restart', true);
  button(ctx, S, W / 2 + 10, y + h - 72, 186, 48, 'MENU', 'menu');
}

export { DEG };
