// The Kestrel twin herself: a cream-and-teal high-wing mail plane drawn from
// the chase camera, and her lit cockpit panel for the inside view. Both are
// vector shapes built from the live attitude, so bank, pitch, gear, flaps,
// prop blur and nav lights all read at a glance.

import { clamp, headingDeg, speedKt, altitudeFt } from './flight.js';

const CREAM = '#f2e7cf';
const TEAL = '#17616b';
const TEAL_DARK = '#0f454e';
const EMBER = '#ff7a3c';
const INK = '#22303c';

/**
 * Chase view: the plane centred a little below the horizon line, rolled and
 * pitched with the airframe (the camera takes only part of the roll, so the
 * wings visibly bank against the world).
 */
export function drawChasePlane(ctx, W, H, plane, time, palette, yFrac = 0.585) {
  const cx = W / 2;
  const cy = H * yFrac + plane.pitch * H * 0.16;
  const span = Math.min(W * 0.34, 470);       // wingtip to wingtip
  const u = span / 2;                          // half-span unit
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.roll * 0.62);
  const squash = 1 - Math.abs(plane.pitch) * 0.22;
  ctx.scale(1, squash);

  // Soft shadow of the airframe on the haze below her (depth cue).
  ctx.beginPath();
  ctx.ellipse(0, u * 0.34, u * 0.72, u * 0.1, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20,40,60,0.16)';
  ctx.fill();

  drawWing(ctx, u, plane);
  drawEngines(ctx, u, plane, time);
  drawFuselage(ctx, u, plane);
  drawTail(ctx, u, plane, time);
  if (plane.gear > 0.03) drawGear(ctx, u, plane);
  drawNavLights(ctx, u, time, palette);
  ctx.restore();
}

function drawWing(ctx, u, plane) {
  // High wing with dihedral, teal tops, ember tips, flap and aileron shading.
  const flapDrop = plane.flaps * u * 0.045;
  for (const side of [-1, 1]) {
    const tipX = side * u;
    const tipY = -u * 0.145;
    const rootY = -u * 0.085;
    ctx.beginPath();
    ctx.moveTo(side * u * 0.1, rootY - u * 0.035);
    ctx.lineTo(tipX, tipY - u * 0.018);
    ctx.lineTo(tipX, tipY + u * 0.028);
    ctx.lineTo(side * u * 0.1, rootY + u * 0.075 + flapDrop);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, rootY - u * 0.05, 0, rootY + u * 0.09);
    grad.addColorStop(0, '#2a7d8a');
    grad.addColorStop(0.55, TEAL);
    grad.addColorStop(1, TEAL_DARK);
    ctx.fillStyle = grad;
    ctx.fill();
    // Ember tip cap.
    ctx.beginPath();
    ctx.moveTo(side * u * 0.9, tipY - u * 0.014 + u * 0.0);
    ctx.lineTo(tipX, tipY - u * 0.018);
    ctx.lineTo(tipX, tipY + u * 0.028);
    ctx.lineTo(side * u * 0.9, tipY + u * 0.032);
    ctx.closePath();
    ctx.fillStyle = EMBER;
    ctx.fill();
    // Aileron hinge line, deflected against the roll.
    const ail = plane.roll * side * u * 0.02;
    ctx.strokeStyle = 'rgba(10,40,48,0.55)';
    ctx.lineWidth = Math.max(1, u * 0.006);
    ctx.beginPath();
    ctx.moveTo(side * u * 0.55, rootY + u * 0.045 + flapDrop * 0.4);
    ctx.lineTo(side * u * 0.97, tipY + u * 0.012 + ail);
    ctx.stroke();
    // Wing strut down to the fuselage.
    ctx.strokeStyle = TEAL_DARK;
    ctx.lineWidth = Math.max(1.4, u * 0.014);
    ctx.beginPath();
    ctx.moveTo(side * u * 0.42, rootY + u * 0.05);
    ctx.lineTo(side * u * 0.13, u * 0.16);
    ctx.stroke();
  }
}

