// Kirana Skies — arcade flight model and mission rules.
// Speeds are m/s internally; the instruments convert to knots and feet.

import { RUNWAYS, RINGS, RING_RADIUS, runwayFrame, terrainHeight } from './world.js';

export const STALL_MS = 17;      // below this the wing gives up
const ROTATE_MS = 24;            // pull up around here
const MAX_THRUST = 7.6;          // m/s^2 at full throttle, standstill
const GEAR_H = 1.6;              // fuselage sits this far above the gear

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

export class Plane {
  constructor() {
    this.reset();
  }

  reset() {
    const rwy = RUNWAYS[0];
    const h = (rwy.headingDeg * Math.PI) / 180;
    // Parked near the departure threshold, facing along the strip.
    this.x = rwy.x - Math.sin(h) * (rwy.length / 2 - 70);
    this.z = rwy.z + Math.cos(h) * (rwy.length / 2 - 70);
    this.y = rwy.elev + GEAR_H;
    this.heading = h;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.throttle = 0;
    this.vy = 0;
    this.onGround = true;
    this.stalled = false;
    this.brakes = false;
    this.propSpin = 0;
    this.touchdown = null; // filled in at the moment of landing
  }

  get headingDeg() {
    let d = (this.heading * 180) / Math.PI;
    d %= 360; if (d < 0) d += 360;
    return d;
  }

  /**
   * Advance one step. input: {pitch, roll, throttleDelta, brakes} with
   * pitch/roll in -1..1. Returns an event string or null:
   * 'takeoff' | 'touchdown-good' | 'touchdown-hard' | 'crash-terrain' |
   * 'crash-water' | 'crash-hard' | 'stall-start'
   */
  update(dt, input) {
    let event = null;
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.9, 0, 1);
    this.brakes = !!input.brakes;

    const wasStalled = this.stalled;
    this.stalled = !this.onGround && this.speed < STALL_MS;
    if (this.stalled && !wasStalled) event = 'stall-start';

    // Attitude: roll and pitch ease toward the pilot's demand.
    const targetRoll = input.roll * 1.02;
    this.roll = lerp(this.roll, targetRoll, 1 - Math.exp(-dt * (this.onGround ? 10 : 3.2)));
    if (this.onGround) {
      // On the strip the nose only lifts once we are fast enough.
      const targetPitch = this.speed > ROTATE_MS ? input.pitch * 0.30 : 0;
      this.pitch = lerp(this.pitch, Math.max(0, targetPitch), 1 - Math.exp(-dt * 3));
    } else {
      let targetPitch = input.pitch * 0.46;
      if (this.stalled) targetPitch -= 0.22; // the nose drops away in a stall
      this.pitch = lerp(this.pitch, targetPitch, 1 - Math.exp(-dt * 2.6));
    }

    // Coordinated turn: bank angle and speed set the yaw rate.
    if (!this.onGround) {
      const yawRate = (9.81 * Math.tan(clamp(this.roll, -1.1, 1.1))) / Math.max(14, this.speed);
      this.heading += yawRate * dt * 0.62;
      // A whisper of rudder (A/D) is folded into roll input by main.js.
    }

    // Speed: thrust (fading as the prop runs out of bite) against drag and
    // the gravity owed on the flight path.
    const drag = 0.0016 * this.speed * this.speed + (this.onGround ? 0.25 : 0.05);
    const thrust = this.throttle * MAX_THRUST * Math.max(0.25, 1 - this.speed / 95);
    let accel = thrust - drag - 9.81 * Math.sin(this.pitch) * (this.onGround ? 0 : 0.92);
    if (this.onGround && this.brakes) accel -= 6.5;
    if (this.onGround && !this.brakes && this.throttle < 0.02) accel -= 0.8; // rolling friction
    this.speed = Math.max(0, this.speed + accel * dt);

    // Vertical: follow the flight path while lift lasts; sink when it doesn't.
    let climb = Math.sin(this.pitch) * this.speed;
    if (!this.onGround) {
      let sink = 1.1;
      if (this.speed < STALL_MS + 9) sink += (STALL_MS + 9 - this.speed) * 0.42;
      if (this.stalled) sink += 3.6;
      climb -= sink * Math.cos(this.pitch);
    } else {
      climb = 0;
    }
    this.vy = climb;

    // Integrate position along the heading.
    const fx = Math.sin(this.heading) * Math.cos(this.pitch);
    const fz = -Math.cos(this.heading) * Math.cos(this.pitch);
    this.x += fx * this.speed * dt;
    this.z += fz * this.speed * dt;
    this.y += this.vy * dt;
    this.propSpin += dt * (2 + this.throttle * 46 + this.speed * 0.12);

    const ground = terrainHeight(this.x, this.z) + GEAR_H;

