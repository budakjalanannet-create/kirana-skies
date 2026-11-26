// Kirana Skies — world definition: a golden-hour tropical archipelago.
// Coordinates are metres: +x east, +z south, +y up. Heading 0 is north (-z),
// increasing clockwise (90 = east). Everything is generated from the seeded
// tables below, so the world is identical on every visit and needs no assets.

/** Deterministic RNG (mulberry32) so palms, town and clouds never move. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ISLANDS = [
  { x: 0, z: 2950, r: 1500, peak: 40, cone: 0 },       // Kirana — home island (field on its north shore)
  { x: -2900, z: -2100, r: 1050, peak: 335, cone: 1 }, // Gunung Api — the volcano
  { x: 2600, z: -3750, r: 1400, peak: 44, cone: 0 },   // Tanjung — destination (field on its NW shore)
  { x: 2900, z: 300, r: 1050, peak: 62, cone: 0 },     // Kota — harbour town island
  { x: -1200, z: -600, r: 430, peak: 26, cone: 0 },
  { x: 900, z: -1600, r: 340, peak: 17, cone: 0 },
  { x: -3600, z: 900, r: 540, peak: 30, cone: 0 },
  { x: 3600, z: -1900, r: 390, peak: 21, cone: 0 },
  { x: -600, z: 3400, r: 600, peak: 34, cone: 0 },
];

export const VOLCANO = { x: -2900, z: -2100, r: 1050, peak: 335, craterY: 266 };

export const RUNWAYS = [
  { name: 'Kirana Field', x: 0, z: 2050, headingDeg: 0, length: 950, width: 34, elev: 10 },
  { name: 'Tanjung Intl', x: 2050, z: -3250, headingDeg: 40, length: 1050, width: 36, elev: 12 },
];

/** The courier course: glowing rings from Kirana Field to Tanjung Intl. */
export const RINGS = [
  { x: 0, z: 900, y: 130, headingDeg: 0 },
  { x: -350, z: -350, y: 195, headingDeg: -18 },
  { x: -1500, z: -1300, y: 245, headingDeg: -42 },
  { x: -300, z: -2100, y: 235, headingDeg: 35 },
  { x: 900, z: -2650, y: 185, headingDeg: 55 },
  { x: 1650, z: -2950, y: 135, headingDeg: 45 },
];
export const RING_RADIUS = 26;

/** Point in a runway's own frame: u along the strip (landing direction), v across. */
export function runwayFrame(rwy, x, z) {
  const h = (rwy.headingDeg * Math.PI) / 180;
  const fx = Math.sin(h), fz = -Math.cos(h); // landing/takeoff direction
  const rx = Math.cos(h), rz = Math.sin(h);  // right of direction
  const dx = x - rwy.x, dz = z - rwy.z;
  return { u: dx * fx + dz * fz, v: dx * rx + dz * rz };
}

function islandHeight(isl, x, z) {
  const dx = x - isl.x, dz = z - isl.z;
  const t = Math.sqrt(dx * dx + dz * dz) / isl.r;
  if (t >= 1) return 0;
  let h;
  if (isl.cone) {
    h = isl.peak * Math.pow(1 - t, 1.25);
    if (t < 0.15) h -= isl.peak * 0.20 * (1 - t / 0.15); // crater bowl
  } else {
    const b = 1 - t * t;
    h = isl.peak * b * b * (0.55 + 0.45 * b);
  }
  return h;
}

/** Terrain height in metres (negative under the sea). Runways are flattened in. */
export function terrainHeight(x, z) {
  let land = 0;
  let minT = Infinity;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const t = Math.sqrt(dx * dx + dz * dz) / isl.r;
    if (t < minT) minT = t;
    const h = islandHeight(isl, x, z);
    if (h > land) land = h;
  }
  let h;
  if (land > 0.01) {
    // Rolling interior detail, kept gentle so fields stay landable-looking.
    const n = Math.sin(x * 0.011 + 1.7) * Math.sin(z * 0.009 - 0.6) * 3.5
      + Math.sin(x * 0.0031) * Math.sin(z * 0.0027) * 6.0;
    h = land + n * Math.min(1, land / 45);
  } else {
    const tt = Math.min(1, Math.max(0, (minT - 1) / 1.05));
    h = -13 * tt;
  }
  // Flatten the ground under each runway strip (with a soft shoulder).
  for (const rwy of RUNWAYS) {
    const { u, v } = runwayFrame(rwy, x, z);
    const outU = Math.abs(u) - rwy.length / 2;
    const outV = Math.abs(v) - rwy.width / 2;
    const outside = Math.max(outU, outV);
    if (outside < 80) {
      let w = outside <= 0 ? 1 : 1 - outside / 80;
      w = w * w * (3 - 2 * w);
      h = h * (1 - w) + rwy.elev * w;
    }
  }
  return h;
}