function drawEngines(ctx, u, plane, time) {
  for (const side of [-1, 1]) {
    const ex = side * u * 0.47;
    const ey = -u * 0.045;
    // Prop blur disc, edge-on from behind: a tall translucent ellipse.
    const blur = 0.35 + plane.throttle * 0.4;
    ctx.beginPath();
    ctx.ellipse(ex, ey, u * 0.026, u * 0.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(30,40,50,${blur * 0.22})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(240,240,230,${blur * 0.4})`;
    ctx.lineWidth = Math.max(1, u * 0.006);
    ctx.stroke();
    // Two blade ghosts at the live prop angle.
    ctx.strokeStyle = `rgba(24,32,40,${0.35 + plane.throttle * 0.3})`;
    ctx.lineWidth = Math.max(1.6, u * 0.016);
    const a = plane.propAngle + (side > 0 ? 1.1 : 0);
    ctx.beginPath();
    ctx.moveTo(ex + Math.sin(a) * u * 0.012, ey - Math.cos(a) * u * 0.2);
    ctx.lineTo(ex - Math.sin(a) * u * 0.012, ey + Math.cos(a) * u * 0.2);
    ctx.stroke();
    // Nacelle.
    ctx.beginPath();
    ctx.ellipse(ex, ey + u * 0.02, u * 0.085, u * 0.105, 0, 0, Math.PI * 2);
    const grad = ctx.createLinearGradient(ex - u * 0.08, ey, ex + u * 0.08, ey);
    grad.addColorStop(0, TEAL_DARK);
    grad.addColorStop(0.5, TEAL);
    grad.addColorStop(1, TEAL_DARK);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ex, ey - u * 0.045, u * 0.045, u * 0.04, 0, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    // Exhaust shimmer.
    if (plane.throttle > 0.25) {
      ctx.beginPath();
      ctx.ellipse(ex + side * u * 0.05, ey + u * 0.14, u * 0.03, u * 0.07, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(210,220,225,${0.1 + 0.06 * Math.sin(time * 23 + side)})`;
      ctx.fill();
    }
  }
}

