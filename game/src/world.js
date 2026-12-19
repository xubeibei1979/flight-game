/* Aurora Ridge world: deterministic valley terrain, river, runway and ring course.
   Pure functions of (x,z) so the world is endless and identical every run. */
'use strict';
const SkyWorld = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  // The valley (and its river) snakes north; the course follows it.
  const valleyX = z => Math.sin(z * 0.00062) * 460 + Math.sin(z * 0.00021 + 1.7) * 260;

  function hash(ix, iz) { // stable pseudo-random in [0,1) per integer cell
    let n = (ix * 374761393 + iz * 668265263) | 0;
    n = (n ^ (n >> 13)) | 0; n = Math.imul(n, 1274126177);
    return ((n ^ (n >> 16)) >>> 0) / 4294967296;
  }
  function noise(x, z, scale) { // bilinear value noise
    const gx = x / scale, gz = z / scale;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), sx),
                lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), sx), sz);
  }

  const RUNWAY = { x: 0, z0: -520, z1: 260, halfWidth: 34 };

  function terrainHeight(x, z) {
    const dValley = Math.abs(x - valleyX(z));
    const hills = noise(x, z, 620) * 70 + noise(x, z, 210) * 26;
    const ridge = Math.pow(1 - Math.abs(noise(x + 9000, z, 1150) * 2 - 1), 2);
    const mountains = smooth(320, 1250, dValley) * (240 + ridge * 430 + noise(x, z, 480) * 130);
    let h = 26 + hills + mountains;
    // River bed carved along the valley floor.
    const river = smooth(95, 34, dValley);
    h = lerp(h, 14, river * 0.92);
    // Flatten the airfield around the runway.
    const dx = Math.abs(x - RUNWAY.x);
    const dz = z < RUNWAY.z0 ? RUNWAY.z0 - z : z > RUNWAY.z1 ? z - RUNWAY.z1 : 0;
    const flat = smooth(320, 90, Math.hypot(dx, dz));
    return lerp(h, 22, flat);
  }

  // 12 rings up the valley, alternating offsets and heights so each asks a new line.
  const RING_OFFSETS = [0, -150, 170, -60, 230, -240, 90, -180, 260, -90, 140, 0];
  const RING_ALTS    = [215, 265, 190, 330, 240, 390, 205, 315, 255, 420, 285, 230];
  const rings = RING_OFFSETS.map((off, i) => {
    const z = 620 + i * 640;
    return { x: valleyX(z) + off, y: RING_ALTS[i], z, r: 58, passed: false, grade: null };
  });

  // Scenery anchors are derived from the cell hash at draw time (trees, houses, clouds),
  // so nothing needs storing: the renderer asks for cells near the aircraft.
  return { clamp, smooth, lerp, valleyX, hash, noise, terrainHeight, rings, RUNWAY };
})();
