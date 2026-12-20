// The 3D renderer: hand-rolled perspective projection on Canvas 2D. Terrain is
// a world-aligned grid of shaded quads sampled from the analytic height field;
// runway segments, houses, pines, gates and clouds join the same depth-sorted
// draw list, so occlusion is honest everywhere. Fog blends every colour
// toward the hour's haze.

import {
  RUNWAY, LIGHTHOUSE, TURBINES, BOATS, terrainHeight, groundColour,
  pinesInCell, cloudsAt, hash2,
} from './world.js';
import { DEG, clamp } from './flight.js';

export function cameraBasis(heading, pitch, roll) {
  const cp = Math.cos(pitch);
  const fwd = { x: Math.sin(heading) * cp, y: Math.sin(pitch), z: Math.cos(heading) * cp };
  const right0 = { x: Math.cos(heading), y: 0, z: -Math.sin(heading) };
  const up0 = {
    x: fwd.y * right0.z - fwd.z * right0.y,
    y: fwd.z * right0.x - fwd.x * right0.z,
    z: fwd.x * right0.y - fwd.y * right0.x,
  };
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return {
    fwd,
    right: {
      x: right0.x * cr - up0.x * sr,
      y: right0.y * cr - up0.y * sr,
      z: right0.z * cr - up0.z * sr,
    },
    up: {
      x: right0.x * sr + up0.x * cr,
      y: right0.y * sr + up0.y * cr,
      z: right0.z * sr + up0.z * cr,
    },
  };
}

export function makeProjector(cam, W, H) {
  const basis = cameraBasis(cam.heading, cam.pitch, cam.roll);
  const focal = H * 1.02;
  const project = (x, y, z) => {
    const dx = x - cam.x; const dy = y - cam.y; const dz = z - cam.z;
    const depth = dx * basis.fwd.x + dy * basis.fwd.y + dz * basis.fwd.z;
    const side = dx * basis.right.x + dy * basis.right.y + dz * basis.right.z;
    const lift = dx * basis.up.x + dy * basis.up.y + dz * basis.up.z;
    const cz = Math.max(depth, 6);
    return {
      x: W / 2 + (side / cz) * focal,
      y: H / 2 - (lift / cz) * focal,
      depth, scale: focal / cz,
    };
  };
  project.basis = basis;
  project.focal = focal;
  project.cx = W / 2;
  project.cy = H / 2;
  return project;
}

const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
function fogMix(c, haze, depth) {
  const f = Math.min(0.93, 1 - Math.exp(-depth / 3050));
  return [c[0] + (haze[0] - c[0]) * f, c[1] + (haze[1] - c[1]) * f, c[2] + (haze[2] - c[2]) * f];
}
export function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/**
 * Draw sky, sea, island and everything standing on it.
 * `S` is the game state from main.js: cam, palette, sun, objectives, parcels,
 * particles, houses, time, plane.
 */
export function drawScene(ctx, W, H, S) {
  const pal = S.palette;
  const project = makeProjector(S.cam, W, H);
  const sunDir = {
    x: Math.sin(S.sunAzimuth * DEG) * Math.cos(S.sunHeight),
    y: Math.sin(S.sunHeight),
    z: Math.cos(S.sunAzimuth * DEG) * Math.cos(S.sunHeight),
  };
  drawSky(ctx, W, H, S, project, sunDir);
  drawSea(ctx, W, H, S, project, sunDir);
  drawFarIslands(ctx, S, project);

  const items = [];
  collectTerrain(items, S, project, sunDir);
  collectRunway(items, S, project);
  collectScenery(items, S, project);
  collectObjectives(items, S, project);
  for (const parcel of S.parcels) {
    const p = project(parcel.x, parcel.y, parcel.z);
    if (p.depth > 4) items.push({ depth: p.depth, draw: () => drawParcel(ctx, project, parcel) });
  }
  for (const cloud of cloudsAt(S.time)) {
    const p = project(cloud.x, cloud.y, cloud.z);
    if (p.depth > 60 && p.depth < 5200) {
      items.push({ depth: p.depth, draw: () => drawCloud(ctx, pal, p, cloud) });
    }
  }
  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) item.draw();
  drawParticles(ctx, S, project);
  return project;
}

