/* Aurelia Skyways — HUD, lit cockpit panel and menu screens (Canvas2D).
   Chase view gets a full glass-cockpit HUD: compass tape, speed and
   altitude tapes, vertical-speed needle, throttle bar, live minimap with
   the course plotted, and a gold gate marker. Cockpit view swaps the
   tapes for a proper instrument panel — attitude ball, airspeed and
   altimeter dials, heading rose, variometer, GPS map and warning lamps —
   framed by canopy pillars. Title, pause, crash and finish screens live
   here too, so every pixel of text is crisp at any window size. */
(function () {
  'use strict';
  var AS = window.AS;
  var clamp = AS.clamp, lerp = AS.lerp;

  var INK = '#fff6e8', DIM = 'rgba(255,240,220,0.72)';
  var PANEL = 'rgba(10,18,32,0.62)', PANEL_EDGE = 'rgba(255,190,110,0.55)';
  var GOLD = '#ffc53d', CORAL = '#ff6a3d', TEAL = '#2fd4c4', RED = '#ff4545';
  var SANS = "'Avenir Next','Segoe UI',Helvetica,Arial,sans-serif";
  var MONO = "'SF Mono',Consolas,'Roboto Mono',monospace";
  var SERIF = "Georgia,'Times New Roman',serif";

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function panel(g, x, y, w, h, r) {
    rr(g, x, y, w, h, r || 12);
    g.fillStyle = PANEL; g.fill();
    g.strokeStyle = PANEL_EDGE; g.lineWidth = 1.4; g.stroke();
  }
  function text(g, str, x, y, size, color, align, font, weight) {
    g.font = (weight || 600) + ' ' + size + 'px ' + (font || SANS);
    g.fillStyle = color || INK;
    g.textAlign = align || 'left';
    g.textBaseline = 'middle';
    g.fillText(str, x, y);
  }
  function shadowText(g, str, x, y, size, color, align, font, weight) {
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
    text(g, str, x, y, size, color, align, font, weight);
    g.restore();
  }
  function fmtTime(sec) {
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  AS.fmtTime = fmtTime;

  /* ---------- minimap: the island painted once from biome colours ------- */
  var mapCache = null;
  function minimapImage() {
    if (mapCache) return mapCache;
    var N = 132, c = document.createElement('canvas');
    c.width = N; c.height = N;
    var g = c.getContext('2d');
    var img = g.createImageData(N, N);
    for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) {
      var x = (i / (N - 1) * 2 - 1) * AS.WORLD_HALF;
      var z = (j / (N - 1) * 2 - 1) * AS.WORLD_HALF;
      var h = AS.terrainHeight(x, z);
      var col = h < 1 ? [0.10, 0.42, 0.58] : AS.terrainColor(x, z, h, AS.terrainSlope(x, z));
      var k = (j * N + i) * 4;
      img.data[k] = col[0] * 255; img.data[k + 1] = col[1] * 255;
      img.data[k + 2] = col[2] * 255; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    mapCache = c;
    return c;
  }
  function drawMinimap(g, x, y, size, state) {
    panel(g, x - 6, y - 6, size + 12, size + 12, 14);
    g.save();
    rr(g, x, y, size, size, 9); g.clip();
    g.drawImage(minimapImage(), x, y, size, size);
    function mx(wx) { return x + (wx / AS.WORLD_HALF * 0.5 + 0.5) * size; }
    function mz(wz) { return y + (wz / AS.WORLD_HALF * 0.5 + 0.5) * size; }
    /* Runway strip. */
    g.fillStyle = '#ffffff';
    g.fillRect(mx(AS.RUNWAY.x) - 1.6, mz(AS.RUNWAY.z - AS.RUNWAY.length / 2),
      3.2, AS.RUNWAY.length / (AS.WORLD_HALF * 2) * size);
    /* Course line + rings. */
    var rings = state.mission.rings;
    if (rings.length) {
      g.strokeStyle = 'rgba(255,197,61,0.75)'; g.lineWidth = 1.6;
      g.setLineDash([4, 3]); g.beginPath();
      g.moveTo(mx(AS.RUNWAY.x), mz(AS.RUNWAY.z));
      rings.forEach(function (r) { g.lineTo(mx(r.x), mz(r.z)); });
      g.lineTo(mx(AS.RUNWAY.x), mz(AS.RUNWAY.z - 300));
      g.stroke(); g.setLineDash([]);
      rings.forEach(function (r, i) {
        g.beginPath();
        g.arc(mx(r.x), mz(r.z), i === state.ringIndex ? 5 : 3.4, 0, Math.PI * 2);
        g.fillStyle = i < state.ringIndex ? '#3ddc74'
          : i === state.ringIndex ? GOLD : 'rgba(255,255,255,0.85)';
        g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1; g.stroke();
      });
    }
    /* Own ship triangle. */
    var px = mx(state.plane.x), pz = mz(state.plane.z);
    g.save(); g.translate(px, pz); g.rotate(state.plane.heading);
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5.4, 6); g.lineTo(0, 3); g.lineTo(-5.4, 6);
    g.closePath();
    g.fillStyle = '#ffffff'; g.fill();
    g.strokeStyle = CORAL; g.lineWidth = 2; g.stroke();
    g.restore();
    g.restore();
    text(g, 'N', x + size / 2, y + 11, 12, '#ffffff', 'center', SANS, 800);
  }

  /* ---------- shared HUD pieces ---------- */
  function compassTape(g, W, headingDeg, yTop) {
    var w = Math.min(460, W * 0.42), x = W / 2 - w / 2, y = yTop || 16, h = 40;
    panel(g, x, y, w, h, 10);
    g.save(); rr(g, x, y, w, h, 10); g.clip();
    var pxPerDeg = w / 120;
    for (var d = -70; d <= 70; d += 5) {
      var deg = Math.round((headingDeg + d) / 5) * 5;
      var off = ((deg - headingDeg + 540) % 360) - 180;
      var tx = W / 2 + off * pxPerDeg;
      if (tx < x + 4 || tx > x + w - 4) continue;
      var norm = ((deg % 360) + 360) % 360;
      var major = norm % 30 === 0;
      g.strokeStyle = major ? INK : DIM; g.lineWidth = major ? 2 : 1;
      g.beginPath(); g.moveTo(tx, y + h - 4); g.lineTo(tx, y + h - (major ? 14 : 9)); g.stroke();
      if (major) {
        var label = norm === 0 ? 'N' : norm === 90 ? 'E' : norm === 180 ? 'S'
          : norm === 270 ? 'W' : String(norm / 10);
        text(g, label, tx, y + 13, 14, norm % 90 === 0 ? GOLD : INK, 'center', SANS, 800);
      }
    }
    g.restore();
    g.beginPath();
    g.moveTo(W / 2 - 8, y + h + 1); g.lineTo(W / 2 + 8, y + h + 1); g.lineTo(W / 2, y + h - 9);
    g.closePath(); g.fillStyle = GOLD; g.fill();
    panel(g, W / 2 - 34, y + h + 4, 68, 26, 7);
    text(g, String(Math.round(headingDeg)).padStart(3, '0') + '°', W / 2, y + h + 18,
      16, INK, 'center', MONO, 700);
  }

  function tape(g, x, y, w, h, value, step, pxPerUnit, label, unit, format, dangerBelow) {
    panel(g, x, y, w, h, 10);
    g.save(); rr(g, x, y, w, h, 10); g.clip();
    var cy = y + h / 2;
    var first = Math.floor((value - h / 2 / pxPerUnit) / step) * step;
    for (var v = first; v < value + h / 2 / pxPerUnit + step; v += step) {
      if (v < 0) continue;
      var ty = cy - (v - value) * pxPerUnit;
      var major = Math.round(v / step) % 2 === 0;
      g.strokeStyle = dangerBelow != null && v < dangerBelow ? RED : DIM;
      g.lineWidth = major ? 2 : 1;
      g.beginPath();
      g.moveTo(x + w - (major ? 16 : 10), ty); g.lineTo(x + w - 4, ty); g.stroke();
      if (major) text(g, format(v), x + w - 20, ty, 12.5, DIM, 'right', MONO, 600);
    }
    g.restore();
    /* Current-value window. */
    rr(g, x + 4, cy - 17, w - 8, 34, 7);
    g.fillStyle = 'rgba(255,197,61,0.92)'; g.fill();
    text(g, format(Math.round(value)), x + w / 2, cy + 1, 19, '#23160a', 'center', MONO, 800);
    text(g, label, x + w / 2, y - 13, 12.5, INK, 'center', SANS, 800);
    text(g, unit, x + w / 2, y + h + 13, 11.5, DIM, 'center', SANS, 700);
  }

  function scorePanel(g, state, ox, oy) {
    var x = ox == null ? 18 : ox, y = oy == null ? 16 : oy;
    var w = 292, h = state.mission.rings.length ? 114 : 78;
    panel(g, x, y, w, h, 12);
    text(g, state.mission.name.toUpperCase(), x + 16, y + 22, 14.5, GOLD, 'left', SANS, 800);
    text(g, state.difficulty.name + ' · ×' + state.difficulty.mult, x + w - 14, y + 22,
      12.5, DIM, 'right', SANS, 700);
    if (state.mission.rings.length) {
      var total = state.mission.rings.length;
      text(g, 'RINGS  ' + Math.min(state.ringIndex, total) + ' / ' + total,
        x + 16, y + 50, 16, INK, 'left', MONO, 700);
      for (var i = 0; i < total; i++) {
        g.beginPath();
        g.arc(x + 18 + i * 18, y + 74, 6, 0, Math.PI * 2);
        g.fillStyle = i < state.ringIndex ? '#3ddc74' : i === state.ringIndex ? GOLD
          : 'rgba(255,255,255,0.28)';
        g.fill();
      }
    }
    text(g, 'SCORE ' + state.score, x + 16, y + h - 18, 17, INK, 'left', MONO, 800);
    text(g, fmtTime(state.elapsed), x + w - 14, y + h - 18, 17, INK, 'right', MONO, 800);
  }

  function gateMarker(g, W, H, state) {
    var m = state.marker;
    if (!m) return;
    var x = clamp(m.x, 54, W - 54), y = clamp(m.y, 96, H - 90);
    var offscreen = x !== m.x || y !== m.y || m.behind;
    g.save();
    g.translate(x, y);
    if (offscreen) {
      var ang = Math.atan2(m.y - H / 2, m.x - W / 2);
      if (m.behind) ang += Math.PI;
      g.rotate(ang);
      g.beginPath(); g.moveTo(20, 0); g.lineTo(-8, -13); g.lineTo(-8, 13); g.closePath();
      g.fillStyle = GOLD; g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.stroke();
      g.rotate(-ang);
    } else {
      g.rotate(Math.PI / 4);
      g.strokeStyle = GOLD; g.lineWidth = 3.4;
      g.strokeRect(-15, -15, 30, 30);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.2;
      g.strokeRect(-19, -19, 38, 38);
      g.rotate(-Math.PI / 4);
    }
    g.restore();
    var dist = m.dist >= 1000 ? (m.dist / 1000).toFixed(1) + ' km'
      : Math.round(m.dist) + ' m';
    shadowText(g, (state.ringIndex < state.mission.rings.length ? 'RING ' : 'RUNWAY ') + dist,
      x, y > H * 0.52 ? y - 38 : y + 36, 14.5, GOLD, 'center', MONO, 800);
  }

  function warningsAndMessage(g, W, H, state) {
    var plane = state.plane;
    if (plane.stalled && !plane.onGround && Math.floor(state.time * 3) % 2 === 0) {
      rr(g, W / 2 - 92, H * 0.30, 184, 44, 9);
      g.fillStyle = 'rgba(200,24,24,0.88)'; g.fill();
      g.strokeStyle = '#ffb3b3'; g.lineWidth = 2; g.stroke();
      text(g, '⚠ STALL', W / 2, H * 0.30 + 23, 24, '#ffffff', 'center', SANS, 900);
    }
    if (state.message && state.time < state.messageUntil) {
      shadowText(g, state.message, W / 2, H * 0.185, 34, '#ffffff', 'center', SERIF, 700);
      if (state.subMessage) {
        shadowText(g, state.subMessage, W / 2, H * 0.185 + 36, 17, GOLD, 'center', SANS, 700);
      }
    }
    if (state.view === 'cockpit') return; /* panel lamps carry this instead */
    /* Status chips: gear / flaps / brake. */
    var chips = [
      ['GEAR ' + (plane.gearTarget ? 'DOWN' : 'UP'), plane.gearTarget ? TEAL : DIM],
      ['FLAPS ' + (plane.flaps ? 'DOWN' : 'UP'), plane.flaps ? TEAL : DIM]
    ];
    if (plane.brake) chips.push(['BRAKE', CORAL]);
    var totalW = chips.length * 118 - 10;
    chips.forEach(function (chip, i) {
      var x = W / 2 - totalW / 2 + i * 118, y = H - 44;
      panel(g, x, y, 108, 30, 8);
      text(g, chip[0], x + 54, y + 16, 13, chip[1], 'center', SANS, 800);
    });
  }

  function drawChaseHud(g, W, H, state) {
    var plane = state.plane;
    compassTape(g, W, AS.headingDeg(plane.heading));
    scorePanel(g, state);
    var tapeH = Math.min(300, H * 0.46), tapeY = H / 2 - tapeH / 2;
    tape(g, 22, tapeY, 92, tapeH, plane.speed * AS.KT, 10, 2.6, 'AIRSPEED', 'knots',
      function (v) { return String(Math.round(v)); }, AS.stallSpeed(plane) * AS.KT);
    tape(g, W - 114, tapeY, 92, tapeH, Math.max(plane.y, 0) * AS.FT, 100, 0.32,
      'ALTITUDE', 'feet', function (v) { return String(Math.round(v)); }, null);
    /* Vertical speed needle beside the altitude tape. */
    var vsX = W - 140, vsY = tapeY, vsH = tapeH;
    panel(g, vsX, vsY, 18, vsH, 8);
    var vsFpm = clamp(plane.vs * AS.FT * 60, -3000, 3000);
    var needleY = vsY + vsH / 2 - (vsFpm / 3000) * (vsH / 2 - 12);
    g.fillStyle = vsFpm >= 0 ? TEAL : CORAL;
    g.beginPath();
    g.moveTo(vsX + 2, needleY); g.lineTo(vsX + 16, needleY - 6); g.lineTo(vsX + 16, needleY + 6);
    g.closePath(); g.fill();
    text(g, 'VS', vsX + 9, vsY - 13, 12, INK, 'center', SANS, 800);
    text(g, (vsFpm >= 0 ? '+' : '') + Math.round(vsFpm / 10) * 10, W - 68, tapeY + tapeH + 34,
      13.5, vsFpm >= 0 ? TEAL : CORAL, 'center', MONO, 700);

    drawMinimap(g, 24, H - 212, 182, state);
    /* Throttle bar, bottom right. */
    var tx = W - 196, ty = H - 58;
    panel(g, tx, ty, 172, 40, 10);
    text(g, 'THR', tx + 14, ty + 21, 12.5, DIM, 'left', SANS, 800);
    rr(g, tx + 52, ty + 12, 104, 16, 8);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fill();
    if (plane.throttle > 0.01) {
      rr(g, tx + 52, ty + 12, Math.max(16, 104 * plane.throttle), 16, 8);
      var grad = g.createLinearGradient(tx + 52, 0, tx + 156, 0);
      grad.addColorStop(0, TEAL); grad.addColorStop(0.7, GOLD); grad.addColorStop(1, CORAL);
      g.fillStyle = grad; g.fill();
    }
    text(g, Math.round(plane.throttle * 100) + '%', tx + 104, ty - 12, 13, INK, 'center', MONO, 700);
    /* Centre flight-path marker. */
    g.strokeStyle = 'rgba(255,246,232,0.85)'; g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(W / 2 - 26, H / 2); g.lineTo(W / 2 - 9, H / 2);
    g.moveTo(W / 2 + 9, H / 2); g.lineTo(W / 2 + 26, H / 2);
    g.moveTo(W / 2, H / 2 - 4); g.lineTo(W / 2, H / 2 + 10);
    g.stroke();
    g.beginPath(); g.arc(W / 2, H / 2, 3.4, 0, Math.PI * 2);
    g.fillStyle = GOLD; g.fill();
    gateMarker(g, W, H, state);
    warningsAndMessage(g, W, H, state);
  }

  /* ---------- cockpit instrument panel ---------- */
  function dial(g, cx, cy, r, label) {
    g.beginPath(); g.arc(cx, cy, r + 7, 0, Math.PI * 2);
    g.fillStyle = '#141a24'; g.fill();
    g.strokeStyle = 'rgba(255,190,110,0.65)'; g.lineWidth = 2; g.stroke();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = '#0a1018'; g.fill();
    text(g, label, cx, cy + r * 0.58, Math.max(10, r * 0.20), DIM, 'center', SANS, 800);
  }
  function needle(g, cx, cy, r, angle, color, width) {
    g.save(); g.translate(cx, cy); g.rotate(angle);
    g.beginPath(); g.moveTo(0, r * 0.18); g.lineTo(0, -r * 0.86);
    g.strokeStyle = color; g.lineWidth = width || 3.4; g.lineCap = 'round'; g.stroke();
    g.restore();
    g.beginPath(); g.arc(cx, cy, r * 0.11, 0, Math.PI * 2);
    g.fillStyle = '#e8e2d4'; g.fill();
  }
  function drawCockpit(g, W, H, state) {
    var plane = state.plane;
    var panelH = Math.min(300, H * 0.42), panelY = H - panelH;
    /* Canopy pillars + glareshield. */
    var grad = g.createLinearGradient(0, panelY - 46, 0, H);
    grad.addColorStop(0, '#2a2118'); grad.addColorStop(0.18, '#1c2129');
    grad.addColorStop(1, '#10141c');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, H); g.lineTo(0, panelY + 26);
    g.quadraticCurveTo(W / 2, panelY - 52, W, panelY + 26);
    g.lineTo(W, H); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,190,110,0.5)'; g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(0, panelY + 26);
    g.quadraticCurveTo(W / 2, panelY - 52, W, panelY + 26);
    g.stroke();
    g.fillStyle = '#171c25';
    g.beginPath(); /* left pillar */
    g.moveTo(0, 0); g.lineTo(38, 0); g.lineTo(92, panelY + 30); g.lineTo(0, panelY + 60);
    g.closePath(); g.fill();
    g.beginPath(); /* right pillar */
    g.moveTo(W, 0); g.lineTo(W - 38, 0); g.lineTo(W - 92, panelY + 30); g.lineTo(W, panelY + 60);
    g.closePath(); g.fill();
    /* Instruments that live on the glass, drawn over the frame. */
    compassTape(g, W, AS.headingDeg(plane.heading), 14);
    scorePanel(g, state, 52, 14);
    gateMarker(g, W, H, state);

    var cy = panelY + panelH * 0.56;
    var r = Math.min(74, panelH * 0.30);
    var cx0 = W / 2;
    var gap = r * 2.34;

    /* Airspeed indicator. */
    var asiX = cx0 - gap * 1.5;
    dial(g, asiX, cy, r, '');
    text(g, 'KNOTS', asiX, cy - r * 0.40, r * 0.155, DIM, 'center', SANS, 800);
    for (var kt = 0; kt <= 240; kt += 20) {
      var a = (-225 + kt / 240 * 270) * Math.PI / 180;
      var x1 = asiX + Math.sin(a) * r * 0.80, y1 = cy - Math.cos(a) * r * 0.80;
      var x2 = asiX + Math.sin(a) * r * 0.94, y2 = cy - Math.cos(a) * r * 0.94;
      g.strokeStyle = kt < AS.stallSpeed(plane) * AS.KT ? RED : INK; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      if (kt % 40 === 0) text(g, String(kt),
        asiX + Math.sin(a) * r * 0.63, cy - Math.cos(a) * r * 0.63,
        r * 0.20, INK, 'center', MONO, 700);
    }
    needle(g, asiX, cy, r, (-225 + clamp(plane.speed * AS.KT, 0, 240) / 240 * 270) * Math.PI / 180, GOLD);

    /* Attitude indicator. */
    var attX = cx0 - gap * 0.5;
    dial(g, attX, cy, r, '');
    g.save();
    g.beginPath(); g.arc(attX, cy, r - 2, 0, Math.PI * 2); g.clip();
    g.translate(attX, cy); g.rotate(-plane.roll);
    var pitchPx = clamp(plane.pitch, -0.7, 0.7) * r * 1.5;
    g.fillStyle = '#3d7dc4'; g.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
    g.fillStyle = '#8a5a30'; g.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
    g.fillStyle = '#ffffff'; g.fillRect(-r * 1.6, pitchPx - 1.6, r * 3.2, 3.2);
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2;
    [-20, -10, 10, 20].forEach(function (deg) {
      var yy = pitchPx - deg * r * 0.045, ww = Math.abs(deg) === 10 ? r * 0.34 : r * 0.55;
      g.beginPath(); g.moveTo(-ww, yy); g.lineTo(ww, yy); g.stroke();
    });
    g.restore();
    g.strokeStyle = GOLD; g.lineWidth = 4.4; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(attX - r * 0.62, cy); g.lineTo(attX - r * 0.18, cy); g.lineTo(attX - r * 0.18, cy + r * 0.14);
    g.moveTo(attX + r * 0.62, cy); g.lineTo(attX + r * 0.18, cy); g.lineTo(attX + r * 0.18, cy + r * 0.14);
    g.stroke();
    g.beginPath(); g.arc(attX, cy, 4.4, 0, Math.PI * 2); g.fillStyle = GOLD; g.fill();
    /* Bank pointer. */
    g.save(); g.translate(attX, cy); g.rotate(-plane.roll);
    g.beginPath(); g.moveTo(0, -r + 4); g.lineTo(-7, -r + 17); g.lineTo(7, -r + 17);
    g.closePath(); g.fillStyle = '#ffffff'; g.fill(); g.restore();

    /* Altimeter (100 ft needle, 1000 ft needle, digital window). */
    var altX = cx0 + gap * 0.5;
    dial(g, altX, cy, r, '');
    for (var i = 0; i < 10; i++) {
      var aa = i / 10 * Math.PI * 2;
      text(g, String(i), altX + Math.sin(aa) * r * 0.74, cy - Math.cos(aa) * r * 0.74,
        r * 0.24, INK, 'center', MONO, 800);
      g.strokeStyle = DIM; g.lineWidth = 2;
      g.beginPath();
      g.moveTo(altX + Math.sin(aa) * r * 0.88, cy - Math.cos(aa) * r * 0.88);
      g.lineTo(altX + Math.sin(aa) * r * 0.97, cy - Math.cos(aa) * r * 0.97);
      g.stroke();
    }
    var altFt = Math.max(plane.y, 0) * AS.FT;
    needle(g, altX, cy, r * 0.62, (altFt / 10000) * Math.PI * 2, TEAL, 5);
    needle(g, altX, cy, r, ((altFt % 1000) / 1000) * Math.PI * 2, GOLD, 3.2);
    rr(g, altX - 40, cy + r * 0.24, 80, 26, 6);
    g.fillStyle = 'rgba(255,197,61,0.92)'; g.fill();
    text(g, Math.round(altFt) + ' FT', altX, cy + r * 0.24 + 14, 15, '#23160a', 'center', MONO, 800);

    /* Heading rose + variometer combined dial. */
    var hdgX = cx0 + gap * 1.5;
    dial(g, hdgX, cy, r, '');
    var hdg = AS.headingDeg(plane.heading);
    for (var dI = 0; dI < 12; dI++) {
      var deg = dI * 30, ang = (deg - hdg) * Math.PI / 180;
      var label = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S'
        : deg === 270 ? 'W' : String(deg / 10);
      text(g, label, hdgX + Math.sin(ang) * r * 0.72, cy - Math.cos(ang) * r * 0.72,
        r * 0.21, deg % 90 === 0 ? GOLD : INK, 'center', SANS, 800);
    }
    g.beginPath(); /* fixed lubber + plane symbol */
    g.moveTo(hdgX, cy - r + 3); g.lineTo(hdgX - 8, cy - r + 18); g.lineTo(hdgX + 8, cy - r + 18);
    g.closePath(); g.fillStyle = GOLD; g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(hdgX, cy - r * 0.34); g.lineTo(hdgX, cy + r * 0.30);
    g.moveTo(hdgX - r * 0.42, cy + r * 0.02); g.lineTo(hdgX + r * 0.42, cy + r * 0.02);
    g.moveTo(hdgX - r * 0.20, cy + r * 0.30); g.lineTo(hdgX + r * 0.20, cy + r * 0.30);
    g.stroke();
    var vsFpm = plane.vs * AS.FT * 60;
    text(g, 'VS ' + (vsFpm >= 0 ? '+' : '') + Math.round(vsFpm / 10) * 10 + ' FPM',
      hdgX, cy + r + 26, 14.5, vsFpm >= 0 ? TEAL : CORAL, 'center', MONO, 800);

    /* GPS minimap on the left of the panel, throttle quadrant on the right. */
    var mapSize = Math.min(152, panelH * 0.58);
    drawMinimap(g, 34, cy - mapSize / 2, mapSize, state);
    var qx = Math.min(W - 92, cx0 + gap * 2.15), qy = cy - r;
    panel(g, qx - 34, qy - 8, 76, r * 2 + 16, 12);
    text(g, 'THR', qx + 4, qy + 12, 12.5, DIM, 'center', SANS, 800);
    rr(g, qx - 8, qy + 30, 24, r * 2 - 62, 10);
    g.fillStyle = 'rgba(255,255,255,0.14)'; g.fill();
    var leverY = qy + 30 + (1 - plane.throttle) * (r * 2 - 62);
    rr(g, qx - 20, leverY - 11, 48, 22, 9);
    g.fillStyle = CORAL; g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1.6; g.stroke();
    text(g, Math.round(plane.throttle * 100) + '%', qx + 4, qy + r * 2 - 12, 14, INK,
      'center', MONO, 800);
    /* Warning lamps row above the dials. */
    var lamps = [
      ['STALL', plane.stalled && !plane.onGround, RED],
      ['GEAR', plane.gearTarget === 1, TEAL],
      ['FLAPS', plane.flaps === 1, TEAL]
    ];
    lamps.forEach(function (lamp, i) {
      var lx = cx0 + (i - 1) * 118, ly = panelY + 26;
      rr(g, lx - 52, ly - 14, 104, 28, 7);
      g.fillStyle = lamp[1] ? lamp[2] : 'rgba(255,255,255,0.10)'; g.fill();
      text(g, lamp[0], lx, ly + 1, 13.5, lamp[1] ? '#10141c' : DIM, 'center', SANS, 900);
    });
    warningsAndMessage(g, W, H, state);
  }

  AS.drawHud = function (g, W, H, state) {
    if (state.view === 'cockpit') drawCockpit(g, W, H, state);
    else drawChaseHud(g, W, H, state);
  };

  /* ---------- title / pause / crash / finish screens ---------- */
  AS.titleLayout = function (W, H) {
    var cardW = Math.min(272, (W - 90) / 4), cardH = 148;
    var totalW = cardW * 4 + 54, x0 = W / 2 - totalW / 2, y = H * 0.545;
    var cards = [];
    for (var i = 0; i < 4; i++) cards.push({ x: x0 + i * (cardW + 18), y: y, w: cardW, h: cardH });
    return { cards: cards, diffY: y + cardH + 34 };
  };
  AS.drawTitle = function (g, W, H, state) {
    var grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(16,24,48,0.42)');
    grad.addColorStop(0.55, 'rgba(16,24,48,0.10)');
    grad.addColorStop(1, 'rgba(10,14,28,0.66)');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    shadowText(g, 'AURELIA SKYWAYS', W / 2, H * 0.155, Math.min(76, W * 0.058),
      '#ffffff', 'center', SERIF, 700);
    g.fillStyle = GOLD;
    g.fillRect(W / 2 - 190, H * 0.155 + 46, 380, 3);
    shadowText(g, 'Take off at golden hour · thread the glowing rings · grease the landing',
      W / 2, H * 0.155 + 76, 18.5, '#ffe9c4', 'center', SANS, 600);
    shadowText(g, 'CHOOSE YOUR COURSE', W / 2, H * 0.505, 15, GOLD, 'center', SANS, 900);

    var layout = AS.titleLayout(W, H);
    AS.MISSIONS.forEach(function (mission, i) {
      var c = layout.cards[i];
      var selected = state.missionIndex === i;
      rr(g, c.x, c.y, c.w, c.h, 16);
      g.fillStyle = selected ? 'rgba(255,160,60,0.92)' : 'rgba(12,20,38,0.78)';
      g.fill();
      g.strokeStyle = selected ? '#ffffff' : PANEL_EDGE;
      g.lineWidth = selected ? 3 : 1.6; g.stroke();
      var ink = selected ? '#2a1608' : INK;
      var sub = selected ? 'rgba(42,22,8,0.85)' : DIM;
      text(g, String(i + 1), c.x + 24, c.y + 30, 22, selected ? '#7a2d08' : GOLD,
        'center', SERIF, 700);
      text(g, mission.name, c.x + 46, c.y + 30, 18.5, ink, 'left', SANS, 900);
      /* Wrap the tagline by hand into three lines. */
      var words = mission.tagline.split(' '), lines = [], line = '';
      words.forEach(function (word) {
        if ((line + ' ' + word).trim().length > 30) { lines.push(line.trim()); line = word; }
        else line += ' ' + word;
      });
      if (line.trim()) lines.push(line.trim());
      lines.slice(0, 3).forEach(function (ln, li) {
        text(g, ln, c.x + 20, c.y + 66 + li * 21, 13.5, sub, 'left', SANS, 600);
      });
      text(g, mission.rings.length ? mission.rings.length + ' RINGS + LANDING' : 'OPEN SKY',
        c.x + 20, c.y + c.h - 20, 12.5, selected ? '#7a2d08' : GOLD, 'left', SANS, 900);
    });
    /* Difficulty pills. */
    var dy = layout.diffY;
    text(g, 'WIND', W / 2 - 268, dy + 2, 13.5, DIM, 'right', SANS, 900);
    AS.DIFFICULTIES.forEach(function (diff, i) {
      var x = W / 2 - 248 + i * 168;
      var selected = state.difficultyIndex === i;
      rr(g, x, dy - 20, 152, 42, 21);
      g.fillStyle = selected ? TEAL : 'rgba(12,20,38,0.78)'; g.fill();
      g.strokeStyle = selected ? '#ffffff' : PANEL_EDGE; g.lineWidth = 1.8; g.stroke();
      text(g, diff.name + '  ×' + diff.mult, x + 76, dy + 2, 15.5,
        selected ? '#06231f' : INK, 'center', SANS, 900);
    });
    shadowText(g, 'Press 1–4 or click a course to fly · ← → wind',
      W / 2, dy + 52, 15, '#ffe9c4', 'center', SANS, 700);
    panel(g, W / 2 - 545, H - 64, 1090, 46, 12);
    text(g, 'W/S or ↑/↓ pitch · A/D or ←/→ bank · Shift/Ctrl throttle · F flaps · G gear · ' +
      'B brake · C cockpit · hold mouse to steer · P pause · R restart · M mute',
      W / 2, H - 40, 13.5, INK, 'center', SANS, 600);
  };

  function centrePanel(g, W, H, w, h) {
    g.fillStyle = 'rgba(8,12,24,0.45)'; g.fillRect(0, 0, W, H);
    panel(g, W / 2 - w / 2, H / 2 - h / 2, w, h, 20);
    return { x: W / 2 - w / 2, y: H / 2 - h / 2, w: w, h: h };
  }
  AS.drawPause = function (g, W, H, state) {
    var p = centrePanel(g, W, H, 460, 300);
    text(g, 'PAUSED', W / 2, p.y + 62, 42, '#ffffff', 'center', SERIF, 700);
    text(g, state.mission.name + ' · ' + state.difficulty.name + ' wind', W / 2, p.y + 108,
      16, GOLD, 'center', SANS, 700);
    text(g, 'P or Esc — resume', W / 2, p.y + 158, 17, INK, 'center', SANS, 600);
    text(g, 'R — restart course', W / 2, p.y + 192, 17, INK, 'center', SANS, 600);
    text(g, 'C — chase / cockpit view', W / 2, p.y + 226, 17, INK, 'center', SANS, 600);
    text(g, 'Q — back to courses', W / 2, p.y + 260, 17, INK, 'center', SANS, 600);
  };
  AS.drawCrash = function (g, W, H, state) {
    var p = centrePanel(g, W, H, 560, 330);
    text(g, '✈ DOWN', W / 2, p.y + 64, 46, RED, 'center', SERIF, 700);
    text(g, state.crashReason, W / 2, p.y + 118, 18, INK, 'center', SANS, 600);
    text(g, 'Rings cleared  ' + Math.min(state.ringIndex, state.mission.rings.length)
      + ' / ' + state.mission.rings.length + '      Score  ' + state.score,
      W / 2, p.y + 168, 17, GOLD, 'center', MONO, 700);
    text(g, 'R — fly it again', W / 2, p.y + 230, 19, '#ffffff', 'center', SANS, 800);
    text(g, 'Q — back to courses', W / 2, p.y + 268, 16, DIM, 'center', SANS, 600);
  };
  AS.drawFinish = function (g, W, H, state) {
    var p = centrePanel(g, W, H, 600, 470);
    text(g, 'COURSE COMPLETE', W / 2, p.y + 56, 38, '#ffffff', 'center', SERIF, 700);
    text(g, state.mission.name + ' · ' + state.difficulty.name + ' wind ×'
      + state.difficulty.mult, W / 2, p.y + 98, 16, GOLD, 'center', SANS, 700);
    var rows = state.breakdown;
    rows.forEach(function (row, i) {
      var y = p.y + 146 + i * 38;
      text(g, row[0], p.x + 56, y, 16.5, DIM, 'left', SANS, 600);
      text(g, row[1], p.x + p.w - 56, y, 16.5, INK, 'right', MONO, 700);
    });
    var totalY = p.y + 146 + rows.length * 38 + 8;
    g.strokeStyle = PANEL_EDGE; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(p.x + 48, totalY - 24); g.lineTo(p.x + p.w - 48, totalY - 24); g.stroke();
    text(g, 'TOTAL', p.x + 56, totalY + 8, 20, INK, 'left', SANS, 900);
    text(g, String(state.score), p.x + p.w - 56, totalY + 8, 24, GOLD, 'right', MONO, 800);
    /* Grade medallion. */
    var gx = W / 2, gy = totalY + 78;
    g.beginPath(); g.arc(gx, gy, 44, 0, Math.PI * 2);
    var grad = g.createRadialGradient(gx - 14, gy - 16, 6, gx, gy, 48);
    grad.addColorStop(0, '#ffe9a8'); grad.addColorStop(1, '#e08a1e');
    g.fillStyle = grad; g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.stroke();
    text(g, state.grade, gx, gy + 3, 52, '#4a2604', 'center', SERIF, 700);
    text(g, 'R — fly again      Q — courses', W / 2, p.y + p.h - 30, 16.5, INK,
      'center', SANS, 800);
  };
})();
