/* COMET RUSH — a tiny neon arcade survival shooter.
   One prompt, one file, no assets: canvas + WebAudio synth only.
   Move with arrows / A D / mouse, hold SPACE (or click) to shoot,
   X drops a bomb. Survive the meteors, chain kills for combo,
   grab power-ups, clear waves. 3 lives. P pauses, M mutes.
   Deterministic: all gameplay randomness comes from a seeded
   mulberry32 RNG (?seed=N). ?demo=1 runs an autopilot that plays
   the game by itself — handy for recordings and screenshots.
   ?startwave=N starts at wave N (default 1) — for recordings only.
   ?shot=title|play|over presets a scene for stills. */
'use strict';

(function () {
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;

  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '7', 10) || 7;
  var demoMode = params.get('demo') === '1';
  var shotMode = params.get('shot') || '';
  // start wave for recordings (?startwave=N); normal play always starts at 1
  var startWaveN = Math.max(1, Math.min(10, parseInt(params.get('startwave') || '1', 10) || 1));

  /* ---------- seeded RNG: the only source of randomness ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rng = mulberry32(seed);
  function rand(a, b) { return a + rng() * (b - a); }
  function randi(a, b) { return Math.floor(rand(a, b + 1)); }
  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

  /* ---------- audio: tiny synth, no files ---------- */
  var audioCtx = null, muted = false;
  function audio() {
    if (muted) return null;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }
  function beep(freq, dur, type, vol, slide) {
    var ac = audio(); if (!ac) return;
    try {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, ac.currentTime);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), ac.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.06, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + dur);
    } catch (e) { /* audio is best-effort */ }
  }
  var sfx = {
    shoot: function () { beep(720, 0.07, 'square', 0.035, 320); },
    boom: function () { beep(160, 0.28, 'sawtooth', 0.09, 40); },
    hit: function () { beep(90, 0.4, 'sawtooth', 0.12, 30); },
    power: function () { beep(520, 0.12, 'sine', 0.08, 1040); },
    wave: function () { beep(440, 0.14, 'triangle', 0.08, 880); },
    bomb: function () { beep(60, 0.6, 'sawtooth', 0.14, 24); }
  };

  /* ---------- state ---------- */
  var state = 'title'; // title | playing | paused | over
  var score = 0, best = 0, wave = 1, lives = 3, bombs = 2;
  var combo = 0, comboTimer = 0, comboBest = 0;
  var kills = 0, shotsFired = 0, shotsHit = 0;
  var waveKills = 0, waveTarget = 0, spawnTimer = 0, spawnGap = 1.1;
  var shake = 0, flash = 0, time = 0, titleT = 0;
  var weapon = 'single', weaponTimer = 0; // single | spread | rapid
  var shield = false, invuln = 0, fireCooldown = 0;
  var gameOverAt = 0;
  try { best = parseInt(localStorage.getItem('comet-rush-best') || '0', 10) || 0; } catch (e) { best = 0; }

  var player = { x: W / 2, y: H - 70, r: 16, speed: 340, alive: true };
  var bullets = [], meteors = [], particles = [], powerups = [], popups = [];
  var stars = [];
  for (var i = 0; i < 110; i++) {
    stars.push({ x: rand(0, W), y: rand(0, H), z: rand(0.25, 1), s: rand(0.6, 2.1) });
  }

  /* ---------- input ---------- */
  var keys = {};
  var mouse = { x: W / 2, down: false, active: false };
  addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].indexOf(e.key) >= 0) e.preventDefault();
    keys[e.key.toLowerCase()] = true;
    if (e.key === 'Enter' || e.key === ' ') {
      if (state === 'title' || state === 'over') startGame();
    }
    if (e.key.toLowerCase() === 'p' && (state === 'playing' || state === 'paused')) {
      state = state === 'playing' ? 'paused' : 'playing';
    }
    if (e.key.toLowerCase() === 'm') muted = !muted;
    if (e.key.toLowerCase() === 'x' && state === 'playing') dropBomb();
    if (e.key.toLowerCase() === 't' && state === 'over') state = 'title';
  });
  addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('mousemove', function (e) {
    var r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) * (W / r.width);
    mouse.active = true;
  });
  canvas.addEventListener('mousedown', function () { mouse.down = true; });
  addEventListener('mouseup', function () { mouse.down = false; });
  canvas.addEventListener('click', function () {
    if (state === 'title' || state === 'over') startGame();
  });

  /* ---------- helpers ---------- */
  function addPopup(x, y, text, color) {
    popups.push({ x: x, y: y, text: text, color: color || '#fff', life: 0.9, max: 0.9 });
  }
  function burst(x, y, color, n, speed) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), sp = rand(speed * 0.3, speed);
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.3, 0.8), max: 0.8, color: color, r: rand(1.5, 3.5) });
    }
  }
  function mult() { return 1 + Math.min(combo, 24) * 0.1; }
  function award(x, y, base, label) {
    var pts = Math.round(base * mult());
    score += pts;
    addPopup(x, y, '+' + pts + (combo >= 3 ? '  x' + mult().toFixed(1) : ''), '#ffd94a');
    if (label) addPopup(x, y - 18, label, '#9fe8ff');
  }

  function startGame() {
    score = 0; wave = startWaveN; lives = 3; bombs = 2;
    combo = 0; comboTimer = 0; comboBest = 0;
    kills = 0; shotsFired = 0; shotsHit = 0;
    weapon = 'single'; weaponTimer = 0; shield = false; invuln = 0;
    nextLifeAt = 20000;
    bullets = []; meteors = []; particles = []; powerups = []; popups = [];
    player.x = W / 2; player.alive = true;
    startWave(startWaveN);
    state = 'playing';
    sfx.wave();
  }

  function startWave(n) {
    wave = n;
    waveKills = 0;
    waveTarget = 6 + n * 3;
    spawnGap = Math.max(0.3, 0.9 - n * 0.07);
    spawnTimer = 0.4;
    addPopup(W / 2, H / 2 - 40, 'WAVE ' + n, '#7df9ff');
    if (n > 1) sfx.wave();
  }

  function spawnMeteor() {
    var big = rng() < 0.16;
    var r = big ? rand(30, 42) : rand(13, 26);
    var m = {
      x: rand(30, W - 30), y: -r - 10, r: r,
      vy: rand(70, 130) + wave * 12,
      vx: rand(-40, 40),
      rot: rand(0, Math.PI * 2), vr: rand(-1.2, 1.2),
      hp: big ? 3 : 1, big: big,
      verts: [], hue: pick(['#ff9a5c', '#ff6b81', '#c9a7ff', '#7df9ff'])
    };
    for (var i = 0; i < 9; i++) m.verts.push(rand(0.75, 1.15));
    meteors.push(m);
  }

  function maybeDrop(x, y) {
    if (rng() < 0.09) {
      var kind = pick(['S', 'R', 'H', 'B']);
      powerups.push({ x: x, y: y, vy: 70, kind: kind, t: 0 });
    }
  }

  function fireBullet() {
    if (fireCooldown > 0) return;
    fireCooldown = weapon === 'rapid' ? 0.09 : 0.16;
    shotsFired++;
    var bx = player.x, by = player.y - 20;
    if (weapon === 'spread') {
      bullets.push({ x: bx, y: by, vx: -90, vy: -520, r: 4 });
      bullets.push({ x: bx, y: by, vx: 0, vy: -560, r: 4 });
      bullets.push({ x: bx, y: by, vx: 90, vy: -520, r: 4 });
    } else {
      bullets.push({ x: bx, y: by, vx: 0, vy: -560, r: 4 });
    }
    sfx.shoot();
  }

  function dropBomb() {
    if (bombs <= 0 || state !== 'playing') return;
    bombs--;
    flash = 0.5; shake = 14;
    sfx.bomb();
    for (var i = meteors.length - 1; i >= 0; i--) {
      var m = meteors[i];
      burst(m.x, m.y, '#ffd94a', 10, 220);
      award(m.x, m.y, m.big ? 150 : 50, null);
      kills++; waveKills++;
      meteors.splice(i, 1);
    }
    addPopup(player.x, player.y - 60, 'BOMB!', '#ffd94a');
    if (waveKills >= waveTarget) startWave(wave + 1);
  }

  function loseLife() {
    if (invuln > 0 || shield) {
      if (shield) {
        shield = false;
        invuln = 1.5;
        addPopup(player.x, player.y - 40, 'SHIELD DOWN', '#7df9ff');
        sfx.hit();
      }
      return;
    }
    lives--;
    shake = 16; flash = 0.45;
    burst(player.x, player.y, '#ff5c7a', 26, 260);
    sfx.hit();
    combo = 0; comboTimer = 0;
    if (lives <= 0) {
      state = 'over';
      gameOverAt = time;
      if (score > best) {
        best = score;
        try { localStorage.setItem('comet-rush-best', String(best)); } catch (e) {}
      }
    } else {
      invuln = 2;
      player.x = W / 2;
    }
  }

  /* ---------- autopilot (demo mode): steers + shoots ---------- */
  function autopilot(dt) {
    var danger = null, dangerScore = -1;
    for (var i = 0; i < meteors.length; i++) {
      var m = meteors[i];
      var d = (m.y - player.y) / 400 + Math.abs(m.x - player.x) / 900;
      var s = 1 - d;
      if (m.y > player.y - 260 && m.y < player.y + 60 && s > dangerScore) { danger = m; dangerScore = s; }
    }
    var target = W / 2;
    if (danger) {
      var edge = danger.x + (danger.x < player.x ? -(danger.r + 46) : (danger.r + 46));
      target = Math.max(30, Math.min(W - 30, edge));
    } else {
      var nearest = null, ny = 1e9;
      for (var j = 0; j < meteors.length; j++) {
        if (meteors[j].y < ny) { ny = meteors[j].y; nearest = meteors[j]; }
      }
      if (nearest) target = Math.max(30, Math.min(W - 30, nearest.x));
    }
    var dx = target - player.x;
    player.x += Math.max(-player.speed * dt, Math.min(player.speed * dt, dx));
    fireBullet();
  }

  /* ---------- update ---------- */
  function update(dt) {
    time += dt;
    if (state === 'title') { titleT += dt; return; }
    if (state === 'paused' || state === 'over') return;

    // stars drift
    for (var s = 0; s < stars.length; s++) {
      stars[s].y += 26 * stars[s].z * dt;
      if (stars[s].y > H) { stars[s].y = -2; stars[s].x = rand(0, W); }
    }

    // player movement
    var move = 0;
    if (keys['arrowleft'] || keys['a']) move -= 1;
    if (keys['arrowright'] || keys['d']) move += 1;
    if (demoMode) { autopilot(dt); }
    else if (mouse.active && Math.abs(mouse.x - player.x) > 4) {
      player.x += Math.max(-player.speed * dt, Math.min(player.speed * dt, mouse.x - player.x));
    } else {
      player.x += move * player.speed * dt;
    }
    player.x = Math.max(24, Math.min(W - 24, player.x));

    if (keys[' '] || keys['z'] || mouse.down) fireBullet();
    if (fireCooldown > 0) fireCooldown -= dt;
    if (weaponTimer > 0) {
      weaponTimer -= dt;
      if (weaponTimer <= 0) weapon = 'single';
    }
    if (invuln > 0) invuln -= dt;
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 0;
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 30);
    if (flash > 0) flash = Math.max(0, flash - dt);

    // spawning
    if (waveKills < waveTarget) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnMeteor();
        spawnTimer = spawnGap * rand(0.7, 1.3);
      }
    }

    // bullets
    for (var i = bullets.length - 1; i >= 0; i--) {
      var b = bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -12 || b.x < -12 || b.x > W + 12) bullets.splice(i, 1);
    }

    // meteors
    for (var j = meteors.length - 1; j >= 0; j--) {
      var m = meteors[j];
      m.y += m.vy * dt; m.x += m.vx * dt; m.rot += m.vr * dt;
      if (m.x < m.r) { m.x = m.r; m.vx = Math.abs(m.vx); }
      if (m.x > W - m.r) { m.x = W - m.r; m.vx = -Math.abs(m.vx); }
      if (m.y > H + m.r + 20) { meteors.splice(j, 1); continue; }

      // bullet hits
      var dead = false;
      for (var k = bullets.length - 1; k >= 0; k--) {
        var bl = bullets[k];
        var dx = bl.x - m.x, dy = bl.y - m.y;
        if (dx * dx + dy * dy < (m.r + bl.r) * (m.r + bl.r)) {
          bullets.splice(k, 1);
          shotsHit++;
          m.hp--;
          burst(bl.x, bl.y, '#ffe08a', 5, 140);
          if (m.hp <= 0) {
            dead = true;
            combo++; comboTimer = 2.5;
            if (combo > comboBest) comboBest = combo;
            kills++; waveKills++;
            burst(m.x, m.y, m.hue, m.big ? 26 : 14, 240);
            award(m.x, m.y, m.big ? 150 : 50, m.big ? 'BIG ROCK!' : null);
            maybeDrop(m.x, m.y);
            sfx.boom();
            meteors.splice(j, 1);
            if (waveKills >= waveTarget) startWave(wave + 1);
          }
          break;
        }
      }
      if (dead) continue;

      // ship collision
      if (player.alive && invuln <= 0) {
        var pdx = m.x - player.x, pdy = m.y - player.y;
        if (pdx * pdx + pdy * pdy < (m.r + player.r - 6) * (m.r + player.r - 6)) {
          burst(m.x, m.y, m.hue, 16, 240);
          meteors.splice(j, 1);
          loseLife();
          if (state !== 'playing') return;
        }
      }
    }

    // power-ups
    for (var p = powerups.length - 1; p >= 0; p--) {
      var pu = powerups[p];
      pu.y += pu.vy * dt; pu.t += dt;
      if (pu.y > H + 20) { powerups.splice(p, 1); continue; }
      var ddx = pu.x - player.x, ddy = pu.y - player.y;
      if (ddx * ddx + ddy * ddy < 34 * 34) {
        powerups.splice(p, 1);
        sfx.power();
        if (pu.kind === 'S') { weapon = 'spread'; weaponTimer = 9; addPopup(player.x, player.y - 44, 'SPREAD SHOT!', '#ff9de2'); }
        if (pu.kind === 'R') { weapon = 'rapid'; weaponTimer = 9; addPopup(player.x, player.y - 44, 'RAPID FIRE!', '#9fe8ff'); }
        if (pu.kind === 'H') { shield = true; addPopup(player.x, player.y - 44, 'SHIELD UP!', '#7df9ff'); }
        if (pu.kind === 'B') { bombs = Math.min(3, bombs + 1); addPopup(player.x, player.y - 44, '+1 BOMB', '#ffd94a'); }
      }
    }

    // particles & popups
    for (var q = particles.length - 1; q >= 0; q--) {
      var pt = particles[q];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.98; pt.vy *= 0.98;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(q, 1);
    }
    for (var u = popups.length - 1; u >= 0; u--) {
      popups[u].y -= 34 * dt; popups[u].life -= dt;
      if (popups[u].life <= 0) popups.splice(u, 1);
    }

    // (extra-life milestone is handled by the wrapper below)
  }
  var nextLifeAt = 20000;
  var _update = update;
  update = function (dt) {
    _update(dt);
    if (state === 'playing' && score >= nextLifeAt) {
      nextLifeAt += 20000;
      if (lives < 5) {
        lives++;
        addPopup(player.x, player.y - 60, '+1 LIFE!', '#7dffb0');
        sfx.power();
      }
    }
  };

  /* ---------- render ---------- */
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawShip(x, y, scale, alpha) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    var g = ctx.createLinearGradient(0, -18, 0, 14);
    g.addColorStop(0, '#9fe8ff'); g.addColorStop(0.55, '#3f8cff'); g.addColorStop(1, '#7a3cff');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(5, 8); ctx.lineTo(0, 13); ctx.lineTo(-5, 8); ctx.lineTo(-13, 12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#dff6ff';
    ctx.beginPath(); ctx.arc(0, -4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff9d5c';
    var fl = 8 + Math.sin(time * 28) * 4;
    ctx.beginPath(); ctx.moveTo(-4, 13); ctx.lineTo(0, 13 + fl); ctx.lineTo(4, 13); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawMeteor(m) {
    ctx.save();
    ctx.translate(m.x, m.y); ctx.rotate(m.rot);
    ctx.fillStyle = m.big ? '#3a2b4d' : '#2c2140';
    ctx.strokeStyle = m.hue; ctx.lineWidth = 2;
    ctx.beginPath();
    for (var i = 0; i < m.verts.length; i++) {
      var a = (i / m.verts.length) * Math.PI * 2;
      var r = m.r * m.verts[i];
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.arc(-m.r * 0.3, -m.r * 0.3, m.r * 0.28, 0, Math.PI * 2); ctx.fill();
    if (m.big) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('+150', 0, 1);
    }
    ctx.restore();
  }

  function drawHUD() {
    ctx.save();
    // subtle rounded backing bar so HUD text stays readable over meteors
    ctx.fillStyle = 'rgba(5,6,15,0.35)';
    rr(8, 6, W - 16, 100, 10);
    ctx.fill();
    ctx.textBaseline = 'top';
    ctx.font = 'bold 20px "Segoe UI", sans-serif';
    ctx.fillStyle = '#eaf2ff';
    ctx.textAlign = 'left';
    ctx.fillText('SCORE ' + String(score).padStart(6, '0'), 16, 12);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7df9ff';
    ctx.fillText('WAVE ' + wave, W / 2, 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#8fa3d9';
    ctx.fillText('BEST ' + String(best).padStart(6, '0'), W - 16, 12);
    // lives
    for (var i = 0; i < lives; i++) drawShip(28 + i * 30, 52, 0.62, 1);
    // weapon + bombs
    ctx.textAlign = 'left';
    ctx.font = 'bold 14px "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffd94a';
    var wtext = weapon === 'single' ? '' : (weapon === 'spread' ? 'SPREAD ' + Math.ceil(weaponTimer) + 's' : 'RAPID ' + Math.ceil(weaponTimer) + 's');
    if (wtext) ctx.fillText(wtext, 16, 66);
    if (shield) { ctx.fillStyle = '#7df9ff'; ctx.fillText('SHIELD', 16, 86); }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff9de2';
    ctx.fillText('BOMBS ' + bombs + '  (X)', W - 16, 44);
    // combo
    if (combo >= 3) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 26px "Segoe UI", sans-serif';
      ctx.fillStyle = '#ff9de2';
      ctx.fillText('COMBO x' + mult().toFixed(1) + '  (' + combo + ')', W / 2, 48);
    }
    ctx.restore();
  }

  function drawTitle() {
    ctx.save();
    ctx.textAlign = 'center';
    var bob = Math.sin(titleT * 1.6) * 8;
    ctx.font = 'bold 64px "Segoe UI", sans-serif';
    var g = ctx.createLinearGradient(0, 130, 0, 210);
    g.addColorStop(0, '#9fe8ff'); g.addColorStop(0.5, '#7a3cff'); g.addColorStop(1, '#ff5c7a');
    ctx.fillStyle = g;
    ctx.fillText('COMET RUSH', W / 2, 140 + bob);
    ctx.font = '20px "Segoe UI", sans-serif';
    ctx.fillStyle = '#c9d6ff';
    ctx.fillText('a tiny browser game — built from one prompt', W / 2, 222 + bob);
    drawShip(W / 2, 300 + bob, 1.6, 1);
    ctx.font = '17px "Segoe UI", sans-serif';
    ctx.fillStyle = '#8fa3d9';
    ctx.fillText('← → or mouse to fly  ·  SPACE to shoot  ·  X for bomb', W / 2, 372);
    ctx.fillText('Chain kills for combo  ·  Grab S / R / H / B power-ups', W / 2, 400);
    ctx.fillText('3 lives — don\'t let the rocks touch you', W / 2, 428);
    if (Math.floor(titleT * 2) % 2 === 0) {
      ctx.font = 'bold 22px "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffd94a';
      ctx.fillText('— PRESS ENTER OR CLICK TO LAUNCH —', W / 2, 490);
    }
    if (best > 0) {
      ctx.font = '15px "Segoe UI", sans-serif';
      ctx.fillStyle = '#8fa3d9';
      ctx.fillText('BEST ' + String(best).padStart(6, '0'), W / 2, 528);
    }
    ctx.restore();
  }

  function drawOver() {
    ctx.save();
    ctx.fillStyle = 'rgba(5,6,15,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 52px "Segoe UI", sans-serif';
    ctx.fillStyle = '#ff5c7a';
    ctx.fillText('GAME OVER', W / 2, 150);
    ctx.font = 'bold 30px "Segoe UI", sans-serif';
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText('FINAL  ' + String(score).padStart(6, '0'), W / 2, 232);
    ctx.font = '20px "Segoe UI", sans-serif';
    ctx.fillStyle = '#8fa3d9';
    ctx.fillText('WAVE ' + wave + '   ·   KILLS ' + kills + '   ·   BEST COMBO ' + comboBest, W / 2, 282);
    var acc = shotsFired ? Math.round(100 * shotsHit / shotsFired) : 0;
    ctx.fillText('ACCURACY ' + acc + '%   ·   BEST ' + String(best).padStart(6, '0'), W / 2, 314);
    if (score >= best && score > 0) {
      ctx.font = 'bold 24px "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffd94a';
      ctx.fillText('★ NEW BEST! ★', W / 2, 356);
    }
    if (Math.floor(time * 2) % 2 === 0) {
      ctx.font = 'bold 20px "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffd94a';
      ctx.fillText('ENTER to fly again  ·  T for title', W / 2, 420);
    }
    ctx.restore();
  }

  function drawPaused() {
    ctx.save();
    ctx.fillStyle = 'rgba(5,6,15,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px "Segoe UI", sans-serif';
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText('PAUSED', W / 2, H / 2 - 30);
    ctx.font = '18px "Segoe UI", sans-serif';
    ctx.fillStyle = '#8fa3d9';
    ctx.fillText('press P to resume', W / 2, H / 2 + 24);
    ctx.restore();
  }

  function render() {
    ctx.save();
    // non-RNG jitter: render runs on rAF, so seeded rand() here would
    // corrupt the deterministic ?seed=N gameplay stream
    if (shake > 0) ctx.translate(Math.sin(time * 73) * shake * 0.5, Math.cos(time * 97) * shake * 0.5);
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070a1a'); bg.addColorStop(0.6, '#0b1030'); bg.addColorStop(1, '#160a2e');
    ctx.fillStyle = bg;
    ctx.fillRect(-20, -20, W + 40, H + 40);
    // nebula blobs
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#7a3cff';
    ctx.beginPath(); ctx.arc(150, 120, 130, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff5c7a';
    ctx.beginPath(); ctx.arc(820, 420, 110, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3f8cff';
    ctx.beginPath(); ctx.arc(760, 90, 90, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    // stars
    for (var i = 0; i < stars.length; i++) {
      var st = stars[i];
      ctx.globalAlpha = 0.35 + st.z * 0.6;
      ctx.fillStyle = '#dfe9ff';
      ctx.fillRect(st.x, st.y, st.s, st.s);
    }
    ctx.globalAlpha = 1;

    if (state !== 'title') {
      // danger line
      ctx.strokeStyle = 'rgba(255,92,122,0.25)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.beginPath(); ctx.moveTo(0, H - 30); ctx.lineTo(W, H - 30); ctx.stroke();
      ctx.setLineDash([]);
    }

    for (var p = 0; p < powerups.length; p++) {
      var pu = powerups[p];
      ctx.save();
      ctx.translate(pu.x, pu.y);
      var bobY = Math.sin(pu.t * 5) * 3;
      ctx.translate(0, bobY);
      ctx.fillStyle = pu.kind === 'S' ? '#ff9de2' : pu.kind === 'R' ? '#9fe8ff' : pu.kind === 'H' ? '#7df9ff' : '#ffd94a';
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1030';
      ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(pu.kind, 0, 1);
      ctx.restore();
    }

    for (var m = 0; m < meteors.length; m++) drawMeteor(meteors[m]);

    for (var b = 0; b < bullets.length; b++) {
      var bl = bullets[b];
      ctx.fillStyle = '#ffe08a';
      ctx.beginPath(); ctx.arc(bl.x, bl.y, bl.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,224,138,0.35)';
      ctx.beginPath(); ctx.arc(bl.x, bl.y + 7, bl.r * 1.8, 0, Math.PI * 2); ctx.fill();
    }

    if (state !== 'title' && player.alive) {
      if (shield) {
        ctx.strokeStyle = 'rgba(125,249,255,0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(player.x, player.y, 28 + Math.sin(time * 6) * 2, 0, Math.PI * 2); ctx.stroke();
      }
      var blink = invuln > 0 && Math.floor(time * 12) % 2 === 0;
      drawShip(player.x, player.y, 1, blink ? 0.35 : 1);
    }

    for (var q = 0; q < particles.length; q++) {
      var pt = particles[q];
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (var u = 0; u < popups.length; u++) {
      var pp = popups[u];
      ctx.globalAlpha = Math.max(0, pp.life / pp.max);
      ctx.font = 'bold 17px "Segoe UI", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;

    if (state === 'title') drawTitle();
    else drawHUD();
    if (state === 'over') drawOver();
    if (state === 'paused') drawPaused();
    if (flash > 0) {
      ctx.fillStyle = 'rgba(255,80,110,' + (flash * 0.5) + ')';
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    ctx.restore();
  }

  /* ---------- shot presets (stills) ---------- */
  function applyShot() {
    if (shotMode === 'title') { state = 'title'; titleT = 1.2; return; }
    if (shotMode === 'play' || shotMode === 'over') {
      startGame();
      // fast-forward a lively mid-game scene deterministically
      var steps = shotMode === 'play' ? 560 : 900;
      for (var i = 0; i < steps; i++) {
        if (state !== 'playing') break;
        // scripted inputs so the still looks alive
        keys['arrowleft'] = (i % 240) < 120;
        keys['arrowright'] = (i % 240) >= 120;
        keys[' '] = true;
        update(1 / 60);
        if (i % 300 === 150 && bombs > 0 && meteors.length > 6) dropBomb();
      }
      keys[' '] = false; keys['arrowleft'] = false; keys['arrowright'] = false;
      if (shotMode === 'play') {
        // top the scene up so the still reads as busy, not empty
        var guard = 0;
        while (meteors.length < 6 && guard++ < 12) {
          spawnMeteor();
          meteors[meteors.length - 1].y = rand(40, H * 0.55);
        }
        if (combo < 3) { combo = 4; comboTimer = 2.5; }
      }
      if (shotMode === 'over') {
        lives = 1; invuln = 0;
        var m = { x: player.x, y: player.y - 10, r: 20, vy: 0, vx: 0, rot: 0, vr: 0, hp: 1, big: false, verts: [1, 1, 1, 1, 1, 1, 1, 1, 1], hue: '#ff6b81' };
        meteors.push(m);
        update(1 / 60);
      }
    }
  }
  applyShot();
  if (demoMode && state === 'title') startGame();

  /* ---------- main loop: fixed 60 Hz steps ---------- */
  var last = performance.now(), acc = 0;
  function frame(now) {
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    while (acc >= 1 / 60) { update(1 / 60); acc -= 1 / 60; }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // expose a little debug handle for tests / screenshots
  window.__comet = {
    state: function () { return state; },
    score: function () { return score; },
    wave: function () { return wave; },
    lives: function () { return lives; },
    kills: function () { return kills; },
    meteors: function () { return meteors.length; }
  };
})();