function drawSky(ctx, W, H, S, project, sunDir) {
  const pal = S.palette;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, pal.skyTop);
  grad.addColorStop(0.52, pal.skyMid);
  grad.addColorStop(0.78, pal.horizon);
  grad.addColorStop(1, pal.haze);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (pal.lamps > 0.45) {  // early stars at dusk
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 130; i++) {
      const x = hash2(i, 77) * W;
      const y = hash2(i, 78) * H * 0.42;
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(S.time * 1.7 + i));
      ctx.globalAlpha = (pal.lamps - 0.4) * tw * (1 - y / (H * 0.5));
      ctx.fillRect(x, y, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
  }

  // Sun disc and glow, placed by projecting a point far along the sun ray.
  const sp = project(
    S.cam.x + sunDir.x * 9000, S.cam.y + sunDir.y * 9000, S.cam.z + sunDir.z * 9000,
  );
  if (sp.depth > 0) {
    const glow = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, H * 0.55);
    glow.addColorStop(0, pal.sunGlow);
    glow.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, H * 0.035, 0, Math.PI * 2);
    ctx.fillStyle = pal.sun;
    ctx.fill();
  }
}

function drawSea(ctx, W, H, S, project, sunDir) {
  const pal = S.palette;
  // Sea quad built in camera space: near edge just ahead of the lens so no
  // corner sits behind it and gets clamped into a screen-filling wedge.
  const fh = { x: Math.sin(S.cam.heading), z: Math.cos(S.cam.heading) };
  const rh = { x: Math.cos(S.cam.heading), z: -Math.sin(S.cam.heading) };
  const seaPt = (ahead, side) => project(
    S.cam.x + fh.x * ahead + rh.x * side, 0, S.cam.z + fh.z * ahead + rh.z * side,
  );
  const corners = [seaPt(24, -9000), seaPt(24, 9000), seaPt(11000, 11000), seaPt(11000, -11000)];
  const grad = ctx.createLinearGradient(0, H * 0.34, 0, H);
  grad.addColorStop(0, pal.haze);
  grad.addColorStop(0.45, pal.sea);
  grad.addColorStop(1, pal.sea);
  poly(ctx, corners, grad);

  // Sun glitter path: shimmering dashes along the sun's azimuth on the water.
  const sp = project(S.cam.x + sunDir.x * 9000, 0, S.cam.z + sunDir.z * 9000);
  if (sp.depth > 0 && S.sunHeight < 0.5) {
    ctx.fillStyle = pal.seaGlitter;
    for (let i = 0; i < 90; i++) {
      const t = hash2(i, 55);
      const dist = 260 + t * 3400;
      const jitter = (hash2(i, 56) - 0.5) * dist * 0.16;
      const px = S.cam.x + sunDir.x * dist - sunDir.z * jitter;
      const pz = S.cam.z + sunDir.z * dist + sunDir.x * jitter;
      if (terrainHeight(px, pz) > 1) continue;
      const p = project(px, 0.4, pz);
      if (p.depth < 30) continue;
      const w = Math.max(2, p.scale * (6 + hash2(i, 57) * 16));
      ctx.globalAlpha = 0.1 + 0.3 * Math.abs(Math.sin(S.time * 2.2 + i * 1.7)) * (1 - t * 0.6);
      ctx.fillRect(p.x - w / 2, p.y, w, Math.max(1, p.scale * 0.7));
    }
    ctx.globalAlpha = 1;
  }
}

const FAR_ISLES = [
  { x: -4600, z: 2600, r: 1700, h: 380 }, { x: 5200, z: 1800, r: 2000, h: 460 },
  { x: 3800, z: -4600, r: 1600, h: 320 }, { x: -5200, z: -3000, r: 1900, h: 410 },
];
function drawFarIslands(ctx, S, project) {
  const haze = hexRgb(S.palette.haze);
  FAR_ISLES.forEach((isle, idx) => {
    const peak = project(isle.x, isle.h, isle.z);
    if (peak.depth < 0) return;
    // A ragged ridge line, not a pyramid: seven shoulders of hashed height.
    const pts = [project(isle.x - isle.r, 0, isle.z)];
    for (let i = 1; i < 8; i++) {
      const f = i / 8;
      const ridge = Math.sin(f * Math.PI) * (0.55 + hash2(idx, i) * 0.55);
      pts.push(project(isle.x - isle.r + f * isle.r * 2, isle.h * ridge, isle.z));
    }
    pts.push(project(isle.x + isle.r, 0, isle.z));
    const base = [64, 88, 104];
    poly(ctx, pts, rgb(fogMix(base, haze, peak.depth * 0.52)));
  });
}

