/* Aurelia Skyways — game orchestration.
   Title screen over a golden-hour island, four courses (Coastal Run,
   Canyon Slalom, Sunset City Circuit, Free Flight), three wind settings,
   keyboard + hold-mouse steering, chase and cockpit cameras, ring
   threading scored by accuracy, stall and crash consequences, a judged
   landing and an S/A/B/C grade. ?shot=cover|title|cockpit|canyon stages
   real filled states for deterministic screenshots; ?seed= shifts the
   gust pattern and cloud drift. */
(function () {
  'use strict';
  var AS = window.AS;
  var clamp = AS.clamp, lerp = AS.lerp;

  var params = new URLSearchParams(window.location.search);
  var shot = params.get('shot');
  var seed = parseInt(params.get('seed') || '20261219', 10) || 20261219;

  var glCanvas = document.getElementById('gl');
  var hudCanvas = document.getElementById('hud');
  var renderer = new AS.Renderer(glCanvas);
  if (!renderer) {
    document.getElementById('fallback').hidden = false;
    return;
  }
  var hud = hudCanvas.getContext('2d');
  var audio = new AS.AudioSynth();

  var state = {
    phase: 'title',               /* title | flying | paused | crashed | finished */
    missionIndex: 0,
    difficultyIndex: 1,
    mission: AS.MISSIONS[0],
    difficulty: AS.DIFFICULTIES[1],
    plane: AS.freshPlane(),
    ringIndex: 0,
    score: 0,
    ringScore: 0,
    elapsed: 0,
    clockRunning: false,
    time: seed % 97,
    view: 'chase',
    message: '', subMessage: '', messageUntil: -1,
    marker: null,
    particles: [],
    crashReason: '',
    breakdown: [], grade: 'C',
    landedFinal: false,
    stallBeepAt: 0,
    titleAngle: 0.7
  };
  var camPos = [-1900, 540, 2700];
  var camTarget = [200, 110, 900];
  var camUp = [0, 1, 0];

  function say(message, sub, seconds) {
    state.message = message;
    state.subMessage = sub || '';
    state.messageUntil = state.time + (seconds || 3.4);
  }
  function burst(x, y, z, colors, count, spread) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var up = Math.random() * spread;
      var col = colors[i % colors.length];
      state.particles.push({
        x: x, y: y, z: z,
        vx: Math.cos(a) * spread * (0.4 + Math.random()),
        vy: up, vz: Math.sin(a) * spread * (0.4 + Math.random()),
        life: 0.9 + Math.random() * 0.7,
        r: col[0], g: col[1], b: col[2]
      });
    }
  }

  /* ---------------- course flow ---------------- */
  function startMission(index) {
    state.missionIndex = index;
    state.mission = AS.MISSIONS[index];
    state.difficulty = AS.DIFFICULTIES[state.difficultyIndex];
    state.plane = AS.freshPlane();
    state.ringIndex = 0;
    state.score = 0;
    state.ringScore = 0;
    state.elapsed = 0;
    state.clockRunning = false;
    state.landedFinal = false;
    state.particles = [];
    state.phase = 'flying';
    state.view = 'chase';
    camPos = [state.plane.x - 26, state.plane.y + 12, state.plane.z + 44];
    audio.ensure();
    audio.click();
    if (state.mission.rings.length) {
      say(state.mission.name, 'Shift for full throttle · W to rotate at 85 kt · thread the gold rings', 5);
    } else {
      say('Free Flight', 'Shift for full throttle · W to rotate at 85 kt · land whenever you like', 5);
    }
  }
  function toTitle() {
    state.phase = 'title';
    state.plane = AS.freshPlane();
    state.ringIndex = 0;
    state.score = 0;
    audio.updateFlight(state.plane, false);
  }
  function finishCourse() {
    var plane = state.plane;
    var landing = AS.landingScore(plane.touchedDown);
    var par = [250, 300, 260, 0][state.missionIndex];
    var timeBonus = par ? Math.round(clamp((par - state.elapsed) * 3, 0, 600)) : 0;
    var subtotal = state.ringScore + landing.points + timeBonus;
    state.score = Math.round(subtotal * state.difficulty.mult);
    var maxScore = (state.mission.rings.length * 300 + 600 + 600) * state.difficulty.mult;
    state.grade = state.mission.rings.length ? AS.gradeFor(state.score, maxScore) : 'A';
    state.breakdown = [];
    if (state.mission.rings.length) {
      state.breakdown.push(['Rings threaded (' + state.mission.rings.length + ')',
        String(state.ringScore)]);
      state.breakdown.push(['Time bonus · ' + AS.fmtTime(state.elapsed), String(timeBonus)]);
    } else {
      state.breakdown.push(['Time aloft', AS.fmtTime(state.elapsed)]);
    }
    state.breakdown.push(['Landing — ' + landing.label, String(landing.points)]);
    state.breakdown.push(['Wind multiplier · ' + state.difficulty.name,
      '×' + state.difficulty.mult]);
    state.phase = 'finished';
    audio.fanfare();
    burst(plane.x, plane.y + 6, plane.z,
      [[1, 0.78, 0.24], [0.18, 0.83, 0.77], [1, 0.42, 0.24]], 90, 16);
  }
  function crash(reason) {
    var labels = {
      water: 'You ditched in the sea. Keep the blue side down and the speed up.',
      hard: 'That arrival was far too hard — flare gently just above the runway.',
      wingtip: 'A wingtip dug in. Level the wings before touchdown.',
      fast: 'Too fast to land. Throttle back, flaps down, aim for 75 knots.',
      tower: 'You clipped a city tower. The rings are the only gates worth threading.'
    };
    state.crashReason = labels[reason] || labels.hard;
    state.phase = 'crashed';
    audio.thud(true);
    burst(state.plane.x, state.plane.y + 3, state.plane.z,
      [[0.75, 0.65, 0.5], [0.45, 0.4, 0.36], [1, 0.55, 0.25]], 70, 13);
  }

  /* ---------------- input ---------------- */
  var keys = {};
  var mouseSteer = null;
  window.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase();
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(k) >= 0) e.preventDefault();
    if (e.repeat) { keys[k] = true; return; }
    keys[k] = true;
    audio.ensure();
    if (state.phase === 'title') {
      if (k >= '1' && k <= '4') startMission(parseInt(k, 10) - 1);
      if (k === 'arrowleft' || k === 'a') {
        state.difficultyIndex = (state.difficultyIndex + 2) % 3; audio.click();
      }
      if (k === 'arrowright' || k === 'd') {
        state.difficultyIndex = (state.difficultyIndex + 1) % 3; audio.click();
      }
      if (k === 'enter') startMission(state.missionIndex);
      return;
    }
    if (k === 'm') { audio.setMuted(!audio.muted); say(audio.muted ? 'Sound off' : 'Sound on', '', 1.4); }
    if (k === 'c' && (state.phase === 'flying' || state.phase === 'paused')) {
      state.view = state.view === 'chase' ? 'cockpit' : 'chase';
      say(state.view === 'cockpit' ? 'Cockpit view' : 'Chase view', '', 1.4);
    }
    if ((k === 'p' || k === 'escape') && state.phase === 'flying') state.phase = 'paused';
    else if ((k === 'p' || k === 'escape') && state.phase === 'paused') state.phase = 'flying';
    if (k === 'r' && state.phase !== 'title') startMission(state.missionIndex);
    if (k === 'q' && state.phase !== 'title') toTitle();
    if (state.phase !== 'flying') return;
    if (k === 'f') {
      state.plane.flaps = state.plane.flaps ? 0 : 1;
      say(state.plane.flaps ? 'Flaps down' : 'Flaps up', '', 1.4);
    }
    if (k === 'g' && !state.plane.onGround) {
      state.plane.gearTarget = state.plane.gearTarget ? 0 : 1;
      say(state.plane.gearTarget ? 'Gear down' : 'Gear up', '', 1.4);
    }
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  hudCanvas.addEventListener('pointerdown', function (e) {
    audio.ensure();
    var rect = hudCanvas.getBoundingClientRect();
    var x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (state.phase === 'title') {
      var layout = AS.titleLayout(rect.width, rect.height);
      for (var i = 0; i < 4; i++) {
        var c = layout.cards[i];
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
          startMission(i);
          return;
        }
      }
      for (var d = 0; d < 3; d++) {
        var px = rect.width / 2 - 248 + d * 168;
        if (x >= px && x <= px + 152 && y >= layout.diffY - 20 && y <= layout.diffY + 22) {
          state.difficultyIndex = d; audio.click(); return;
        }
      }
      return;
    }
    mouseSteer = { x: x, y: y, w: rect.width, h: rect.height };
  });
  window.addEventListener('pointermove', function (e) {
    if (!mouseSteer) return;
    var rect = hudCanvas.getBoundingClientRect();
    mouseSteer.x = e.clientX - rect.left;
    mouseSteer.y = e.clientY - rect.top;
  });
  window.addEventListener('pointerup', function () { mouseSteer = null; });
  hudCanvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function readInput() {
    var pitch = 0, roll = 0;
    if (keys['w'] || keys['arrowup']) pitch += 1;
    if (keys['s'] || keys['arrowdown']) pitch -= 1;
    if (keys['a'] || keys['arrowleft']) roll -= 1;
    if (keys['d'] || keys['arrowright']) roll += 1;
    if (mouseSteer) {
      roll = clamp((mouseSteer.x / mouseSteer.w - 0.5) * 2.6, -1, 1);
      pitch = clamp((0.5 - mouseSteer.y / mouseSteer.h) * 2.6, -1, 1);
    }
    var throttleDelta = 0;
    if (keys['shift'] || keys['+'] || keys['='] || keys['pageup']) throttleDelta += 0.55;
    if (keys['control'] || keys['-'] || keys['_'] || keys['pagedown']) throttleDelta -= 0.55;
    return { pitch: pitch, roll: roll, throttleDelta: throttleDelta, brake: !!keys['b'] };
  }

  /* ---------------- simulation step ---------------- */
  function step(dt) {
    state.time += dt;
    /* Particles always settle, even on end screens. */
    state.particles = state.particles.filter(function (p) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy -= 12 * dt;
      return p.life > 0;
    });
    if (state.phase === 'title') {
      state.titleAngle += dt * 0.016;
      return;
    }
    if (state.phase !== 'flying') return;

    var plane = state.plane;
    if (plane.throttle > 0.08) state.clockRunning = true;
    if (state.clockRunning && !state.landedFinal) state.elapsed += dt;

    var prev = { x: plane.x, y: plane.y, z: plane.z };
    var input = readInput();
    var events = [];
    var env = { wind: state.difficulty.wind, gust: state.difficulty.gust, time: state.time };
    AS.stepFlight(plane, input, dt, env, events);

    if (!plane.onGround && AS.hitsBuilding(plane, renderer.buildings)) {
      plane.crashed = true;
      events.push({ type: 'crash', reason: 'tower' });
    }

    events.forEach(function (ev) {
      if (ev.type === 'liftoff') {
        say('Airborne!', state.mission.rings.length
          ? 'Follow the gold marker to ring 1' : 'The island is yours', 3);
      } else if (ev.type === 'touchdown') {
        audio.thud(ev.sink > 3.4);
        burst(plane.x, plane.y, plane.z, [[0.85, 0.8, 0.72]], 22, 6);
        var ringsDone = state.ringIndex >= state.mission.rings.length;
        if (ev.onRunway && ringsDone) {
          state.landedFinal = true;
          say('Touchdown!', 'Brake with B and roll to a stop', 3.4);
        } else if (ev.onRunway) {
          say('Touch-and-go', 'Rings still out there — throttle up and climb away', 3.4);
        } else {
          say('Off-field landing', 'Rough, but rolling. Take off again when ready', 3.4);
        }
      } else if (ev.type === 'crash') {
        crash(ev.reason);
      }
    });

    /* Ring threading. */
    var ring = state.mission.rings[state.ringIndex];
    if (ring && !plane.onGround && state.phase === 'flying') {
      var accuracy = AS.ringCrossing(prev, plane, ring);
      if (accuracy >= 0) {
        var points = AS.ringPoints(accuracy);
        state.ringScore += points;
        state.score = Math.round(state.ringScore * state.difficulty.mult);
        state.ringIndex++;
        audio.ringChime(accuracy);
        burst(ring.x, ring.y, ring.z,
          [[1, 0.78, 0.24], [1, 0.95, 0.6], [0.18, 0.83, 0.77]], 64, 20);
        if (state.ringIndex >= state.mission.rings.length) {
          say('All rings threaded!', 'Now bring her home — land on the runway', 4);
        } else {
          say('Ring ' + state.ringIndex + ' of ' + state.mission.rings.length
            + '  +' + points,
            accuracy > 0.8 ? 'Dead centre — beautiful' : accuracy > 0.45
              ? 'Clean through' : 'Just clipped the edge', 2.6);
        }
      }
    }

    if (plane.stalled && !plane.onGround && state.time > state.stallBeepAt) {
      audio.stallHorn();
      state.stallBeepAt = state.time + 0.55;
    }
    if (state.landedFinal && plane.onGround && plane.speed < 2.5
      && state.phase === 'flying') {
      finishCourse();
    }
    audio.updateFlight(plane, true);
  }

  /* ---------------- cameras + gate marker ---------------- */
  function forwardOf(plane) {
    return [Math.sin(plane.heading) * Math.cos(plane.pitch),
      Math.sin(plane.pitch),
      -Math.cos(plane.heading) * Math.cos(plane.pitch)];
  }
  function updateCamera(dt) {
    var plane = state.plane;
    if (state.phase === 'title') {
      var a = state.titleAngle;
      camPos = [-350 + Math.sin(a) * 2650, 560 + Math.sin(a * 0.7) * 130,
        700 + Math.cos(a) * 2650];
      camTarget = [150, 90, 800];
      camUp = [0, 1, 0];
      return;
    }
    var fwd = forwardOf(plane);
    if (state.view === 'cockpit') {
      camPos = [plane.x + fwd[0] * 0.4, plane.y + 1.75, plane.z + fwd[2] * 0.4];
      camTarget = [plane.x + fwd[0] * 300, plane.y + 1.75 + fwd[1] * 300,
        plane.z + fwd[2] * 300];
      camUp = [Math.sin(plane.roll) * Math.cos(plane.heading), Math.cos(plane.roll),
        Math.sin(plane.roll) * Math.sin(plane.heading)];
      return;
    }
    var back = 30 + plane.speed * 0.08;
    var desired = [
      plane.x - Math.sin(plane.heading) * back,
      plane.y + 10.5 - plane.pitch * 16,
      plane.z + Math.cos(plane.heading) * back
    ];
    var groundClear = Math.max(AS.terrainHeight(desired[0], desired[2]), 0) + 4;
    desired[1] = Math.max(desired[1], groundClear);
    var k = dt > 0 ? 1 - Math.exp(-dt * 4.2) : 1;
    camPos = [lerp(camPos[0], desired[0], k), lerp(camPos[1], desired[1], k),
      lerp(camPos[2], desired[2], k)];
    camTarget = [plane.x + fwd[0] * 70, plane.y + 3 + fwd[1] * 70,
      plane.z + fwd[2] * 70];
    camUp = [Math.sin(plane.roll * 0.38) * Math.cos(plane.heading),
      Math.cos(plane.roll * 0.38),
      Math.sin(plane.roll * 0.38) * Math.sin(plane.heading)];
  }
  function updateMarker(W, H) {
    var ring = state.mission.rings[state.ringIndex];
    var target = ring || { x: AS.RUNWAY.x, y: AS.RUNWAY.elev + 26,
      z: AS.RUNWAY.z + AS.RUNWAY.length / 2 - 80 };
    if (state.phase === 'title' || (state.landedFinal)) { state.marker = null; return; }
    var f = [camTarget[0] - camPos[0], camTarget[1] - camPos[1], camTarget[2] - camPos[2]];
    var fl = Math.hypot(f[0], f[1], f[2]) || 1;
    f = [f[0] / fl, f[1] / fl, f[2] / fl];
    var r = [f[1] * camUp[2] - f[2] * camUp[1], f[2] * camUp[0] - f[0] * camUp[2],
      f[0] * camUp[1] - f[1] * camUp[0]];
    var rl = Math.hypot(r[0], r[1], r[2]) || 1;
    r = [r[0] / rl, r[1] / rl, r[2] / rl];
    var u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    var d = [target.x - camPos[0], target.y - camPos[1], target.z - camPos[2]];
    var dist = Math.hypot(d[0], d[1], d[2]);
    var cx = d[0] * r[0] + d[1] * r[1] + d[2] * r[2];
    var cy = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];
    var cz = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
    var focal = (H / 2) / Math.tan(1.08 / 2);
    var behind = cz <= 1;
    var denom = behind ? -cz : cz;
    state.marker = {
      x: W / 2 + (cx / Math.max(denom, 1)) * focal * (behind ? -1 : 1),
      y: H / 2 - (cy / Math.max(denom, 1)) * focal * (behind ? -1 : 1),
      dist: dist, behind: behind
    };
  }

  /* ---------------- deterministic screenshot staging ---------------- */
  function stageShot(name) {
    state.time = 42.35;
    var plane = state.plane;
    function place(missionIndex, ringIndex, score, elapsed) {
      state.missionIndex = missionIndex;
      state.mission = AS.MISSIONS[missionIndex];
      state.difficultyIndex = 1;
      state.difficulty = AS.DIFFICULTIES[1];
      state.ringIndex = ringIndex;
      state.ringScore = Math.round(score / state.difficulty.mult);
      state.score = score;
      state.elapsed = elapsed;
      state.phase = 'flying';
      plane.onGround = false;
      plane.gear = 0; plane.gearTarget = 0; plane.flaps = 0;
    }
    if (name === 'cover') {
      /* Canyon Slalom, 9 of 12 threaded: on the approach line to ring 10,
         356 m out and heading straight at its centre, so the gold ring
         fills the frame face-on over the city, coast and home runway. */
      place(1, 9, 1800, 140);
      plane.x = 1071; plane.y = 374; plane.z = 499;
      plane.heading = -2.0132; plane.pitch = 0.02; plane.roll = -0.30;
      plane.speed = 60; plane.vs = 1.0; plane.throttle = 0.78;
      plane.propAngle = 0.7;
      say('Canyon Slalom', 'Out of the canyon · thread the gold ring home', 99);
    } else if (name === 'cockpit') {
      place(0, AS.MISSIONS[0].rings.length, 2680, 214);
      plane.x = AS.RUNWAY.x; plane.y = 106; plane.z = AS.RUNWAY.z + 760;
      plane.heading = 0; plane.pitch = -0.055; plane.roll = 0.02;
      plane.speed = 47; plane.vs = -2.6; plane.throttle = 0.34;
      plane.gear = 1; plane.gearTarget = 1; plane.flaps = 1;
      plane.propAngle = 1.9;
      state.view = 'cockpit';
      say('Final approach', 'Runway ahead · gear down · flaps down', 99);
    } else if (name === 'canyon') {
      place(1, 4, 1150, 126);
      plane.x = 2236; plane.y = 240; plane.z = 2796;
      plane.heading = 0.59; plane.pitch = -0.02; plane.roll = -0.42;
      plane.speed = 58; plane.vs = -1.1; plane.throttle = 0.66;
      plane.propAngle = 2.6;
      say('Canyon Slalom', 'Stay in the channel — the walls are not forgiving', 99);
    } else { /* title */
      state.phase = 'title';
      state.missionIndex = 0;
      state.difficultyIndex = 1;
      state.titleAngle = 0.72;
      plane.x = -760; plane.y = 400; plane.z = 1180;
      plane.heading = 0.22; plane.pitch = 0.04; plane.roll = 0.30;
      plane.speed = 62; plane.throttle = 0.8; plane.onGround = false;
      plane.gear = 0; plane.gearTarget = 0; plane.propAngle = 1.2;
    }
    updateCamera(0);
    /* Snap the chase camera exactly behind the staged aeroplane. */
    if (state.phase === 'flying' && state.view === 'chase') {
      var back = 30 + plane.speed * 0.08;
      camPos = [plane.x - Math.sin(plane.heading) * back, plane.y + 10.5,
        plane.z + Math.cos(plane.heading) * back];
      updateCamera(0);
      camPos = [plane.x - Math.sin(plane.heading) * back, plane.y + 10.5,
        plane.z + Math.cos(plane.heading) * back];
    }
  }
  if (shot) stageShot(shot);

  /* ---------------- frame loop ---------------- */
  var lastTs = null;
  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = lastTs == null ? 0.016 : Math.min((ts - lastTs) / 1000, 0.05);
    lastTs = ts;
    if (!shot) {
      var sub = 2;
      for (var i = 0; i < sub; i++) step(dt / sub);
      updateCamera(dt);
    }
    var W = hudCanvas.clientWidth, H = hudCanvas.clientHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (hudCanvas.width !== Math.floor(W * dpr) || hudCanvas.height !== Math.floor(H * dpr)) {
      hudCanvas.width = Math.floor(W * dpr);
      hudCanvas.height = Math.floor(H * dpr);
    }
    updateMarker(W, H);
    renderer.draw({
      camPos: camPos, camTarget: camTarget, camUp: camUp,
      plane: state.view === 'cockpit' && state.phase !== 'title'
        ? Object.assign({}, state.plane, { visible: false }) : state.plane,
      rings: state.phase === 'title' ? [] : state.mission.rings,
      ringIndex: state.ringIndex,
      ringPulse: state.time,
      time: state.time,
      particles: state.particles
    });
    hud.setTransform(dpr, 0, 0, dpr, 0, 0);
    hud.clearRect(0, 0, W, H);
    if (state.phase === 'title') {
      AS.drawTitle(hud, W, H, state);
    } else {
      AS.drawHud(hud, W, H, state);
      if (state.phase === 'paused') AS.drawPause(hud, W, H, state);
      if (state.phase === 'crashed') AS.drawCrash(hud, W, H, state);
      if (state.phase === 'finished') AS.drawFinish(hud, W, H, state);
    }
  }
  requestAnimationFrame(frame);
})();
