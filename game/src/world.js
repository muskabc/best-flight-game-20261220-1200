// Kestrel Isle: one analytic island the whole game shares. The height field is a
// closed-form sum of domes and ridges, so the renderer, the collision check and
// the parcel drops all read the same ground with no stored map. Scenery (pines,
// houses, turbines, boats, clouds) is placed by a seeded hash, identical every
// load and cheap to query near the camera.

export const RUNWAY = {
  cx: -40, cz: -648, length: 760, width: 48, elev: 15, headingDeg: 90,
};
export const TOWN = { x: 660, z: -452 };
export const LIGHTHOUSE = { x: 1024, z: -238 };
export const VILLAGES = [
  { name: 'North Cove', x: -300, z: 812 },
  { name: 'West Farm', x: -848, z: -52 },
  { name: 'Eastwick', x: 826, z: 296 },
  { name: 'Valleyford', x: -64, z: 128 },
];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Deterministic 0..1 hash of two integers; the island's only random source. */
export function hash2(a, b) {
  let n = (a * 374761393 + b * 668265263) | 0;
  n = (n ^ (n >> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function dome(x, z, cx, cz, radius, height) {
  const dx = x - cx;
  const dz = z - cz;
  return height * Math.exp(-(dx * dx + dz * dz) / (radius * radius));
}

/** Rolling ridge noise from layered sines, rotated so it never grids. */
function ridges(x, z) {
  const a = Math.sin(x * 0.0041 + z * 0.0017) * Math.cos(z * 0.0036 - x * 0.0012);
  const b = Math.sin((x + z) * 0.0093 + 1.7) * Math.cos((x - z) * 0.0071);
  const c = Math.sin(x * 0.021 - z * 0.013 + 4.2);
  return a * 46 + b * 22 + c * 7;
}

/** Ground height in metres; the sea surface is 0. */
export function terrainHeight(x, z) {
  let h = dome(x, z, -60, 60, 980, 148);           // main island body
  h += dome(x, z, -640, 520, 400, 295);            // snow peak, north-west
  h += dome(x, z, 430, 430, 500, 128);             // turbine ridge, north-east
  h += dome(x, z, -780, -260, 440, 78);            // west shoulder
  h += dome(x, z, 900, -330, 360, 52);             // lighthouse point
  h += dome(x, z, 250, -120, 600, 42);             // central swell
  const land = smooth(6, 80, h);
  h += ridges(x, z) * 0.68 * land;
  h -= 30;                                          // sink the rim under the sea
  // Flatten the airfield shelf and the harbour town terrace.
  const rw = shelf(x, z, RUNWAY.cx, RUNWAY.cz, 640, 175);
  h = h * (1 - rw) + RUNWAY.elev * rw;
  const tw = shelf(x, z, TOWN.x, TOWN.z, 300, 210);
  h = h * (1 - tw) + 13 * tw;
  for (const v of VILLAGES) {
    const w = shelf(x, z, v.x, v.z, 170, 130);
    const base = Math.max(10, Math.min(h, 120));
    h = h * (1 - w * 0.85) + base * w * 0.85;
  }
  const lh = shelf(x, z, LIGHTHOUSE.x, LIGHTHOUSE.z, 90, 90);
  h = h * (1 - lh) + 34 * lh;
  return h;
}

/** Soft rectangular plateau mask: 1 inside, feathering to 0 at the edges. */
function shelf(x, z, cx, cz, halfX, halfZ) {
  const dx = Math.abs(x - cx) / halfX;
  const dz = Math.abs(z - cz) / halfZ;
  return smooth(1.12, 0.62, Math.max(dx, dz));
}

export function slopeAt(x, z) {
  const e = 14;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.cx) <= RUNWAY.length / 2 + margin
    && Math.abs(z - RUNWAY.cz) <= RUNWAY.width / 2 + margin;
}

/**
 * Biome colour for one terrain quad. `light` is the sun diffuse 0..1 and
 * `warm` tints the whole island toward the hour (dawn gold, noon clear,
 * dusk ember). Returns an [r, g, b] triple.
 */
export function groundColour(x, z, h, slope, light, warm) {
  let r; let g; let b;
  if (h < 1.5) {                       // shallows and wet sand
    const t = clamp((h + 14) / 15.5, 0, 1);
    r = 24 + t * 196; g = 92 + t * 128; b = 104 + t * 66;
  } else if (h < 7) {                  // dry beach
    r = 228; g = 199; b = 146;
  } else {
    const patch = hash2(Math.floor(x / 150), Math.floor(z / 150));
    const meadow = patch > 0.79 && h < 130 && slope < 0.35;
    if (meadow) { r = 196; g = 168; b = 82; }              // hay fields
    else if (h < 95) { r = 82; g = 146; b = 66; }          // low pasture
    else if (h < 210) { r = 46; g = 108; b = 58; }         // pine country
    else if (h < 330) { r = 96; g = 104; b = 84; }         // moor and scree
    else { r = 238; g = 242; b = 248; }                    // snow cap
    if (slope > 0.78 && h >= 7) { r = 122; g = 108; b = 96; }  // bare rock faces
    const grain = 0.92 + hash2(Math.floor(x / 55), Math.floor(z / 55)) * 0.16;
    r *= grain; g *= grain; b *= grain;
  }
  const shade = 0.63 + light * 0.5;
  return [
    clamp(r * shade * (1 + warm * 0.1), 0, 255),
    clamp(g * shade * (1 - warm * 0.05), 0, 255),
    clamp(b * shade * (1 - warm * 0.16), 0, 255),
  ];
}

// ---- scenery placement -----------------------------------------------------

const treeCache = new Map();
/** Pine positions in the 220 m cell containing (x, z), stable per cell. */
export function pinesInCell(cx, cz) {
  const key = cx * 4096 + cz;
  let list = treeCache.get(key);
  if (list) return list;
  list = [];
  for (let i = 0; i < 26; i++) {
    const x = cx * 220 + hash2(cx * 31 + i, cz * 17) * 220;
    const z = cz * 220 + hash2(cx * 13, cz * 41 + i) * 220;
    const h = terrainHeight(x, z);
    if (h < 16 || h > 265) continue;
    if (onRunway(x, z, 90)) continue;
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < 210) continue;
    if (slopeAt(x, z) > 0.85) continue;
    list.push({ x, z, h, s: 0.75 + hash2(i, cx + cz) * 0.9, lean: hash2(cz, i) - 0.5 });
  }
  if (treeCache.size > 400) treeCache.clear();
  treeCache.set(key, list);
  return list;
}

/** Houses for the harbour town and each village: footprint, height, roof hue. */
export function houses() {
  const out = [];
  const clusters = [
    { x: TOWN.x, z: TOWN.z, n: 34, spread: 185 },
    ...VILLAGES.map((v) => ({ x: v.x, z: v.z, n: 9, spread: 95 })),
  ];
  clusters.forEach((c, ci) => {
    for (let i = 0; i < c.n; i++) {
      const a = hash2(ci * 97 + i, 7) * Math.PI * 2;
      const d = Math.sqrt(hash2(i, ci * 57 + 3)) * c.spread;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d * 0.72;
      const h = terrainHeight(x, z);
      if (h < 4 || onRunway(x, z, 70)) continue;
      out.push({
        x, z, h,
        w: 13 + hash2(i, ci) * 12,
        d: 11 + hash2(ci, i * 3) * 10,
        tall: 8 + hash2(i * 5, ci * 11) * 11,
        rot: hash2(ci * 3, i * 7) * Math.PI,
        roof: hash2(i * 13, ci * 19),
        wall: hash2(i * 17, ci * 23),
      });
    }
  });
  return out;
}

export const TURBINES = [
  { x: 330, z: 468 }, { x: 512, z: 392 }, { x: 648, z: 478 },
].map((t) => ({ ...t, h: terrainHeight(t.x, t.z) }));

export const BOATS = [
  { x: 880, z: -640, rot: 0.7, hue: 0.1 },
  { x: 1120, z: -430, rot: 2.4, hue: 0.55 },
  { x: -1080, z: -520, rot: 1.2, hue: 0.8 },
  { x: -420, z: 1080, rot: 2.9, hue: 0.35 },
  { x: 1240, z: 240, rot: 0.2, hue: 0.65 },
];

/** Drifting cloud puffs on a fixed lattice, wrapped around the island. */
export function cloudsAt(time) {
  const out = [];
  for (let i = 0; i < 42; i++) {
    const baseX = (hash2(i, 101) - 0.5) * 5200;
    const z = (hash2(i, 202) - 0.5) * 5200;
    const drift = ((baseX + time * 7 + 2600) % 5200) - 2600;
    out.push({
      x: drift, z,
      y: 460 + hash2(i, 303) * 280,
      s: 64 + hash2(i, 404) * 118,
      seed: i,
    });
  }
  return out;
}
