// Emberpost — dawn mail over Kestrel Isle. Boot, input, the sortie state
// machine (title, briefing, flying, pause, results, crash), objective
// judging (gate crossings, parcel landings), particles and the camera.
// Rendering lives in render.js, the aeroplane in aircraft.js, HUD in hud.js.

import { MISSIONS, PALETTES, landingGrade } from './missions.js';
import {
  newPlane, stepFlight, forwardOf, angleGap, clamp, DEG, speedKt,
} from './flight.js';
import { terrainHeight, houses, RUNWAY } from './world.js';
import { drawScene } from './render.js';
import { drawChasePlane, drawCockpit } from './aircraft.js';
import {
  drawHud, drawTitle, drawBrief, drawPause, drawResults, drawCrash,
} from './hud.js';
import { ensureAudio, updateAudio, sfx, toggleMute, isMuted } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280;
let H = 720;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const S = {
  ctx,
  mode: 'title',
  missions: MISSIONS,
  mission: MISSIONS[0],
  missionIndex: 0,
  palette: PALETTES.dawn,
  sunAzimuth: MISSIONS[0].sunAzimuth,
  sunHeight: MISSIONS[0].sunHeight,
  wind: { x: 1.5, z: -0.5 },
  plane: newPlane(MISSIONS[0].start),
  objectives: [],
  nextObjective: 0,
  parcels: [],
  parcelsLeft: null,
  particles: [],
  houses: houses(),
  cam: { x: 0, y: 340, z: -1200, heading: 0, pitch: 0, roll: 0 },
  camHeading: 0,
  cameraMode: 'chase',
  score: 0,
  elapsed: 0,
  time: 0,
  message: null,
  buttons: [],
  mouse: { x: -100, y: -100, movedAt: -10 },
  results: null,
  bestScores: loadBestScores(),
  muted: false,
  gateSide: null,
  endTimer: null,
  dropCooldown: 0,
  warnCooldown: 0,
  shotMode: null,
};

function loadBestScores() {
  try {
    return JSON.parse(window.localStorage.getItem('emberpost-best') || '{}');
  } catch {
    return {};
  }
}
function saveBestScore(id, score) {
  S.bestScores[id] = Math.max(S.bestScores[id] || 0, score);
  try {
    window.localStorage.setItem('emberpost-best', JSON.stringify(S.bestScores));
  } catch { /* private mode: best scores simply do not persist */ }
}

function say(text, sub = '', seconds = 3.2) {
  S.message = { text, sub, until: S.time + seconds };
  statusEl.textContent = sub ? `${text}. ${sub}` : text;
}

// ---- sortie setup ----------------------------------------------------------

function setupMission(index) {
  const mission = MISSIONS[index];
  S.mission = mission;
  S.missionIndex = index;
  S.palette = PALETTES[mission.palette];
  S.sunAzimuth = mission.sunAzimuth;
  S.sunHeight = mission.sunHeight;
  S.wind = { ...mission.wind };
  S.plane = newPlane(mission.start);
  if (mission.fuel) S.plane.fuel = mission.fuel;
  S.objectives = mission.objectives();
  // Gate planes face the course: normal from the previous point to the gate.
  let prev = { x: mission.start.x, z: mission.start.z };
  for (const obj of S.objectives) {
    if (obj.kind === 'gate') {
      const dx = obj.x - prev.x;
      const dz = obj.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      obj.nx = dx / len;
      obj.nz = dz / len;
    }
    prev = obj;
  }
  S.nextObjective = 0;
  S.parcels = [];
  S.parcelsLeft = mission.parcels ?? null;
  S.particles = [];
  S.score = 0;
  S.elapsed = 0;
  S.gateSide = null;
  S.endTimer = null;
  S.cameraMode = 'chase';
  S.camHeading = S.plane.heading;
  updateCamera(1);
}

function launch() {
  setupMission(S.missionIndex);
  S.mode = 'fly';
  ensureAudio();
  sfx.click();
  const first = S.objectives[0];
  say(S.mission.title,
    first.kind === 'gate' ? 'Follow the gold diamond to gate 1' : `First delivery: ${first.name}`,
    3.6);
}

// ---- input -----------------------------------------------------------------

const keys = new Set();
let mouseSteer = false;

