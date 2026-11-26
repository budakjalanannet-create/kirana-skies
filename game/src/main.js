// Kirana Skies — Archipelago Courier.
// Boot, input (keyboard + mouse), the fixed-step loop, the screen state
// machine, and the ?scene= hooks the screenshots are staged with.

import { Plane, Course } from './flight.js';
import { Renderer, VIEW_W, VIEW_H } from './render.js';
import { SoundFX } from './audio.js';
import { RUNWAYS } from './world.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = new Renderer(canvas);
const plane = new Plane();
const course = new Course();
const sfx = new SoundFX();

const params = new URLSearchParams(location.search);
const sceneName = params.get('scene') || params.get('shot');

const state = {
  plane, course,
  view: 'cockpit',
  screen: 'title',
  input: { pitch: 0, roll: 0, throttleDelta: 0, brakes: false },
  time: 0,
  elapsed: 0,
  toast: '',
  toastT: 0,
  crashReason: '',
  results: null,
  frames: 0,
};

// ------------------------------------------------------------------ input
const keys = new Set();
let mouseX = 0, mouseY = 0, mouseSeen = false, mouseAt = -99;

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  sfx.ensure();
  if (e.code === 'Enter' && state.screen === 'title') startRun();
  else if (e.code === 'KeyR' && (state.screen === 'crashed' || state.screen === 'complete' || state.screen === 'flying' || state.screen === 'paused')) startRun();
  else if ((e.code === 'KeyP' || e.code === 'Escape') && (state.screen === 'flying' || state.screen === 'paused')) {
    state.screen = state.screen === 'flying' ? 'paused' : 'flying';
    sfx.click();
  } else if (e.code === 'KeyC' && state.screen === 'flying') {
    state.view = state.view === 'cockpit' ? 'chase' : 'cockpit';
    sfx.click();
  }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouseX = ((e.clientX - r.left) / r.width) * 2 - 1;
  mouseY = ((e.clientY - r.top) / r.height) * 2 - 1;
  mouseSeen = true;
  mouseAt = state.time;
});
canvas.addEventListener('click', () => {
  sfx.ensure();
  if (state.screen === 'title') startRun();
});
addEventListener('wheel', (e) => {
  if (state.screen !== 'flying') return;
  plane.throttle = Math.min(1, Math.max(0, plane.throttle - Math.sign(e.deltaY) * 0.07));
}, { passive: true });

function readInput() {
  const inp = state.input;
  let pitch = 0, roll = 0;
  if (keys.has('ArrowUp')) pitch += 1;
  if (keys.has('ArrowDown')) pitch -= 1;
  if (keys.has('ArrowLeft')) roll -= 1;
  if (keys.has('ArrowRight')) roll += 1;
  if (keys.has('KeyA')) roll -= 0.45;
  if (keys.has('KeyD')) roll += 0.45;
  // The mouse steers when it has moved recently: horizontal banks the plane,
  // vertical pitches it (push forward — mouse up — to climb, arcade style).
  if (mouseSeen && state.time - mouseAt < 4 && (pitch === 0 && roll === 0)) {
    roll = mouseX * 0.95;
    pitch = -mouseY * 0.85;
  }
  inp.pitch = Math.max(-1, Math.min(1, pitch));
  inp.roll = Math.max(-1, Math.min(1, roll));
  inp.throttleDelta = (keys.has('KeyW') || keys.has('ShiftLeft') ? 1 : 0)
    - (keys.has('KeyS') ? 1 : 0)
    + (keys.has('PageUp') ? 1 : 0) - (keys.has('PageDown') ? 1 : 0);
  // Arrow keys double as throttle when the player prefers one cluster:
  // holding ArrowUp with a modifier is unnecessary — W/S are primary.
  inp.brakes = keys.has('KeyB');
  return inp;
}

// ------------------------------------------------------------------ flow
function startRun() {
  plane.reset();
  course.reset();
  state.elapsed = 0;
  state.results = null;
  state.crashReason = '';
  state.screen = 'flying';
  state.view = 'cockpit';
  setStatus('Taking off from Kirana Field. Thread the golden rings and land at Tanjung Intl.');
  sfx.click();
}

function finishRun(rating, landingBonus) {
  const timeBonus = Math.max(0, 600 - Math.floor(state.elapsed) * 2);
  const total = course.score + landingBonus + timeBonus;
  const mm = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
  const ss = String(Math.floor(state.elapsed % 60)).padStart(2, '0');
  state.results = {
    rings: course.passed, ringScore: course.score,
    rating, landingBonus, timeBonus, total, timeText: `${mm}:${ss}`,
  };
  state.screen = 'complete';
  sfx.success();
  setStatus(`Delivery complete. Total score ${total}.`);
}

function crash(kind) {
  state.screen = 'crashed';
  state.crashReason = {
    'crash-water': 'You ditched in the lagoon. The mail is soggy, the pilot is fine.',
    'crash-terrain': 'Terra firma, met too firmly. The islands are harder than they look.',
    'crash-hard': 'That arrival broke more than the schedule. Ease her down next time.',
  }[kind] || 'The courier run ends here.';
  if (kind === 'crash-water') sfx.splash(); else sfx.thud();
  setStatus(`Crashed. ${state.crashReason}`);
}