function drawFuselage(ctx, u, plane) {
  // Tapered body seen from behind and slightly above: cabin roof, window band,
  // ember cheatline, mail door and registration on the tail cone.
  const bodyGrad = ctx.createLinearGradient(-u * 0.2, 0, u * 0.2, 0);
  bodyGrad.addColorStop(0, '#d9c9a6');
  bodyGrad.addColorStop(0.32, CREAM);
  bodyGrad.addColorStop(0.68, '#f7efdb');
  bodyGrad.addColorStop(1, '#c9b48c');
  ctx.beginPath();
  ctx.moveTo(-u * 0.085, -u * 0.16);
  ctx.bezierCurveTo(-u * 0.21, -u * 0.13, -u * 0.225, u * 0.05, -u * 0.16, u * 0.2);
  ctx.bezierCurveTo(-u * 0.1, u * 0.3, -u * 0.045, u * 0.34, 0, u * 0.345);
  ctx.bezierCurveTo(u * 0.045, u * 0.34, u * 0.1, u * 0.3, u * 0.16, u * 0.2);
  ctx.bezierCurveTo(u * 0.225, u * 0.05, u * 0.21, -u * 0.13, u * 0.085, -u * 0.16);
  ctx.bezierCurveTo(u * 0.04, -u * 0.19, -u * 0.04, -u * 0.19, -u * 0.085, -u * 0.16);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  // Cabin roof and rear window.
  ctx.beginPath();
  ctx.ellipse(0, -u * 0.115, u * 0.1, u * 0.052, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#20313e';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-u * 0.035, -u * 0.13, u * 0.05, u * 0.026, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(170,215,230,0.75)';
  ctx.fill();
  // Side windows.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.ellipse(side * (u * 0.15 - i * u * 0.014), -u * 0.045 + i * u * 0.055,
        u * 0.024, u * 0.02, side * 0.25, 0, Math.PI * 2);
      ctx.fillStyle = '#33566b';
      ctx.fill();
    }
  }
  // Ember cheatline sweeping to the tail.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * u * 0.2, u * 0.06);
    ctx.bezierCurveTo(side * u * 0.19, u * 0.17, side * u * 0.12, u * 0.27, side * u * 0.03, u * 0.325);
    ctx.lineTo(side * u * 0.03, u * 0.285);
    ctx.bezierCurveTo(side * u * 0.1, u * 0.23, side * u * 0.16, u * 0.14, side * u * 0.185, u * 0.045);
    ctx.closePath();
    ctx.fillStyle = EMBER;
    ctx.fill();
  }
  // Mail door outline and a parcel stencil.
  ctx.strokeStyle = 'rgba(90,70,40,0.5)';
  ctx.lineWidth = Math.max(1, u * 0.006);
  ctx.strokeRect(-u * 0.075, u * 0.1, u * 0.15, u * 0.14);
  ctx.fillStyle = 'rgba(90,70,40,0.65)';
  ctx.font = `700 ${Math.max(8, u * 0.055)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('MAIL', 0, u * 0.185);
  if (plane.damage > 55) {  // smoke wisps from a hurt engine
    ctx.beginPath();
    ctx.ellipse(u * 0.1, u * 0.3, u * 0.09, u * 0.16, 0.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40,40,44,0.28)';
    ctx.fill();
  }
}

function drawTail(ctx, u, plane, time) {
  // Horizontal stabiliser low on the cone, tall fin with the ember kestrel mark.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * u * 0.05, u * 0.27);
    ctx.lineTo(side * u * 0.42, u * 0.315);
    ctx.lineTo(side * u * 0.42, u * 0.355);
    ctx.lineTo(side * u * 0.05, u * 0.345);
    ctx.closePath();
    ctx.fillStyle = TEAL;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(-u * 0.042, u * 0.34);
  ctx.bezierCurveTo(-u * 0.046, u * 0.08, -u * 0.02, -u * 0.1, 0, -u * 0.155);
  ctx.bezierCurveTo(u * 0.02, -u * 0.1, u * 0.046, u * 0.08, u * 0.042, u * 0.34);
  ctx.closePath();
  ctx.fillStyle = TEAL_DARK;
  ctx.fill();
  // Ember kestrel flash on the fin, leaning with the bank.
  ctx.beginPath();
  ctx.ellipse(0, u * 0.02, u * 0.026, u * 0.1, plane.roll * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = EMBER;
  ctx.fill();
  // Tail beacon.
  const blink = (Math.sin(time * 5.2) > 0.55) ? 1 : 0.15;
  ctx.beginPath();
  ctx.arc(0, -u * 0.155, Math.max(1.6, u * 0.014), 0, Math.PI * 2);
  ctx.fillStyle = `rgba(255,70,60,${blink})`;
  ctx.fill();
}

function drawGear(ctx, u, plane) {
  const drop = plane.gear;
  ctx.strokeStyle = '#39434c';
  ctx.lineWidth = Math.max(1.6, u * 0.018);
  for (const side of [-1, 1]) {
    const gx = side * u * 0.47;
    const gy = u * 0.1 + drop * u * 0.17;
    ctx.beginPath();
    ctx.moveTo(gx, u * 0.08);
    ctx.lineTo(gx + side * u * 0.02, gy);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(gx + side * u * 0.02, gy + u * 0.035, u * 0.038, u * 0.052, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1d242b';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(gx + side * u * 0.02, gy + u * 0.035, u * 0.016, u * 0.024, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#c8ccd0';
    ctx.fill();
  }
  // Nose wheel peeking under the chin.
  ctx.beginPath();
  ctx.ellipse(0, u * 0.3 + drop * u * 0.1, u * 0.026, u * 0.04, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#1d242b';
  ctx.fill();
}

function drawNavLights(ctx, u, time, palette) {
  const strobe = (time % 1.4) < 0.07 ? 1 : 0;
  const lights = [
    { x: -u, y: -u * 0.13, c: '255,64,54' },
    { x: u, y: -u * 0.13, c: '64,255,140' },
  ];
  for (const l of lights) {
    const glow = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, u * 0.09);
    glow.addColorStop(0, `rgba(${l.c},${0.55 + strobe * 0.45})`);
    glow.addColorStop(1, `rgba(${l.c},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(l.x, l.y, u * 0.09, 0, Math.PI * 2); ctx.fill();
  }
  if (palette && palette.lamps > 0.3) {
    // Landing light cone spilling ahead-down from the wing roots.
    const grad = ctx.createLinearGradient(0, 0, 0, u * 1.5);
    grad.addColorStop(0, 'rgba(255,240,200,0.11)');
    grad.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-u * 0.3, u * 0.02);
    ctx.lineTo(u * 0.3, u * 0.02);
    ctx.lineTo(u * 0.85, u * 1.5);
    ctx.lineTo(-u * 0.85, u * 1.5);
    ctx.closePath();
    ctx.fill();
  }
}

// ---- cockpit ---------------------------------------------------------------