window.addEventListener('keydown', (event) => {
  const code = event.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    event.preventDefault();
  }
  if (event.repeat) { keys.add(code); return; }
  keys.add(code);
  ensureAudio();
  handleKeyPress(code);
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

function handleKeyPress(code) {
  if (S.mode === 'title') {
    if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') {
      S.missionIndex = Number(code.slice(-1)) - 1;
      setupMission(S.missionIndex);
      S.mode = 'brief';
      sfx.click();
    } else if (code === 'Enter') {
      setupMission(S.missionIndex);
      S.mode = 'brief';
    }
    return;
  }
  if (S.mode === 'brief') {
    if (code === 'Enter' || code === 'Space') launch();
    if (code === 'Escape') { S.mode = 'title'; setupTitleScene(); }
    return;
  }
  if (code === 'KeyM') { S.muted = toggleMute(); say(S.muted ? 'Sound off' : 'Sound on', '', 1.4); }
  if (S.mode === 'fly') {
    if (code === 'KeyP' || code === 'Escape') S.mode = 'pause';
    else if (code === 'KeyG') toggleGear();
    else if (code === 'KeyF') cycleFlaps();
    else if (code === 'KeyC') {
      S.cameraMode = S.cameraMode === 'chase' ? 'cockpit' : 'chase';
      say(S.cameraMode === 'cockpit' ? 'Cockpit view' : 'Chase view', '', 1.4);
    } else if (code === 'Space') dropParcel();
    else if (code === 'KeyR') launch();
  } else if (S.mode === 'pause') {
    if (code === 'KeyP' || code === 'Escape' || code === 'Enter') S.mode = 'fly';
    else if (code === 'KeyR') launch();
  } else if (S.mode === 'results' || S.mode === 'crash') {
    if (code === 'KeyR' || code === 'Enter') launch();
    else if (code === 'Escape') { S.mode = 'title'; setupTitleScene(); }
  }
}

function toggleGear() {
  const plane = S.plane;
  if (plane.onGround && plane.gearTarget > 0.5) {
    say('Gear stays down on the ground', '', 1.6);
    return;
  }
  plane.gearTarget = plane.gearTarget > 0.5 ? 0 : 1;
  say(plane.gearTarget ? 'Gear coming down' : 'Gear coming up', '', 1.4);
  sfx.click();
}

function cycleFlaps() {
  const plane = S.plane;
  plane.flaps = plane.flaps >= 1 ? 0 : plane.flaps + 0.5;
  say(plane.flaps === 0 ? 'Flaps up' : `Flaps ${plane.flaps * 100}%`,
    plane.flaps > 0 ? 'Slower stall, more drag' : '', 1.5);
  sfx.click();
}

canvas.addEventListener('pointermove', (event) => {
  S.mouse.x = event.clientX;
  S.mouse.y = event.clientY;
  S.mouse.movedAt = S.time;
  if (S.mode === 'fly') mouseSteer = true;
});
canvas.addEventListener('pointerdown', (event) => {
  ensureAudio();
  S.mouse.x = event.clientX;
  S.mouse.y = event.clientY;
  for (const btn of S.buttons) {
    if (event.clientX >= btn.x && event.clientX <= btn.x + btn.w
      && event.clientY >= btn.y && event.clientY <= btn.y + btn.h) {
      handleAction(btn.action);
      return;
    }
  }
});
canvas.addEventListener('wheel', (event) => {
  if (S.mode !== 'fly') return;
  event.preventDefault();
  S.plane.throttle = clamp(S.plane.throttle - Math.sign(event.deltaY) * 0.06, 0, 1);
}, { passive: false });
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

function handleAction(action) {
  sfx.click();
  if (action.startsWith('mission:')) {
    S.missionIndex = Number(action.split(':')[1]);
    setupMission(S.missionIndex);
    S.mode = 'brief';
  } else if (action === 'launch') launch();
  else if (action === 'resume') S.mode = 'fly';
  else if (action === 'restart') launch();
  else if (action === 'mute') S.muted = toggleMute();
  else if (action === 'menu') { S.mode = 'title'; setupTitleScene(); }
}

