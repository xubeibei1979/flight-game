/* Aurora Ridge renderer: software-3D canvas scene — sunset sky, valley terrain
   mesh, river, runway, ring course, trees, houses, clouds, the aircraft in
   chase view (or a lit cockpit), and the full flight HUD. */
'use strict';
const SkyRender = (() => {
  const { clamp, lerp, terrainHeight, valleyX, hash, RUNWAY } = SkyWorld;
  const TAU = Math.PI * 2;

  function mix(c1, c2, t) { // [r,g,b] lerp -> css
    return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
  }
  const FOG = [247, 178, 140]; // sunset haze every distant thing melts into

  function terrainColor(x, z, h, dist) {
    let c;
    const checker = (Math.floor(x / 190) + Math.floor(z / 190)) & 1;
    if (Math.abs(x - valleyX(z)) < 52 && h < 34) c = [46, 128, 196];            // river
    else if (h > 470) c = [246, 238, 244];                                       // snow caps
    else if (h > 350) c = [138, 116, 124];                                       // bare rock
    else if (h > 230) c = checker ? [74, 110, 78] : [62, 98, 70];                // pine slopes
    else if (h > 110) c = checker ? [92, 156, 82] : [78, 142, 74];               // hills
    else c = checker ? [126, 190, 92] : [214, 186, 96];                          // meadow / wheat fields
    const fog = clamp((dist - 500) / 2600, 0, 0.82);
    return mix(c, FOG, fog);
  }

  function draw(ctx, W, H, s) {
    const f = H * 1.14;                                   // focal length, px
    const cx = W / 2, cy = H * 0.52;
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading);   // forward (x,z)
    const rx = Math.cos(s.heading), rz = -Math.sin(s.heading);  // right
    const horizon = H * 0.455 + s.pitch * H * 0.85;
    const cosR = Math.cos(-s.roll), sinR = Math.sin(-s.roll);

    // World point -> screen {x,y,d} or null when behind the camera.
    function project(x, y, z) {
      const dx = x - s.x, dz = z - s.z;
      const d = dx * fx + dz * fz;
      if (d < 6) return null;
      const side = dx * rx + dz * rz;
      let px = cx + (side / d) * f;
      let py = horizon - ((y - s.y) / d) * f;
      const ox = px - cx, oy = py - cy;
      px = cx + ox * cosR - oy * sinR;
      py = cy + ox * sinR + oy * cosR;
      return { x: px, y: py, d };
    }

    /* ---------- sky, sun, clouds ---------- */
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2b3a7d'); sky.addColorStop(0.34, '#6a5aa8');
    sky.addColorStop(0.52, '#e97e63'); sky.addColorStop(0.62, '#f7b267');
    sky.addColorStop(1, '#f9cf8e');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    const sun = project(s.x + fx * 6000 - rx * 2600, s.y + 620, s.z + fz * 6000 - rz * 2600);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 8, sun.x, sun.y, 340);
      glow.addColorStop(0, 'rgba(255,236,180,0.95)'); glow.addColorStop(0.18, 'rgba(255,190,110,0.55)');
      glow.addColorStop(1, 'rgba(255,170,100,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sun.x, sun.y, 340, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 44, 0, TAU); ctx.fill();
    }

    /* ---------- terrain mesh (camera-aligned grid, far rows first) ---------- */
    const rows = [];
    for (let d = 16; d < 3400; d *= 1.115) rows.push(d);
    const COLS = 52, SPREAD = 1.45;
    const grid = rows.map(d => {
      const row = [];
      for (let i = 0; i <= COLS; i++) {
        const side = (i / COLS * 2 - 1) * SPREAD * d;
        const wx = s.x + fx * d + rx * side, wz = s.z + fz * d + rz * side;
        const h = terrainHeight(wx, wz);
        row.push({ p: project(wx, h, wz), wx, wz, h });
      }
      return row;
    });
    for (let r = rows.length - 2; r >= 0; r--) {
      for (let i = 0; i < COLS; i++) {
        const a = grid[r][i], b = grid[r][i + 1], c = grid[r + 1][i + 1], e = grid[r + 1][i];
        if (!a.p || !b.p || !c.p || !e.p) continue;
        const hMid = (a.h + b.h + c.h + e.h) / 4;
        ctx.fillStyle = terrainColor((a.wx + c.wx) / 2, (a.wz + c.wz) / 2, hMid, rows[r]);
        ctx.beginPath();
        ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y);
        ctx.lineTo(c.p.x, c.p.y); ctx.lineTo(e.p.x, e.p.y);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.2; ctx.stroke(); // seal seams
      }
    }

    /* ---------- runway ---------- */
    drawRunway(ctx, project, s);

    /* ---------- scenery: trees, houses, clouds (hashed cells near the plane) ---------- */
    drawScenery(ctx, project, s, f);

    /* ---------- rings ---------- */
    s.rings.forEach((ring, i) => { if (i <= s.ringIndex + 3) drawRing(ctx, project, s, ring, i); });

    /* ---------- particles (contrails, bursts) ---------- */
    for (const p of s.particles) {
      const q = project(p.x, p.y, p.z);
      if (!q) continue;
      const r = clamp(900 / q.d, 1, 14) * (p.size || 1);
      ctx.fillStyle = p.color.replace('A', String(clamp(p.life, 0, 1) * 0.75));
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, TAU); ctx.fill();
    }

    /* ---------- aircraft / cockpit ---------- */
    if (s.camera === 'cockpit') drawCockpit(ctx, W, H, s);
    else drawPlane(ctx, W, H, s);

    /* ---------- HUD + overlays ---------- */
    if (s.mode !== 'title') drawHud(ctx, W, H, s, project);
    if (s.flash > 0) { ctx.fillStyle = `rgba(255,120,60,${s.flash * 0.45})`; ctx.fillRect(0, 0, W, H); }
    const vig = ctx.createRadialGradient(cx, cy, H * 0.42, cx, cy, H * 0.95);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(10,8,30,0.38)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);
    if (s.mode !== 'flying') drawOverlay(ctx, W, H, s);
  }

  function drawRunway(ctx, project, s) {
    const { x, z0, z1, halfWidth } = RUNWAY, y = 23;
    const corners = [[x - halfWidth, z0], [x + halfWidth, z0], [x + halfWidth, z1], [x - halfWidth, z1]]
      .map(([px, pz]) => project(px, y, pz));
    if (corners.some(c => !c)) return;
    ctx.fillStyle = '#33383f';
    ctx.beginPath(); corners.forEach((c, i) => i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y));
    ctx.closePath(); ctx.fill();
    // Centreline dashes + threshold bars + glowing edge lights.
    ctx.fillStyle = '#f4f7fa';
    for (let z = z0 + 30; z < z1 - 20; z += 64) {
      const a = project(x - 2.2, y, z), b = project(x + 2.2, y, z),
            c = project(x + 2.2, y, z + 34), e = project(x - 2.2, y, z + 34);
      if (!a || !b || !c || !e) continue;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(e.x, e.y);
      ctx.closePath(); ctx.fill();
    }
    for (let z = z0; z <= z1; z += 78) for (const side of [-1, 1]) {
      const p = project(x + side * (halfWidth + 5), y + 2, z);
      if (!p) continue;
      ctx.fillStyle = 'rgba(255,214,120,0.95)';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(260 / p.d, 1.2, 5), 0, TAU); ctx.fill();
    }
    // Hangars beside the strip.
    for (const [hx, hz, col] of [[-95, -260, '#8a4b3a'], [-95, -90, '#5d6d7e'], [100, -170, '#7a5c48']]) {
      const base = project(hx, 22, hz); if (!base) continue;
      const w = clamp(5200 / base.d, 2, 90), hgt = w * 0.42;
      ctx.fillStyle = col; ctx.fillRect(base.x - w / 2, base.y - hgt, w, hgt);
      ctx.fillStyle = 'rgba(255,220,160,0.9)';
      ctx.fillRect(base.x - w / 2, base.y - hgt, w, Math.max(1.5, hgt * 0.14));
    }
  }

  function drawScenery(ctx, project, s, f) {
    const items = [];
    const cell = 95, R = 1500;
    const x0 = Math.floor((s.x - R) / cell), x1 = Math.floor((s.x + R) / cell);
    const z0 = Math.floor((s.z - R) / cell), z1 = Math.floor((s.z + R) / cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const h1 = hash(ix, iz);
      if (h1 > 0.52) continue;
      const wx = ix * cell + hash(ix + 40, iz) * cell, wz = iz * cell + hash(ix, iz + 40) * cell;
      const ground = terrainHeight(wx, wz);
      if (ground > 330 || Math.abs(wx - valleyX(wz)) < 60) continue;      // no pines in river/snow
      if (Math.abs(wx) < 90 && wz > RUNWAY.z0 - 60 && wz < RUNWAY.z1 + 60) continue;
      const p = project(wx, ground, wz);
      if (p && p.d < 1700) items.push({ kind: 'tree', p, size: 13 + h1 * 16, tone: h1 });
    }
    const hcell = 300;
    for (let ix = Math.floor((s.x - R) / hcell); ix <= Math.floor((s.x + R) / hcell); ix++)
      for (let iz = Math.floor((s.z - R) / hcell); iz <= Math.floor((s.z + R) / hcell); iz++) {
        if (hash(ix + 777, iz) > 0.2) continue;
        const wx = valleyX(iz * hcell) + (hash(ix, iz + 9) - 0.5) * 520, wz = iz * hcell + hash(ix + 3, iz) * 200;
        const ground = terrainHeight(wx, wz);
        if (ground > 180 || Math.abs(wx - valleyX(wz)) < 75) continue;
        const p = project(wx, ground, wz);
        if (p && p.d < 1600) items.push({ kind: 'house', p, size: 15 + hash(ix, iz) * 10, tone: hash(ix + 5, iz) });
      }
    items.sort((a, b) => b.p.d - a.p.d);
    for (const it of items) {
      const px = it.size * f / it.p.d;
      if (px < 2.2) continue;
      if (it.kind === 'tree') {
        ctx.fillStyle = it.tone > 0.3 ? '#1f5c38' : '#2a7046';
        for (let tier = 0; tier < 3; tier++) {
          const w = px * (0.62 - tier * 0.16), top = it.p.y - px * (0.45 + tier * 0.34);
          ctx.beginPath();
          ctx.moveTo(it.p.x - w / 2, top + px * 0.42); ctx.lineTo(it.p.x + w / 2, top + px * 0.42);
          ctx.lineTo(it.p.x, top); ctx.closePath(); ctx.fill();
        }
      } else {
        const w = px, hgt = px * 0.55;
        ctx.fillStyle = it.tone > 0.5 ? '#f2e3c9' : '#e8cfae';
        ctx.fillRect(it.p.x - w / 2, it.p.y - hgt, w, hgt);
        ctx.fillStyle = '#a34a36';
        ctx.beginPath();
        ctx.moveTo(it.p.x - w * 0.58, it.p.y - hgt); ctx.lineTo(it.p.x + w * 0.58, it.p.y - hgt);
        ctx.lineTo(it.p.x, it.p.y - hgt - px * 0.4); ctx.closePath(); ctx.fill();
        if (px > 14) { ctx.fillStyle = 'rgba(255,205,110,0.95)';
          ctx.fillRect(it.p.x - w * 0.28, it.p.y - hgt * 0.62, w * 0.18, hgt * 0.3);
          ctx.fillRect(it.p.x + w * 0.12, it.p.y - hgt * 0.62, w * 0.18, hgt * 0.3); }
      }
    }
    // Clouds: hashed cells high above the valley, soft sunset puffs.
    const ccell = 760;
    for (let ix = Math.floor((s.x - 3200) / ccell); ix <= Math.floor((s.x + 3200) / ccell); ix++)
      for (let iz = Math.floor((s.z - 3200) / ccell); iz <= Math.floor((s.z + 3200) / ccell); iz++) {
        if (hash(ix + 31, iz + 17) > 0.55) continue;
        const wx = ix * ccell + hash(ix, iz + 2) * ccell, wz = iz * ccell + hash(ix + 2, iz) * ccell;
        const p = project(wx, 600 + hash(ix, iz) * 220, wz);
        if (!p || p.d > 4200) continue;
        const w = clamp(150 * f / p.d, 14, 260);
        ctx.fillStyle = 'rgba(255,224,214,0.82)';
        for (const [ox, oy, r] of [[-0.42, 0.08, 0.34], [0, -0.1, 0.46], [0.44, 0.06, 0.36], [0.12, 0.14, 0.4]]) {
          ctx.beginPath();
          ctx.ellipse(p.x + ox * w, p.y + oy * w, r * w, r * w * 0.42, 0, 0, TAU); ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,170,140,0.35)';
        ctx.beginPath(); ctx.ellipse(p.x, p.y + w * 0.16, w * 0.52, w * 0.13, 0, 0, TAU); ctx.fill();
      }
  }

  function drawRing(ctx, project, s, ring, i) {
    if (ring.passed) return; // cleared rings leave the sky to the ones ahead
    const next = i === s.ringIndex;
    const centre = project(ring.x, ring.y, ring.z);
    if (next) { // beacon pillar so the target reads from far away
      const foot = project(ring.x, terrainHeight(ring.x, ring.z), ring.z);
      if (centre && foot) {
        ctx.strokeStyle = 'rgba(255,205,80,0.35)'; ctx.lineWidth = clamp(1600 / centre.d, 2, 10);
        ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(centre.x, centre.y); ctx.stroke();
      }
    }
    if (!centre || centre.d > 3600) return;
    // Ring plane faces along the course (tangent from the previous ring / runway).
    const prev = i === 0 ? { x: 0, z: 0 } : s.rings[i - 1];
    let tx = ring.x - prev.x, tz = ring.z - prev.z;
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const ux = tz, uz = -tx; // horizontal axis of the ring
    const pulse = next ? 1 + Math.sin(s.time * 4) * 0.035 : 1;
    ctx.beginPath();
    for (let k = 0; k <= 44; k++) {
      const a = k / 44 * TAU, co = Math.cos(a) * ring.r * pulse, si = Math.sin(a) * ring.r * pulse;
      const p = project(ring.x + ux * co, ring.y + si, ring.z + uz * co);
      if (!p) return;
      k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    }
    ctx.closePath();
    const lw = clamp(3400 / centre.d, 2, 30);
    ctx.strokeStyle = ring.passed ? 'rgba(110,255,170,0.5)'
      : next ? 'rgba(255,196,48,0.98)' : 'rgba(90,220,255,0.75)';
    ctx.lineWidth = lw;
    ctx.shadowColor = next ? 'rgba(255,180,40,0.9)' : 'rgba(80,200,255,0.8)';
    ctx.shadowBlur = next ? 26 : 12;
    ctx.stroke(); ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1.2, lw * 0.28); ctx.stroke();
    if (next && centre.d < 2400 && s.mode !== 'title') {
      ctx.fillStyle = 'rgba(255,240,200,0.95)';
      ctx.font = '700 21px "Avenir Next","Segoe UI",sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`RING ${i + 1} · ${Math.round(centre.d)} m`, centre.x, centre.y - ring.r * 820 / centre.d - 16);
    }
  }

  /* ---------- the aircraft, chase view ---------- */
  function drawPlane(ctx, W, H, s) {
    const cx = W / 2, cy = H * 0.625 - s.pitch * H * 0.05;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(s.roll);
    const u = H / 720 * 0.9;
    // Contrail streaks + exhaust glow.
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(side * 150 * u, 26 * u, side * 330 * u, 120 * u);
      grad.addColorStop(0, 'rgba(255,255,255,0.5)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = grad; ctx.lineWidth = 7 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(side * 148 * u, 24 * u);
      ctx.quadraticCurveTo(side * 250 * u, 66 * u, side * 335 * u, 128 * u); ctx.stroke();
    }
    // Main wings (swept, teal with coral tips).
    for (const side of [-1, 1]) {
      const wing = ctx.createLinearGradient(0, 0, side * 240 * u, 0);
      wing.addColorStop(0, '#0e7d8c'); wing.addColorStop(0.78, '#12a5b4'); wing.addColorStop(1, '#ff7a59');
      ctx.fillStyle = wing;
      ctx.beginPath();
      ctx.moveTo(side * 18 * u, -6 * u); ctx.lineTo(side * 238 * u, 44 * u);
      ctx.lineTo(side * 246 * u, 66 * u); ctx.lineTo(side * 30 * u, 40 * u);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(6,40,52,0.55)'; ctx.lineWidth = 2 * u; ctx.stroke();
      // Aileron line + navigation light (red port, green starboard, blinking).
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.moveTo(side * 90 * u, 22 * u); ctx.lineTo(side * 225 * u, 56 * u); ctx.stroke();
      const blink = (s.time % 1.1) < 0.72;
      ctx.fillStyle = side < 0 ? (blink ? '#ff4757' : '#7a2430') : (blink ? '#2ed573' : '#1d6b42');
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = blink ? 16 : 0;
      ctx.beginPath(); ctx.arc(side * 240 * u, 55 * u, 6 * u, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
    }
    // Tailplanes + fin.
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#0e7d8c';
      ctx.beginPath();
      ctx.moveTo(side * 12 * u, 74 * u); ctx.lineTo(side * 96 * u, 102 * u);
      ctx.lineTo(side * 98 * u, 116 * u); ctx.lineTo(side * 16 * u, 96 * u);
      ctx.closePath(); ctx.fill();
    }
    const fin = ctx.createLinearGradient(0, -96 * u, 0, 80 * u);
    fin.addColorStop(0, '#ff7a59'); fin.addColorStop(1, '#e14b4b');
    ctx.fillStyle = fin;
    ctx.beginPath();
    ctx.moveTo(-7 * u, 78 * u); ctx.lineTo(-4 * u, -88 * u); ctx.quadraticCurveTo(0, -102 * u, 6 * u, -88 * u);
    ctx.lineTo(9 * u, 78 * u); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7ea'; ctx.font = `800 ${30 * u}px "Avenir Next",sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText('AR', 1 * u, -38 * u);
    // Fuselage.
    const body = ctx.createLinearGradient(-34 * u, 0, 34 * u, 0);
    body.addColorStop(0, '#0b5e6e'); body.addColorStop(0.38, '#19b8c9');
    body.addColorStop(0.55, '#bff3f7'); body.addColorStop(1, '#0b5e6e');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -118 * u);
    ctx.bezierCurveTo(30 * u, -86 * u, 36 * u, -10 * u, 30 * u, 62 * u);
    ctx.bezierCurveTo(26 * u, 104 * u, 12 * u, 122 * u, 0, 124 * u);
    ctx.bezierCurveTo(-12 * u, 122 * u, -26 * u, 104 * u, -30 * u, 62 * u);
    ctx.bezierCurveTo(-36 * u, -10 * u, -30 * u, -86 * u, 0, -118 * u);
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,40,52,0.5)'; ctx.lineWidth = 2 * u; ctx.stroke();
    // Coral cheatline + canopy glass.
    ctx.fillStyle = '#ff7a59';
    ctx.beginPath(); ctx.ellipse(0, 46 * u, 31 * u, 10 * u, 0, 0, TAU); ctx.fill();
    const glass = ctx.createLinearGradient(0, -104 * u, 0, -30 * u);
    glass.addColorStop(0, '#dff7ff'); glass.addColorStop(0.5, '#57b6d9'); glass.addColorStop(1, '#173a5e');
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.ellipse(0, -66 * u, 17 * u, 40 * u, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-6 * u, -84 * u, 5 * u, 18 * u, -0.25, 0, TAU); ctx.fill();
    // Tail fin blade over the rear fuselage (edge-on from chase view, coral).
    ctx.fillStyle = '#ff6a4d';
    ctx.beginPath();
    ctx.moveTo(-8 * u, 118 * u); ctx.lineTo(-5 * u, 34 * u);
    ctx.quadraticCurveTo(0, 24 * u, 6 * u, 34 * u); ctx.lineTo(9 * u, 118 * u);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,30,20,0.5)'; ctx.lineWidth = 1.6 * u; ctx.stroke();
    // Twin exhausts with boost flame.
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#22303c';
      ctx.beginPath(); ctx.ellipse(side * 15 * u, 118 * u, 9 * u, 7 * u, 0, 0, TAU); ctx.fill();
      const flame = (s.boost ? 46 : 17) * u * (0.85 + Math.sin(s.time * 31 + side) * 0.15);
      const fg = ctx.createLinearGradient(0, 120 * u, 0, 120 * u + flame);
      fg.addColorStop(0, 'rgba(190,240,255,0.95)'); fg.addColorStop(0.4, 'rgba(90,180,255,0.75)');
      fg.addColorStop(1, 'rgba(90,180,255,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(side * 15 * u - 6 * u, 120 * u); ctx.lineTo(side * 15 * u + 6 * u, 120 * u);
      ctx.lineTo(side * 15 * u, 120 * u + flame); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- cockpit view: canopy frame + lit instrument panel ---------- */
  function gauge(ctx, x, y, r, label, drawFace) {
    ctx.fillStyle = '#101826'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(140,220,255,0.8)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r - 4, 0, TAU); ctx.clip(); drawFace(); ctx.restore();
    ctx.fillStyle = '#ffd98a'; ctx.font = `700 ${Math.max(11, r * 0.24)}px "Avenir Next",sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText(label, x, y + r * 0.78);
  }
  function drawCockpit(ctx, W, H, s) {
    const u = H / 720;
    // Canopy frame.
    ctx.strokeStyle = 'rgba(16,24,38,0.92)'; ctx.lineWidth = 30 * u;
    ctx.beginPath(); ctx.moveTo(-10, H * 0.72); ctx.quadraticCurveTo(W * 0.16, H * 0.1, W * 0.5, -14 * u);
    ctx.quadraticCurveTo(W * 0.84, H * 0.1, W + 10, H * 0.72); ctx.stroke();
    ctx.lineWidth = 16 * u;
    ctx.beginPath(); ctx.moveTo(W / 2, -8); ctx.lineTo(W / 2, H * 0.16); ctx.stroke();
    // Glareshield + panel.
    const panel = ctx.createLinearGradient(0, H * 0.68, 0, H);
    panel.addColorStop(0, '#26344a'); panel.addColorStop(0.16, '#141e30'); panel.addColorStop(1, '#0a101d');
    ctx.fillStyle = panel;
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(0, H * 0.82);
    ctx.quadraticCurveTo(W * 0.5, H * 0.66, W, H * 0.82); ctx.lineTo(W, H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,190,90,0.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, H * 0.82);
    ctx.quadraticCurveTo(W * 0.5, H * 0.66, W, H * 0.82); ctx.stroke();
    const gy = H * 0.868, gr = 57 * u;
    // Attitude indicator (rolls/pitches with the aircraft).
    gauge(ctx, W * 0.36, gy, gr, 'ATTITUDE', () => {
      ctx.save(); ctx.translate(W * 0.36, gy); ctx.rotate(-s.roll);
      ctx.fillStyle = '#3d8fd1'; ctx.fillRect(-gr, -gr + s.pitch * 90 * u, gr * 2, gr * 2);
      ctx.fillStyle = '#8a5a34'; ctx.fillRect(-gr, s.pitch * 90 * u, gr * 2, gr * 2);
      ctx.fillStyle = '#fff'; ctx.fillRect(-gr, s.pitch * 90 * u - 1.5, gr * 2, 3);
      ctx.restore();
      ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(W * 0.36 - 34 * u, gy); ctx.lineTo(W * 0.36 - 10 * u, gy);
      ctx.lineTo(W * 0.36, gy + 8 * u); ctx.lineTo(W * 0.36 + 10 * u, gy); ctx.lineTo(W * 0.36 + 34 * u, gy); ctx.stroke();
    });
    // Altimeter + airspeed needles.
    const needle = (x, frac, col) => {
      const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
      ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, gy);
      ctx.lineTo(x + Math.cos(a) * gr * 0.72, gy + Math.sin(a) * gr * 0.72); ctx.stroke();
      ctx.fillStyle = '#eaf6ff'; ctx.beginPath(); ctx.arc(x, gy, 5, 0, TAU); ctx.fill();
    };
    gauge(ctx, W * 0.5, gy, gr, 'ALT · FT', () => {
      ctx.fillStyle = '#0d1626'; ctx.fillRect(W * 0.5 - gr, gy - gr, gr * 2, gr * 2);
      needle(W * 0.5, (s.y * 3.281 % 3000) / 3000, '#7df0ff');
      ctx.fillStyle = '#eaf6ff'; ctx.font = `800 ${24 * u}px "Avenir Next",sans-serif`;
      ctx.textAlign = 'center'; ctx.fillText(String(Math.round(s.y * 3.281)), W * 0.5, gy + 34 * u);
    });
    gauge(ctx, W * 0.64, gy, gr, 'SPEED · KT', () => {
      ctx.fillStyle = '#0d1626'; ctx.fillRect(W * 0.64 - gr, gy - gr, gr * 2, gr * 2);
      needle(W * 0.64, s.speed * 1.944 / 340, '#ffd23e');
      ctx.fillStyle = '#eaf6ff'; ctx.font = `800 ${24 * u}px "Avenir Next",sans-serif`;
      ctx.textAlign = 'center'; ctx.fillText(String(Math.round(s.speed * 1.944)), W * 0.64, gy + 34 * u);
    });
    // Lit annunciators.
    const lamps = [['BOOST', s.boost, '#57b6ff'], ['STALL', s.speed < 46, '#ff4757'],
                   ['GEAR', s.y < 90, '#2ed573'], ['RING', true, '#ffd23e']];
    lamps.forEach(([label, on, col], i) => {
      const x = W * 0.5 + (i - 1.5) * 86 * u, y = H * 0.735;
      ctx.fillStyle = on ? col : 'rgba(60,74,96,0.8)';
      ctx.shadowColor = col; ctx.shadowBlur = on ? 14 : 0;
      ctx.beginPath(); ctx.roundRect(x - 36 * u, y - 13 * u, 72 * u, 26 * u, 6 * u); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = on ? '#10203a' : '#8fa3ba';
      ctx.font = `800 ${14 * u}px "Avenir Next",sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(label, x, y + 5 * u);
    });
    // Reticle.
    ctx.strokeStyle = 'rgba(125,240,255,0.85)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(W / 2, H * 0.47, 30 * u, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2 - 52 * u, H * 0.47); ctx.lineTo(W / 2 - 38 * u, H * 0.47);
    ctx.moveTo(W / 2 + 38 * u, H * 0.47); ctx.lineTo(W / 2 + 52 * u, H * 0.47);
    ctx.stroke();
  }

  /* ---------- HUD ---------- */
  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(8,18,36,0.62)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(140,220,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  function drawHud(ctx, W, H, s, project) {
    const u = H / 720;
    ctx.textBaseline = 'middle';
    // Score (top-left) and time/rings (top-right).
    panel(ctx, 18, 16, 252 * u, 86 * u);
    ctx.textAlign = 'left'; ctx.fillStyle = '#9fd8ff';
    ctx.font = `700 ${15 * u}px "Avenir Next",sans-serif`; ctx.fillText('SCORE', 36, 38 * u);
    ctx.fillStyle = '#ffffff'; ctx.font = `800 ${36 * u}px "Avenir Next",sans-serif`;
    ctx.fillText(s.score.toLocaleString('en-US'), 36, 74 * u);
    if (s.combo > 1) { ctx.fillStyle = '#ffd23e'; ctx.font = `800 ${19 * u}px "Avenir Next",sans-serif`;
      ctx.fillText(`COMBO ×${s.combo}`, 168 * u, 40 * u); }
    panel(ctx, W - 270 * u, 16, 252 * u, 86 * u);
    ctx.textAlign = 'right'; ctx.fillStyle = '#9fd8ff';
    ctx.font = `700 ${15 * u}px "Avenir Next",sans-serif`;
    ctx.fillText(`RINGS ${Math.min(s.ringIndex, s.rings.length)}/${s.rings.length}   ·   LIVES ${'✈'.repeat(Math.max(0, s.lives))}`, W - 36, 38 * u);
    ctx.fillStyle = s.timeLeft < 20 ? '#ff6b6b' : '#ffffff';
    ctx.font = `800 ${36 * u}px "Avenir Next",sans-serif`;
    const mm = Math.floor(Math.max(0, s.timeLeft) / 60), ss = Math.floor(Math.max(0, s.timeLeft) % 60);
    ctx.fillText(`${mm}:${String(ss).padStart(2, '0')}`, W - 36, 74 * u);

    // Compass tape (top-centre): heading in degrees with cardinal points.
    const deg = ((s.heading * 180 / Math.PI) % 360 + 360) % 360;
    panel(ctx, W / 2 - 190 * u, 16, 380 * u, 52 * u);
    ctx.save(); ctx.beginPath(); ctx.roundRect(W / 2 - 190 * u, 16, 380 * u, 52 * u, 12); ctx.clip();
    ctx.textAlign = 'center';
    for (let d = -60; d <= 60; d += 15) {
      const hd = ((Math.round(deg / 15) * 15 + d) % 360 + 360) % 360;
      const x = W / 2 + (Math.round(deg / 15) * 15 + d - deg) * 4.6 * u;
      const label = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[hd];
      ctx.fillStyle = label ? '#ffd98a' : 'rgba(200,230,255,0.75)';
      ctx.font = `700 ${(label ? 19 : 14) * u}px "Avenir Next",sans-serif`;
      if (label || hd % 30 === 0) ctx.fillText(label || String(hd / 10).padStart(2, '0'), x, 40 * u);
    }
    ctx.restore();
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.moveTo(W / 2 - 8 * u, 18); ctx.lineTo(W / 2 + 8 * u, 18); ctx.lineTo(W / 2, 30 * u);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = `800 ${17 * u}px "Avenir Next",sans-serif`;
    ctx.fillText(`${String(Math.round(deg)).padStart(3, '0')}°`, W / 2, 58 * u);

    // Altitude tape (left) and speed tape (right), big enough to read shrunk.
    tape(ctx, 18, H * 0.34, 104 * u, H * 0.34, s.y * 3.281, 500, 'ALT FT', '#7df0ff', u);
    tape(ctx, W - 122 * u, H * 0.34, 104 * u, H * 0.34, s.speed * 1.944, 50, 'SPD KT', '#ffd23e', u);

    // Radar minimap (bottom-right): rings, runway, aircraft.
    const mx = W - 158 * u, my = H - 158 * u, mr = 66 * u;
    ctx.fillStyle = 'rgba(8,24,40,0.66)'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(125,240,255,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = 'rgba(125,240,255,0.22)';
    ctx.beginPath(); ctx.arc(mx, my, mr * 0.55, 0, TAU); ctx.stroke();
    const plot = (x, z, col, r) => {
      const dx = (x - s.x) / 4200, dz = (z - s.z) / 4200;
      const px = mx + clamp(dx, -0.92, 0.92) * mr, py = my - clamp(dz, -0.92, 0.92) * mr;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
    };
    plot(RUNWAY.x, (RUNWAY.z0 + RUNWAY.z1) / 2, '#ffffff', 3.5 * u);
    s.rings.forEach((ring, i) => plot(ring.x, ring.z,
      ring.passed ? '#2ed573' : i === s.ringIndex ? '#ffd23e' : 'rgba(125,240,255,0.8)',
      (i === s.ringIndex ? 5 : 3.4) * u));
    ctx.save(); ctx.translate(mx, my); ctx.rotate(s.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(0, -11 * u); ctx.lineTo(7 * u, 8 * u); ctx.lineTo(0, 4 * u); ctx.lineTo(-7 * u, 8 * u);
    ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#9fd8ff'; ctx.font = `700 ${12 * u}px "Avenir Next",sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText('N', mx, my - mr - 4);

    // Next-ring direction arrow when it is off the nose.
    const ring = s.rings[s.ringIndex];
    if (ring && s.mode === 'flying') {
      const p = project(ring.x, ring.y, ring.z);
      const off = !p || Math.abs(p.x - W / 2) > W * 0.34 || Math.abs(p.y - H * 0.47) > H * 0.3;
      if (off) {
        const bearing = Math.atan2(ring.x - s.x, ring.z - s.z) - s.heading;
        const ax = W / 2 + Math.sin(bearing) * W * 0.36, ay = H * 0.47 - Math.cos(bearing) * H * 0.05;
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(bearing);
        ctx.fillStyle = '#ffd23e'; ctx.shadowColor = 'rgba(255,190,40,0.9)'; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.moveTo(0, -20 * u); ctx.lineTo(13 * u, 12 * u); ctx.lineTo(0, 5 * u); ctx.lineTo(-13 * u, 12 * u);
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
    }

    // Score popup + warnings.
    if (s.popup && s.popup.t > 0) {
      const a = clamp(s.popup.t, 0, 1);
      ctx.globalAlpha = a; ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd23e'; ctx.font = `900 ${52 * u}px "Avenir Next",sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 12;
      ctx.fillText(s.popup.text, W / 2, H * 0.245);
      ctx.fillStyle = '#ffffff'; ctx.font = `700 ${22 * u}px "Avenir Next",sans-serif`;
      ctx.fillText(s.popup.sub, W / 2, H * 0.245 + 42 * u);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    const ground = terrainHeight(s.x, s.z);
    const warn = s.mode === 'flying' && (s.y - ground < 55 ? '⚠ TERRAIN — PULL UP' : s.speed < 46 ? '⚠ STALL' : null);
    if (warn && (s.time % 0.8) < 0.55) {
      ctx.fillStyle = '#ff4757'; ctx.font = `900 ${30 * u}px "Avenir Next",sans-serif`;
      ctx.textAlign = 'center'; ctx.fillText(warn, W / 2, H * 0.2);
    }
    ctx.textBaseline = 'alphabetic';
  }

  function tape(ctx, x, y, w, h, value, step, label, col, u) {
    panel(ctx, x, y, w, h);
    ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.clip();
    ctx.textAlign = 'center';
    const base = Math.round(value / step) * step;
    for (let d = -3; d <= 3; d++) {
      const v = base + d * step;
      if (v < 0) continue;
      const py = y + h / 2 - (v - value) / step * h * 0.19;
      ctx.fillStyle = 'rgba(210,238,255,0.85)';
      ctx.font = `700 ${15 * u}px "Avenir Next",sans-serif`;
      ctx.fillText(v.toLocaleString('en-US'), x + w / 2, py);
      ctx.fillRect(x + 8, py - 1, 14 * u, 2); ctx.fillRect(x + w - 8 - 14 * u, py - 1, 14 * u, 2);
    }
    ctx.restore();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 19 * u, w - 12, 38 * u, 8); ctx.fill();
    ctx.fillStyle = '#0a1a2e'; ctx.font = `900 ${23 * u}px "Avenir Next",sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText(Math.round(value).toLocaleString('en-US'), x + w / 2, y + h / 2 + 1);
    ctx.fillStyle = '#9fd8ff'; ctx.font = `700 ${13 * u}px "Avenir Next",sans-serif`;
    ctx.fillText(label, x + w / 2, y - 12 * u);
  }

  /* ---------- title / pause / finish overlays ---------- */
  function drawOverlay(ctx, W, H, s) {
    const u = H / 720;
    ctx.fillStyle = 'rgba(10,14,36,0.42)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    if (s.mode === 'title') {
      ctx.fillStyle = '#ffd98a'; ctx.font = `700 ${21 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('✈  SUNSET RING RUN OVER THE VALLEY  ✈', W / 2, H * 0.17);
      ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 18;
      ctx.fillStyle = '#ffffff'; ctx.font = `900 ${92 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('AURORA RIDGE', W / 2, H * 0.3);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#bfe9ff'; ctx.font = `600 ${24 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('Thread 12 glowing rings up the river valley before the light runs out.', W / 2, H * 0.375);
      ctx.fillText('Dead-centre passes score PERFECT and build your combo. Rings add time.', W / 2, H * 0.375 + 36 * u);
      panel(ctx, W / 2 - 330 * u, H * 0.47, 660 * u, 128 * u);
      ctx.fillStyle = '#eaf6ff'; ctx.font = `600 ${20 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('Mouse or ← →  steer      ↑ ↓  climb / dive      Shift  boost', W / 2, H * 0.47 + 42 * u);
      ctx.fillText('Space  brake      C  chase / cockpit      P  pause      M  sound', W / 2, H * 0.47 + 80 * u);
      const pulse = 1 + Math.sin(s.time * 3.2) * 0.03;
      ctx.save(); ctx.translate(W / 2, H * 0.735); ctx.scale(pulse, pulse);
      ctx.fillStyle = '#ff7a59'; ctx.beginPath(); ctx.roundRect(-190 * u, -34 * u, 380 * u, 68 * u, 34 * u); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = `900 ${30 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('▶  TAKE OFF', 0, 2); ctx.restore();
      ctx.fillStyle = 'rgba(230,245,255,0.85)'; ctx.font = `600 ${17 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('Press Enter or click to fly · best score ' + s.best.toLocaleString('en-US'), W / 2, H * 0.82);
    } else if (s.mode === 'paused') {
      ctx.fillStyle = '#ffffff'; ctx.font = `900 ${64 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('PAUSED', W / 2, H * 0.44);
      ctx.fillStyle = '#bfe9ff'; ctx.font = `600 ${22 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('P or Enter to resume · R to restart', W / 2, H * 0.53);
    } else { // finished / gameover
      const won = s.mode === 'finished';
      ctx.fillStyle = won ? '#ffd23e' : '#ff8a7a';
      ctx.font = `900 ${72 * u}px "Avenir Next",sans-serif`;
      ctx.fillText(won ? '🏆 COURSE CLEAR!' : 'OUT OF LIGHT', W / 2, H * 0.3);
      panel(ctx, W / 2 - 260 * u, H * 0.37, 520 * u, 196 * u);
      ctx.fillStyle = '#ffffff'; ctx.font = `800 ${34 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('Score  ' + s.score.toLocaleString('en-US'), W / 2, H * 0.37 + 52 * u);
      ctx.font = `600 ${22 * u}px "Avenir Next",sans-serif`; ctx.fillStyle = '#bfe9ff';
      ctx.fillText(`Rings ${s.rings.filter(r => r.passed).length}/${s.rings.length} · Perfect ${s.perfects} · Best combo ×${s.bestCombo}`, W / 2, H * 0.37 + 100 * u);
      ctx.fillText(won ? `Grade ${s.grade} · ${Math.ceil(s.timeLeft)}s of light to spare` : 'The valley keeps its rings tonight.', W / 2, H * 0.37 + 140 * u);
      ctx.fillStyle = '#ffd98a'; ctx.font = `800 ${24 * u}px "Avenir Next",sans-serif`;
      ctx.fillText('Press Enter to fly again', W / 2, H * 0.72);
    }
  }

  return { draw };
})();