function collectTerrain(items, S, project, sunDir) {
  const pal = S.palette;
  const haze = hexRgb(pal.haze);
  const step = 36;
  const reach = 1980;
  const gx0 = Math.floor((S.cam.x - reach) / step);
  const gx1 = Math.floor((S.cam.x + reach) / step);
  const gz0 = Math.floor((S.cam.z - reach) / step);
  const gz1 = Math.floor((S.cam.z + reach) / step);
  const nx = gx1 - gx0 + 1;
  const heights = new Float32Array(nx * (gz1 - gz0 + 1));
  for (let j = gz0; j <= gz1; j++) {
    for (let i = gx0; i <= gx1; i++) {
      heights[(j - gz0) * nx + (i - gx0)] = terrainHeight(i * step, j * step);
    }
  }
  const at = (i, j) => heights[(j - gz0) * nx + (i - gx0)];
  for (let j = gz0; j < gz1; j++) {
    for (let i = gx0; i < gx1; i++) {
      const x = i * step; const z = j * step;
      const h00 = at(i, j); const h10 = at(i + 1, j);
      const h01 = at(i, j + 1); const h11 = at(i + 1, j + 1);
      const hAvg = (h00 + h10 + h01 + h11) / 4;
      const centre = project(x + step / 2, Math.max(hAvg, 0), z + step / 2);
      if (centre.depth < 26 || centre.depth > 3400) continue;
      if (Math.abs(centre.x - project.cx) > 2600) continue;
      const slope = Math.hypot(h10 - h00, h01 - h00) / step;
      // Face normal from the height gradient, dotted with the sun.
      const nxv = -(h10 - h00) / step;
      const nzv = -(h01 - h00) / step;
      const inv = 1 / Math.hypot(nxv, 1, nzv);
      const light = clamp((nxv * sunDir.x + sunDir.y + nzv * sunDir.z) * inv, 0, 1.15)
        * pal.light;
      const colour = fogMix(
        groundColour(x, z, hAvg, slope, light, pal.warm), haze, centre.depth,
      );
      const pts = [
        project(x, Math.max(h00, -2), z), project(x + step, Math.max(h10, -2), z),
        project(x + step, Math.max(h11, -2), z + step), project(x, Math.max(h01, -2), z + step),
      ];
      const fill = rgb(colour);
      items.push({
        depth: centre.depth,
        draw: () => {
          poly(S.ctx, pts, fill);
          S.ctx.strokeStyle = fill;
          S.ctx.lineWidth = 1.1;
          S.ctx.stroke();
        },
      });
    }
  }
}

function collectRunway(items, S, project) {
  const { cx, cz, length, width, elev } = RUNWAY;
  const segLen = 95;
  for (let s = 0; s < length / segLen; s++) {
    const x0 = cx - length / 2 + s * segLen;
    const centre = project(x0 + segLen / 2, elev, cz);
    if (centre.depth < -40) continue;
    items.push({
      depth: centre.depth,
      draw: () => drawRunwaySegment(S, project, x0, x0 + segLen, cz, width, elev, s),
    });
  }
  // Apron, hangar, tower and windsock beside the strip.
  const apron = project(cx + 130, elev, cz + 95);
  if (apron.depth > 0) {
    items.push({ depth: apron.depth, draw: () => drawAirfieldBuildings(S, project) });
  }
}