function readInput(dt) {
  const plane = S.plane;
  let pitchIn = 0;
  let rollIn = 0;
  let yawIn = 0;
  if (keys.has('ArrowUp')) pitchIn += 1;
  if (keys.has('ArrowDown')) pitchIn -= 1;
  if (keys.has('ArrowLeft')) rollIn -= 1;
  if (keys.has('ArrowRight')) rollIn += 1;
  if (keys.has('KeyA') || keys.has('KeyQ')) yawIn -= 1;
  if (keys.has('KeyD') || keys.has('KeyE')) yawIn += 1;
  const keysActive = pitchIn !== 0 || rollIn !== 0;
  if (!keysActive && mouseSteer && S.mode === 'fly') {
    const mx = (S.mouse.x / W - 0.5) * 2;
    const my = (0.5 - S.mouse.y / H) * 2;
    rollIn = clamp(Math.abs(mx) < 0.07 ? 0 : mx * 1.35, -1, 1);
    pitchIn = clamp(Math.abs(my) < 0.07 ? 0 : my * 1.15, -1, 1);
  }
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyW')) {
    plane.throttle = clamp(plane.throttle + dt * 0.55, 0, 1);
  }
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyS')) {
    plane.throttle = clamp(plane.throttle - dt * 0.55, 0, 1);
  }
  return {
    pitchIn, rollIn, yawIn,
    brake: keys.has('KeyB') || (keys.has('Space') && plane.onGround),
  };
}

// ---- objectives ------------------------------------------------------------

function dropParcel() {
  const plane = S.plane;
  if (S.mission.id !== 'parcel-post' || plane.onGround || plane.crashed) return;
  if (S.dropCooldown > 0) return;
  if (S.parcelsLeft <= 0) {
    say('No parcels left', 'Bring her home and we will reload', 2.4);
    return;
  }
  const fwd = forwardOf(plane);
  S.parcels.push({
    x: plane.x, y: plane.y - 3, z: plane.z,
    vx: fwd.x * plane.speed * 0.94, vy: plane.vspeed - 1, vz: fwd.z * plane.speed * 0.94,
    age: 0, chute: 0, landed: false, fade: 1,
  });
  S.parcelsLeft--;
  S.dropCooldown = 1.1;
  sfx.drop();
  say('Parcel away', `${S.parcelsLeft} left in the hold`, 1.6);
}

function stepParcels(dt) {
  for (const parcel of S.parcels) {
    if (parcel.landed) { parcel.fade -= dt * 0.25; continue; }
    parcel.age += dt;
    if (parcel.age > 0.75) parcel.chute = Math.min(1, parcel.chute + dt * 1.6);
    parcel.vy -= 9.81 * dt * (1 - parcel.chute * 0.82);
    if (parcel.chute > 0) {
      parcel.vy = Math.max(parcel.vy, -6.8);
      parcel.vx += (S.wind.x - parcel.vx) * dt * 0.55 * parcel.chute;
      parcel.vz += (S.wind.z - parcel.vz) * dt * 0.55 * parcel.chute;
    }
    parcel.x += parcel.vx * dt;
    parcel.y += parcel.vy * dt;
    parcel.z += parcel.vz * dt;
    const ground = Math.max(terrainHeight(parcel.x, parcel.z), 0);
    if (parcel.y <= ground + 1) {
      parcel.y = ground + 1;
      parcel.landed = true;
      judgeParcelLanding(parcel);
    }
  }
  S.parcels = S.parcels.filter((p) => p.fade > 0);
}

function judgeParcelLanding(parcel) {
  let best = null;
  let bestDist = Infinity;
  S.objectives.forEach((obj, i) => {
    if (obj.done) return;
    const d = Math.hypot(parcel.x - obj.x, parcel.z - obj.z);
    if (d < bestDist) { bestDist = d; best = { obj, i }; }
  });
  burst(parcel.x, parcel.y + 2, parcel.z, '#e8dcc0', 10, 7);
  if (best && bestDist <= best.obj.r) {
    best.obj.done = true;
    const accuracy = Math.round((1 - bestDist / best.obj.r) * 400);
    const points = 700 + accuracy;
    S.score += points;
    if (best.i === S.nextObjective) advanceObjective();
    sfx.delivered();
    say(`${best.obj.name} delivered`, `+${points} · ${Math.round(bestDist)} m from the smoke`, 3);
  } else {
    sfx.thud(false);
    say('Parcel down in the rough',
      best ? `${Math.round(bestDist)} m from ${best.obj.name} — lead the smoke less` : '', 3);
  }
}