let landedAt = -1;
function onEvent(ev) {
  if (!ev) return;
  if (ev === 'ring') { /* handled via course return below */ }
  if (ev === 'takeoff') setToast('AIRBORNE — FOLLOW THE GOLDEN RINGS');
  if (ev === 'touchdown-good' || ev === 'touchdown-hard') {
    sfx.thud();
    const td = plane.touchdown;
    if (td && td.dest) {
      landedAt = state.elapsed;
      const rating = td.descent <= 2.6 ? 'Butter-smooth' : td.descent <= 4.2 ? 'Smooth' : td.descent <= 6 ? 'Firm' : 'Hard';
      setToast(`TOUCHDOWN — ${rating.toUpperCase()}`);
      state.pendingRating = rating;
      state.pendingBonus = td.descent <= 2.6 ? 300 : td.descent <= 4.2 ? 220 : td.descent <= 6 ? 120 : 40;
    } else {
      setToast('TOUCHDOWN — NOT THE DESTINATION. TAKE OFF AND CARRY ON');
    }
  }
  if (ev.startsWith('crash')) crash(ev);
}

function setToast(text) {
  state.toast = text;
  state.toastT = 2.6;
}
function setStatus(text) {
  if (status) status.textContent = text;
}

// ------------------------------------------------------- screenshot scenes
// Dev-only staging: ?scene=cover|rings|chase|approach places the plane in a
// real gameplay state and holds it there, so the maker's screenshots are
// honest renders of the game itself. Normal play never uses these.
const SCENES = {
  cover: { x: 0, z: 2420, y: RUNWAYS[0].elev + 1.6, headingDeg: 0, pitch: 0, roll: 0, speed: 11, throttle: 0.9, view: 'cockpit', ground: true },
  rings: { x: -60, z: -40, y: 197, headingDeg: -40, pitch: 0.02, roll: 0.22, speed: 52, throttle: 0.8, view: 'cockpit', nextRing: 1 },
  chase: { x: 420, z: -1750, y: 320, headingDeg: 58, pitch: 0.02, roll: 0.42, speed: 55, throttle: 0.85, view: 'chase', nextRing: 5 },
  approach: { x: 1536, z: -2637, y: 108, headingDeg: 40, pitch: -0.05, roll: 0, speed: 33, throttle: 0.32, view: 'cockpit', nextRing: 5 },
};
let sceneHold = null;
if (sceneName && SCENES[sceneName]) {
  const sc = SCENES[sceneName];
  plane.x = sc.x; plane.z = sc.z; plane.y = sc.y;
  plane.heading = (sc.headingDeg * Math.PI) / 180;
  plane.pitch = sc.pitch; plane.roll = sc.roll;
  plane.speed = sc.speed; plane.throttle = sc.throttle;
  plane.onGround = !!sc.ground;
  if (sc.nextRing !== undefined) { course.next = sc.nextRing; course.passed = sc.nextRing; }
  state.view = sc.view;
  state.screen = 'flying';
  sceneHold = sc;
  state.elapsed = 74;
  course.score = 640;
}

// ------------------------------------------------------------------- loop
const STEP = 1 / 60;
let acc = 0;
let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25;
  state.time += dt;
  if (state.toastT > 0) state.toastT -= dt;

  if (state.screen === 'flying') {
    acc += dt;
    while (acc >= STEP) {
      acc -= STEP;
      state.elapsed += STEP;
      if (sceneHold) {
        // Hold the staged attitude; drift forward slowly so the world lives.
        plane.pitch = sceneHold.pitch;
        plane.roll = sceneHold.roll;
        plane.speed = sceneHold.speed;
        if (!sceneHold.ground) {
          plane.x += Math.sin(plane.heading) * plane.speed * STEP * 0.25;
          plane.z += -Math.cos(plane.heading) * plane.speed * STEP * 0.25;
        } else {
          plane.propSpin += STEP * 30;
        }
      } else {
        const inp = readInput();
        const ev = plane.update(STEP, inp);
        onEvent(ev);
        const cev = course.update(plane);
        if (cev === 'ring') { sfx.ring(); setToast(`RING ${course.passed}/6 — +${150} POINTS`); }
        if (cev === 'missed') setToast('RING MISSED — CARRY ON TO THE NEXT');
        // Roll-out after a good landing at Tanjung ends the run.
        if (landedAt > 0 && plane.onGround && plane.speed < 2.5 && state.elapsed - landedAt > 0.5) {
          landedAt = -1;
          finishRun(state.pendingRating || 'Firm', state.pendingBonus || 40);
        }
      }
    }
  }
  sfx.update(dt, plane.throttle, plane.speed, plane.stalled && state.screen === 'flying');
  renderer.draw(state);
  state.frames++;
  if (state.frames === 110) window.__shotReady = true;
}

// Fit the fixed 1280x720 canvas into the window without distortion.
function fit() {
  const scale = Math.min(innerWidth / VIEW_W, innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}
addEventListener('resize', fit);
fit();
setStatus('Kirana Skies. Press Enter to take off.');
window.__game = state; // lets the maker's own playtests inspect the sim
requestAnimationFrame(frame);
