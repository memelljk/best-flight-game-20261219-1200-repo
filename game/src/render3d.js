/* Aurelia Skyways — hand-rolled WebGL renderer (no library, no network).
   Low-poly golden-hour island: vertex-coloured terrain with biome paint,
   a sparkling sea, lit city towers from a generated window texture, pine
   forest, red canyon, runway with edge lights and PAPI, glowing course
   rings, drifting clouds, and a detailed banking aeroplane with spinning
   propeller, retractable gear and a soft ground shadow. */
(function () {
  'use strict';
  var AS = window.AS;
  var clamp = AS.clamp, lerp = AS.lerp;

  /* ---------------- small mat4 kit (column-major) ---------------- */
  function ident() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
  function mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1]
        + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function perspective(fovY, aspect, near, far) {
    var f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
    return [f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,2 * far * near * nf,0];
  }
  function lookAt(eye, target, up) {
    var zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    var zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    var xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return [xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
  }
  function translate(x, y, z) { var m = ident(); m[12] = x; m[13] = y; m[14] = z; return m; }
  function scaleM(x, y, z) { return [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]; }
  function rotX(a) { var c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; }
  function rotY(a) { var c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; }
  function rotZ(a) { var c = Math.cos(a), s = Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; }
  AS.mat4 = { ident: ident, mul: mul, perspective: perspective, lookAt: lookAt,
    translate: translate, scale: scaleM, rotX: rotX, rotY: rotY, rotZ: rotZ };

  /* ---------------- geometry builder (position, normal, colour) ---------------- */
  function Geo() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }
  Geo.prototype.tri = function (a, b, c, color) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var l = Math.hypot(nx, ny, nz) || 1;
    var pts = [a, b, c];
    for (var i = 0; i < 3; i++) {
      this.pos.push(pts[i][0], pts[i][1], pts[i][2]);
      this.nor.push(nx / l, ny / l, nz / l);
      this.col.push(color[0], color[1], color[2]);
      this.uv.push(0, 0);
    }
  };
  Geo.prototype.quad = function (a, b, c, d, color) { /* a-b-c-d around */
    this.tri(a, b, c, color); this.tri(a, c, d, color);
  };
  Geo.prototype.box = function (cx, cy, cz, w, h, d, color, rotYv) {
    var hw = w / 2, hh = h / 2, hd = d / 2;
    var cs = Math.cos(rotYv || 0), sn = Math.sin(rotYv || 0);
    var self = this;
    function P(x, y, z) { return [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs]; }
    var faces = [
      [[-hw,-hh,hd],[hw,-hh,hd],[hw,hh,hd],[-hw,hh,hd]],
      [[hw,-hh,-hd],[-hw,-hh,-hd],[-hw,hh,-hd],[hw,hh,-hd]],
      [[hw,-hh,hd],[hw,-hh,-hd],[hw,hh,-hd],[hw,hh,hd]],
      [[-hw,-hh,-hd],[-hw,-hh,hd],[-hw,hh,hd],[-hw,hh,-hd]],
      [[-hw,hh,hd],[hw,hh,hd],[hw,hh,-hd],[-hw,hh,-hd]],
      [[-hw,-hh,-hd],[hw,-hh,-hd],[hw,-hh,hd],[-hw,-hh,hd]]
    ];
    faces.forEach(function (f) {
      self.quad(P(f[0][0],f[0][1],f[0][2]), P(f[1][0],f[1][1],f[1][2]),
        P(f[2][0],f[2][1],f[2][2]), P(f[3][0],f[3][1],f[3][2]), color);
    });
  };
  /* Tapered tube along an axis segment a->b (fuselage, trunks, towers). */
  Geo.prototype.tube = function (a, b, r0, r1, sides, color, capEnd) {
    var axis = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    var al = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    axis = [axis[0] / al, axis[1] / al, axis[2] / al];
    var ref = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    var u = [axis[1] * ref[2] - axis[2] * ref[1], axis[2] * ref[0] - axis[0] * ref[2],
             axis[0] * ref[1] - axis[1] * ref[0]];
    var ul = Math.hypot(u[0], u[1], u[2]) || 1; u = [u[0] / ul, u[1] / ul, u[2] / ul];
    var v = [axis[1] * u[2] - axis[2] * u[1], axis[2] * u[0] - axis[0] * u[2],
             axis[0] * u[1] - axis[1] * u[0]];
    function ringPt(c, r, i) {
      var t = (i / sides) * Math.PI * 2, co = Math.cos(t) * r, si = Math.sin(t) * r;
      return [c[0] + u[0] * co + v[0] * si, c[1] + u[1] * co + v[1] * si,
              c[2] + u[2] * co + v[2] * si];
    }
    for (var i = 0; i < sides; i++) {
      this.quad(ringPt(a, r0, i), ringPt(a, r0, i + 1), ringPt(b, r1, i + 1), ringPt(b, r1, i), color);
      if (capEnd) this.tri(b, ringPt(b, r1, i), ringPt(b, r1, i + 1), color);
    }
  };
  Geo.prototype.cone = function (cx, cy, cz, r, h, sides, color) {
    this.tube([cx, cy, cz], [cx, cy + h, cz], r, 0.01, sides, color, false);
  };
  Geo.prototype.sphere = function (cx, cy, cz, rx, ry, rz, color, seg, rings) {
    seg = seg || 10; rings = rings || 7;
    function P(i, j) {
      var phi = (j / rings) * Math.PI, th = (i / seg) * Math.PI * 2;
      return [cx + rx * Math.sin(phi) * Math.cos(th), cy + ry * Math.cos(phi),
              cz + rz * Math.sin(phi) * Math.sin(th)];
    }
    for (var j = 0; j < rings; j++) for (var i = 0; i < seg; i++) {
      this.quad(P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j), color);
    }
  };
  AS.Geo = Geo;

  /* ---------------- shaders ---------------- */
  var SUN_DIR = [-0.72, 0.30, -0.38];
  (function () { var l = Math.hypot(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]);
    SUN_DIR = SUN_DIR.map(function (v) { return v / l; }); })();
  AS.SUN_DIR = SUN_DIR;
  var FOG_COLOR = [0.94, 0.70, 0.52];

  var SOLID_VS = [
    'attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol; attribute vec2 aUv;',
    'uniform mat4 uMvp; uniform mat4 uModel;',
    'varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying vec2 vUv;',
    'void main(){ vec4 w = uModel * vec4(aPos,1.0); vWorld = w.xyz;',
    ' vNor = normalize(mat3(uModel) * aNor); vCol = aCol; vUv = aUv;',
    ' gl_Position = uMvp * vec4(aPos,1.0); }'
  ].join('\n');
  var SOLID_FS = [
    'precision mediump float;',
    'varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying vec2 vUv;',
    'uniform vec3 uSun; uniform vec3 uCam; uniform vec3 uFog; uniform vec3 uTint;',
    'uniform float uEmissive; uniform float uAlpha; uniform sampler2D uTex; uniform float uUseTex;',
    'void main(){',
    ' vec3 base = vCol * uTint;',
    ' if (uUseTex > 0.5) base *= texture2D(uTex, vUv).rgb;',
    ' float diff = max(dot(normalize(vNor), uSun), 0.0);',
    ' vec3 lit = base * (0.42 + 0.78 * diff);',
    ' lit += base * vec3(0.30,0.16,0.05) * pow(max(dot(normalize(vNor), uSun),0.0), 3.0);',
    ' vec3 col = mix(lit, base * 1.25, uEmissive);',
    ' float dist = distance(uCam, vWorld);',
    ' float fog = 1.0 - exp(-dist * 0.000105);',
    ' col = mix(col, uFog, clamp(fog, 0.0, 0.92) * (1.0 - uEmissive * 0.75));',
    ' gl_FragColor = vec4(col, uAlpha); }'
  ].join('\n');
  var SKY_VS = 'attribute vec3 aPos; varying vec3 vDir; uniform mat4 uMvp;' +
    'void main(){ vDir = aPos; vec4 p = uMvp * vec4(aPos,1.0);' +
    ' gl_Position = vec4(p.xy, p.w * 0.99999, p.w); }';
  var SKY_FS = [
    'precision mediump float; varying vec3 vDir; uniform vec3 uSun;',
    'void main(){ vec3 d = normalize(vDir); float h = clamp(d.y, -0.08, 1.0);',
    ' vec3 horizon = vec3(0.99,0.66,0.38); vec3 mid = vec3(0.98,0.80,0.58);',
    ' vec3 zenith = vec3(0.30,0.52,0.82);',
    ' vec3 col = mix(horizon, mid, smoothstep(0.0,0.09,h));',
    ' col = mix(col, zenith, smoothstep(0.05,0.34,h));',
    ' float s = max(dot(d, uSun), 0.0);',
    ' col += vec3(1.0,0.55,0.22) * pow(s, 9.0) * 0.55;',
    ' col += vec3(1.0,0.78,0.45) * pow(s, 90.0) * 0.9;',
    ' col += vec3(1.0,0.95,0.82) * smoothstep(0.9993,0.9997,s) * 1.6;',
    ' gl_FragColor = vec4(col,1.0); }'
  ].join('\n');
  var WATER_FS = [
    'precision mediump float;',
    'varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying vec2 vUv;',
    'uniform vec3 uSun; uniform vec3 uCam; uniform vec3 uFog; uniform float uTime;',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }',
    'void main(){',
    ' vec3 view = normalize(uCam - vWorld);',
    ' float fres = pow(1.0 - max(view.y, 0.0), 2.0);',
    ' vec3 deep = vec3(0.05,0.32,0.48); vec3 shallow = vec3(0.13,0.55,0.62);',
    ' vec3 col = mix(deep, shallow, fres * 0.8);',
    ' vec2 cell = floor(vWorld.xz / 14.0 + vec2(uTime * 0.7, uTime * 0.23));',
    ' float sparkle = step(0.965, hash(cell));',
    ' vec3 refl = reflect(-view, vec3(0.0,1.0,0.0));',
    ' float glint = pow(max(dot(refl, uSun), 0.0), 60.0);',
    ' col += vec3(1.0,0.62,0.30) * glint * 1.1;',
    ' col += vec3(1.0,0.85,0.60) * sparkle * (0.25 + glint);',
    ' col = mix(col, vec3(0.98,0.68,0.42), fres * 0.45);',
    ' float dist = distance(uCam, vWorld);',
    ' float fog = 1.0 - exp(-dist * 0.000105);',
    ' col = mix(col, uFog, clamp(fog,0.0,0.92));',
    ' gl_FragColor = vec4(col, 0.94); }'
  ].join('\n');
  var POINT_VS = [
    'attribute vec3 aPos; attribute vec3 aCol;',
    'uniform mat4 uMvp; uniform float uPx; varying vec3 vCol;',
    'void main(){ vCol = aCol; vec4 p = uMvp * vec4(aPos,1.0);',
    ' gl_PointSize = clamp(uPx / max(p.w, 1.0), 2.0, 26.0); gl_Position = p; }'
  ].join('\n');
  var POINT_FS = 'precision mediump float; varying vec3 vCol;' +
    'void main(){ vec2 d = gl_PointCoord - 0.5; if (dot(d,d) > 0.25) discard;' +
    ' gl_FragColor = vec4(vCol, 1.0); }';

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('shader: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    var locs = {};
    ['aPos','aNor','aCol','aUv'].forEach(function (n) { locs[n] = gl.getAttribLocation(p, n); });
    ['uMvp','uModel','uSun','uCam','uFog','uTint','uEmissive','uAlpha','uTex','uUseTex','uTime','uPx']
      .forEach(function (n) { locs[n] = gl.getUniformLocation(p, n); });
    return { prog: p, loc: locs };
  }

  /* ---------------- generated building-window texture ---------------- */
  function buildingTexture(gl) {
    var c = document.createElement('canvas'); c.width = 256; c.height = 256;
    var g = c.getContext('2d');
    var rng = AS.mulberry32(4242);
    g.fillStyle = '#9a9184'; g.fillRect(0, 0, 256, 256);
    for (var y = 0; y < 12; y++) for (var x = 0; x < 8; x++) {
      var lit = rng();
      g.fillStyle = lit < 0.42 ? '#ffd98a' : lit < 0.55 ? '#ffb45e' : '#2c3e55';
      g.fillRect(7 + x * 32, 7 + y * 21, 19, 13);
    }
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }

  /* ---------------- static scene construction ---------------- */
  function buildTerrainGeo() {
    var N = 190, half = AS.WORLD_HALF, step = (half * 2) / N;
    var geo = new Geo();
    var heights = [], colors = [];
    for (var j = 0; j <= N; j++) {
      heights.push([]); colors.push([]);
      for (var i = 0; i <= N; i++) {
        var x = -half + i * step, z = -half + j * step;
        var h = AS.terrainHeight(x, z);
        heights[j].push(h);
        colors[j].push(AS.terrainColor(x, z, h, AS.terrainSlope(x, z)));
      }
    }
    /* Indexed-by-hand triangles with per-vertex biome colour. */
    function vtx(i, j) {
      geo.pos.push(-half + i * step, heights[j][i], -half + j * step);
      var e = 1;
      var hx = heights[j][Math.min(N, i + e)] - heights[j][Math.max(0, i - e)];
      var hz = heights[Math.min(N, j + e)][i] - heights[Math.max(0, j - e)][i];
      var nx = -hx / (2 * step), nz = -hz / (2 * step);
      var l = Math.hypot(nx, 1, nz);
      geo.nor.push(nx / l, 1 / l, nz / l);
      var c = colors[j][i];
      geo.col.push(c[0], c[1], c[2]);
      geo.uv.push(0, 0);
    }
    for (var jj = 0; jj < N; jj++) for (var ii = 0; ii < N; ii++) {
      vtx(ii, jj); vtx(ii, jj + 1); vtx(ii + 1, jj + 1);
      vtx(ii, jj); vtx(ii + 1, jj + 1); vtx(ii + 1, jj);
    }
    return geo;
  }

  function buildCityGeo(buildings) {
    var walls = new Geo(), solid = new Geo();
    var tones = [[1.15,1.05,0.92],[0.95,0.98,1.10],[1.10,0.92,0.85],[0.88,0.92,0.95],[1.18,1.10,0.98]];
    buildings.forEach(function (b) {
      var base = AS.CITY.elev - 2, top = base + b.h;
      var hw = b.w / 2, hd = b.d / 2;
      var tone = tones[Math.floor(b.tone * tones.length) % tones.length];
      var cs = Math.cos(b.rot), sn = Math.sin(b.rot);
      function P(x, y, z) { return [b.x + x * cs + z * sn, y, b.z - x * sn + z * cs]; }
      var sides = [
        [[-hw,hd],[hw,hd]], [[hw,-hd],[-hw,-hd]],
        [[hw,hd],[hw,-hd]], [[-hw,-hd],[-hw,hd]]
      ];
      sides.forEach(function (s) {
        var a = P(s[0][0], base, s[0][1]), bb = P(s[1][0], base, s[1][1]);
        var c = P(s[1][0], top, s[1][1]), d = P(s[0][0], top, s[0][1]);
        var before = walls.pos.length / 3;
        walls.quad(a, bb, c, d, tone);
        var wMeters = Math.hypot(bb[0] - a[0], bb[2] - a[2]);
        var uvs = [[0,0],[wMeters/52,0],[wMeters/52,b.h/52],[0,0],[wMeters/52,b.h/52],[0,b.h/52]];
        for (var k = 0; k < 6; k++) {
          walls.uv[(before + k) * 2] = uvs[k][0];
          walls.uv[(before + k) * 2 + 1] = uvs[k][1];
        }
      });
      solid.box(b.x, top + 1.2, b.z, b.w + 2, 2.4, b.d + 2, [0.32,0.30,0.32], b.rot);
      if (b.h > 130) { /* rooftop beacon mast */
        solid.tube([b.x, top, b.z], [b.x, top + 16, b.z], 0.7, 0.3, 5, [0.25,0.25,0.28]);
        solid.sphere(b.x, top + 17, b.z, 1.6, 1.6, 1.6, [1.0,0.25,0.18], 8, 6);
      }
    });
    /* Street grid with dashed centre lines. */
    var step = 118, ext = AS.CITY.radius * 0.95;
    for (var gI = -6; gI <= 6; gI++) {
      var off = gI * step + step / 2;
      solid.box(AS.CITY.x + off, AS.CITY.elev + 0.35, AS.CITY.z, 15, 0.7, ext * 2, [0.20,0.20,0.22]);
      solid.box(AS.CITY.x, AS.CITY.elev + 0.35, AS.CITY.z + off, ext * 2, 0.7, 15, [0.20,0.20,0.22]);
      for (var dash = -ext; dash < ext; dash += 46) {
        solid.box(AS.CITY.x + off, AS.CITY.elev + 0.8, AS.CITY.z + dash, 1.6, 0.3, 16, [0.95,0.85,0.45]);
        solid.box(AS.CITY.x + dash, AS.CITY.elev + 0.8, AS.CITY.z + off, 16, 0.3, 1.6, [0.95,0.85,0.45]);
      }
    }
    return { walls: walls, solid: solid };
  }

  function buildForestGeo(trees) {
    var geo = new Geo();
    var greens = [[0.10,0.36,0.16],[0.14,0.44,0.18],[0.08,0.30,0.14],[0.20,0.48,0.20]];
    trees.forEach(function (t) {
      var s = t.s, col = greens[Math.floor(t.tone * greens.length) % greens.length];
      geo.tube([t.x, t.h - 1, t.z], [t.x, t.h + 7 * s, t.z], 0.9 * s, 0.6 * s, 5, [0.36,0.24,0.15]);
      geo.cone(t.x, t.h + 5 * s, t.z, 6.4 * s, 15 * s, 7, col);
      geo.cone(t.x, t.h + 13 * s, t.z, 4.4 * s, 12 * s, 7,
        [col[0] * 1.15, col[1] * 1.12, col[2] * 1.1]);
    });
    return geo;
  }

  function buildAirfieldGeo() {
    var geo = new Geo(), glow = new Geo();
    var R = AS.RUNWAY, y = R.elev + 0.4;
    geo.box(R.x, y, R.z, R.width, 0.8, R.length, [0.16,0.16,0.18]);           /* asphalt */
    geo.box(R.x + 95, y, R.z + 120, 110, 0.7, 420, [0.34,0.34,0.36]);        /* apron */
    geo.box(R.x + 48, y, R.z + 120, 34, 0.7, 26, [0.30,0.30,0.32]);          /* taxiway */
    var white = [0.96,0.96,0.94];
    for (var d = -R.length / 2 + 60; d < R.length / 2 - 40; d += 64) {
      geo.box(R.x, y + 0.55, R.z + d, 2.2, 0.25, 30, white);                 /* centreline */
    }
    [-1, 1].forEach(function (end) {                                          /* thresholds */
      for (var sI = -3; sI <= 3; sI++) {
        geo.box(R.x + sI * 8, y + 0.55, R.z + end * (R.length / 2 - 26), 4.4, 0.25, 34, white);
      }
      geo.box(R.x - R.width / 2 + 2, y + 0.5, R.z, 1.6, 0.2, R.length - 8, white);
      geo.box(R.x + R.width / 2 - 2, y + 0.5, R.z, 1.6, 0.2, R.length - 8, white);
    });
    for (var e = -R.length / 2; e <= R.length / 2; e += 82) {                 /* edge lights */
      glow.sphere(R.x - R.width / 2 - 4, y + 1.4, R.z + e, 1.3, 1.3, 1.3, [1.0,0.85,0.45], 6, 5);
      glow.sphere(R.x + R.width / 2 + 4, y + 1.4, R.z + e, 1.3, 1.3, 1.3, [1.0,0.85,0.45], 6, 5);
    }
    /* PAPI glide-path lights beside the south threshold. */
    for (var p = 0; p < 4; p++) {
      glow.box(R.x - R.width / 2 - 16 - p * 7, y + 1.6, R.z + R.length / 2 - 150,
        4.6, 2.2, 2.2, p < 2 ? [1,1,1] : [1,0.16,0.12]);
    }
    /* Hangars, tower, windsock. */
    geo.box(R.x + 150, y + 13, R.z + 40, 74, 26, 96, [0.62,0.30,0.20]);
    geo.box(R.x + 150, y + 28, R.z + 40, 80, 5, 102, [0.30,0.32,0.36]);
    geo.box(R.x + 150, y + 13, R.z + 210, 74, 26, 96, [0.24,0.42,0.52]);
    geo.box(R.x + 150, y + 28, R.z + 210, 80, 5, 102, [0.30,0.32,0.36]);
    geo.tube([R.x + 190, y, R.z - 90], [R.x + 190, y + 52, R.z - 90], 7, 5.5, 8, [0.88,0.86,0.82]);
    geo.box(R.x + 190, y + 58, R.z - 90, 22, 12, 22, [0.10,0.22,0.34]);
    geo.box(R.x + 190, y + 65.5, R.z - 90, 26, 3, 26, [0.85,0.35,0.16]);
    geo.tube([R.x - 70, y, R.z + 300], [R.x - 70, y + 17, R.z + 300], 0.5, 0.4, 5, [0.9,0.9,0.9]);
    geo.tube([R.x - 70, y + 16.4, R.z + 300], [R.x - 58, y + 15.2, R.z + 306], 2.2, 0.7, 7, [1.0,0.48,0.10]);
    return { solid: geo, glow: glow };
  }

  function buildLandmarksGeo() {
    var geo = new Geo(), glow = new Geo();
    /* Lighthouse on the western point. */
    var lx = AS.coastX(300) + 60, lz = 300, ly = Math.max(AS.terrainHeight(lx, lz), 4);
    for (var i = 0; i < 5; i++) {
      geo.tube([lx, ly + i * 11, lz], [lx, ly + (i + 1) * 11, lz],
        7 - i * 0.7, 6.3 - i * 0.7, 10, i % 2 ? [0.92,0.92,0.90] : [0.85,0.22,0.16]);
    }
    geo.box(lx, ly + 58, lz, 9, 7, 9, [0.12,0.20,0.30]);
    glow.sphere(lx, ly + 58, lz, 3.2, 3.2, 3.2, [1.0,0.9,0.55], 8, 6);
    geo.cone(lx, ly + 61.5, lz, 7, 8, 10, [0.16,0.16,0.20]);
    /* River bridge with two pylons and cables. */
    var bx = -150, bz = AS.riverZ(bx);
    geo.box(bx, 34, bz, 26, 4, 340, [0.42,0.44,0.48]);
    [-95, 95].forEach(function (off) {
      geo.box(bx - 10, 30, bz + off, 4, 62, 4, [0.85,0.40,0.18]);
      geo.box(bx + 10, 30, bz + off, 4, 62, 4, [0.85,0.40,0.18]);
      geo.box(bx, 58, bz + off, 26, 4, 4, [0.85,0.40,0.18]);
    });
    for (var cI = -4; cI <= 4; cI++) {
      if (!cI) continue;
      geo.tube([bx, 60, bz + (cI > 0 ? 95 : -95)], [bx, 36, bz + cI * 34],
        0.35, 0.35, 4, [0.95,0.95,0.95]);
    }
    /* Red-rock spires and hoodoos along the canyon walls. */
    var spireRng = AS.mulberry32(31337);
    for (var sI = 0; sI < 30; sI++) {
      var sz2 = 500 + spireRng() * 3200;
      var side = spireRng() < 0.5 ? -1 : 1;
      var sx2 = AS.canyonCenterX(sz2) + side * (400 + spireRng() * 520);
      var sy = AS.terrainHeight(sx2, sz2);
      if (sy < 90) continue;
      var sh = 26 + spireRng() * 62, sr = 30 + spireRng() * 44;
      var reds = [[0.72,0.38,0.24],[0.80,0.48,0.30],[0.62,0.32,0.20]];
      geo.tube([sx2, sy - 10, sz2], [sx2, sy + sh, sz2], sr, sr * 0.52, 7, reds[sI % 3], true);
    }
    /* Sailboats on the bay. */
    var rng = AS.mulberry32(777);
    for (var bI = 0; bI < 9; bI++) {
      var sx = -2300 + rng() * 900, sz = -1800 + rng() * 3600;
      if (sx > AS.coastX(sz) - 160) continue;
      var rot = rng() * Math.PI * 2, cs = Math.cos(rot), sn = Math.sin(rot);
      function BP(x, y, z) { return [sx + x * cs + z * sn, y, sz - x * sn + z * cs]; }
      geo.quad(BP(-4,0.5,-13), BP(4,0.5,-13), BP(2.6,3.4,12), BP(-2.6,3.4,12), [0.94,0.94,0.92]);
      geo.tube(BP(0,2,0), BP(0,26,0), 0.35, 0.25, 5, [0.4,0.3,0.2]);
      geo.tri(BP(0,25,0), BP(0,4,0), BP(0,4,11), [1.0,0.97,0.90]);
      geo.tri(BP(0,23,0), BP(0,4,0), BP(0,4,-9), [1.0,0.55,0.20]);
    }
    return { solid: geo, glow: glow };
  }

  function buildCloudGeo(clouds) {
    var geo = new Geo();
    clouds.forEach(function (cloud) {
      var rng = AS.mulberry32(cloud.seed);
      for (var i = 0; i < cloud.puffs; i++) {
        var ox = (rng() - 0.5) * cloud.s * 1.5;
        var oz = (rng() - 0.5) * cloud.s * 0.7;
        var r = cloud.s * (0.22 + rng() * 0.2);
        var warm = 0.92 + rng() * 0.08;
        geo.sphere(cloud.x + ox, cloud.y + (rng() - 0.5) * 30, cloud.z + oz,
          r, r * 0.33, r * 0.70, [1.02 * warm, 0.95 * warm, 0.90 * warm], 12, 8);
      }
    });
    return geo;
  }

  /* The aeroplane: cream-and-coral tourer, local +Z is the tail, nose -Z. */
  function buildPlaneGeo() {
    var geo = new Geo();
    var cream = [0.97,0.94,0.88], coral = [0.92,0.34,0.16], teal = [0.06,0.45,0.52];
    var dark = [0.10,0.14,0.20], glass = [0.08,0.20,0.32];
    geo.tube([0,0,4.6], [0,0.15,1.2], 0.32, 0.78, 10, cream);        /* rear fuselage */
    geo.tube([0,0.15,1.2], [0,0.25,-1.6], 0.78, 0.92, 12, cream);    /* cabin */
    geo.tube([0,0.25,-1.6], [0,0.18,-3.4], 0.92, 0.72, 12, coral);   /* engine cowling */
    geo.tube([0,0.18,-3.4], [0,0.18,-3.85], 0.72, 0.30, 12, dark);   /* spinner base */
    geo.sphere(0, 0.72, -0.35, 0.66, 0.55, 1.35, glass, 12, 8);       /* canopy */
    geo.box(0, 0.10, -0.55, 11.6, 0.20, 1.85, cream);                 /* main wing */
    geo.box(-5.35, 0.12, -0.55, 1.1, 0.24, 1.9, coral);               /* wing tips */
    geo.box(5.35, 0.12, -0.55, 1.1, 0.24, 1.9, coral);
    geo.box(0, 0.115, -1.28, 11.6, 0.10, 0.42, teal);                 /* wing stripe */
    geo.box(0, 0.42, 4.35, 4.1, 0.16, 1.25, cream);                   /* tailplane */
    geo.box(-1.85, 0.44, 4.35, 0.5, 0.2, 1.3, coral);
    geo.box(1.85, 0.44, 4.35, 0.5, 0.2, 1.3, coral);
    geo.quad([0,0.25,3.1],[0,0.25,4.95],[0,2.05,4.85],[0,1.75,3.75], coral); /* fin */
    geo.quad([0.02,0.9,3.55],[0.02,0.9,4.9],[0.02,2.0,4.82],[0.02,1.72,3.9], teal);
    geo.box(0, -0.28, 0.4, 1.72, 0.34, 3.4, teal);                    /* belly stripe */
    geo.sphere(-5.8, 0.10, -0.55, 0.20, 0.20, 0.20, [1,0.2,0.15], 6, 5);  /* nav lights */
    geo.sphere(5.8, 0.10, -0.55, 0.20, 0.20, 0.20, [0.2,1,0.35], 6, 5);
    return geo;
  }
  function buildGearGeo() {
    var geo = new Geo();
    var strut = [0.75,0.77,0.80], tyre = [0.08,0.08,0.10];
    [-1.55, 1.55].forEach(function (x) {
      geo.tube([x * 0.72, -0.35, -0.7], [x, -1.55, -0.7], 0.11, 0.11, 6, strut);
      geo.tube([x - 0.22, -1.72, -0.7], [x + 0.22, -1.72, -0.7], 0.46, 0.46, 10, tyre, true);
      geo.box(x, -1.05, -0.7, 0.55, 0.9, 1.5, [0.92,0.34,0.16]);      /* wheel spat */
    });
    geo.tube([0, -0.5, -2.7], [0, -1.6, -2.85], 0.10, 0.10, 6, strut);
    geo.tube([-0.18, -1.76, -2.85], [0.18, -1.76, -2.85], 0.38, 0.38, 10, tyre, true);
    return geo;
  }
  function buildPropGeo() {
    var geo = new Geo();
    geo.box(0, 0, 0, 0.34, 4.9, 0.10, [0.13,0.11,0.10]);
    geo.box(0, 2.28, 0, 0.38, 0.42, 0.12, [0.98,0.80,0.25]);
    geo.box(0, -2.28, 0, 0.38, 0.42, 0.12, [0.98,0.80,0.25]);
    geo.sphere(0, 0, -0.18, 0.34, 0.34, 0.55, [0.92,0.34,0.16], 10, 7);
    return geo;
  }
  function buildRingGeo() {
    var geo = new Geo();
    var seg = 40, tubeSeg = 8, R = 1, r = 0.045;
    function P(i, j) {
      var a = (i / seg) * Math.PI * 2, b = (j / tubeSeg) * Math.PI * 2;
      var cx = Math.cos(a) * R, cy = Math.sin(a) * R;
      return [cx + Math.cos(a) * Math.cos(b) * r, cy + Math.sin(a) * Math.cos(b) * r,
              Math.sin(b) * r];
    }
    for (var i = 0; i < seg; i++) for (var j = 0; j < tubeSeg; j++) {
      geo.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), [1, 1, 1]);
    }
    return geo;
  }
  function buildDiscGeo() {
    var geo = new Geo();
    var seg = 36;
    for (var i = 0; i < seg; i++) {
      var a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      geo.tri([0,0,0], [Math.cos(a0), Math.sin(a0), 0], [Math.cos(a1), Math.sin(a1), 0], [1,1,1]);
    }
    return geo;
  }

  /* ---------------- renderer ---------------- */
  function Renderer(canvas) {
    var gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) return null;
    this.gl = gl;
    this.solid = program(gl, SOLID_VS, SOLID_FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.water = program(gl, SOLID_VS, WATER_FS);
    this.points = program(gl, POINT_VS, POINT_FS);
    this.buildingTex = buildingTexture(gl);

    var buildings = AS.buildCity(20261219);
    this.buildings = buildings;
    var city = buildCityGeo(buildings);
    var field = buildAirfieldGeo();
    var marks = buildLandmarksGeo();
    var waterGeo = new Geo();
    waterGeo.quad([-9000,0.4,9000],[9000,0.4,9000],[9000,0.4,-9000],[-9000,0.4,-9000],[1,1,1]);
    var skyGeo = new Geo();
    skyGeo.box(0, 0, 0, 2, 2, 2, [1,1,1]); /* planar faces: exact ray dirs */

    this.buffers = {
      terrain: this.upload(buildTerrainGeo()),
      water: this.upload(waterGeo),
      sky: this.upload(skyGeo),
      cityWalls: this.upload(city.walls),
      citySolid: this.upload(city.solid),
      forest: this.upload(buildForestGeo(AS.scatterTrees(1357, 1500))),
      field: this.upload(field.solid),
      fieldGlow: this.upload(field.glow),
      marks: this.upload(marks.solid),
      marksGlow: this.upload(marks.glow),
      clouds: this.upload(buildCloudGeo(AS.scatterClouds(2468, 34))),
      plane: this.upload(buildPlaneGeo()),
      gear: this.upload(buildGearGeo()),
      prop: this.upload(buildPropGeo()),
      ring: this.upload(buildRingGeo()),
      disc: this.upload(buildDiscGeo())
    };
    this.pointBuffer = gl.createBuffer();
  }
  Renderer.prototype.upload = function (geo) {
    var gl = this.gl;
    function buf(data) {
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      return b;
    }
    return { pos: buf(geo.pos), nor: buf(geo.nor), col: buf(geo.col), uv: buf(geo.uv),
             count: geo.pos.length / 3 };
  };
  Renderer.prototype.bindGeo = function (prog, buffer) {
    var gl = this.gl, loc = prog.loc;
    function attr(name, buf, size) {
      if (loc[name] < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc[name]);
      gl.vertexAttribPointer(loc[name], size, gl.FLOAT, false, 0, 0);
    }
    attr('aPos', buffer.pos, 3);
    attr('aNor', buffer.nor, 3);
    attr('aCol', buffer.col, 3);
    attr('aUv', buffer.uv, 2);
  };
  Renderer.prototype.drawGeo = function (prog, buffer, vp, model, opts) {
    var gl = this.gl, loc = prog.loc;
    opts = opts || {};
    gl.useProgram(prog.prog);
    this.bindGeo(prog, buffer);
    gl.uniformMatrix4fv(loc.uMvp, false, mul(vp, model));
    if (loc.uModel) gl.uniformMatrix4fv(loc.uModel, false, model);
    if (loc.uSun) gl.uniform3fv(loc.uSun, SUN_DIR);
    if (loc.uCam) gl.uniform3fv(loc.uCam, this.camPos);
    if (loc.uFog) gl.uniform3fv(loc.uFog, FOG_COLOR);
    if (loc.uTint) gl.uniform3fv(loc.uTint, opts.tint || [1, 1, 1]);
    if (loc.uEmissive) gl.uniform1f(loc.uEmissive, opts.emissive || 0);
    if (loc.uAlpha) gl.uniform1f(loc.uAlpha, opts.alpha == null ? 1 : opts.alpha);
    if (loc.uTime) gl.uniform1f(loc.uTime, this.time || 0);
    if (loc.uUseTex) gl.uniform1f(loc.uUseTex, opts.tex ? 1 : 0);
    if (opts.tex && loc.uTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.buildingTex);
      gl.uniform1i(loc.uTex, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, buffer.count);
  };

  /* state: {camPos, camTarget, camUp, plane:{x,y,z,heading,pitch,roll,propAngle,gear,visible},
             rings, ringIndex, ringPulse, time, particles:[{x,y,z,r,g,b}]} */
  Renderer.prototype.draw = function (state) {
    var gl = this.gl, canvas = gl.canvas;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    this.camPos = state.camPos;
    this.time = state.time;
    var aspect = w / Math.max(h, 1);
    var proj = perspective(1.08, aspect, 0.5, 16000);
    var view = lookAt(state.camPos, state.camTarget, state.camUp || [0, 1, 0]);
    var vp = mul(proj, view);
    var I = ident();

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(FOG_COLOR[0], FOG_COLOR[1], FOG_COLOR[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    /* Sky dome (depth pinned just inside the far plane). */
    gl.depthMask(false);
    this.drawGeo(this.sky, this.buffers.sky, mul(proj, lookAt([0,0,0],
      [state.camTarget[0] - state.camPos[0], state.camTarget[1] - state.camPos[1],
       state.camTarget[2] - state.camPos[2]], state.camUp || [0,1,0])), I);
    gl.depthMask(true);

    this.drawGeo(this.solid, this.buffers.terrain, vp, I);
    this.drawGeo(this.solid, this.buffers.citySolid, vp, I);
    this.drawGeo(this.solid, this.buffers.cityWalls, vp, I, { tex: true });
    this.drawGeo(this.solid, this.buffers.forest, vp, I);
    this.drawGeo(this.solid, this.buffers.field, vp, I);
    this.drawGeo(this.solid, this.buffers.marks, vp, I);
    this.drawGeo(this.solid, this.buffers.fieldGlow, vp, I, { emissive: 0.85 });
    this.drawGeo(this.solid, this.buffers.marksGlow, vp, I, { emissive: 0.9 });

    /* Sea over the seabed. */
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.drawGeo(this.water, this.buffers.water, vp, I);
    gl.disable(gl.BLEND);

    /* Course rings: active gold and pulsing, next pale, cleared green. */
    var self = this;
    (state.rings || []).forEach(function (ring, i) {
      var done = i < state.ringIndex, active = i === state.ringIndex;
      var next = i === state.ringIndex + 1;
      if (done) return;
      if (!active && !next && i > state.ringIndex + 2) return;
      var tint = done ? [0.25, 0.95, 0.45] : active ? [1.0, 0.72, 0.10]
        : next ? [0.75, 0.85, 1.0] : [0.55, 0.62, 0.75];
      var pulse = active ? 1 + Math.sin(state.ringPulse * 4.2) * 0.035 : 1;
      var model = mul(translate(ring.x, ring.y, ring.z),
        mul(rotY(-ring.heading), scaleM(ring.r * pulse, ring.r * pulse, ring.r * pulse)));
      self.drawGeo(self.solid, self.buffers.ring, vp, model,
        { tint: tint, emissive: active ? 0.95 : 0.55, alpha: done ? 0.5 : 1 });
      if (active) { /* soft halo disc so the gate reads at thumbnail size */
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        self.drawGeo(self.solid, self.buffers.disc, vp, model,
          { tint: [1.0, 0.80, 0.25], emissive: 1, alpha: 0.13 + Math.sin(state.ringPulse * 4.2) * 0.04 });
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    });

    /* Clouds drift slowly east. */
    var drift = (state.time * 6) % 10400;
    this.drawGeo(this.solid, this.buffers.clouds, vp,
      translate(drift > 5200 ? drift - 10400 : drift, 0, 0), { emissive: 0.66 });

    /* Aeroplane + shadow + propeller blur. */
    var p = state.plane;
    if (p && p.visible !== false) {
      var groundY = Math.max(AS.terrainHeight(p.x, p.z), 0.6);
      var agl = clamp(p.y - groundY, 0, 500);
      if (agl < 420) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        var shScale = 9 + agl * 0.05;
        this.drawGeo(this.solid, this.buffers.disc, vp,
          mul(translate(p.x, groundY + 1.6, p.z),
            mul(rotX(-Math.PI / 2), scaleM(shScale, shScale * 0.62, 1))),
          { tint: [0.02, 0.03, 0.05], emissive: 1, alpha: 0.34 * (1 - agl / 460) });
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      var planeModel = mul(translate(p.x, p.y, p.z),
        mul(rotY(-p.heading), mul(rotX(p.pitch), rotZ(-p.roll))));
      this.drawGeo(this.solid, this.buffers.plane, vp, planeModel);
      if (p.gear > 0.4) this.drawGeo(this.solid, this.buffers.gear, vp, planeModel);
      var propModel = mul(planeModel,
        mul(translate(0, 0.18, -3.95), rotZ(p.propAngle)));
      this.drawGeo(this.solid, this.buffers.prop, vp, propModel);
      if (p.throttle > 0.25) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        this.drawGeo(this.solid, this.buffers.disc, vp,
          mul(planeModel, mul(translate(0, 0.18, -3.9), scaleM(2.55, 2.55, 1))),
          { tint: [0.85, 0.85, 0.88], emissive: 0.6, alpha: 0.16 });
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }

    /* Celebration / dust particles. */
    if (state.particles && state.particles.length) {
      var data = [];
      state.particles.forEach(function (pt) { data.push(pt.x, pt.y, pt.z, pt.r, pt.g, pt.b); });
      gl.useProgram(this.points.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      var loc = this.points.loc;
      gl.enableVertexAttribArray(loc.aPos);
      gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(loc.aCol);
      gl.vertexAttribPointer(loc.aCol, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(loc.uMvp, false, vp);
      gl.uniform1f(loc.uPx, h * 2.4);
      gl.drawArrays(gl.POINTS, 0, state.particles.length);
    }
  };
  AS.Renderer = Renderer;
})();