function advanceObjective() {
  while (S.nextObjective < S.objectives.length && S.objectives[S.nextObjective].done) {
    S.nextObjective++;
  }
  S.gateSide = null;
  if (S.nextObjective >= S.objectives.length) {
    say('All delivered', 'Gear down (G), flaps (F), land on runway 09', 4);
  }
}

function judgeGate() {
  const obj = S.objectives[S.nextObjective];
  if (!obj || obj.kind !== 'gate') return;
  const plane = S.plane;
  const dx = plane.x - obj.x;
  const dy = plane.y - obj.y;
  const dz = plane.z - obj.z;
  const along = dx * obj.nx + dz * obj.nz;
  const lateral = Math.hypot(dx - obj.nx * along, dy, dz - obj.nz * along);
  const side = Math.sign(along);
  if (S.gateSide === null) { S.gateSide = side; return; }
  if (side !== 0 && side !== S.gateSide) {
    S.gateSide = side;
    if (lateral <= obj.r) {
      obj.done = true;
      const centred = lateral <= obj.r * 0.38;
      const points = centred ? 850 : 500;
      S.score += points;
      burst(obj.x, obj.y, obj.z, centred ? '#ffc94d' : '#39d5c0', 26, 15);
      sfx.gate(centred);
      const n = S.nextObjective + 1;
      advanceObjective();
      if (S.nextObjective < S.objectives.length) {
        say(centred ? `Gate ${n} — dead centre!` : `Gate ${n} threaded`,
          `+${points} · next gate marked in gold`, 2.8);
      }
    } else if (lateral <= obj.r * 2.1) {
      say('Missed the ring', 'Loop back — the gold gate is still waiting', 2.6);
      sfx.warn();
    }
  }
}

// ---- particles -------------------------------------------------------------

function burst(x, y, z, colour, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const up = Math.random() * 0.9;
    S.particles.push({
      x, y, z,
      vx: Math.cos(a) * speed * (0.3 + Math.random() * 0.7),
      vy: up * speed,
      vz: Math.sin(a) * speed * (0.3 + Math.random() * 0.7),
      life: 0.8 + Math.random() * 0.7,
      size: 1.1 + Math.random() * 1.8,
      colour,
    });
  }
}

function stepParticles(dt) {
  const plane = S.plane;
  if (S.mode === 'fly' && !plane.crashed && plane.throttle > 0.3 && Math.random() < 0.75) {
    const fwd = forwardOf(plane);
    S.particles.push({
      x: plane.x - fwd.x * 7, y: plane.y - 0.6, z: plane.z - fwd.z * 7,
      vx: -fwd.x * 6 + S.wind.x * 0.4, vy: -1.2, vz: -fwd.z * 6 + S.wind.z * 0.4,
      life: 0.55, size: 1.5, colour: 'rgba(235,240,242,0.8)',
    });
  }
  if (plane.crashed && Math.random() < 0.8) {
    S.particles.push({
      x: plane.x + (Math.random() - 0.5) * 6, y: plane.y + 2, z: plane.z + (Math.random() - 0.5) * 6,
      vx: S.wind.x, vy: 7 + Math.random() * 5, vz: S.wind.z,
      life: 1.6, size: 3.2, colour: Math.random() < 0.4 ? '#ff8a4a' : '#3a3f45',
    });
  }
  for (const p of S.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vy += dt * 1.5;
  }
  S.particles = S.particles.filter((p) => p.life > 0).slice(-420);
}

// ---- camera ----------------------------------------------------------------