/** Boxes: harbour town, airport buildings, hangars. Windows lit at dusk. */
export const BUILDINGS = [];
{
  const rand = rng(1234);
  // Kota harbour town — a grid of warm little blocks on the west shore.
  for (let gx = 0; gx < 6; gx++) {
    for (let gz = 0; gz < 5; gz++) {
      if (rand() < 0.22) continue;
      const x = 2330 + gx * 62 + (rand() - 0.5) * 22;
      const z = 60 + gz * 66 + (rand() - 0.5) * 22;
      if (terrainHeight(x, z) < 3) continue;
      BUILDINGS.push({
        x, z, w: 26 + rand() * 16, d: 26 + rand() * 16,
        h: 11 + rand() * rand() * 30, rot: (rand() - 0.5) * 0.3,
        town: true, seed: rand() * 1000,
      });
    }
  }
  // A fishing village on Kirana's east shore — more lit windows at dusk.
  for (let gx = 0; gx < 4; gx++) {
    for (let gz = 0; gz < 3; gz++) {
      if (rand() < 0.25) continue;
      const x = 640 + gx * 64 + (rand() - 0.5) * 20;
      const z = 2720 + gz * 68 + (rand() - 0.5) * 20;
      if (terrainHeight(x, z) < 3) continue;
      BUILDINGS.push({
        x, z, w: 20 + rand() * 12, d: 20 + rand() * 12,
        h: 8 + rand() * rand() * 12, rot: (rand() - 0.5) * 0.4,
        town: true, seed: rand() * 1000,
      });
    }
  }
  // Airport furniture: hangars, a terminal and a tower at each field.
  const airport = (rwy, side) => {
    const h = (rwy.headingDeg * Math.PI) / 180;
    const rx = Math.cos(h), rz = Math.sin(h);
    const bx = rwy.x + rx * side * 85, bz = rwy.z + rz * side * 85;
    BUILDINGS.push({ x: bx, z: bz, w: 54, d: 30, h: 13, rot: h, town: false, seed: 7 });
    BUILDINGS.push({ x: bx + rx * 66, z: bz + rz * 66, w: 30, d: 24, h: 10, rot: h, town: false, seed: 8 });
    BUILDINGS.push({ x: bx - rx * 58, z: bz - rz * 58, w: 12, d: 12, h: 30, rot: h, town: false, seed: 9, tower: true });
  };
  airport(RUNWAYS[0], 1);
  airport(RUNWAYS[1], -1);
}

export const LIGHTHOUSE = { x: 1925, z: 330, height: 46 };

/** Palm trees scattered over the low island slopes. */
export const PALMS = [];
{
  const rand = rng(777);
  let guard = 0;
  while (PALMS.length < 195 && guard++ < 6000) {
    const isl = ISLANDS[Math.floor(rand() * ISLANDS.length)];
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * isl.r * 0.92;
    const x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d;
    const h = terrainHeight(x, z);
    if (h < 2.5 || h > 30) continue;
    PALMS.push({ x, z, h, s: 0.8 + rand() * 0.5, lean: (rand() - 0.5) * 0.35, seed: rand() * 10 });
  }
}

/** Slow drifting cloud billboards. */
export const CLOUDS = [];
{
  const rand = rng(4242);
  for (let i = 0; i < 42; i++) {
    CLOUDS.push({
      x: -5200 + rand() * 10400, z: -5600 + rand() * 10400,
      y: 400 + rand() * 230, r: 130 + rand() * 170, seed: rand() * 10,
    });
  }
}

/** Shoreline rocks — jagged little islets and boulders at the water's edge. */
export const ROCKS = [];
{
  const rand = rng(31337);
  let guard = 0;
  while (ROCKS.length < 64 && guard++ < 3000) {
    const isl = ISLANDS[Math.floor(rand() * ISLANDS.length)];
    const a = rand() * Math.PI * 2, d = isl.r * (0.96 + rand() * 0.12);
    const x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d;
    if (terrainHeight(x, z) > 2.5) continue;
    ROCKS.push({ x, z, s: 2.5 + rand() * 6.5, seed: rand() * 10 });
  }
}

/** Small boats riding at anchor off the harbour and the home shore. */
export const BOATS = [
  { x: 1720, z: 480, hdg: 0.6, sail: true, seed: 1.7 },
  { x: 1600, z: 60, hdg: 2.4, sail: true, seed: 4.2 },
  { x: 520, z: 1330, hdg: -0.8, sail: false, seed: 8.9 },
];

/** The low evening sun: azimuth 297°, elevation ~9° — true golden hour. */
export const SUN = (() => {
  const az = (297 * Math.PI) / 180, el = (9 * Math.PI) / 180;
  return {
    dir: { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: -Math.cos(az) * Math.cos(el) },
  };
})();

export const WORLD = { islands: ISLANDS };
