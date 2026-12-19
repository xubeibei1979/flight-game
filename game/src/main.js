/* Aurora Ridge — Ring Run: flight model, input, scoring and game flow.
   Steer with mouse or arrow keys, thread the 12 rings up the valley,
   dead-centre passes build a combo, every ring buys back daylight. */
'use strict';
(() => {
  const { clamp, terrainHeight, rings } = SkyWorld;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot'); // deterministic screenshot poses: cover|cockpit|bank|title

  const START = { x: 0, y: 215, z: -900, heading: 0, speed: 92 };
  const s = {
    mode: 'title', camera: 'chase', time: 0,
    x: START.x, y: START.y, z: START.z, heading: 0, pitch: 0, roll: 0,
    speed: START.speed, boost: false, score: 0, combo: 0, bestCombo: 0, perfects: 0,
    timeLeft: 165, lives: 3, ringIndex: 0, rings, particles: [], popup: null,
    flash: 0, invuln: 0, grade: '—', best: Number(localStorage.getItem('aurora-ridge-best') || 0),
  };
  const keys = {};
  let mouseX = 0, mouseY = 0, mouseSeen = false, lastWarn = 0;

  function reset(toTitle) {
    Object.assign(s, {
      mode: toTitle ? 'title' : 'flying', x: START.x, y: START.y, z: START.z,
      heading: 0, pitch: 0, roll: 0, speed: START.speed, score: 0, combo: 0,
      bestCombo: 0, perfects: 0, timeLeft: 165, lives: 3, ringIndex: 0,
      particles: [], popup: null, flash: 0, invuln: 0,
    });
    rings.forEach(r => { r.passed = false; r.grade = null; });
  }

  function start() { SkyAudio.ensure(); SkyAudio.click(); reset(false); }

  function burst(x, y, z, color, n, spread) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (Math.random() * 0.7 + 0.3) * spread;
      s.particles.push({
        x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7, vz: (Math.random() - 0.5) * v,
        life: 1, size: 1.6, color,
      });
    }
  }

  function passRing(ring) {
    const dist = Math.hypot(s.x - ring.x, s.y - ring.y, s.z - ring.z);
    ring.passed = true;
    let grade, points;
    if (dist < 17) { grade = 'PERFECT'; points = 1200; s.perfects++; }
    else if (dist < 34) { grade = 'GREAT'; points = 800; }
    else { grade = 'GOOD'; points = 500; }
    ring.grade = grade;
    s.combo++; s.bestCombo = Math.max(s.bestCombo, s.combo);
    const total = points * s.combo;
    s.score += total;
    s.timeLeft += 6;
    s.popup = { text: `${grade} +${total.toLocaleString('en-US')}`, sub: `Ring ${s.ringIndex + 1} of ${rings.length} · +6s daylight · combo ×${s.combo}`, t: 1.6 };
    burst(ring.x, ring.y, ring.z, grade === 'PERFECT' ? 'rgba(255,210,62,A)' : 'rgba(125,240,255,A)', 42, 26);
    if (grade === 'PERFECT') SkyAudio.perfect(); else SkyAudio.ring(s.combo);
    s.ringIndex++;
    if (s.ringIndex >= rings.length) finish(true);
  }

  function finish(won) {
    s.mode = won ? 'finished' : 'gameover';
    if (won) {
      s.score += Math.ceil(s.timeLeft) * 25 + s.lives * 500;
      s.grade = s.score >= 16000 ? 'S' : s.score >= 12000 ? 'A' : s.score >= 8000 ? 'B' : 'C';
      SkyAudio.fanfare();
      burst(s.x, s.y + 10, s.z + 120, 'rgba(255,150,90,A)', 70, 34);
    }
    if (s.score > s.best) { s.best = s.score; localStorage.setItem('aurora-ridge-best', String(s.best)); }
  }

  function crash() {
    s.lives--; s.combo = 0; s.flash = 1;
    SkyAudio.crash();
    burst(s.x, s.y, s.z, 'rgba(255,130,70,A)', 55, 30);
    if (s.lives < 0) { finish(false); return; }
    // Respawn on the course line, safely above the valley, facing the next ring.
    const ring = rings[Math.min(s.ringIndex, rings.length - 1)];
    s.x = ring.x; s.z = ring.z - 620; s.y = Math.max(ring.y + 70, terrainHeight(s.x, s.z) + 170);
    s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
    s.pitch = 0; s.roll = 0; s.speed = 92; s.invuln = 3;
    s.popup = { text: 'CRASHED', sub: `${s.lives + 1} ${s.lives === 0 ? 'life' : 'lives'} left — back on the course`, t: 1.8 };
  }

  function update(dt) {
    s.time += dt;
    if (s.popup) s.popup.t -= dt * 0.62;
    s.flash = Math.max(0, s.flash - dt * 1.8);
    // Particles always drift (contrails, bursts), whatever the mode.
    for (const p of s.particles) {
      p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; p.z += (p.vz || 0) * dt;
      p.life -= dt * (p.trail ? 0.55 : 0.8);
    }
    s.particles = s.particles.filter(p => p.life > 0);

    if (s.mode === 'title') { // gentle autopilot behind the title
      s.heading = Math.sin(s.time * 0.11) * 0.16;
      s.roll = Math.cos(s.time * 0.11) * 0.14;
      s.x += Math.sin(s.heading) * 58 * dt;
      s.z += Math.cos(s.heading) * 58 * dt;
      s.y = 255 + Math.sin(s.time * 0.4) * 14;
      if (s.z > 2600) { s.z = -900; s.x = 0; }
      return;
    }
    if (s.mode !== 'flying') return;

    /* --- controls: keys and mouse blend into roll/pitch targets --- */
    let rollIn = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    let pitchIn = (keys.ArrowUp || keys.KeyW ? 1 : 0) - (keys.ArrowDown || keys.KeyS ? 1 : 0);
    if (mouseSeen && !rollIn && !pitchIn) {
      rollIn = clamp(mouseX * 1.7, -1, 1);
      pitchIn = clamp(-mouseY * 1.5, -1, 1);
      if (Math.abs(rollIn) < 0.06) rollIn = 0;
      if (Math.abs(pitchIn) < 0.06) pitchIn = 0;
    }
    s.boost = !!(keys.ShiftLeft || keys.ShiftRight || keys.mouseDown);
    const brake = !!keys.Space;

    const rollTarget = rollIn * 1.02;
    s.roll += (rollTarget - s.roll) * Math.min(1, dt * 3.4);
    s.heading += Math.sin(s.roll) * 0.62 * dt * (92 / Math.max(52, s.speed));
    const pitchTarget = pitchIn * 0.42;
    s.pitch += (pitchTarget - s.pitch) * Math.min(1, dt * 2.6);

    /* --- energy: boost/brake set speed, climbing bleeds it, diving gains it --- */
    const targetSpeed = s.boost ? 168 : brake ? 52 : 98;
    s.speed += (targetSpeed - s.speed) * Math.min(1, dt * (s.boost ? 0.55 : 0.8));
    s.speed -= Math.sin(s.pitch) * 26 * dt;
    s.speed = clamp(s.speed, 34, 185);

    const stallSink = s.speed < 46 ? (46 - s.speed) * 0.55 : 0;
    s.x += Math.sin(s.heading) * Math.cos(s.pitch) * s.speed * dt;
    s.z += Math.cos(s.heading) * Math.cos(s.pitch) * s.speed * dt;
    s.y += (Math.sin(s.pitch) * s.speed - stallSink) * dt;
    s.y = Math.min(s.y, 880);
    if (s.y >= 880) s.pitch = Math.min(s.pitch, 0);

    // Wingtip contrails at speed / in a hard bank.
    if (s.speed > 118 || Math.abs(s.roll) > 0.62) {
      const rx = Math.cos(s.heading), rz = -Math.sin(s.heading);
      for (const side of [-1, 1]) s.particles.push({
        x: s.x + rx * side * 17, y: s.y - 1, z: s.z + rz * side * 17,
        vx: 0, vy: -1.5, vz: 0, life: 0.9, size: 1.15, trail: true, color: 'rgba(255,255,255,A)',
      });
    }

    s.invuln = Math.max(0, s.invuln - dt);
    const ground = terrainHeight(s.x, s.z);
    if (s.y < ground + 9 && s.invuln <= 0) { crash(); return; }
    if ((s.y - ground < 55 || s.speed < 46) && s.time - lastWarn > 1.1) {
      lastWarn = s.time; SkyAudio.warn();
    }

    const ring = rings[s.ringIndex];
    if (ring && Math.hypot(s.x - ring.x, s.y - ring.y, s.z - ring.z) < ring.r * 0.92) passRing(ring);

    s.timeLeft -= dt;
    if (s.timeLeft <= 0) { s.timeLeft = 0; finish(false); }
    SkyAudio.setFlight(s.speed, s.boost);
  }

  /* ---------- input ---------- */
  addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    SkyAudio.ensure();
    if (e.code === 'Enter') {
      if (s.mode === 'title' || s.mode === 'finished' || s.mode === 'gameover') start();
      else if (s.mode === 'paused') s.mode = 'flying';
    }
    if (e.code === 'KeyP' && (s.mode === 'flying' || s.mode === 'paused'))
      s.mode = s.mode === 'flying' ? 'paused' : 'flying';
    if (e.code === 'KeyR' && s.mode !== 'title') start();
    if (e.code === 'KeyC') { s.camera = s.camera === 'chase' ? 'cockpit' : 'chase'; SkyAudio.click(); }
    if (e.code === 'KeyM') SkyAudio.toggleMute();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  canvas.addEventListener('mousemove', e => {
    const r = canvas.getBoundingClientRect();
    mouseX = ((e.clientX - r.left) / r.width) * 2 - 1;
    mouseY = ((e.clientY - r.top) / r.height) * 2 - 1;
    mouseSeen = true;
  });
  canvas.addEventListener('mousedown', () => {
    SkyAudio.ensure();
    if (s.mode === 'title' || s.mode === 'finished' || s.mode === 'gameover') start();
    else keys.mouseDown = true;
  });
  addEventListener('mouseup', () => { keys.mouseDown = false; });

  /* ---------- deterministic screenshot poses (real renders, frozen state) ---------- */
  function poseForShot(name) {
    reset(false);
    s.time = 2.35;
    if (name === 'cover') {          // chase view, banked toward ring 3 over the river
      const ring = rings[2];
      s.ringIndex = 2; rings[0].passed = rings[1].passed = true;
      s.x = ring.x - 120; s.z = ring.z - 560; s.y = ring.y + 26;
      s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
      s.roll = 0.34; s.pitch = -0.03; s.speed = 132; s.boost = true;
      s.score = 4800; s.combo = 3; s.timeLeft = 138;
      s.popup = { text: 'GREAT +2,400', sub: 'Ring 2 of 12 · +6s daylight · combo ×3', t: 1.5 };
    } else if (name === 'cockpit') { // lit panel on final approach to ring 1, runway behind-left
      const ring = rings[0];
      s.camera = 'cockpit';
      s.x = ring.x - 40; s.z = ring.z - 700; s.y = ring.y + 12;
      s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
      s.roll = -0.1; s.pitch = -0.015; s.speed = 104; s.score = 0; s.timeLeft = 158;
    } else if (name === 'bank') {    // steep bank high over the ridge, perfect popup
      const ring = rings[5];
      s.ringIndex = 6; rings.slice(0, 6).forEach(r => r.passed = true);
      const next = rings[6];
      s.x = next.x - 460; s.z = next.z - 760; s.y = next.y + 135;
      s.heading = Math.atan2(next.x - s.x, next.z - s.z) + 0.17;
      s.roll = -0.66; s.pitch = 0.08; s.speed = 151; s.boost = true;
      s.score = 11700; s.combo = 6; s.timeLeft = 96;
      s.popup = { text: 'PERFECT +7,200', sub: 'Ring 6 of 12 · +6s daylight · combo ×6', t: 1.55 };
      burst(ring.x, ring.y, ring.z, 'rgba(255,210,62,A)', 30, 20);
    } else {                          // title over the valley
      reset(true); s.x = -160; s.z = -420; s.y = 268; s.heading = 0.13; s.roll = 0.12; s.speed = 96;
    }
    // A few contrail puffs behind the wings so stills keep their motion.
    const rx = Math.cos(s.heading), rz = -Math.sin(s.heading);
    for (let i = 1; i <= 9; i++) for (const side of [-1, 1]) s.particles.push({
      x: s.x - Math.sin(s.heading) * i * 26 + rx * side * (17 + i * 1.6),
      y: s.y - i * 1.7, z: s.z - Math.cos(s.heading) * i * 26 + rz * side * (17 + i * 1.6),
      vx: 0, vy: 0, vz: 0, life: 1 - i * 0.09, size: 1.1 + i * 0.16, trail: true,
      color: 'rgba(255,255,255,A)',
    });
  }

  if (shot) {
    document.getElementById('hint').style.display = 'none';
    poseForShot(shot);
    SkyRender.draw(ctx, W, H, s);
    document.title = 'Aurora Ridge — ' + shot;
  } else {
    let last = performance.now();
    const frame = now => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      update(dt);
      SkyRender.draw(ctx, W, H, s);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
})();