function updateCamera(dt) {
  const plane = S.plane;
  if (S.mode === 'results' || S.mode === 'crash') {
    const a = S.time * 0.16;
    S.cam.x = plane.x + Math.sin(a) * 68;
    S.cam.z = plane.z + Math.cos(a) * 68;
    S.cam.y = plane.y + 20;
    S.cam.heading = Math.atan2(plane.x - S.cam.x, plane.z - S.cam.z);
    S.cam.pitch = -0.24;
    S.cam.roll = 0;
    return;
  }
  if (S.cameraMode === 'cockpit' && S.mode !== 'title') {
    const fwd = forwardOf(plane);
    S.cam.x = plane.x + fwd.x * 2.4;
    S.cam.z = plane.z + fwd.z * 2.4;
    S.cam.y = plane.y + 2.3;
    S.cam.heading = plane.heading;
    S.cam.pitch = plane.pitch - 0.015;
    S.cam.roll = plane.roll * 0.94;
    S.camHeading = plane.heading;
    return;
  }
  // Chase: heading follows with lag so banks read against the world.
  const lag = dt >= 1 ? 1 : 1 - Math.exp(-dt * 3.4);
  S.camHeading += angleGap(plane.heading, S.camHeading) * lag;
  const back = 27;
  const shake = plane.shake * 0.35;
  S.cam.x = plane.x - Math.sin(S.camHeading) * back + (Math.random() - 0.5) * shake;
  S.cam.z = plane.z - Math.cos(S.camHeading) * back + (Math.random() - 0.5) * shake;
  S.cam.y = plane.y + 8.6 - plane.pitch * 7 + (Math.random() - 0.5) * shake;
  S.cam.heading = S.camHeading;
  S.cam.pitch = plane.pitch * 0.52 - 0.055;
  S.cam.roll = plane.roll * 0.36;
}

// ---- sortie flow -----------------------------------------------------------

function finishSortie(crashed, reason) {
  const plane = S.plane;
  const done = S.objectives.filter((o) => o.done).length;
  const total = S.objectives.length;
  if (crashed) {
    S.results = {
      headline: reason === 'splash' ? 'Down in the sea' : 'The Kestrel is down',
      sub: reason === 'splash'
        ? 'She ditched short of the island. The mail is soggy, the crew is fine.'
        : 'Too fast, too steep, or gear still up — the island always collects.',
    };
    S.mode = 'crash';
    sfx.crash();
    return;
  }
  const grade = landingGrade(plane.lastTouch);
  const timeBonus = Math.max(0, Math.round((S.mission.parTime - S.elapsed) * 8));
  const fuelBonus = Math.round(plane.fuel * 4);
  const damagePenalty = Math.round(plane.damage * 6);
  const lines = [
    [`Objectives ${done} of ${total}`, String(S.score)],
    [`Landing grade ${grade.letter} — ${grade.note}`, `+${grade.points}`],
    ['Time bonus', `+${timeBonus}`],
    ['Fuel remaining bonus', `+${fuelBonus}`],
  ];
  if (damagePenalty > 0) lines.push(['Airframe repairs', `−${damagePenalty}`]);
  const totalScore = Math.max(0, S.score + grade.points + timeBonus + fuelBonus - damagePenalty);
  const previousBest = S.bestScores[S.mission.id] || 0;
  saveBestScore(S.mission.id, totalScore);
  S.results = {
    headline: done === total ? 'Mail delivered, home for tea' : 'Home, with mail still aboard',
    sub: `${S.mission.title} · ${Math.floor(S.elapsed / 60)}:${String(Math.floor(S.elapsed % 60)).padStart(2, '0')} aloft`,
    grade: grade.letter,
    lines,
    total: totalScore,
    isBest: totalScore > previousBest,
  };
  S.score = totalScore;
  S.mode = 'results';
  sfx.fanfare();
}