function drawRunwaySegment(S, project, x0, x1, cz, width, elev, seg) {
  const ctx = S.ctx;
  const y = elev + 0.35;
  const quad = [
    project(x0, y, cz - width / 2), project(x1, y, cz - width / 2),
    project(x1, y, cz + width / 2), project(x0, y, cz + width / 2),
  ];
  poly(ctx, quad, seg % 2 ? '#3c4148' : '#43484f');
  const paint = (ax, az, bx, bz, w, colour) => {
    poly(ctx, [
      project(ax, y + 0.15, az - w / 2), project(bx, y + 0.15, bz - w / 2),
      project(bx, y + 0.15, bz + w / 2), project(ax, y + 0.15, az + w / 2),
    ], colour);
  };
  paint(x0, cz - width / 2 + 1.6, x1, cz - width / 2 + 1.6, 0.9, '#e8e4d8');
  paint(x0, cz + width / 2 - 1.6, x1, cz + width / 2 - 1.6, 0.9, '#e8e4d8');
  // Centreline dashes and threshold piano keys at both ends.
  if (seg % 2 === 0) paint(x0 + 8, cz, x0 + 46, cz, 1.1, '#f4f1e6');
  const ends = [RUNWAY.cx - RUNWAY.length / 2, RUNWAY.cx + RUNWAY.length / 2];
  for (const end of ends) {
    if (x0 - 4 <= end && end <= x1 + 4) {
      const dir = end < RUNWAY.cx ? 1 : -1;
      for (let k = -3; k <= 3; k++) {
        if (k === 0) continue;
        paint(end + dir * 6, cz + k * 6.2, end + dir * 30, cz + k * 6.2, 2.4, '#f4f1e6');
      }
    }
  }
  // Edge lights, lit amber as the light fails.
  const lamp = S.palette.lamps;
  for (let lx = x0; lx <= x1; lx += 47.5) {
    for (const side of [-1, 1]) {
      const p = project(lx, y + 0.8, cz + side * (width / 2 + 2.5));
      if (p.depth < 6) continue;
      const r = Math.max(1.1, p.scale * 0.55);
      if (lamp > 0.15) {
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,190,90,${0.24 * lamp})`; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = lamp > 0.15 ? '#ffd27a' : '#cfd4d8'; ctx.fill();
    }
  }
}

function drawAirfieldBuildings(S, project) {
  const ctx = S.ctx;
  const { cx, cz, elev } = RUNWAY;
  const box = (x, z, w, d, h, wall, roof) => {
    const c = [
      [x - w / 2, z - d / 2], [x + w / 2, z - d / 2],
      [x + w / 2, z + d / 2], [x - w / 2, z + d / 2],
    ];
    const base = c.map(([px, pz]) => project(px, elev, pz));
    const top = c.map(([px, pz]) => project(px, elev + h, pz));
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      poly(ctx, [base[i], base[n], top[n], top[i]], i % 2 ? wall : shade(wall, 0.78));
    }
    poly(ctx, top, roof);
  };
  poly(ctx, [
    project(cx + 40, elev + 0.2, cz + 40), project(cx + 330, elev + 0.2, cz + 40),
    project(cx + 330, elev + 0.2, cz + 150), project(cx + 40, elev + 0.2, cz + 150),
  ], '#565b60');
  box(cx + 250, cz + 105, 74, 44, 17, '#7a6a58', '#4d5a63');       // hangar
  box(cx + 105, cz + 92, 20, 20, 30, '#ddd5c4', '#8a4b38');        // tower shaft
  box(cx + 105, cz + 92, 26, 26, 8, '#2c3e4c', '#22303c');         // tower cab (glass)
  // Tower beacon and lit windows as lamps come on.
  if (S.palette.lamps > 0.1) {
    const beacon = project(cx + 105, elev + 40, cz + 92);
    const pulse = 0.5 + 0.5 * Math.sin(S.time * 2.4);
    ctx.beginPath(); ctx.arc(beacon.x, beacon.y, 3 + pulse * 3, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(120,255,190,${0.35 + pulse * 0.5})`; ctx.fill();
  }
  // Windsock, streaming with the mission wind.
  const poleTop = project(cx - 60, elev + 13, cz + 58);
  const poleBase = project(cx - 60, elev, cz + 58);
  ctx.strokeStyle = '#e8e4d8'; ctx.lineWidth = Math.max(1, poleTop.scale * 0.3);
  ctx.beginPath(); ctx.moveTo(poleBase.x, poleBase.y); ctx.lineTo(poleTop.x, poleTop.y); ctx.stroke();
  const sockEnd = project(
    cx - 60 + S.wind.x * 2.2, elev + 12.2 + Math.sin(S.time * 3) * 0.5, cz + 58 + S.wind.z * 2.2,
  );
  ctx.strokeStyle = '#ff7a3c'; ctx.lineWidth = Math.max(2, poleTop.scale * 1.1);
  ctx.beginPath(); ctx.moveTo(poleTop.x, poleTop.y); ctx.lineTo(sockEnd.x, sockEnd.y); ctx.stroke();
}

function shade(hex, f) {
  const c = hexRgb(hex);
  return rgb([c[0] * f, c[1] * f, c[2] * f]);
}

const ROOFS = ['#a44a32', '#5d6d7a', '#2e6f6a', '#8a5a2e', '#71506b'];
const WALLS = ['#e6dbc6', '#d9c8a8', '#cfe0e2', '#e8cfc0', '#f0ead8'];

function collectScenery(items, S, project) {
  const ctx = S.ctx;
  const haze = hexRgb(S.palette.haze);
  // Pines near the camera.
  const cell = 220;
  const trees = [];
  const cx0 = Math.floor((S.cam.x - 1500) / cell);
  const cx1 = Math.floor((S.cam.x + 1500) / cell);
  const cz0 = Math.floor((S.cam.z - 1500) / cell);
  const cz1 = Math.floor((S.cam.z + 1500) / cell);
  for (let j = cz0; j <= cz1; j++) {
    for (let i = cx0; i <= cx1; i++) {
      for (const t of pinesInCell(i, j)) {
        const d = Math.hypot(t.x - S.cam.x, t.z - S.cam.z);
        if (d < 1500) trees.push({ ...t, d });
      }
    }
  }
  trees.sort((a, b) => a.d - b.d);
  for (const t of trees.slice(0, 430)) {
    const p = project(t.x, t.h, t.z);
    if (p.depth < 8) continue;
    items.push({ depth: p.depth, draw: () => drawPine(ctx, project, t, haze) });
  }
  // Houses.
  for (const house of S.houses) {
    const p = project(house.x, house.h, house.z);
    if (p.depth < 8 || p.depth > 3200) continue;
    items.push({ depth: p.depth, draw: () => drawHouse(ctx, S, project, house, haze) });
  }
  // Lighthouse, turbines, boats.
  const lh = project(LIGHTHOUSE.x, 60, LIGHTHOUSE.z);
  if (lh.depth > 0) items.push({ depth: lh.depth, draw: () => drawLighthouse(ctx, S, project) });
  for (const turbine of TURBINES) {
    const p = project(turbine.x, turbine.h + 60, turbine.z);
    if (p.depth > 0) items.push({ depth: p.depth, draw: () => drawTurbine(ctx, S, project, turbine) });
  }
  for (const boat of BOATS) {
    const p = project(boat.x, 4, boat.z);
    if (p.depth > 0 && p.depth < 3600) {
      items.push({ depth: p.depth, draw: () => drawBoat(ctx, S, project, boat) });
    }
  }
}

function drawPine(ctx, project, t, haze) {
  const base = project(t.x, t.h, t.z);
  const height = 17 * t.s;
  const top = project(t.x + t.lean * 2, t.h + height, t.z);
  const w = Math.max(1.2, base.scale * 3.4 * t.s);
  const depthF = Math.min(0.9, base.depth / 2600);
  const dark = fogMix([26, 66, 44], haze, base.depth);
  const lit = fogMix([52, 108, 62], haze, base.depth);
  ctx.fillStyle = rgb(dark);
  for (let tier = 0; tier < 3; tier++) {
    const f0 = tier / 3;
    const f1 = (tier + 1.35) / 3;
    const y0 = base.y + (top.y - base.y) * f0;
    const y1 = base.y + (top.y - base.y) * Math.min(f1, 1.06);
    const half = w * (1 - f0 * 0.62);
    ctx.beginPath();
    ctx.moveTo(base.x - half, y0);
    ctx.lineTo(base.x + half, y0);
    ctx.lineTo(base.x + t.lean * w * 0.4, y1);
    ctx.closePath();
    ctx.fillStyle = rgb(tier === 2 ? lit : dark);
    ctx.globalAlpha = 1 - depthF * 0.25;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHouse(ctx, S, project, house, haze) {
  const cos = Math.cos(house.rot);
  const sin = Math.sin(house.rot);
  const corner = (lx, lz, y) => project(
    house.x + lx * cos - lz * sin, y, house.z + lx * sin + lz * cos,
  );
  const w = house.w / 2; const d = house.d / 2;
  const baseY = house.h - 1;
  const topY = house.h + house.tall;
  const base = [corner(-w, -d, baseY), corner(w, -d, baseY), corner(w, d, baseY), corner(-w, d, baseY)];
  const top = [corner(-w, -d, topY), corner(w, -d, topY), corner(w, d, topY), corner(-w, d, topY)];
  const wall = WALLS[Math.floor(house.wall * WALLS.length) % WALLS.length];
  const roof = ROOFS[Math.floor(house.roof * ROOFS.length) % ROOFS.length];
  const fogF = Math.min(0.85, 1 - Math.exp(-base[0].depth / 2300));
  const mixHex = (hex, f) => {
    const c = hexRgb(hex);
    return rgb([0, 1, 2].map((i) => (c[i] * f) + (haze[i] - c[i] * f) * fogF));
  };
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4;
    poly(ctx, [base[i], base[n], top[n], top[i]], mixHex(wall, i % 2 ? 1 : 0.76));
  }
  const ridgeA = corner(-w * 1.06, 0, topY + house.tall * 0.42);
  const ridgeB = corner(w * 1.06, 0, topY + house.tall * 0.42);
  poly(ctx, [top[0], top[1], ridgeB, ridgeA], mixHex(roof, 1));
  poly(ctx, [top[3], top[2], ridgeB, ridgeA], mixHex(roof, 0.72));
  poly(ctx, [top[1], top[2], ridgeB], mixHex(wall, 0.9));
  poly(ctx, [top[3], top[0], ridgeA], mixHex(wall, 0.82));
  if (S.palette.lamps > 0.15 && base[0].depth < 1500) {
    ctx.fillStyle = `rgba(255,196,100,${0.85 * S.palette.lamps})`;
    for (let k = 0; k < 3; k++) {
      const win = corner(-w * 0.5 + k * w * 0.5, d + 0.2, house.h + house.tall * 0.45);
      const s = Math.max(1.2, win.scale * 1.1);
      ctx.fillRect(win.x - s / 2, win.y - s / 2, s, s * 1.3);
    }
  }
}

function drawLighthouse(ctx, S, project) {
  const { x, z } = LIGHTHOUSE;
  const baseY = 32;
  const height = 54;
  const bands = 5;
  for (let b = 0; b < bands; b++) {
    const y0 = baseY + (height * b) / bands;
    const y1 = baseY + (height * (b + 1)) / bands;
    const r0 = 9.5 - b * 0.65;
    const r1 = 9.5 - (b + 1) * 0.65;
    const colour = b % 2 ? '#e8e2d4' : '#c23b2e';
    const seg = 10;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const mid = (a0 + a1) / 2;
      const facing = Math.cos(mid) * (S.cam.x - x) + Math.sin(mid) * (S.cam.z - z);
      if (facing < 0) continue;
      poly(ctx, [
        project(x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0),
        project(x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0),
        project(x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1),
        project(x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1),
      ], colour);
    }
  }
  const lampY = baseY + height + 5;
  const lamp = project(x, lampY, z);
  poly(ctx, [
    project(x - 5, lampY - 4, z), project(x + 5, lampY - 4, z),
    project(x + 3.4, lampY + 4.5, z), project(x - 3.4, lampY + 4.5, z),
  ], '#26323c');
  const glowR = Math.max(3, lamp.scale * (S.palette.lamps > 0.2 ? 7 : 2.4));
  const glow = ctx.createRadialGradient(lamp.x, lamp.y, 1, lamp.x, lamp.y, glowR * 3);
  glow.addColorStop(0, 'rgba(255,226,160,0.95)');
  glow.addColorStop(1, 'rgba(255,226,160,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lamp.x, lamp.y, glowR * 3, 0, Math.PI * 2); ctx.fill();
  if (S.palette.lamps > 0.2) {
    // Rotating beam sweeping the water.
    const az = S.time * 0.55;
    const tip = project(x + Math.sin(az) * 820, 6, z + Math.cos(az) * 820);
    const grad = ctx.createLinearGradient(lamp.x, lamp.y, tip.x, tip.y);
    grad.addColorStop(0, `rgba(255,232,170,${0.34 * S.palette.lamps})`);
    grad.addColorStop(1, 'rgba(255,232,170,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lamp.x, lamp.y);
    ctx.lineTo(tip.x - 26, tip.y);
    ctx.lineTo(tip.x + 26, tip.y);
    ctx.closePath(); ctx.fill();
  }
}

function drawTurbine(ctx, S, project, turbine) {
  const base = project(turbine.x, turbine.h, turbine.z);
  const hub = project(turbine.x, turbine.h + 58, turbine.z);
  if (hub.depth < 10) return;
  ctx.strokeStyle = '#e9edf0';
  ctx.lineWidth = Math.max(1, hub.scale * 1.1);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
  const bladeLen = hub.scale * 30;
  ctx.lineWidth = Math.max(1, hub.scale * 0.8);
  for (let i = 0; i < 3; i++) {
    const a = S.time * 1.15 + (i * Math.PI * 2) / 3 + turbine.x;
    ctx.beginPath();
    ctx.moveTo(hub.x, hub.y);
    ctx.lineTo(hub.x + Math.cos(a) * bladeLen, hub.y + Math.sin(a) * bladeLen);
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(hub.x, hub.y, Math.max(1.4, hub.scale * 1.6), 0, Math.PI * 2);
  ctx.fillStyle = '#f4f7f9'; ctx.fill();
}

function drawBoat(ctx, S, project, boat) {
  const bob = Math.sin(S.time * 0.9 + boat.x) * 0.5;
  const cos = Math.cos(boat.rot);
  const sin = Math.sin(boat.rot);
  const pt = (lx, y, lz) => project(
    boat.x + lx * cos - lz * sin, y + bob, boat.z + lx * sin + lz * cos,
  );
  const hull = ['#b8503a', '#2e6f8e', '#3f7a4d', '#c9862e', '#5d5a8e'][Math.floor(boat.hue * 5) % 5];
  poly(ctx, [pt(-16, 1, -3.4), pt(14, 1, -3.4), pt(19, 3.4, 0), pt(14, 1, 3.4), pt(-16, 1, 3.4)], hull);
  poly(ctx, [pt(-14, 3.6, -3), pt(13, 3.6, -3), pt(16, 3.6, 0), pt(13, 3.6, 3), pt(-14, 3.6, 3)], '#e9e2d2');
  const mastTop = pt(1, 30, 0);
  const mastBase = pt(1, 3.6, 0);
  ctx.strokeStyle = '#6b4a30';
  ctx.lineWidth = Math.max(1, mastBase.scale * 0.35);
  ctx.beginPath(); ctx.moveTo(mastBase.x, mastBase.y); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
  poly(ctx, [mastTop, pt(1, 5, 0), pt(-13, 5.5, 0)], 'rgba(250,246,235,0.94)');
  poly(ctx, [mastTop, pt(1, 5, 0), pt(13.5, 6, 0)], 'rgba(240,230,214,0.9)');
}

function collectObjectives(items, S, project) {
  if (S.mode === 'title' || S.mode === 'brief') return;
  S.objectives.forEach((obj, index) => {
    const isNext = index === S.nextObjective;
    if (obj.kind === 'gate') {
      const p = project(obj.x, obj.y, obj.z);
      if (p.depth < -60) return;
      items.push({
        depth: Math.max(p.depth, 1),
        draw: () => drawGate(S, project, obj, index, isNext),
      });
    } else {
      const p = project(obj.x, 20, obj.z);
      if (p.depth < -60) return;
      items.push({
        depth: Math.max(p.depth, 1),
        draw: () => drawDropTarget(S, project, obj, isNext),
      });
    }
  });
}

function drawGate(S, project, gate, index, isNext) {
  const ctx = S.ctx;
  const centre = project(gate.x, gate.y, gate.z);
  if (centre.depth < 6) return;
  const pulse = isNext ? 1 + Math.sin(S.time * 4.2) * 0.045 : 1;
  const r = gate.r * pulse;
  // Ring plane faces the course direction (gate.nx/nz set by main).
  const rx = gate.nz; const rz = -gate.nx;
  const seg = 36;
  const ringPts = (radius) => {
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pts.push(project(
        gate.x + rx * Math.cos(a) * radius,
        gate.y + Math.sin(a) * radius,
        gate.z + rz * Math.cos(a) * radius,
      ));
    }
    return pts;
  };
  const colour = gate.done ? '#57e389' : isNext ? '#ffc94d' : '#39d5c0';
  const alpha = gate.done ? 0.35 : isNext ? 1 : 0.72;
  // Glow pass, then a shaded tube of short quads, then a bright core line.
  const outer = ringPts(r + 2.1);
  const inner = ringPts(r - 2.1);
  ctx.globalAlpha = alpha * 0.28;
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(3, centre.scale * 7);
  ctx.beginPath();
  outer.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  ctx.globalAlpha = alpha;
  for (let i = 0; i < seg; i++) {
    const shadeF = 0.62 + 0.38 * Math.sin((i / seg) * Math.PI * 2 + 0.8);
    const c = hexRgb(colour);
    poly(ctx, [outer[i], outer[i + 1], inner[i + 1], inner[i]],
      rgb([c[0] * shadeF, c[1] * shadeF, c[2] * shadeF]));
  }
  // Chevrons on the next gate point the way through.
  if (isNext) {
    ctx.fillStyle = '#ffd98a';
    for (const a of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) {
      const p = project(
        gate.x + rx * Math.cos(a) * (r + 9), gate.y + Math.sin(a) * (r + 9),
        gate.z + rz * Math.cos(a) * (r + 9),
      );
      const s = Math.max(3, centre.scale * 3.2);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s);
      ctx.lineTo(p.x + s * 0.7, p.y + s * 0.6);
      ctx.lineTo(p.x - s * 0.7, p.y + s * 0.6);
      ctx.closePath(); ctx.fill();
    }
    // A soft light pillar so the gate reads from across the island.
    const top = project(gate.x, gate.y + r + 130, gate.z);
    const grad = ctx.createLinearGradient(centre.x, centre.y, top.x, top.y);
    grad.addColorStop(0, 'rgba(255,201,77,0.20)');
    grad.addColorStop(1, 'rgba(255,201,77,0)');
    ctx.fillStyle = grad;
    const wHalf = Math.max(2, centre.scale * 3);
    ctx.fillRect(centre.x - wHalf, top.y, wHalf * 2, centre.y - top.y);
  }
  ctx.globalAlpha = 1;
  if (centre.depth < 2600) {
    ctx.font = `700 ${Math.max(11, Math.min(26, centre.scale * 9))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = gate.done ? 'rgba(87,227,137,0.9)' : 'rgba(255,243,214,0.95)';
    ctx.fillText(gate.done ? '✓' : String(index + 1), centre.x, centre.y - r * centre.scale - 12);
  }
}

function drawDropTarget(S, project, target, isNext) {
  const ctx = S.ctx;
  const groundY = terrainHeight(target.x, target.z);
  const pulse = isNext ? 1 + Math.sin(S.time * 3.6) * 0.08 : 1;
  const ring = (radius, colour, width) => {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const px = target.x + Math.cos(a) * radius * pulse;
      const pz = target.z + Math.sin(a) * radius * pulse;
      const p = project(px, terrainHeight(px, pz) + 1.2, pz);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const centre = project(target.x, groundY + 1, target.z);
  if (centre.depth < 6) return;
  const colour = target.done ? '#57e389' : isNext ? '#ffc94d' : '#39d5c0';
  ring(target.r, colour, Math.max(2, centre.scale * 2.2));
  ring(target.r * 0.45, colour, Math.max(1.5, centre.scale * 1.4));
  // Smoke column drifting with the wind marks the village from afar.
  for (let i = 0; i < 9; i++) {
    const f = ((S.time * 0.14 + i / 9) % 1);
    const p = project(
      target.x + S.wind.x * f * 16, groundY + 6 + f * 95, target.z + S.wind.z * f * 16,
    );
    if (p.depth < 6) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2, p.scale * (3 + f * 11)), 0, Math.PI * 2);
    ctx.fillStyle = target.done
      ? `rgba(120,230,160,${0.20 * (1 - f)})`
      : `rgba(245,240,230,${0.30 * (1 - f)})`;
    ctx.fill();
  }
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,243,214,0.95)';
  ctx.fillText(target.done ? `${target.name} ✓` : target.name, centre.x, centre.y - 14);
}

function drawParcel(ctx, project, parcel) {
  const p = project(parcel.x, parcel.y, parcel.z);
  if (p.depth < 4) return;
  const s = Math.max(2, p.scale * 1.6);
  if (parcel.chute > 0.15) {
    const canopyY = p.y - s * 4.4 * parcel.chute;
    ctx.beginPath();
    ctx.arc(p.x, canopyY, s * 3.4 * parcel.chute, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = '#ff8a3c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    for (const off of [-3.2, 0, 3.2]) {
      ctx.beginPath();
      ctx.moveTo(p.x + off * s * parcel.chute, canopyY);
      ctx.lineTo(p.x, p.y - s);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#a4713a';
  ctx.fillRect(p.x - s, p.y - s, s * 2, s * 2);
  ctx.fillStyle = '#f4ead2';
  ctx.fillRect(p.x - s, p.y - s * 0.25, s * 2, s * 0.5);
}

function drawCloud(ctx, pal, p, cloud) {
  const base = p.scale * cloud.s;
  if (base < 6 || base > 430) return;
  ctx.globalAlpha = 0.88;
  for (let i = 0; i < 7; i++) {
    const off = (hash2(cloud.seed, i) - 0.5) * base * 1.5;
    const lift = (hash2(i, cloud.seed) - 0.5) * base * 0.34;
    const r = base * (0.34 + hash2(cloud.seed * 3, i) * 0.3);
    ctx.beginPath();
    ctx.ellipse(p.x + off, p.y + lift + r * 0.32, r, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.cloudShade;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.x + off, p.y + lift, r, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.cloud;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawParticles(ctx, S, project) {
  for (const pt of S.particles) {
    const p = project(pt.x, pt.y, pt.z);
    if (p.depth < 4) continue;
    ctx.globalAlpha = clamp(pt.life, 0, 1) * 0.85;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, p.scale * pt.size), 0, Math.PI * 2);
    ctx.fillStyle = pt.colour;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