/** Lit instrument panel, glareshield, yoke and windshield frame. */
export function drawCockpit(ctx, W, H, plane, time) {
  const panelY = H * 0.665;
  // Windshield pillars.
  ctx.fillStyle = '#1c262e';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W * 0.055, 0); ctx.lineTo(W * 0.16, panelY); ctx.lineTo(0, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, 0); ctx.lineTo(W * 0.945, 0); ctx.lineTo(W * 0.84, panelY); ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(W * 0.492, 0, W * 0.016, H * 0.1);
  // Glareshield and panel body.
  const grad = ctx.createLinearGradient(0, panelY, 0, H);
  grad.addColorStop(0, '#2c3842');
  grad.addColorStop(0.12, '#232f38');
  grad.addColorStop(1, '#141c22');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(W * 0.1, H);
  ctx.lineTo(W * 0.155, panelY + H * 0.02);
  ctx.quadraticCurveTo(W * 0.5, panelY - H * 0.035, W * 0.845, panelY + H * 0.02);
  ctx.lineTo(W * 0.9, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,190,110,0.10)';
  ctx.fillRect(W * 0.16, panelY + H * 0.028, W * 0.68, 3);

  const gy = H * 0.845;
  const gr = Math.min(W, H) * 0.079;
  gauge(ctx, W * 0.272, gy, gr, 'AIRSPEED', 'kt', speedKt(plane), 0, 180, [27 * 1.94, 52 * 1.94]);
  attitude(ctx, W * 0.415, gy, gr * 1.08, plane);
  gauge(ctx, W * 0.558, gy, gr, 'ALTITUDE', 'ft', altitudeFt(plane) % 1000, 0, 1000, null,
    `${Math.floor(altitudeFt(plane) / 1000)}`);
  compassCard(ctx, W * 0.415, H * 0.948, gr * 0.55, headingDeg(plane));
  gauge(ctx, W * 0.272, H * 0.948, gr * 0.55, 'CLIMB', 'fpm',
    clamp(plane.vspeed * 196.85, -2000, 2000), -2000, 2000, null);
  gauge(ctx, W * 0.558, H * 0.948, gr * 0.55, 'RPM', 'x100',
    9 + plane.throttle * 15, 0, 30, null);

  // Annunciators: gear, flaps, stall, fuel.
  const lamps = [
    { label: 'GEAR', on: plane.gear > 0.85, colour: '#57e389' },
    { label: 'FLAP', on: plane.flaps > 0.05, colour: '#ffc94d' },
    { label: 'STALL', on: plane.stall, colour: '#ff5040' },
    { label: 'FUEL', on: plane.fuel < 18, colour: '#ff9040' },
  ];
  lamps.forEach((lamp, i) => {
    const x = W * 0.655 + i * W * 0.052;
    const y = H * 0.775;
    ctx.fillStyle = lamp.on ? lamp.colour : 'rgba(255,255,255,0.10)';
    roundRect(ctx, x, y, W * 0.044, H * 0.034, 5);
    ctx.fill();
    ctx.fillStyle = lamp.on ? '#14202a' : 'rgba(255,255,255,0.4)';
    ctx.font = `700 ${Math.max(9, H * 0.016)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(lamp.label, x + W * 0.022, y + H * 0.023);
  });

  // Throttle quadrant and yoke, moving with the pilot's hands.
  const tx = W * 0.7; const ty = H * 0.9;
  ctx.fillStyle = '#10171d';
  roundRect(ctx, tx - 14, ty - H * 0.075, 28, H * 0.15, 8); ctx.fill();
  const leverY = ty + H * 0.055 - plane.throttle * H * 0.11;
  ctx.strokeStyle = '#c8ccd0'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(tx, ty + H * 0.06); ctx.lineTo(tx, leverY); ctx.stroke();
  ctx.beginPath(); ctx.arc(tx, leverY, 11, 0, Math.PI * 2);
  ctx.fillStyle = EMBER; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = `700 ${Math.max(9, H * 0.015)}px system-ui, sans-serif`;
  ctx.fillText('THR', tx, ty + H * 0.1);

  const yokeX = W * 0.5 + plane.roll * W * 0.03;
  const yokeY = H * 1.035 - plane.pitch * H * 0.05;
  ctx.save();
  ctx.translate(yokeX, yokeY);
  ctx.rotate(plane.roll * 0.85);
  ctx.strokeStyle = '#0f151b';
  ctx.lineWidth = Math.max(7, H * 0.014);
  ctx.beginPath();
  ctx.arc(0, 0, W * 0.058, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-W * 0.058, -H * 0.012); ctx.lineTo(-W * 0.058, H * 0.045);
  ctx.moveTo(W * 0.058, -H * 0.012); ctx.lineTo(W * 0.058, H * 0.045);
  ctx.stroke();
  ctx.restore();
  // Compass ball on the glareshield.
  ctx.beginPath(); ctx.arc(W * 0.5, panelY + H * 0.012, H * 0.026, 0, Math.PI * 2);
  ctx.fillStyle = '#10171d'; ctx.fill();
  ctx.fillStyle = '#ffd9a0';
  ctx.font = `700 ${Math.max(10, H * 0.02)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(headingDeg(plane))).padStart(3, '0'), W * 0.5, panelY + H * 0.019);
  void time;
}