function stepFly(dt) {
  const plane = S.plane;
  S.elapsed += dt;
  S.dropCooldown = Math.max(0, S.dropCooldown - dt);
  const input = readInput(dt);
  const event = stepFlight(plane, input, dt, S.wind);
  if (event === 'touchdown') {
    const touch = plane.lastTouch;
    burst(plane.x, plane.y - 1, plane.z, '#e8e4d8', 16, 8);
    sfx.thud(touch.sink < -4.5);
    if (touch.onStrip) {
      say('Touchdown', touch.sink > -2 ? 'Greaser. Brake with B.' : 'Firm. Brake with B.', 2.6);
    } else {
      say('Rough-field landing', 'She is hurt but whole. Throttle up to try for the strip.', 3.4);
    }
  } else if (event === 'takeoff') {
    say('Airborne again', 'The mail run continues', 2.2);
  } else if (event === 'scrape') {
    if (Math.random() < 0.3) burst(plane.x, plane.y - 1, plane.z, '#c9a86a', 4, 6);
    sfx.scrape();
  } else if (event === 'crash' || event === 'splash') {
    burst(plane.x, plane.y + 2, plane.z, '#ff8a4a', 42, 17);
    burst(plane.x, plane.y + 2, plane.z, '#3a3f45', 30, 11);
    S.endTimer = { at: S.time + 1.5, crashed: true, reason: event };
  }
  judgeGate();
  stepParcels(dt);
  // Sortie end: stopped on the ground with the job done (or no way to finish).
  if (plane.onGround && plane.speed < 5 && !plane.crashed && !S.endTimer) {
    const done = S.nextObjective >= S.objectives.length;
    const noParcels = S.parcelsLeft === 0 && !done;
    const noFuel = plane.fuel <= 0;
    if (done || noParcels || noFuel) {
      S.endTimer = { at: S.time + 1.1, crashed: false };
    } else if (!S.groundedHintAt || S.time - S.groundedHintAt > 9) {
      S.groundedHintAt = S.time;
      say('Mail still aboard', 'Throttle up, pull back at 60 kt, and finish the run', 3.4);
    }
  }
  if (S.endTimer && S.time >= S.endTimer.at) {
    const end = S.endTimer;
    S.endTimer = null;
    finishSortie(end.crashed, end.reason);
  }
  if (plane.stall && S.time > S.warnCooldown) {
    S.warnCooldown = S.time + 1.6;
    sfx.warn();
  }
  updateAudio(plane.throttle, speedKt(plane), !plane.crashed);
}

// ---- title autopilot -------------------------------------------------------

function setupTitleScene() {
  setupMission(0);
  S.mode = 'title';
}

function stepTitle(dt) {
  // The Kestrel circles the island at dawn behind the title cards.
  const plane = S.plane;
  const a = S.time * 0.052;
  const radius = 1080;
  plane.x = Math.sin(a) * radius;
  plane.z = Math.cos(a) * radius - 60;
  plane.y = 330 + Math.sin(S.time * 0.24) * 26;
  plane.heading = a + Math.PI / 2;
  plane.roll = 0.34;
  plane.pitch = Math.cos(S.time * 0.24) * 0.05;
  plane.speed = 54;
  plane.throttle = 0.62;
  plane.propAngle += dt * 34;
  S.camHeading = plane.heading;
}

// ---- render ----------------------------------------------------------------

function render() {
  S.buttons = [];
  const project = drawScene(ctx, W, H, S);
  if (S.mode === 'title') {
    drawChasePlane(ctx, W, H, S.plane, S.time, S.palette, 0.46);
    drawTitle(ctx, W, H, S);
    return;
  }
  if (S.mode === 'brief') {
    drawChasePlane(ctx, W, H, S.plane, S.time, S.palette);
    drawBrief(ctx, W, H, S);
    return;
  }
  if (S.mode !== 'results' && S.mode !== 'crash') {
    if (S.cameraMode === 'cockpit') drawCockpit(ctx, W, H, S.plane, S.time);
    else drawChasePlane(ctx, W, H, S.plane, S.time, S.palette);
    drawHud(ctx, W, H, S, project);
    if (mouseSteer && S.mode === 'fly') {
      ctx.strokeStyle = 'rgba(255,243,214,0.5)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(S.mouse.x, S.mouse.y, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(S.mouse.x - 17, S.mouse.y); ctx.lineTo(S.mouse.x - 6, S.mouse.y);
      ctx.moveTo(S.mouse.x + 6, S.mouse.y); ctx.lineTo(S.mouse.x + 17, S.mouse.y);
      ctx.stroke();
    }
  }
  if (S.mode === 'pause') drawPause(ctx, W, H, S);
  if (S.mode === 'results') drawResults(ctx, W, H, S);
  if (S.mode === 'crash') drawCrash(ctx, W, H, S);
}

// ---- deterministic screenshot scenes ---------------------------------------
// ?shot=cover|cockpit|parcels|dusk stages a fixed moment of real gameplay and
// renders one frame, so the entry screenshots are honest renders of the game.