    if (this.onGround) {
      this.y = ground;
      this.vy = 0;
      // Rolling into the sea is a ditching, not a drive.
      if (terrainHeight(this.x, this.z) < 0.6 && this.speed > 4) {
        return event || 'crash-water';
      }
      // Rolling off the end of the world of flat ground still counts as ground
      // until the terrain falls away (cliff edge) or we lift off.
      const liftoff = this.speed > ROTATE_MS + 3 && this.pitch > 0.10;
      const terrainFell = terrainHeight(this.x, this.z) < this.y - GEAR_H - 6;
      if (liftoff) {
        this.onGround = false;
        event = event || 'takeoff';
      } else if (terrainFell && this.speed > 12) {
        this.onGround = false; // rolled off the shore — now we are flying (briefly)
      } else if (this.speed <= 0.01 && this.throttle === 0) {
        this.speed = 0;
      }
    } else if (this.y <= ground) {
      // Touchdown moment: judge it.
      this.y = ground;
      const descent = -this.vy;
      const destFrame = runwayFrame(RUNWAYS[1], this.x, this.z);
      const homeFrame = runwayFrame(RUNWAYS[0], this.x, this.z);
      const onStrip = (f, r) => Math.abs(f.u) < r.length / 2 && Math.abs(f.v) < r.width / 2 + 4;
      const headingErr = Math.abs(((this.headingDeg - RUNWAYS[1].headingDeg + 540) % 360) - 180);
      const overWater = terrainHeight(this.x, this.z) < 1.2;
      this.touchdown = {
        descent, speed: this.speed,
        dest: onStrip(destFrame, RUNWAYS[1]), home: onStrip(homeFrame, RUNWAYS[0]),
        centreOffset: Math.abs(destFrame.v),
      };
      if (this.touchdown.dest && headingErr < 28 && descent < 11 && this.speed < 50) {
        this.onGround = true;
        this.pitch = 0; this.roll = 0; this.vy = 0;
        event = descent <= 5.2 ? 'touchdown-good' : 'touchdown-hard';
      } else if (overWater) {
        event = 'crash-water';
      } else if (descent > 13 || this.speed > 62) {
        event = 'crash-hard';
      } else if (this.touchdown.dest || this.touchdown.home) {
        this.onGround = true;
        this.pitch = 0; this.roll = 0; this.vy = 0;
        event = 'touchdown-hard';
      } else {
        event = 'crash-terrain';
      }
    }
    return event;
  }
}

/** Ring-course progress: which ring is next, and passing/missing detection. */
export class Course {
  constructor() {
    this.reset();
  }

  reset() {
    this.next = 0;
    this.passed = 0;
    this.score = 0;
    this.prevSide = null;
    this.flash = 0; // seconds of "+150" celebration left
  }

  /** Call each frame after the plane moves. Returns 'ring' | 'missed' | null. */
  update(plane) {
    if (this.flash > 0) this.flash -= 1 / 60;
    if (this.next >= RINGS.length) return null;
    const ring = RINGS[this.next];
    const h = (ring.headingDeg * Math.PI) / 180;
    const nx = Math.sin(h), nz = -Math.cos(h);
    const dx = plane.x - ring.x, dy = plane.y - ring.y, dz = plane.z - ring.z;
    const side = dx * nx + dz * nz;
    let result = null;
    if (this.prevSide !== null && Math.sign(side) !== Math.sign(this.prevSide) && Math.abs(side) < 90) {
      const radial = Math.sqrt(dx * dx + dy * dy + dz * dz - side * side);
      if (radial < RING_RADIUS) {
        const centreBonus = Math.round(50 * (1 - radial / RING_RADIUS));
        this.score += 150 + centreBonus;
        this.passed++;
        this.flash = 1.4;
        result = 'ring';
        this.advance();
      }
    } else if (side > 320) {
      result = 'missed';
      this.advance();
    }
    if (this.next < RINGS.length) {
      const r2 = RINGS[this.next];
      const dx2 = plane.x - r2.x, dz2 = plane.z - r2.z;
      const h2 = (r2.headingDeg * Math.PI) / 180;
      this.prevSide = dx2 * Math.sin(h2) + dz2 * -Math.cos(h2);
    } else {
      this.prevSide = null;
    }
    return result;
  }

  advance() {
    this.next++;
  }

  /** Distance + relative bearing to the next ring (or the destination strip). */
  guide(plane) {
    let tx, tz, ty;
    if (this.next < RINGS.length) {
      const r = RINGS[this.next];
      tx = r.x; tz = r.z; ty = r.y;
    } else {
      tx = RUNWAYS[1].x; tz = RUNWAYS[1].z; ty = RUNWAYS[1].elev + 40;
    }
    const dx = tx - plane.x, dz = tz - plane.z;
    const dist = Math.sqrt(dx * dx + dz * dz + (ty - plane.y) * (ty - plane.y));
    let bearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
    if (bearing < 0) bearing += 360;
    let rel = bearing - plane.headingDeg;
    while (rel > 180) rel -= 360;
    while (rel < -180) rel += 360;
    return { dist, rel, bearing };
  }
}

export { clamp, lerp };