function gauge(ctx, x, y, r, label, unit, value, lo, hi, greenArc, centreText = null) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0d141a'; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.strokeStyle = '#3d4a55'; ctx.stroke();
  const a0 = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const angleOf = (v) => a0 + sweep * clamp((v - lo) / (hi - lo), 0, 1);
  if (greenArc) {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.82, angleOf(greenArc[0]), angleOf(greenArc[1]));
    ctx.strokeStyle = '#57e389'; ctx.lineWidth = r * 0.09; ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,240,214,0.92)';
  ctx.font = `600 ${Math.max(8, r * 0.2)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (sweep * i) / 10;
    const tx = x + Math.cos(a) * r * 0.8;
    const ty = y + Math.sin(a) * r * 0.8;
    ctx.fillRect(tx - 1, ty - 1, 2, 2);
  }
  const na = angleOf(value);
  ctx.strokeStyle = '#ffb35c';
  ctx.lineWidth = Math.max(2, r * 0.055);
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(na) * r * 0.18, y - Math.sin(na) * r * 0.18);
  ctx.lineTo(x + Math.cos(na) * r * 0.78, y + Math.sin(na) * r * 0.78);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#ffb35c'; ctx.fill();
  if (centreText !== null) {
    ctx.fillStyle = '#fff3d6';
    ctx.font = `700 ${r * 0.42}px system-ui, sans-serif`;
    ctx.fillText(centreText, x, y - r * 0.28);
  }
  ctx.fillStyle = 'rgba(255,240,214,0.85)';
  ctx.font = `700 ${Math.max(8, r * 0.19)}px system-ui, sans-serif`;
  ctx.fillText(label, x, y + r * 0.52);
  ctx.font = `600 ${Math.max(7, r * 0.16)}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,240,214,0.55)';
  ctx.fillText(unit, x, y + r * 0.72);
}

function attitude(ctx, x, y, r, plane) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-plane.roll);
  const pitchPx = plane.pitch * r * 1.5;
  ctx.fillStyle = '#3d7ab8';
  ctx.fillRect(-r * 1.4, -r * 1.4 + pitchPx, r * 2.8, r * 1.4);
  ctx.fillStyle = '#7a5a36';
  ctx.fillRect(-r * 1.4, pitchPx, r * 2.8, r * 1.4);
  ctx.fillStyle = '#fff3d6';
  ctx.fillRect(-r * 1.4, pitchPx - 1, r * 2.8, 2);
  for (const deg of [-20, -10, 10, 20]) {
    const yy = pitchPx - deg * r * 0.026;
    ctx.fillRect(-r * 0.3, yy, r * 0.6, 1.6);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.strokeStyle = '#3d4a55'; ctx.stroke();
  // Fixed miniature aeroplane.
  ctx.strokeStyle = '#ffc94d';
  ctx.lineWidth = Math.max(2.4, r * 0.07);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.18, y); ctx.lineTo(x - r * 0.18, y + r * 0.14);
  ctx.moveTo(x + r * 0.62, y); ctx.lineTo(x + r * 0.18, y); ctx.lineTo(x + r * 0.18, y + r * 0.14);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.06, 0, Math.PI * 2);
  ctx.fillStyle = '#ffc94d'; ctx.fill();
}

function compassCard(ctx, x, y, r, heading) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0d141a'; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.strokeStyle = '#3d4a55'; ctx.stroke();
  ctx.fillStyle = 'rgba(255,240,214,0.92)';
  ctx.font = `700 ${Math.max(9, r * 0.34)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  const points = ['N', 'E', 'S', 'W'];
  points.forEach((label, i) => {
    const a = (i * 90 - heading - 90) * (Math.PI / 180);
    ctx.fillText(label, x + Math.cos(a) * r * 0.66, y + Math.sin(a) * r * 0.66 + r * 0.12);
  });
  ctx.fillStyle = '#ffb35c';
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.92); ctx.lineTo(x - r * 0.12, y - r * 0.68); ctx.lineTo(x + r * 0.12, y - r * 0.68);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,240,214,0.85)';
  ctx.font = `700 ${Math.max(7, r * 0.2)}px system-ui, sans-serif`;
  ctx.fillText('HDG', x, y + r * 0.34);
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