function stageShot(name) {
  S.shotMode = name;
  S.mouse.x = -100;
  S.mouse.y = -100;
  if (name === 'cover') {
    setupMission(0);
    S.mode = 'fly';
    S.time = 41.3;
    Object.assign(S.plane, {
      x: 828, y: 288, z: -602, heading: 46 * DEG, pitch: 0.02, roll: 0.4,
      speed: 55, throttle: 0.7, gear: 0, gearTarget: 0, fuel: 82,
    });
    S.objectives.forEach((o, i) => { o.done = i < 3; });
    S.nextObjective = 3;
    S.score = 2700;
    S.elapsed = 94;
    say('Gate 3 threaded', '+850 · dead centre', 99);
    S.camHeading = S.plane.heading - 0.05;
  } else if (name === 'cockpit') {
    setupMission(0);
    S.mode = 'fly';
    S.time = 88.6;
    Object.assign(S.plane, {
      x: -768, y: 154, z: RUNWAY.cz, heading: 90 * DEG, pitch: -0.045, roll: 0.03,
      speed: 35, throttle: 0.34, gear: 1, gearTarget: 1, flaps: 1, fuel: 64,
    });
    S.objectives.forEach((o) => { o.done = true; });
    S.nextObjective = S.objectives.length;
    S.score = 5450;
    S.elapsed = 187;
    S.cameraMode = 'cockpit';
    say('All delivered', 'Gear down, flaps full — runway 09 ahead', 99);
  } else if (name === 'parcels') {
    setupMission(1);
    S.mode = 'fly';
    S.time = 63.2;
    Object.assign(S.plane, {
      x: -566, y: 322, z: -116, heading: 59 * DEG, pitch: -0.03, roll: -0.22,
      speed: 44, throttle: 0.52, gear: 0, gearTarget: 0, fuel: 71,
    });
    S.objectives[0].done = true;
    S.nextObjective = 1;
    S.parcelsLeft = 4;
    S.score = 1980;
    S.elapsed = 132;
    const target = S.objectives[1];
    S.parcels = [{
      x: target.x - 205, y: terrainHeight(target.x, target.z) + 178, z: target.z - 118,
      vx: 8, vy: -6.5, vz: 5, age: 4, chute: 1, landed: false, fade: 1,
    }];
    say('Parcel away', 'Drifting for Valleyford smoke', 99);
    S.camHeading = S.plane.heading + 0.04;
  } else if (name === 'dusk') {
    setupMission(2);
    S.mode = 'fly';
    S.time = 117.9;
    Object.assign(S.plane, {
      x: 598, y: 258, z: 352, heading: 230 * DEG, pitch: -0.02, roll: -0.34,
      speed: 56, throttle: 0.68, gear: 0, gearTarget: 0, fuel: 33,
    });
    S.objectives[0].done = true;
    S.nextObjective = 1;
    S.score = 2350;
    S.elapsed = 71;
    say('Ember Dusk', 'Crosswind off the sea — six low gates home', 99);
    S.camHeading = S.plane.heading + 0.05;
  } else if (name === 'brief') {
    setupMission(1);
    S.mode = 'brief';
    S.time = 12.4;
    stepTitle(0.016);
  } else if (name === 'results') {
    setupMission(0);
    S.mode = 'results';
    S.time = 203.5;
    Object.assign(S.plane, { x: 60, y: RUNWAY.elev + 2.1, z: RUNWAY.cz, heading: 90 * DEG, speed: 0, throttle: 0, gear: 1, fuel: 58 });
    S.objectives.forEach((o) => { o.done = true; });
    S.nextObjective = S.objectives.length;
    S.elapsed = 184;
    S.results = {
      headline: 'Mail delivered, home for tea',
      sub: 'Dawn Gate Run · 3:04 aloft',
      grade: 'S',
      lines: [
        ['Objectives 8 of 8', '5850'],
        ['Landing grade S — A greaser.', '+940'],
        ['Time bonus', '+208'],
        ['Fuel remaining bonus', '+232'],
      ],
      total: 7230,
      isBest: true,
    };
    S.score = 7230;
  }
  S.plane.propAngle = 2.1;
  updateCamera(1);
  render();
}

// ---- main loop -------------------------------------------------------------

const shotParam = new URLSearchParams(window.location.search).get('shot');
if (shotParam) {
  stageShot(shotParam);
} else {
  setupTitleScene();
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    S.time += dt;
    if (S.mode === 'title' || S.mode === 'brief') stepTitle(dt);
    else if (S.mode === 'fly') stepFly(dt);
    else if (S.mode === 'results' || S.mode === 'crash') {
      updateAudio(0, 0, false);
    }
    if (S.mode !== 'pause') stepParticles(dt);
    updateCamera(dt);
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
