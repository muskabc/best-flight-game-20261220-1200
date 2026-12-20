// The Kestrel twin's flight model: arcade-honest. Throttle buys speed, speed
// buys lift and control authority, bank turns the nose, and the stall is real
// enough to punish a lazy climb. Landing is judged on gear, sink, alignment
// and speed; anything else that meets the ground is a crash or a scrape.

import { RUNWAY, terrainHeight, onRunway } from './world.js';

export const DEG = Math.PI / 180;
export const KT = 1.94384;        // m/s -> knots
export const FT = 3.28084;        // m -> feet

export function newPlane(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.headingDeg * DEG,
    pitch: 0, roll: 0,
    speed: start.speed, throttle: start.throttle,
    vspeed: 0, gear: start.gear ? 1 : 0, gearTarget: start.gear ? 1 : 0,
    flaps: 0, fuel: 100, damage: 0,
    onGround: false, crashed: false, landed: false,
    stall: false, propAngle: 0, shake: 0,
  };
}

export const forwardOf = (p) => ({ x: Math.sin(p.heading), z: Math.cos(p.heading) });
export const headingDeg = (p) => ((p.heading / DEG) % 360 + 360) % 360;
export const altitudeFt = (p) => Math.max(0, p.y * FT);
export const speedKt = (p) => p.speed * KT;
export const groundBelow = (p) => terrainHeight(p.x, p.z);
export const heightAboveGround = (p) => p.y - groundBelow(p);

/**
 * Advance the plane one step. `input` carries pitchIn/rollIn in -1..1 (mouse
 * or keys already blended), throttleDelta, and toggles applied by the caller.
 * `wind` is {x, z} m/s. Returns events: 'touchdown' | 'crash' | 'scrape' |
 * 'splash' | 'takeoff' | null, with detail on plane.lastTouch.
 */
export function stepFlight(p, input, dt, wind) {
  if (p.crashed) return null;
  p.propAngle += dt * (6 + p.throttle * 46);
  p.gear += Math.sign(p.gearTarget - p.gear) * Math.min(Math.abs(p.gearTarget - p.gear), dt * 0.45);
  p.fuel = Math.max(0, p.fuel - dt * (0.11 + p.throttle * 0.34));

  const authority = Math.min(1, p.speed / 34);
  const stallSpeed = 27 - p.flaps * 5;

  if (p.onGround) return stepGroundRoll(p, input, dt);

  // Attitude: inputs ask for a bank and a pitch, the airframe settles toward
  // them with lag (and toward wings-level hands-off), so the camera never
  // fights the pilot and mouse steering is proportional.
  const targetRoll = input.rollIn * 0.98 * authority;
  p.roll += (targetRoll - p.roll) * Math.min(1, dt * 2.9);
  p.roll = clamp(p.roll, -1.1, 1.1);
  const targetPitch = input.pitchIn * 0.44 * authority;
  p.pitch += (targetPitch - p.pitch) * Math.min(1, dt * 2.3);
  p.pitch = clamp(p.pitch, -0.62, 0.55);

  p.stall = p.speed < stallSpeed;
  if (p.stall) {
    p.pitch -= dt * 0.55;                       // nose drops through the stall
    p.roll += Math.sin(p.propAngle * 0.7) * dt * 0.35;
  }

  // Coordinated turn from bank; rudder trims the nose a little.
  const turn = (9.81 * Math.tan(p.roll)) / Math.max(18, p.speed);
  p.heading += (turn + input.yawIn * 0.16 * authority) * dt;

  // Energy: thrust against drag and gravity along the flight path.
  const thrust = p.fuel > 0 ? p.throttle * 13.5 : 0;
  const drag = 0.0032 * p.speed * p.speed + p.gear * 0.9 + p.flaps * 1.1
    + Math.abs(p.roll) * 1.6;
  p.speed += (thrust - drag - 9.81 * Math.sin(p.pitch)) * dt;
  p.speed = clamp(p.speed, 6, 78);

  const liftSink = p.stall ? (stallSpeed - p.speed) * 0.55 : 0;
  p.vspeed = p.speed * Math.sin(p.pitch) - liftSink;
  const fwd = forwardOf(p);
  const groundSpeed = p.speed * Math.cos(p.pitch);
  p.x += (fwd.x * groundSpeed + wind.x) * dt;
  p.z += (fwd.z * groundSpeed + wind.z) * dt;
  p.y += p.vspeed * dt;
  p.shake = Math.max(0, p.shake - dt * 2.2) + (p.stall ? dt * 1.4 : 0);

  return meetGround(p);
}

function stepGroundRoll(p, input, dt) {
  p.roll *= Math.max(0, 1 - dt * 4);
  p.pitch *= Math.max(0, 1 - dt * 4);
  p.heading += input.yawIn * dt * Math.min(1, p.speed / 22) * 0.5;
  const thrust = p.fuel > 0 ? p.throttle * 11 : 0;
  const brake = input.brake ? 7.5 : 0;
  p.speed += (thrust - 0.0016 * p.speed * p.speed - 1.4 - brake) * dt;
  p.speed = Math.max(0, p.speed);
  const fwd = forwardOf(p);
  p.x += fwd.x * p.speed * dt;
  p.z += fwd.z * p.speed * dt;
  p.y = Math.max(RUNWAY.elev, terrainHeight(p.x, p.z)) + 2.1;
  p.vspeed = 0;
  p.stall = false;
  // Rotate: enough speed and a pull lifts her off again.
  if (p.speed > 31 && input.pitchIn > 0.25 && onRunway(p.x, p.z, 60)) {
    p.onGround = false;
    p.landed = false;
    p.pitch = 0.16;
    p.y += 1.5;
    return 'takeoff';
  }
  if (!onRunway(p.x, p.z, 26) && p.speed > 9) {
    p.damage = Math.min(100, p.damage + dt * 26);
    p.shake = Math.min(1, p.shake + dt * 3);
    if (p.damage >= 100) { p.crashed = true; return 'crash'; }
    return 'scrape';
  }
  return null;
}

function meetGround(p) {
  const ground = terrainHeight(p.x, p.z);
  const floor = Math.max(ground, 0) + 2.1;
  if (p.y > floor) return null;
  const aligned = Math.abs(angleGap(p.heading, RUNWAY.headingDeg * DEG)) < 0.5
    || Math.abs(angleGap(p.heading, (RUNWAY.headingDeg + 180) * DEG)) < 0.5;
  p.lastTouch = {
    sink: p.vspeed, speedKt: speedKt(p), aligned,
    gearDown: p.gear > 0.85, onStrip: onRunway(p.x, p.z, 4),
    centreOffset: Math.abs(p.z - RUNWAY.cz),
  };
  if (ground < 0.5) { p.crashed = true; p.y = 2.1; return 'splash'; }
  const gentle = p.vspeed > -6.5 && p.speed < 52 && Math.abs(p.roll) < 0.42;
  if (p.lastTouch.onStrip && aligned && p.lastTouch.gearDown && gentle) {
    p.onGround = true;
    p.landed = true;
    p.y = RUNWAY.elev + 2.1;
    p.pitch = Math.min(p.pitch, 0.05);
    return 'touchdown';
  }
  if (gentle && p.lastTouch.gearDown && ground > 2) {
    // A rough field landing: survivable, costly, and she stops there.
    p.onGround = true;
    p.landed = true;
    p.damage = Math.min(96, p.damage + 34);
    p.speed *= 0.45;
    p.y = ground + 2.1;
    return 'touchdown';
  }
  p.crashed = true;
  p.y = floor;
  return 'crash';
}

/** Smallest signed gap between two headings, in radians. */
export function angleGap(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
