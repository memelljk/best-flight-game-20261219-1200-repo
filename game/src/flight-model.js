/* Aurelia Skyways — arcade flight model with honest consequences.
   Throttle drives airspeed, bank turns the nose, pitch trades speed for
   height, slow flight stalls with a dropping nose and a horn, flaps lower
   the stall, gear adds drag, wind and gusts push the aeroplane sideways,
   and the ground is judged: a gentle aligned touchdown on the runway is a
   landing, anything hard, steep, wet or into a tower is a crash. Ring
   threading is scored by how close to dead centre you cross the gate. */
(function () {
  'use strict';
  var AS = window.AS;
  var clamp = AS.clamp, lerp = AS.lerp;

  var KT = 1.94384;        /* m/s -> knots */
  var FT = 3.28084;        /* m -> feet */
  AS.KT = KT; AS.FT = FT;

  function freshPlane() {
    return {
      x: AS.RUNWAY.x, y: AS.RUNWAY.elev + 2.1, z: AS.RUNWAY.z + 380,
      heading: 0, pitch: 0, roll: 0, speed: 0, vs: 0,
      throttle: 0, gear: 1, gearTarget: 1, flaps: 0, brake: false,
      onGround: true, stalled: false, propAngle: 0, crashed: false,
      touchedDown: null
    };
  }
  AS.freshPlane = freshPlane;

  function stallSpeed(plane) { return plane.flaps ? 24 : 31; }
  AS.stallSpeed = stallSpeed;

  /* input: {pitch -1..1 (up positive), roll -1..1 (right positive),
             throttleDelta, brake} ; env: {wind, gust, time} */
  function stepFlight(plane, input, dt, env, events) {
    if (plane.crashed) return;
    plane.throttle = clamp(plane.throttle + (input.throttleDelta || 0) * dt, 0, 1);
    plane.gear = clamp(plane.gear + (plane.gearTarget - plane.gear) * dt * 1.4, 0, 1);
    plane.propAngle += dt * (4 + plane.throttle * 46 + plane.speed * 0.12);
    plane.brake = !!input.brake;

    var groundY = Math.max(AS.terrainHeight(plane.x, plane.z), 0);
    var agl = plane.y - groundY;

    if (plane.onGround) {
      var accel = plane.throttle * 13 - plane.speed * 0.055
        - (plane.brake ? 9 : 0) - (plane.speed > 0.4 ? 0.7 : 0);
      plane.speed = Math.max(0, plane.speed + accel * dt);
      plane.roll = lerp(plane.roll, 0, dt * 6);
      plane.pitch = lerp(plane.pitch, plane.speed > 40 && input.pitch > 0.25 ? 0.16 : 0, dt * 3);
      /* Rudder steering while rolling. */
      plane.heading += (input.roll || 0) * dt * clamp(plane.speed / 26, 0, 1) * 0.35;
      plane.x += Math.sin(plane.heading) * plane.speed * dt;
      plane.z += -Math.cos(plane.heading) * plane.speed * dt;
      plane.y = Math.max(AS.terrainHeight(plane.x, plane.z), 0) + 2.1;
      plane.vs = 0;
      if (plane.speed > stallSpeed(plane) + 9 && input.pitch > 0.25) {
        plane.onGround = false;
        plane.vs = 2.5;
        events.push({ type: 'liftoff' });
      }
      return;
    }

    /* --- airborne --- */
    var targetRoll = (input.roll || 0) * 1.05;
    plane.roll = lerp(plane.roll, targetRoll, 1 - Math.exp(-dt * 3.4));
    var pitchAuthority = clamp(plane.speed / 42, 0.25, 1);
    var targetPitch = (input.pitch || 0) * 0.52 * pitchAuthority;
    plane.stalled = plane.speed < stallSpeed(plane);
    if (plane.stalled) targetPitch = Math.min(targetPitch, -0.38);
    plane.pitch = lerp(plane.pitch, targetPitch, 1 - Math.exp(-dt * 2.6));

    /* Energy: engine pushes, drag and climbing bleed, diving gains. */
    var drag = 0.00135 * plane.speed * plane.speed
      + plane.gear * 0.8 + plane.flaps * 1.1 + Math.abs(plane.roll) * 1.4;
    var thrust = plane.throttle * 17;
    var gravityAlongPath = -Math.sin(plane.pitch) * 9.8;
    plane.speed = clamp(plane.speed + (thrust - drag + gravityAlongPath) * dt, 8, 128);

    /* Banked turn + a whisper of adverse yaw. */
    var turnRate = Math.tan(clamp(plane.roll, -1.15, 1.15)) * 9.8
      / Math.max(plane.speed, 26);
    plane.heading += turnRate * dt;

    var climb = Math.sin(plane.pitch) * plane.speed
      - 48 / Math.max(plane.speed, 20); /* induced sink: level pitch still descends */
    if (plane.stalled) climb -= (stallSpeed(plane) - plane.speed) * 0.85;
    plane.vs = lerp(plane.vs, climb, 1 - Math.exp(-dt * 2.2));

    /* Wind from the west plus deterministic gusts. */
    var gust = Math.sin(env.time * 1.7 + plane.x * 0.004) * env.gust
      + Math.sin(env.time * 4.3 + plane.z * 0.006) * env.gust * 0.5;
    var windX = env.wind + gust;
    plane.x += (Math.sin(plane.heading) * Math.cos(plane.pitch) * plane.speed + windX) * dt;
    plane.z += (-Math.cos(plane.heading) * Math.cos(plane.pitch) * plane.speed
      + gust * 0.4) * dt;
    plane.y += plane.vs * dt;
    if (plane.y > 1900) { plane.y = 1900; plane.vs = Math.min(plane.vs, 0); }

    /* Keep the island in reach with a gentle invisible fence. */
    var edge = AS.WORLD_HALF + 700;
    plane.x = clamp(plane.x, -edge, edge);
    plane.z = clamp(plane.z, -edge, edge);

    /* --- ground contact judgement --- */
    groundY = Math.max(AS.terrainHeight(plane.x, plane.z), 0);
    if (plane.y <= groundY + 2.1) {
      var onRunway = Math.abs(plane.x - AS.RUNWAY.x) < AS.RUNWAY.width / 2 + 6
        && Math.abs(plane.z - AS.RUNWAY.z) < AS.RUNWAY.length / 2 + 10;
      var headingErr = Math.abs(Math.atan2(Math.sin(plane.heading), Math.cos(plane.heading)));
      var aligned = headingErr < 0.22 || headingErr > Math.PI - 0.22;
      var sink = -plane.vs;
      var wet = AS.terrainHeight(plane.x, plane.z) < 1.2;
      if (!wet && sink < 5.2 && Math.abs(plane.roll) < 0.42 && plane.speed < 78) {
        plane.y = groundY + 2.1;
        plane.onGround = true;
        plane.pitch = 0; plane.roll = 0;
        plane.touchedDown = {
          onRunway: onRunway, aligned: aligned, sink: sink,
          speedKt: plane.speed * KT, x: plane.x, z: plane.z
        };
        events.push({ type: 'touchdown', onRunway: onRunway, aligned: aligned, sink: sink });
      } else {
        plane.crashed = true;
        plane.y = groundY + 1.2;
        events.push({ type: 'crash', reason: wet ? 'water' : sink >= 5.2 ? 'hard'
          : Math.abs(plane.roll) >= 0.42 ? 'wingtip' : 'fast' });
      }
    }
  }
  AS.stepFlight = stepFlight;

  /* Tower collision: cheap AABB sweep over the city list. */
  function hitsBuilding(plane, buildings) {
    if (plane.y > AS.CITY.elev + 280) return false;
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i];
      if (Math.abs(plane.x - b.x) < b.w / 2 + 3
        && Math.abs(plane.z - b.z) < b.d / 2 + 3
        && plane.y < AS.CITY.elev + b.h + 2) return true;
    }
    return false;
  }
  AS.hitsBuilding = hitsBuilding;

  /* Did the segment prev->now cross the ring disc? Returns accuracy 0..1
     (1 = dead centre) or -1 for a miss / no crossing. */
  function ringCrossing(prev, now, ring) {
    var nx = Math.sin(ring.heading), nz = -Math.cos(ring.heading);
    var dPrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
    var dNow = (now.x - ring.x) * nx + (now.z - ring.z) * nz;
    if (dPrev === 0 || (dPrev < 0) === (dNow < 0)) return -1;
    var t = dPrev / (dPrev - dNow);
    var cx = lerp(prev.x, now.x, t), cy = lerp(prev.y, now.y, t),
        cz = lerp(prev.z, now.z, t);
    var dist = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
    if (dist > ring.r) return -1;
    return clamp(1 - dist / ring.r, 0, 1);
  }
  AS.ringCrossing = ringCrossing;

  function ringPoints(accuracy) { return Math.round(100 + 200 * accuracy); }
  AS.ringPoints = ringPoints;

  /* Landing quality 0..600 plus a human label. */
  function landingScore(td) {
    if (!td || !td.onRunway) return { points: 0, label: 'Off-field arrival' };
    var softness = clamp(1 - td.sink / 5.2, 0, 1);
    var centre = clamp(1 - Math.abs(td.x - AS.RUNWAY.x) / (AS.RUNWAY.width / 2), 0, 1);
    var points = Math.round(180 + softness * 270 + centre * 150) * (td.aligned ? 1 : 0.5);
    var label = softness > 0.82 ? 'Greased it on' : softness > 0.55 ? 'Smooth touchdown'
      : softness > 0.3 ? 'Firm arrival' : 'Bounced in';
    return { points: Math.round(points), label: label };
  }
  AS.landingScore = landingScore;

  function gradeFor(score, maxScore) {
    var ratio = maxScore > 0 ? score / maxScore : 0;
    return ratio >= 0.82 ? 'S' : ratio >= 0.64 ? 'A' : ratio >= 0.45 ? 'B' : 'C';
  }
  AS.gradeFor = gradeFor;

  function headingDeg(heading) {
    var deg = heading * 180 / Math.PI % 360;
    return (deg + 360) % 360;
  }
  AS.headingDeg = headingDeg;
})();
