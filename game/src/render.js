// Kirana Skies — hand-rolled pseudo-3D renderer on a 2D canvas.
// The world is drawn as projected, painter-sorted terrain quads; the cockpit
// is drawn in screen space with fully working backlit instruments.

import {
  terrainHeight, RUNWAYS, RINGS, RING_RADIUS, BUILDINGS, PALMS, CLOUDS,
  LIGHTHOUSE, SUN, VOLCANO, ROCKS, BOATS, runwayFrame,
} from './world.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}
function css(c, a = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}
function hash(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

const HAZE = [246, 183, 120];
const SEA_DEEP = [18, 82, 110];
const SEA_SHALLOW = [47, 168, 160];
const SAND = [232, 209, 148];
const GRASS_LO = [94, 171, 66];
const GRASS_HI = [38, 110, 50];
const ROCK = [138, 126, 112];
const BASALT_LO = [76, 57, 43];
const BASALT_HI = [45, 34, 28];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, f: 900 };
    // A soft puffy cloud, painted once and stamped as a sprite thereafter.
    this.cloudSprite = document.createElement('canvas');
    this.cloudSprite.width = 256;
    this.cloudSprite.height = 128;
    const g = this.cloudSprite.getContext('2d');
    for (let i = 0; i < 15; i++) {
      const px = 28 + hash(i, 3.3) * 200, py = 40 + hash(3.3, i) * 42;
      const r = 15 + hash(i, 7.1) * 27;
      const grad = g.createRadialGradient(px, py, 1, px, py, r);
      grad.addColorStop(0, 'rgba(255,250,242,0.50)');
      grad.addColorStop(0.7, 'rgba(255,244,230,0.24)');
      grad.addColorStop(1, 'rgba(255,244,230,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      g.fill();
    }
    const shade = g.createLinearGradient(0, 58, 0, 128);
    shade.addColorStop(0, 'rgba(247,196,137,0)');
    shade.addColorStop(1, 'rgba(247,196,137,0.22)');
    g.fillStyle = shade;
    g.fillRect(0, 0, 256, 128);
  }

  setCam(x, y, z, yaw, pitch, roll, fovDeg) {
    const c = this.cam;
    c.x = x; c.y = y; c.z = z; c.yaw = yaw; c.pitch = pitch; c.roll = roll;
    c.f = (VIEW_H / 2) / Math.tan((fovDeg * Math.PI) / 360);
    c.cosYaw = Math.cos(yaw); c.sinYaw = Math.sin(yaw);
    c.cosP = Math.cos(pitch); c.sinP = Math.sin(pitch);
    c.cosR = Math.cos(roll); c.sinR = Math.sin(roll);
  }

  /** Project a world point. Returns {x, y, d} or null when behind the camera. */
  project(px, py, pz) {
    const c = this.cam;
    const dx = px - c.x, dy = py - c.y, dz = pz - c.z;
    // Right vector is (cos yaw, sin yaw) in xz; forward is (sin yaw, -cos yaw).
    const cx = dx * c.cosYaw + dz * c.sinYaw;
    const czF = dx * c.sinYaw - dz * c.cosYaw;
    const cy = dy;
    const cy2 = cy * c.cosP - czF * c.sinP;
    const cz2 = cy * c.sinP + czF * c.cosP;
    if (cz2 < 3) return null;
    const cx3 = cx * c.cosR - cy2 * c.sinR;
    const cy3 = cx * c.sinR + cy2 * c.cosR;
    const s = c.f / cz2;
    return { x: VIEW_W / 2 + cx3 * s, y: VIEW_H / 2 - cy3 * s, d: cz2 };
  }

  /** Camera-space coordinates (before roll + perspective). */
  camSpace(px, py, pz) {
    const c = this.cam;
    const dx = px - c.x, dy = py - c.y, dz = pz - c.z;
    const cx = dx * c.cosYaw + dz * c.sinYaw;
    const czF = dx * c.sinYaw - dz * c.cosYaw;
    const cy2 = dy * c.cosP - czF * c.sinP;
    const cz2 = dy * c.sinP + czF * c.cosP;
    return { x: cx, y: cy2, z: cz2 };
  }

  /** Sutherland–Hodgman clip of a camera-space polygon against z >= near. */
  clipNear(poly, near = 3) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ain = a.z >= near, bin = b.z >= near;
      if (ain) out.push(a);
      if (ain !== bin) {
        const t = (near - a.z) / (b.z - a.z);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: near });
      }
    }
    return out;
  }

  toScreen(p) {
    const c = this.cam;
    const x3 = p.x * c.cosR - p.y * c.sinR;
    const y3 = p.x * c.sinR + p.y * c.cosR;
    const s = c.f / p.z;
    return { x: VIEW_W / 2 + x3 * s, y: VIEW_H / 2 - y3 * s, d: p.z };
  }

  /** Fill a world-space polygon, clipped at the near plane. Returns screen pts or null. */
  drawPoly3D(pts, style) {
    const cs = pts.map((p) => this.camSpace(p[0], p[1], p[2]));
    return this.drawPolyCS(cs, style);
  }

  drawPolyCS(cs, style) {
    const clipped = this.clipNear(cs);
    if (clipped.length < 3) return null;
    const scr = clipped.map((p) => this.toScreen(p));
    const ctx = this.ctx;
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.moveTo(scr[0].x, scr[0].y);
    for (let i = 1; i < scr.length; i++) ctx.lineTo(scr[i].x, scr[i].y);
    ctx.closePath();
    ctx.fill();
    return scr;
  }

  draw(state) {
    const { plane, view } = state;
    // Camera placement per view.
    if (view === 'chase') {
      const fx = Math.sin(plane.heading) * Math.cos(plane.pitch);
      const fz = -Math.cos(plane.heading) * Math.cos(plane.pitch);
      const fy = Math.sin(plane.pitch);
      this.setCam(
        plane.x - fx * 14, plane.y - fy * 14 + 5.0, plane.z - fz * 14,
        plane.heading, plane.pitch * 0.82 + 0.05, plane.roll * 0.72, 62,
      );
    } else {
      this.setCam(plane.x, plane.y + 0.55, plane.z, plane.heading, plane.pitch, plane.roll * 0.94, 58);
    }
    this.drawSky(state);
    this.drawTerrain(state);
    this.drawObjects(state);
    this.drawBirds(state);
    this.drawRings(state);
    if (view === 'chase') this.drawChasePlane(state);
    else this.drawCockpit(state);
    this.drawHUD(state);
    this.drawOverlays(state);
  }

  // ---------------------------------------------------------------- sky
  drawSky(state) {
    const ctx = this.ctx;
    // True golden hour: indigo zenith melting through violet and rose into
    // apricot at the horizon, so the light feels low from every heading.
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#1d2749');
    g.addColorStop(0.30, '#4c4270');
    g.addColorStop(0.50, '#a85a5e');
    g.addColorStop(0.65, '#e07f47');
    g.addColorStop(0.82, '#f9b968');
    g.addColorStop(1, '#ffe0a1');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // The low sun, with glare and a wide atmospheric halo.
    const sp = this.project(
      this.cam.x + SUN.dir.x * 9000, this.cam.y + SUN.dir.y * 9000, this.cam.z + SUN.dir.z * 9000,
    );
    if (sp) {
      const halo = ctx.createRadialGradient(sp.x, sp.y, 40, sp.x, sp.y, 1000);
      halo.addColorStop(0, 'rgba(255,190,120,0.20)');
      halo.addColorStop(1, 'rgba(255,190,120,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(sp.x - 1000, sp.y - 1000, 2000, 2000);
      const glow = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, 430);
      glow.addColorStop(0, 'rgba(255,238,196,0.95)');
      glow.addColorStop(0.12, 'rgba(255,206,132,0.55)');
      glow.addColorStop(1, 'rgba(255,190,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sp.x - 430, sp.y - 430, 860, 860);
      ctx.fillStyle = '#fff6da';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 24, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawSilhouettes(state);
  }

  /** Far-off islands beyond the charted ones: hazy humps on the horizon. */
  drawSilhouettes(state) {
    const ctx = this.ctx;
    const isles = [
      { x: -8600, z: -7200, w: 3400, h: 210 },
      { x: 9200, z: -5800, w: 4200, h: 260 },
      { x: 7800, z: 7400, w: 3000, h: 170 },
      { x: -8200, z: 6400, w: 3600, h: 190 },
    ];
    for (const s of isles) {
      const p = this.project(s.x, 0, s.z);
      if (!p || p.d > 15000) continue;
      const sc = this.cam.f / p.d;
      // Dusky violet, only part-hazed: dark enough to read as land against
      // the bright horizon, and anchored with its chord at sea level.
      const col = mix([52, 48, 80], HAZE, clamp(p.d / 16000, 0.22, 0.52));
      ctx.fillStyle = css(col, 0.9);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, (s.w / 2) * sc, s.h * sc, 0, Math.PI, Math.PI * 2);
      ctx.fill();
    }
    void state;
  }

  // ------------------------------------------------------------ terrain
  quadColor(hAvg, hMin, hMax, gx, gz, time, cell = 52) {
    let col;
    if (hMax < 0.25) {
      const depth = clamp(-hAvg / 10, 0, 1);
      col = mix(SEA_SHALLOW, SEA_DEEP, depth);
      // Broad reef shallows drifting through the lagoon — a smooth,
      // low-frequency wash so the sea reads as water, not patchwork.
      const reef = 0.5 + 0.5 * Math.sin(gx * 0.0016 + 2.1) * Math.sin(gz * 0.00135 - 0.7);
      col = mix(col, [70, 182, 166], reef * 0.16 * (1 - depth));
      // Sun glitter, only on the finer near/mid cells so it stays sparkle,
      // never big flat blocks.
      if (cell <= 260 && hash(gx * 0.37, gz * 0.37 + Math.floor(time * 2.2) * 7.7) > 0.925) {
        col = mix(col, [255, 244, 205], 0.30);
      }
    } else if (hAvg < 1.7) {
      col = SAND;
    } else if (hAvg < 3.4) {
      col = mix(SAND, GRASS_LO, (hAvg - 1.7) / 1.7);
    } else {
      col = mix(GRASS_LO, GRASS_HI, clamp(hAvg / 78, 0, 1));
      const dvx = VOLCANO.x, dvz = VOLCANO.z;
      const dVol = Math.sqrt((gx - dvx) ** 2 + (gz - dvz) ** 2);
      if (dVol < VOLCANO.r * 0.95 && hAvg > 30) {
        col = mix(BASALT_LO, BASALT_HI, clamp((hAvg - 30) / 220, 0, 1));
      }
    }
    // Slope shading: steep faces turn rocky and catch less light.
    const slope = hMax - hMin;
    if (hMax >= 0.25 && slope > 7) col = mix(col, ROCK, clamp((slope - 7) / 22, 0, 0.75));
    // A pale foam collar where the land meets the sea.
    if (hMin < 0.7 && hMax > 0.15) {
      const foam = clamp(1 - Math.abs(hAvg - 0.05) / 0.85, 0, 1);
      if (foam > 0) col = mix(col, [246, 248, 238], foam * 0.38);
    }
    // The golden-hour wash: everything leans a little toward the sun.
    col = mix(col, [255, 190, 128], hMax < 0.25 ? 0.05 : 0.085);
    const light = clamp(1.06 - slope * 0.012, 0.72, 1.08);
    // A whisper of per-quad variation so big slopes don't read as flat card.
    const tint = hMax >= 0.25 ? 0.965 + hash(gx * 1.31, gz * 1.17) * 0.07 : 1;
    return [col[0] * light * tint, col[1] * light * tint, col[2] * light * tint];
  }

  drawTerrain(state) {
    const ctx = this.ctx;
    const cam = this.cam;
    const bands = [
      { rIn: 0, rOut: 720, s: 52 },
      { rIn: 720, rOut: 1750, s: 120 },
      { rIn: 1750, rOut: 3200, s: 240 },
      { rIn: 3200, rOut: 6400, s: 480 },
    ];
    const quads = [];
    for (const band of bands) {
      const s = band.s;
      const x0 = Math.floor((cam.x - band.rOut) / s) * s;
      const x1 = cam.x + band.rOut;
      const z0 = Math.floor((cam.z - band.rOut) / s) * s;
      const z1 = cam.z + band.rOut;
      for (let gx = x0; gx < x1; gx += s) {
        for (let gz = z0; gz < z1; gz += s) {
          const ccx = gx + s / 2 - cam.x, ccz = gz + s / 2 - cam.z;
          const cd2 = ccx * ccx + ccz * ccz;
          if (cd2 < band.rIn * band.rIn || cd2 > band.rOut * band.rOut) continue;
          const h00 = terrainHeight(gx, gz);
          const h10 = terrainHeight(gx + s, gz);
          const h01 = terrainHeight(gx, gz + s);
          const h11 = terrainHeight(gx + s, gz + s);
          const cs = [
            this.camSpace(gx, Math.max(h00, -0.4), gz),
            this.camSpace(gx + s, Math.max(h10, -0.4), gz),
            this.camSpace(gx + s, Math.max(h11, -0.4), gz + s),
            this.camSpace(gx, Math.max(h01, -0.4), gz + s),
          ];
          const depth = (cs[0].z + cs[1].z + cs[2].z + cs[3].z) / 4;
          if (depth < -60) continue;
          const hAvg = (h00 + h10 + h01 + h11) / 4;
          const hMin = Math.min(h00, h10, h01, h11);
          const hMax = Math.max(h00, h10, h01, h11);
          let col = this.quadColor(hAvg, hMin, hMax, gx, gz, state.time, s);
          const fogF = 1 - Math.exp(-Math.max(0, depth) / 5200);
          col = mix(col, HAZE, fogF * 0.85);
          quads.push({ cs, depth, col });
        }
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    for (const q of quads) this.drawPolyCS(q.cs, css(q.col));
  }

  // ------------------------------------------------------------ objects
  drawObjects(state) {
    const items = [];
    const cam = this.cam;
    const push = (x, y, z, fn) => {
      const dx = x - cam.x, dz = z - cam.z;
      const d = Math.sqrt(dx * dx + dz * dz + (y - cam.y) ** 2);
      items.push({ d, fn });
    };
    for (const rwy of RUNWAYS) push(rwy.x, rwy.elev, rwy.z, () => this.drawRunway(rwy, state));
    for (const b of BUILDINGS) push(b.x, 0, b.z, () => this.drawBuilding(b, state));
    push(LIGHTHOUSE.x, 20, LIGHTHOUSE.z, () => this.drawLighthouse(state));
    for (const p of PALMS) push(p.x, p.h, p.z, () => this.drawPalm(p, state));
    for (const r of ROCKS) push(r.x, 2, r.z, () => this.drawRock(r, state));
    for (const b of BOATS) push(b.x, 1, b.z, () => this.drawBoat(b, state));
    for (const c of CLOUDS) push(c.x, c.y, c.z, () => this.drawCloud(c, state));
    // Volcano smoke puffs.
    for (let i = 0; i < 7; i++) {
      const cyc = (state.time * 0.045 + i / 7) % 1;
      const sx = VOLCANO.x - cyc * 90, sy = VOLCANO.craterY + cyc * 150, sz = VOLCANO.z - cyc * 30;
      push(sx, sy, sz, () => this.drawSmoke(sx, sy, sz, cyc, state));
    }
    items.sort((a, b) => b.d - a.d);
    for (const it of items) {
      if (it.d > 9000) continue;
      it.fn();
    }
  }

  drawRunway(rwy, state) {
    const ctx = this.ctx;
    const h = (rwy.headingDeg * Math.PI) / 180;
    const fx = Math.sin(h), fz = -Math.cos(h);
    const rx = Math.cos(h), rz = Math.sin(h);
    const y = rwy.elev + 0.18;
    const W3 = (u, v) => [rwy.x + fx * u + rx * v, y, rwy.z + fz * u + rz * v];
    const scr = this.drawPoly3D([
      W3(-rwy.length / 2, -rwy.width / 2), W3(rwy.length / 2, -rwy.width / 2),
      W3(rwy.length / 2, rwy.width / 2), W3(-rwy.length / 2, rwy.width / 2),
    ], '#41464e');
    if (scr) {
      ctx.strokeStyle = 'rgba(240,240,235,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(scr[0].x, scr[0].y);
      for (let i = 1; i < scr.length; i++) ctx.lineTo(scr[i].x, scr[i].y);
      ctx.closePath();
      ctx.stroke();
    }
    const strip = (u0, u1, v0, v1, style) => {
      this.drawPoly3D([W3(u0, v0), W3(u1, v0), W3(u1, v1), W3(u0, v1)], style);
    };
    // Centreline dashes and threshold bars.
    for (let u = -rwy.length / 2 + 46; u < rwy.length / 2 - 60; u += 58) {
      strip(u, u + 27, -1.1, 1.1, 'rgba(245,245,240,0.85)');
    }
    for (const end of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const v = -rwy.width / 2 + 4 + k * (rwy.width - 8) / 4;
        strip(end * (rwy.length / 2 - 26), end * (rwy.length / 2 - 4), v, v + (rwy.width - 8) / 4 - 2.5, 'rgba(245,245,240,0.9)');
      }
    }
    // Edge lights — little amber lanterns that glow at dusk.
    const camD = Math.hypot(rwy.x - this.cam.x, rwy.z - this.cam.z);
    if (camD < 2800) {
      for (let u = -rwy.length / 2 + 20; u <= rwy.length / 2 - 10; u += 82) {
        for (const side of [-1, 1]) {
          const w = W3(u, side * (rwy.width / 2 + 2.5));
          const p = this.project(w[0], w[1], w[2]);
          if (!p) continue;
          const r = clamp(3200 / p.d, 1.2, 3.6);
          ctx.fillStyle = 'rgba(255,205,120,0.95)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // PAPI lights beside the destination threshold: white, white, red, red.
    if (rwy === RUNWAYS[1]) {
      const papiCols = ['#ffffff', '#ffffff', '#ff4444', '#ff4444'];
      for (let k = 0; k < 4; k++) {
        const w = W3(-rwy.length / 2 + 60 + k * 9, -rwy.width / 2 - 7);
        const p = this.project(w[0], w[1], w[2]);
        if (!p) continue;
        ctx.fillStyle = papiCols[k];
        ctx.beginPath();
        ctx.arc(p.x, p.y, clamp(2600 / p.d, 1.2, 4), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    void state;
  }

  drawBuilding(b, state) {
    const ctx = this.ctx;
    const base = terrainHeight(b.x, b.z) - 0.6;
    const top = base + b.h;
    const cosr = Math.cos(b.rot), sinr = Math.sin(b.rot);
    const corner = (lx, lz, y) => this.project(
      b.x + lx * cosr - lz * sinr, y, b.z + lx * sinr + lz * cosr,
    );
    const hw = b.w / 2, hd = b.d / 2;
    const c = [
      corner(-hw, -hd, base), corner(hw, -hd, base), corner(hw, hd, base), corner(-hw, hd, base),
      corner(-hw, -hd, top), corner(hw, -hd, top), corner(hw, hd, top), corner(-hw, hd, top),
    ];
    if (c.some((p) => !p)) return;
    const dist = c[0].d;
    if (dist > 5200) return;
    const wallA = b.town ? [196, 178, 158] : [172, 178, 184];
    const wallB = b.town ? [158, 138, 118] : [128, 136, 144];
    const roof = b.tower ? [90, 96, 104] : (b.town ? [146, 84, 62] : [104, 110, 118]);
    const fogF = 1 - Math.exp(-dist / 5200);
    const face = (idxs, col, shade) => {
      const cc = mix([col[0] * shade, col[1] * shade, col[2] * shade], HAZE, fogF * 0.9);
      ctx.fillStyle = css(cc);
      ctx.beginPath();
      ctx.moveTo(c[idxs[0]].x, c[idxs[0]].y);
      for (let i = 1; i < idxs.length; i++) ctx.lineTo(c[idxs[i]].x, c[idxs[i]].y);
      ctx.closePath();
      ctx.fill();
      return idxs.map((i) => c[i]);
    };
    // Draw the two camera-facing sides, far one first, then the roof.
    const faces = [
      { idxs: [0, 1, 5, 4], col: wallA, shade: 0.92, n: [0, -1] },
      { idxs: [1, 2, 6, 5], col: wallB, shade: 0.8, n: [1, 0] },
      { idxs: [2, 3, 7, 6], col: wallA, shade: 0.86, n: [0, 1] },
      { idxs: [3, 0, 4, 7], col: wallB, shade: 0.74, n: [-1, 0] },
    ];
    const viewFaces = faces.map((f) => {
      const wnx = f.n[0] * cosr - f.n[1] * sinr;
      const wnz = f.n[0] * sinr + f.n[1] * cosr;
      const dot = wnx * (this.cam.x - b.x) + wnz * (this.cam.z - b.z);
      return { ...f, dot };
    }).filter((f) => f.dot > 0);
    const drawnFaces = [];
    for (const f of viewFaces) drawnFaces.push({ pts: face(f.idxs, f.col, f.shade), f });
    face([4, 5, 6, 7], roof, 1.02);
    // Lit windows at dusk — the harbour town, and the airfields too.
    const litWindows = (cols, rows, v0, v1, threshold) => {
      for (const { pts, f } of drawnFaces) {
        for (let ix = 0; ix < cols; ix++) {
          for (let iy = 0; iy < rows; iy++) {
            const u = (ix + 0.5) / cols, v = v0 + (v1 - v0) * ((iy + 0.5) / rows);
            const topEdge = lerp(pts[3].x, pts[2].x, u), topEdgeY = lerp(pts[3].y, pts[2].y, u);
            const botEdge = lerp(pts[0].x, pts[1].x, u), botEdgeY = lerp(pts[0].y, pts[1].y, u);
            const wx = lerp(botEdge, topEdge, v), wy = lerp(botEdgeY, topEdgeY, v);
            const lit = hash(b.seed + ix * 17.3, iy * 29.7 + f.n[0] * 5) > threshold;
            ctx.fillStyle = lit ? 'rgba(255,212,137,0.92)' : 'rgba(24,28,34,0.85)';
            const s = clamp(1500 / dist, 1, 3.4);
            ctx.fillRect(wx - s / 2, wy - s / 2, s, s * 1.25);
          }
        }
      }
    };
    if (b.town && dist < 1700) {
      litWindows(Math.max(2, Math.floor(b.w / 8)), Math.max(2, Math.floor(b.h / 6.5)), 0, 1, 0.42);
    } else if (!b.town && !b.tower && dist < 1900) {
      // Terminals and hangars: a warm row or two of windows over the doors.
      litWindows(Math.max(3, Math.floor(b.w / 7)), b.h >= 11 ? 2 : 1, 0.30, 0.78, 0.35);
    }
    // The tower cab glows against the dusk, and its beacon blinks.
    if (b.tower && dist < 3000) {
      for (const { pts } of drawnFaces) {
        const ca = { x: lerp(pts[0].x, pts[3].x, 0.86), y: lerp(pts[0].y, pts[3].y, 0.86) };
        const cb = { x: lerp(pts[1].x, pts[2].x, 0.86), y: lerp(pts[1].y, pts[2].y, 0.86) };
        ctx.fillStyle = 'rgba(255,216,145,0.95)';
        ctx.beginPath();
        ctx.moveTo(ca.x, ca.y);
        ctx.lineTo(cb.x, cb.y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.closePath();
        ctx.fill();
      }
      const beacon = this.project(b.x, top + 1.6, b.z);
      if (beacon && (state.time % 1.6) < 0.9) {
        ctx.fillStyle = 'rgba(255,70,60,0.95)';
        ctx.beginPath();
        ctx.arc(beacon.x, beacon.y, clamp(1700 / dist, 1.4, 4), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    void state;
  }

  drawLighthouse(state) {
    const ctx = this.ctx;
    const { x, z, height } = LIGHTHOUSE;
    const base = Math.max(1.2, terrainHeight(x, z) - 0.4);
    const bands = [
      { y0: 0, y1: 0.36, col: [238, 236, 230], r0: 4.6, r1: 3.9 },
      { y0: 0.36, y1: 0.68, col: [196, 52, 44], r0: 3.9, r1: 3.2 },
      { y0: 0.68, y1: 0.9, col: [238, 236, 230], r0: 3.2, r1: 2.7 },
    ];
    const SIDES = 9;
    for (const band of bands) {
      for (let i = 0; i < SIDES; i++) {
        const a0 = (i / SIDES) * Math.PI * 2, a1 = ((i + 1) / SIDES) * Math.PI * 2;
        const pts = [
          this.project(x + Math.cos(a0) * band.r0, base + band.y0 * height, z + Math.sin(a0) * band.r0),
          this.project(x + Math.cos(a1) * band.r0, base + band.y0 * height, z + Math.sin(a1) * band.r0),
          this.project(x + Math.cos(a1) * band.r1, base + band.y1 * height, z + Math.sin(a1) * band.r1),
          this.project(x + Math.cos(a0) * band.r1, base + band.y1 * height, z + Math.sin(a0) * band.r1),
        ];
        if (pts.some((p) => !p)) continue;
        const shade = 0.72 + 0.28 * Math.cos((a0 + a1) / 2 - 2.2);
        ctx.fillStyle = css([band.col[0] * shade, band.col[1] * shade, band.col[2] * shade]);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < 4; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.closePath();
        ctx.fill();
      }
    }
    const lamp = this.project(x, base + height * 1.0, z);
    if (lamp) {
      // The rotating beam, sweeping the dusk once every few seconds.
      const ba = state.time * 0.45;
      const bx = Math.sin(ba), bz = -Math.cos(ba);
      const farC = this.project(x + bx * 900, base + height - 2, z + bz * 900);
      const farU = this.project(x + bx * 900, base + height + 34, z + bz * 900);
      if (farC && farU) {
        const beamGrad = ctx.createLinearGradient(lamp.x, lamp.y, farC.x, farC.y);
        beamGrad.addColorStop(0, 'rgba(255,242,196,0.26)');
        beamGrad.addColorStop(1, 'rgba(255,242,196,0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(lamp.x, lamp.y);
        ctx.lineTo(farC.x, farC.y);
        ctx.lineTo(farU.x, farU.y);
        ctx.closePath();
        ctx.fill();
      }
      const glowR = clamp(15000 / lamp.d, 14, 80);
      const glow = ctx.createRadialGradient(lamp.x, lamp.y, 1, lamp.x, lamp.y, glowR);
      glow.addColorStop(0, 'rgba(255,240,200,0.95)');
      glow.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(lamp.x - glowR, lamp.y - glowR, glowR * 2, glowR * 2);
      ctx.fillStyle = '#fff6da';
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, clamp(3600 / lamp.d, 2.5, 8), 0, Math.PI * 2);
      ctx.fill();
    }
    void state;
  }

  drawPalm(p, state) {
    const ctx = this.ctx;
    const top = this.project(p.x + p.lean * 3.4, p.h + 7.4 * p.s, p.z);
    const baseP = this.project(p.x, p.h, p.z);
    if (!top || !baseP || top.d > 1250) return;
    const w = clamp(2400 / top.d, 0.8, 3.2);
    ctx.strokeStyle = 'rgba(96,74,52,0.95)';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(baseP.x, baseP.y);
    ctx.quadraticCurveTo(
      (baseP.x + top.x) / 2 + p.lean * 8, (baseP.y + top.y) / 2, top.x, top.y,
    );
    ctx.stroke();
    ctx.strokeStyle = 'rgba(38,122,52,0.95)';
    ctx.lineWidth = w * 0.8;
    const frondLen = clamp(6200 / top.d, 5, 30) * p.s;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + p.seed;
      const ex = top.x + Math.cos(a) * frondLen;
      const ey = top.y + Math.sin(a) * frondLen * 0.34 + frondLen * 0.30;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.quadraticCurveTo(top.x + Math.cos(a) * frondLen * 0.6, top.y - frondLen * 0.28, ex, ey);
      ctx.stroke();
    }
    void state;
  }

  drawCloud(c, state) {
    const ctx = this.ctx;
    const drift = state.time * 1.6;
    const p = this.project(c.x + drift, c.y, c.z);
    if (!p || p.d > 9500) return;
    const s = this.cam.f / p.d;
    const fogF = 1 - Math.exp(-p.d / 5200);
    const alpha = 0.66 * (1 - fogF * 0.5);
    for (let i = 0; i < 7; i++) {
      const ox = (hash(c.seed, i * 3.1) - 0.5) * c.r * 1.6;
      const oy = (hash(i * 7.7, c.seed) - 0.5) * c.r * 0.34 - hash(i, c.seed * 2) * c.r * 0.12;
      const r = c.r * (0.4 + hash(i, c.seed) * 0.42) * s;
      // Sunset palette: lit cream tops, apricot mids, a rose underside.
      ctx.fillStyle = i % 3 === 0
        ? `rgba(247,178,124,${alpha * 0.62})`
        : i % 3 === 1
          ? `rgba(255,246,235,${alpha})`
          : `rgba(238,150,128,${alpha * 0.5})`;
      ctx.beginPath();
      ctx.ellipse(p.x + ox * s, p.y + oy * s, r, r * (0.3 + hash(i * 3, c.seed) * 0.14), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawSmoke(x, y, z, cyc, state) {
    const ctx = this.ctx;
    const p = this.project(x, y, z);
    if (!p) return;
    const r = (20 + cyc * 64) * (this.cam.f / p.d);
    ctx.fillStyle = `rgba(198,170,160,${0.33 * (1 - cyc)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    void state;
  }

  /** A shoreline rock: two shaded shards and a ring of foam. */
  drawRock(r, state) {
    const ctx = this.ctx;
    const base = this.project(r.x, 0, r.z);
    if (!base || base.d > 2400) return;
    const s = r.s;
    const peak = this.project(r.x + Math.sin(r.seed) * s * 0.3, s * (1.1 + hash(r.seed, 1) * 0.5), r.z);
    const left = this.project(r.x - s * 1.15, 0.2, r.z + s * 0.4);
    const right = this.project(r.x + s * 1.25, 0.2, r.z - s * 0.3);
    if (!peak || !left || !right) return;
    ctx.fillStyle = 'rgba(250,252,246,0.28)';
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, s * 2.1 * (this.cam.f / base.d), s * 0.5 * (this.cam.f / base.d), 0, 0, Math.PI * 2);
    ctx.fill();
    const fogF = 1 - Math.exp(-base.d / 5200);
    const tri = (pts, col) => {
      const cc = mix(col, HAZE, fogF * 0.9);
      ctx.fillStyle = css(cc);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.closePath();
      ctx.fill();
    };
    tri([left, peak, base], [104, 94, 82]);
    tri([base, peak, right], [80, 70, 60]);
    void state;
  }

  /** A small anchored boat: hull, mast and a cream sail catching the sun. */
  drawBoat(b, state) {
    const ctx = this.ctx;
    const bob = Math.sin(state.time * 0.9 + b.seed * 3) * 0.35;
    const fx = Math.sin(b.hdg), fz = -Math.cos(b.hdg);
    const rx = Math.cos(b.hdg), rz = Math.sin(b.hdg);
    const P = (u, v, y) => this.project(b.x + fx * u + rx * v, y, b.z + fz * u + rz * v);
    const bow = P(7.5, 0, 1.1 + bob), stern = P(-7.5, 0, 1.1 + bob);
    if (!bow || !stern || bow.d > 3200) return;
    const s = this.cam.f / bow.d;
    // A soft shadow/glint on the water under the hull.
    ctx.fillStyle = 'rgba(10,40,50,0.30)';
    ctx.beginPath();
    ctx.ellipse((bow.x + stern.x) / 2, bow.y + 2.2 * s * 0.14 + 2, 8.4 * s, 1.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    const hullL = P(-7.5, -1.9, 0.4 + bob), hullR = P(-7.5, 1.9, 0.4 + bob);
    const bowL = P(7.5, -0.5, 0.4 + bob), bowR = P(7.5, 0.5, 0.4 + bob);
    if (hullL && hullR && bowL && bowR) {
      ctx.fillStyle = '#7a3b2a';
      ctx.beginPath();
      ctx.moveTo(stern.x, stern.y);
      ctx.lineTo(bow.x, bow.y);
      ctx.lineTo(bowL.x, bowL.y);
      ctx.lineTo(hullL.x, hullL.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#93502f';
      ctx.beginPath();
      ctx.moveTo(stern.x, stern.y);
      ctx.lineTo(bow.x, bow.y);
      ctx.lineTo(bowR.x, bowR.y);
      ctx.lineTo(hullR.x, hullR.y);
      ctx.closePath();
      ctx.fill();
    }
    const mastTop = P(0.5, 0, 11.5 + bob);
    const mastBase = P(0.5, 0, 1.2 + bob);
    if (mastTop && mastBase) {
      ctx.strokeStyle = 'rgba(70,52,38,0.95)';
      ctx.lineWidth = clamp(900 / bow.d, 0.8, 2.4);
      ctx.beginPath();
      ctx.moveTo(mastBase.x, mastBase.y);
      ctx.lineTo(mastTop.x, mastTop.y);
      ctx.stroke();
      if (b.sail) {
        const clew = P(-6.4, 0, 1.8 + bob);
        if (clew) {
          ctx.fillStyle = 'rgba(255,238,205,0.92)';
          ctx.beginPath();
          ctx.moveTo(mastTop.x, mastTop.y);
          ctx.lineTo(mastBase.x, mastBase.y);
          ctx.lineTo(clew.x, clew.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  /** Gull flocks wheeling over the shore — two arcs of wingbeats. */
  drawBirds(state) {
    const ctx = this.ctx;
    const flocks = [
      { cx: -200, cz: 1500, y: 150, r: 260, w: 0.045, ph: 0, n: 5 },
      { cx: 2350, cz: 720, y: 175, r: 340, w: -0.036, ph: 2.1, n: 6 },
    ];
    ctx.strokeStyle = 'rgba(32,27,36,0.78)';
    ctx.lineCap = 'round';
    for (const f of flocks) {
      for (let i = 0; i < f.n; i++) {
        const a = state.time * f.w + f.ph + i * 0.55;
        const bx = f.cx + Math.cos(a) * f.r + i * 14;
        const bz = f.cz + Math.sin(a) * f.r + i * 9;
        const by = f.y + Math.sin(state.time * 0.7 + i * 1.7) * 9 + i * 3;
        const p = this.project(bx, by, bz);
        if (!p || p.d > 3000) continue;
        const s = clamp(8200 / p.d, 3, 15);
        const flap = Math.sin(state.time * 6.5 + i * 1.3) * 0.45;
        ctx.lineWidth = clamp(1500 / p.d, 0.8, 2);
        ctx.beginPath();
        ctx.moveTo(p.x - s, p.y - s * flap);
        ctx.quadraticCurveTo(p.x - s * 0.4, p.y + s * 0.28, p.x, p.y);
        ctx.quadraticCurveTo(p.x + s * 0.4, p.y + s * 0.28, p.x + s, p.y - s * flap);
        ctx.stroke();
      }
    }
  }

  // -------------------------------------------------------------- rings
  drawRings(state) {
    const ctx = this.ctx;
    const { course, plane } = state;
    for (let i = RINGS.length - 1; i >= 0; i--) {
      const ring = RINGS[i];
      const h = (ring.headingDeg * Math.PI) / 180;
      const ux = Math.cos(h), uz = Math.sin(h);
      const nx = Math.sin(h), nz = -Math.cos(h);
      // In-plane vertical basis = n × u (points down; the circle is symmetric).
      const vy = nz * ux - nx * uz;
      const pts = [];
      let ok = true;
      for (let k = 0; k <= 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        const off = (Math.cos(a) * ux) * RING_RADIUS;
        const offz = (Math.cos(a) * uz) * RING_RADIUS;
        const offy = Math.sin(a) * vy * RING_RADIUS;
        const p = this.project(ring.x + off, ring.y + offy, ring.z + offz);
        if (!p) { ok = false; break; }
        pts.push(p);
      }
      if (!ok || !pts.length) continue;
      const dist = pts[0].d;
      if (dist > 7000) continue;
      const isNext = i === course.next;
      const isPast = i < course.next;
      const pulse = isNext ? 0.78 + 0.22 * Math.sin(state.time * 4.2) : 1;
      const lw = clamp(15000 / dist, 2, 15);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      if (isPast) {
        ctx.strokeStyle = 'rgba(110,230,160,0.30)';
        ctx.lineWidth = lw * 0.8;
      } else if (isNext) {
        ctx.strokeStyle = `rgba(255,166,40,${0.30 * pulse})`;
        ctx.lineWidth = lw * 2.3;
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,196,64,${0.95 * pulse})`;
        ctx.lineWidth = lw;
      } else {
        ctx.strokeStyle = 'rgba(255,190,80,0.38)';
        ctx.lineWidth = lw * 0.85;
      }
      ctx.stroke();
      if (isNext) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.strokeStyle = 'rgba(255,246,220,0.9)';
        ctx.lineWidth = Math.max(1.4, lw * 0.34);
        ctx.stroke();
      }
    }
    void plane;
  }

  // -------------------------------------------------------- chase plane
  drawChasePlane(state) {
    const ctx = this.ctx;
    const { plane } = state;
    ctx.save();
    ctx.translate(640, 448 + Math.sin(state.time * 1.7) * 2.5);
    ctx.rotate(plane.roll * 0.88);
    const body = '#f2efe8';
    const teal = '#0f7d84';
    const orange = '#e8762c';
    // Main wings.
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-152, -10); ctx.lineTo(-28, 0); ctx.lineTo(-28, 15); ctx.lineTo(-140, 10);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(152, -10); ctx.lineTo(28, 0); ctx.lineTo(28, 15); ctx.lineTo(140, 10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = teal;
    ctx.fillRect(-150, 2, 118, 5);
    ctx.fillRect(32, 2, 118, 5);
    // Fuselage: tail cone (near) tapering to the spinner (far, up-screen).
    const fus = ctx.createLinearGradient(0, 60, 0, -130);
    fus.addColorStop(0, '#d9d4c9');
    fus.addColorStop(0.5, body);
    fus.addColorStop(1, '#ffffff');
    ctx.fillStyle = fus;
    ctx.beginPath();
    ctx.moveTo(-30, 46);
    ctx.quadraticCurveTo(-34, -20, -9, -118);
    ctx.lineTo(9, -118);
    ctx.quadraticCurveTo(34, -20, 30, 46);
    ctx.quadraticCurveTo(0, 60, -30, 46);
    ctx.fill();
    // Cheatline.
    ctx.fillStyle = teal;
    ctx.beginPath();
    ctx.moveTo(-24, 6); ctx.lineTo(24, 6); ctx.lineTo(14, -52); ctx.lineTo(-14, -52);
    ctx.closePath(); ctx.fill();
    // Canopy.
    ctx.fillStyle = '#22384a';
    ctx.beginPath();
    ctx.ellipse(0, -34, 13, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,210,235,0.5)';
    ctx.beginPath();
    ctx.ellipse(-4, -44, 5, 14, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // Tailplane and fin.
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-54, 40); ctx.lineTo(54, 40); ctx.lineTo(46, 54); ctx.lineTo(-46, 54);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = orange;
    ctx.beginPath();
    ctx.moveTo(-5, 48); ctx.lineTo(5, 48); ctx.lineTo(3, -8); ctx.lineTo(-3, -8);
    ctx.closePath(); ctx.fill();
    // Propeller: blurred disc + spinner at the far end.
    ctx.fillStyle = 'rgba(28,28,32,0.30)';
    ctx.beginPath();
    ctx.ellipse(0, -122, 96, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    const bladeA = plane.propSpin % Math.PI;
    ctx.strokeStyle = 'rgba(20,20,24,0.5)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(bladeA) * -92, -122 + Math.sin(bladeA) * -9);
    ctx.lineTo(Math.cos(bladeA) * 92, -122 + Math.sin(bladeA) * 9);
    ctx.stroke();
    ctx.fillStyle = orange;
    ctx.beginPath();
    ctx.arc(0, -122, 8, 0, Math.PI * 2);
    ctx.fill();
    // Nav lights.
    const glowDot = (x, y, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    };
    glowDot(-150, -4, '#ff3b30');
    glowDot(150, -4, '#2eff7a');
    glowDot(0, 56, '#ffffff');
    ctx.restore();
  }

  // ------------------------------------------------------------ cockpit
  drawCockpit(state) {
    const ctx = this.ctx;
    const { plane, input } = state;
    // Engine cowling peeking over the dash.
    ctx.fillStyle = '#c8cfd4';
    ctx.beginPath();
    ctx.ellipse(640, 512, 168, 30, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f7d84';
    ctx.beginPath();
    ctx.ellipse(640, 512, 168, 30, 0, Math.PI * 1.15, Math.PI * 1.85);
    ctx.fill();

    // Dashboard body.
    const dash = ctx.createLinearGradient(0, 450, 0, 720);
    dash.addColorStop(0, '#262a31');
    dash.addColorStop(0.12, '#1b1e24');
    dash.addColorStop(1, '#0c0e11');
    ctx.fillStyle = dash;
    ctx.beginPath();
    ctx.moveTo(0, 720);
    ctx.lineTo(0, 508);
    ctx.quadraticCurveTo(320, 452, 640, 468);
    ctx.quadraticCurveTo(960, 452, 1280, 508);
    ctx.lineTo(1280, 720);
    ctx.closePath();
    ctx.fill();
    // Amber pinstripe along the glareshield.
    ctx.strokeStyle = 'rgba(255,176,84,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 508);
    ctx.quadraticCurveTo(320, 452, 640, 468);
    ctx.quadraticCurveTo(960, 452, 1280, 508);
    ctx.stroke();

    // Windshield frame: A-pillars and top bar.
    ctx.fillStyle = '#14161a';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(86, 0); ctx.lineTo(168, 470); ctx.lineTo(0, 540);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(1280, 0); ctx.lineTo(1194, 0); ctx.lineTo(1112, 470); ctx.lineTo(1280, 540);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(0, 0, 1280, 38);
    // Glass sheen.
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    ctx.moveTo(300, 42); ctx.lineTo(520, 42); ctx.lineTo(330, 470); ctx.lineTo(215, 470);
    ctx.closePath(); ctx.fill();

    this.drawCompassStrip(plane);
    this.drawGauges(state);
    this.drawAnnunciators(state);

    // Yoke: rotates with roll demand, slides with pitch demand.
    ctx.save();
    ctx.translate(640, 656);
    ctx.rotate(input.roll * 0.5);
    ctx.translate(0, -input.pitch * 9);
    ctx.fillStyle = '#101216';
    ctx.fillRect(-13, 6, 26, 62);
    ctx.strokeStyle = '#2c3038';
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-96, -16);
    ctx.quadraticCurveTo(-100, 16, -62, 22);
    ctx.lineTo(62, 22);
    ctx.quadraticCurveTo(100, 16, 96, -16);
    ctx.stroke();
    ctx.fillStyle = '#1d2026';
    ctx.beginPath();
    ctx.ellipse(0, 4, 30, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8762c';
    ctx.beginPath();
    ctx.arc(0, 4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    void plane;
  }

  drawCompassStrip(plane) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(492, 7, 296, 28);
    ctx.clip();
    ctx.fillStyle = '#0a0c10';
    ctx.fillRect(492, 7, 296, 28);
    const hdg = plane.headingDeg;
    const pxPerDeg = 3.4;
    ctx.fillStyle = '#ffd9a0';
    ctx.strokeStyle = '#ffd9a0';
    ctx.font = '600 13px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = -60; d <= 60; d += 5) {
      const world = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
      const x = 640 + (world - hdg + (Math.abs(world - hdg) > 180 ? (world < hdg ? 360 : -360) : 0)) * pxPerDeg;
      if (x < 496 || x > 784) continue;
      const major = world % 45 === 0;
      ctx.beginPath();
      ctx.moveTo(x, 35);
      ctx.lineTo(x, major ? 24 : 29);
      ctx.stroke();
      if (major) ctx.fillText(names[world] || String(world / 10), x, 20);
    }
    ctx.restore();
    ctx.fillStyle = '#ffb054';
    ctx.beginPath();
    ctx.moveTo(640, 38); ctx.lineTo(633, 47); ctx.lineTo(647, 47);
    ctx.closePath(); ctx.fill();
  }

  polar(cx, cy, r, deg) {
    const a = (deg * Math.PI) / 180;
    return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
  }

  gaugeFace(cx, cy, r) {
    const ctx = this.ctx;
    ctx.fillStyle = '#08090b';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#434a54';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const g = ctx.createRadialGradient(cx, cy - r * 0.3, r * 0.15, cx, cy, r);
    g.addColorStop(0, '#232830');
    g.addColorStop(1, '#0b0d10');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  gaugeGlass(cx, cy, r) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.28, cy - r * 0.42, r * 0.5, r * 0.22, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  needle(cx, cy, deg, len, col, w) {
    const ctx = this.ctx;
    const p = this.polar(cx, cy, len, deg);
    const tail = this.polar(cx, cy, len * 0.22, deg + 180);
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath();
    ctx.arc(cx, cy, w * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#555d66';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  gaugeLabel(cx, cy, r, text) {
    const ctx = this.ctx;
    ctx.fillStyle = '#ffb054';
    ctx.font = `600 ${Math.round(r * 0.165)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(text, cx, cy + r * 0.82);
  }

  ticks(cx, cy, r, from, to, count, majorEvery, numFn, numR) {
    const ctx = this.ctx;
    ctx.strokeStyle = '#ffd9a0';
    ctx.fillStyle = '#ffe9c4';
    ctx.font = `600 ${Math.round(r * 0.21)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= count; i++) {
      const deg = from + (to - from) * (i / count);
      const major = i % majorEvery === 0;
      const p1 = this.polar(cx, cy, r * 0.98, deg);
      const p2 = this.polar(cx, cy, r * (major ? 0.8 : 0.88), deg);
      ctx.lineWidth = major ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      if (major && numFn) {
        const np = this.polar(cx, cy, r * numR, deg);
        ctx.fillText(numFn(i), np.x, np.y);
      }
    }
    ctx.textBaseline = 'alphabetic';
  }

  drawGauges(state) {
    const { plane } = state;
    const ctx = this.ctx;
    const kt = plane.speed * 1.944;
    const altFt = (plane.y - 1.6) * 3.281;
    const vsi = plane.vy * 196.85;

    // --- Airspeed (0..160 kt over 270 degrees, gap at the bottom)
    {
      const cx = 238, cy = 574, r = 63;
      this.gaugeFace(cx, cy, r);
      this.ticks(cx, cy, r, -135, 135, 32, 4, (i) => String(i * 5), 0.58);
      // Green arc 45..110 kt.
      ctx.strokeStyle = 'rgba(64,200,110,0.75)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.9, ((-135 + (45 / 160) * 270) - 90) * Math.PI / 180, ((-135 + (110 / 160) * 270) - 90) * Math.PI / 180);
      ctx.stroke();
      const deg = -135 + clamp(kt / 160, 0, 1) * 270;
      this.needle(cx, cy, deg, r * 0.78, '#f5f2ea', 3.4);
      this.gaugeLabel(cx, cy, r, 'AIRSPEED KT');
      this.gaugeGlass(cx, cy, r);
    }
    // --- Artificial horizon
    {
      const cx = 424, cy = 574, r = 63;
      this.gaugeFace(cx, cy, r);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(cx, cy);
      ctx.rotate(-plane.roll);
      const pitchPx = clamp(plane.pitch, -0.6, 0.6) * 130;
      ctx.translate(0, pitchPx);
      ctx.fillStyle = '#3a7bd5';
      ctx.fillRect(-r - 30, -r - 90, (r + 30) * 2, r + 90);
      ctx.fillStyle = '#8a5a33';
      ctx.fillRect(-r - 30, 0, (r + 30) * 2, r + 90);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.6;
      for (const pd of [-20, -10, 10, 20]) {
        const y = -pd * 3.4;
        const w = pd % 20 === 0 ? 26 : 16;
        ctx.beginPath();
        ctx.moveTo(-w / 2, y);
        ctx.lineTo(w / 2, y);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-r - 30, 0);
      ctx.lineTo(r + 30, 0);
      ctx.stroke();
      ctx.restore();
      // Fixed aircraft symbol.
      ctx.strokeStyle = '#ffb054';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 34, cy);
      ctx.lineTo(cx - 10, cy);
      ctx.lineTo(cx - 10, cy + 7);
      ctx.moveTo(cx + 34, cy);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx + 10, cy + 7);
      ctx.stroke();
      ctx.fillStyle = '#ffb054';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
      ctx.fill();
      this.gaugeGlass(cx, cy, r);
    }
    // --- Altimeter
    {
      const cx = 610, cy = 574, r = 63;
      this.gaugeFace(cx, cy, r);
      this.ticks(cx, cy, r, 0, 360, 10, 1, (i) => String(i % 10), 0.62);
      const hundred = ((altFt % 1000) / 1000) * 360;
      const thousand = ((altFt / 1000) % 10) / 10 * 360;
      this.needle(cx, cy, thousand, r * 0.5, '#f5f2ea', 6);
      this.needle(cx, cy, hundred, r * 0.8, '#f5f2ea', 3);
      ctx.fillStyle = '#05070a';
      ctx.fillRect(cx - 25, cy + r * 0.22, 50, 17);
      ctx.strokeStyle = '#434a54';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - 25, cy + r * 0.22, 50, 17);
      ctx.fillStyle = '#ffe9c4';
      ctx.font = '600 13px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(Math.max(0, Math.round(altFt))), cx, cy + r * 0.22 + 13);
      this.gaugeLabel(cx, cy, r, 'ALTIMETER FT');
      this.gaugeGlass(cx, cy, r);
    }
    // --- Heading indicator (rotating card)
    {
      const cx = 796, cy = 574, r = 63;
      this.gaugeFace(cx, cy, r);
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      ctx.fillStyle = '#ffe9c4';
      ctx.strokeStyle = '#ffd9a0';
      ctx.font = `600 ${Math.round(r * 0.24)}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let b = 0; b < 360; b += 15) {
        const rel = b - plane.headingDeg;
        const p1 = this.polar(cx, cy, r * 0.97, rel);
        const p2 = this.polar(cx, cy, r * (b % 45 === 0 ? 0.82 : 0.89), rel);
        ctx.lineWidth = b % 45 === 0 ? 2.2 : 1.1;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        if (b % 90 === 0) {
          const np = this.polar(cx, cy, r * 0.6, rel);
          ctx.fillText(names[b], np.x, np.y);
        } else if (b % 30 === 0) {
          const np = this.polar(cx, cy, r * 0.6, rel);
          ctx.fillText(String(b / 10), np.x, np.y);
        }
      }
      ctx.textBaseline = 'alphabetic';
      // Fixed lubber line + aircraft glyph.
      ctx.fillStyle = '#ffb054';
      ctx.beginPath();
      ctx.moveTo(cx, cy - r - 1);
      ctx.lineTo(cx - 6, cy - r + 11);
      ctx.lineTo(cx + 6, cy - r + 11);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffb054';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13);
      ctx.lineTo(cx, cy + 10);
      ctx.moveTo(cx - 12, cy + 4);
      ctx.lineTo(cx + 12, cy + 4);
      ctx.stroke();
      this.gaugeLabel(cx, cy, r, 'HEADING');
      this.gaugeGlass(cx, cy, r);
    }
    // --- Vertical speed (-2000..+2000 fpm)
    {
      const cx = 962, cy = 582, r = 46;
      this.gaugeFace(cx, cy, r);
      this.ticks(cx, cy, r, -130, 130, 8, 2, (i) => String(Math.abs(i - 4) / 2), 0.55);
      const deg = -130 + (clamp(vsi, -2000, 2000) + 2000) / 4000 * 260;
      this.needle(cx, cy, deg, r * 0.76, '#f5f2ea', 2.8);
      this.gaugeLabel(cx, cy, r, 'VERT FT/MIN');
      this.gaugeGlass(cx, cy, r);
    }
    // --- Tachometer / throttle
    {
      const cx = 1088, cy = 582, r = 46;
      this.gaugeFace(cx, cy, r);
      this.ticks(cx, cy, r, -135, 135, 15, 5, (i) => String(i / 5), 0.58);
      ctx.strokeStyle = 'rgba(64,200,110,0.75)';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.88, ((-135 + (1900 / 3000) * 270) - 90) * Math.PI / 180, ((-135 + (2500 / 3000) * 270) - 90) * Math.PI / 180);
      ctx.stroke();
      const rpm = 550 + plane.throttle * 1950 + (plane.speed > 2 ? 120 : 0);
      const deg = -135 + clamp(rpm / 3000, 0, 1) * 270;
      this.needle(cx, cy, deg, r * 0.76, '#f5f2ea', 2.8);
      this.gaugeLabel(cx, cy, r, 'RPM x1000');
      this.gaugeGlass(cx, cy, r);
    }
  }

  drawAnnunciators(state) {
    const ctx = this.ctx;
    const { plane } = state;
    const lamp = (x, label, on, col) => {
      ctx.fillStyle = on ? col : 'rgba(30,32,36,0.9)';
      ctx.fillRect(x, 486, 92, 25);
      ctx.strokeStyle = '#434a54';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, 486, 92, 25);
      ctx.fillStyle = on ? '#14100a' : '#5a5148';
      ctx.font = '700 13px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, x + 46, 503);
    };
    const blink = Math.floor(state.time * 2.4) % 2 === 0;
    lamp(928, 'STALL', plane.stalled && blink, '#ff4444');
    const clearance = plane.y - 1.6 - terrainHeight(plane.x, plane.z);
    lamp(1032, 'LOW ALT', !plane.onGround && clearance < 55, '#ffb054');
  }

  // ---------------------------------------------------------------- HUD
  drawHUD(state) {
    if (state.screen === 'title') return;
    const ctx = this.ctx;
    const { plane, course } = state;
    const kt = Math.round(plane.speed * 1.944);
    const altFt = Math.max(0, Math.round((plane.y - 1.6) * 3.281));
    const hdg = String(Math.round(plane.headingDeg)).padStart(3, '0');
    const guide = course.guide(plane);
    const chip = (x, y, w, lines) => {
      ctx.fillStyle = 'rgba(7,12,17,0.58)';
      ctx.beginPath();
      ctx.roundRect(x, y, w, 52, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,215,255,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#9fd8ff';
      ctx.font = '600 10.5px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(lines[0], x + 12, y + 16);
      ctx.fillStyle = '#eaf6ff';
      ctx.font = '700 21px ui-monospace, Menlo, monospace';
      ctx.fillText(lines[1], x + 12, y + 41);
    };
    chip(18, 58, 208, ['ALTITUDE', `${altFt.toLocaleString('en-US')} FT`]);
    chip(1054, 58, 208, ['SPEED · HEADING', `${kt} KT · ${hdg}°`]);
    // Centre chip: course progress + a steering arrow.
    const nextLabel = course.next < RINGS.length ? `RING ${course.next + 1}/${RINGS.length}` : 'TANJUNG RWY';
    chip(478, 58, 324, ['NEXT', `${nextLabel} · ${Math.round(guide.dist)} M`]);
    ctx.save();
    ctx.translate(776, 84);
    ctx.rotate((guide.rel * Math.PI) / 180);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 3); ctx.lineTo(-7, 8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // Score + clock under the centre chip.
    ctx.fillStyle = 'rgba(7,12,17,0.5)';
    ctx.beginPath();
    ctx.roundRect(508, 118, 264, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#ffe9c4';
    ctx.font = '700 16px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    const mm = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
    const ss = String(Math.floor(state.elapsed % 60)).padStart(2, '0');
    ctx.fillText(`SCORE ${course.score}   ·   ${mm}:${ss}`, 640, 139);
    // Ring celebration toast.
    if (course.flash > 0) {
      ctx.globalAlpha = clamp(course.flash, 0, 1);
      ctx.fillStyle = '#ffd166';
      ctx.font = '800 40px Georgia, serif';
      ctx.fillText('RING CLEAR!', 640, 210);
      ctx.globalAlpha = 1;
    }
    if (state.toast && state.toastT > 0) {
      ctx.globalAlpha = clamp(state.toastT, 0, 1);
      ctx.fillStyle = '#eaf6ff';
      ctx.font = '700 24px ui-monospace, Menlo, monospace';
      ctx.fillText(state.toast, 640, 246);
      ctx.globalAlpha = 1;
    }
    if (plane.stalled && state.screen === 'flying') {
      ctx.fillStyle = `rgba(255,68,68,${0.65 + 0.35 * Math.sin(state.time * 10)})`;
      ctx.font = '800 30px ui-monospace, Menlo, monospace';
      ctx.fillText('STALL — NOSE DOWN', 640, 300);
    }
  }

  // ------------------------------------------------------------ overlays
  panel(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(9,13,20,0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,190,100,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  drawOverlays(state) {
    const ctx = this.ctx;
    const { screen } = state;
    if (screen === 'flying') return;
    ctx.textAlign = 'center';
    if (screen === 'title') {
      ctx.fillStyle = 'rgba(8,10,18,0.38)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      this.panel(290, 96, 700, 430);
      ctx.fillStyle = '#ffd98a';
      ctx.font = '700 63px Georgia, "Times New Roman", serif';
      ctx.fillText('KIRANA SKIES', 640, 196);
      ctx.fillStyle = '#eaf6ff';
      ctx.font = '600 21px Georgia, serif';
      ctx.fillText('— Archipelago Courier —', 640, 234);
      ctx.fillStyle = '#c8d6e2';
      ctx.font = '16.5px system-ui, sans-serif';
      ctx.fillText('Golden hour over the Kirana islands. Take off, thread the six', 640, 282);
      ctx.fillText('golden rings, and put her down gently at Tanjung Intl.', 640, 306);
      ctx.fillStyle = '#9fd8ff';
      ctx.font = '600 15.5px ui-monospace, Menlo, monospace';
      ctx.fillText('W / S throttle · ↑ ↓ pitch · ← → roll · or steer by MOUSE', 640, 356);
      ctx.fillText('A / D rudder · B brakes · C camera · P pause', 640, 382);
      ctx.fillStyle = `rgba(255,209,102,${0.7 + 0.3 * Math.sin(state.time * 3)})`;
      ctx.font = '800 22px ui-monospace, Menlo, monospace';
      ctx.fillText('PRESS ENTER OR CLICK TO TAKE OFF', 640, 448);
      ctx.fillStyle = '#8fa5b5';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('Rotate at 50 knots. Mind the volcano. Land below 95 knots, sink under 1,600 ft/min.', 640, 492);
    } else if (screen === 'paused') {
      ctx.fillStyle = 'rgba(8,10,18,0.45)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      this.panel(440, 250, 400, 180);
      ctx.fillStyle = '#ffd98a';
      ctx.font = '700 40px Georgia, serif';
      ctx.fillText('PAUSED', 640, 322);
      ctx.fillStyle = '#c8d6e2';
      ctx.font = '16px system-ui, sans-serif';
      ctx.fillText('Press P to keep flying · R to restart', 640, 372);
    } else if (screen === 'crashed') {
      ctx.fillStyle = 'rgba(40,4,4,0.42)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      this.panel(340, 210, 600, 280);
      ctx.fillStyle = '#ff7a6b';
      ctx.font = '700 46px Georgia, serif';
      ctx.fillText('CRASHED', 640, 292);
      ctx.fillStyle = '#eaf6ff';
      ctx.font = '17px system-ui, sans-serif';
      ctx.fillText(state.crashReason || 'The courier run ends here.', 640, 340);
      ctx.fillStyle = '#c8d6e2';
      ctx.font = '16px ui-monospace, Menlo, monospace';
      ctx.fillText(`Rings ${state.course.passed}/${RINGS.length} · Score ${state.course.score}`, 640, 384);
      ctx.fillStyle = '#ffd166';
      ctx.font = '800 20px ui-monospace, Menlo, monospace';
      ctx.fillText('PRESS R TO FLY AGAIN', 640, 438);
    } else if (screen === 'complete') {
      ctx.fillStyle = 'rgba(6,16,10,0.40)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      this.panel(340, 168, 600, 380);
      ctx.fillStyle = '#9fe8b0';
      ctx.font = '700 40px Georgia, serif';
      ctx.fillText('DELIVERY COMPLETE', 640, 240);
      const r = state.results || {};
      ctx.fillStyle = '#eaf6ff';
      ctx.font = '17.5px ui-monospace, Menlo, monospace';
      const lines = [
        `Rings threaded   ${r.rings ?? 0} / ${RINGS.length}    +${r.ringScore ?? 0}`,
        `Landing          ${r.rating ?? '—'}    +${r.landingBonus ?? 0}`,
        `Time bonus               +${r.timeBonus ?? 0}`,
      ];
      lines.forEach((ln, i) => ctx.fillText(ln, 640, 300 + i * 34));
      ctx.fillStyle = '#ffd166';
      ctx.font = '800 27px ui-monospace, Menlo, monospace';
      ctx.fillText(`TOTAL  ${r.total ?? 0}`, 640, 428);
      ctx.fillStyle = '#c8d6e2';
      ctx.font = '15.5px system-ui, sans-serif';
      ctx.fillText(`The mail reached Tanjung in ${r.timeText ?? ''}. The islands say thanks.`, 640, 472);
      ctx.fillStyle = '#ffd166';
      ctx.font = '800 19px ui-monospace, Menlo, monospace';
      ctx.fillText('PRESS R TO FLY THE RUN AGAIN', 640, 512);
    }
  }
}
