/* Aurelia Skyways — world definition.
   One hand-shaped island: a glittering western sea and sandy coast, a river
   running down from snow-capped north-eastern peaks, patchwork fields and
   pine forest on the plains, a sunset city of lit towers, and a red-rock
   canyon slalom in the south-east. Everything is analytic and seeded, so
   the island is identical on every load and in every screenshot. */
(function () {
  'use strict';
  var AS = (window.AS = window.AS || {});

  /* ---------- deterministic random + value noise ---------- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  AS.mulberry32 = mulberry32;

  function hash2(ix, iz) {
    var h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function smoothNoise(x, z) {
    var ix = Math.floor(x), iz = Math.floor(z);
    var fx = x - ix, fz = z - iz;
    var ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    var a = hash2(ix, iz), b = hash2(ix + 1, iz);
    var c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  }
  function fbm(x, z, octaves) {
    var sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (var i = 0; i < octaves; i++) {
      sum += amp * smoothNoise(x * freq, z * freq);
      norm += amp; amp *= 0.5; freq *= 2.03;
    }
    return sum / norm; /* 0..1 */
  }
  AS.fbm = fbm;
  AS.smoothNoise = smoothNoise;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, v) {
    var t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  AS.clamp = clamp; AS.lerp = lerp; AS.smoothstep = smoothstep;

  /* ---------- island geography (metres, x east, z south, y up) ---------- */
  var WORLD_HALF = 4200;          /* terrain spans +/- this */
  var SEA_LEVEL = 0;
  var RUNWAY = { x: -650, z: 1550, heading: 0, length: 980, width: 64, elev: 26 };
  var CITY = { x: 950, z: 1350, radius: 780, elev: 30 };
  var PEAKS = [
    { x: 2700, z: -2700, h: 720, r: 1500 },
    { x: 1500, z: -3100, h: 560, r: 1200 },
    { x: 3400, z: -1300, h: 600, r: 1250 },
    { x: 600,  z: -3300, h: 420, r: 1100 },
    { x: 3000, z: -300,  h: 380, r: 1000 }
  ];

  function coastX(z) { return -1550 + 520 * Math.sin(z * 0.00055 + 0.8) + 240 * Math.sin(z * 0.0016); }
  function riverZ(x) { return -700 + 430 * Math.sin(x * 0.00075 + 1.2) + 120 * Math.sin(x * 0.0021); }
  function canyonCenterX(z) { return 2350 + 680 * Math.sin(z * 0.00105 + 0.4); }
  AS.coastX = coastX; AS.riverZ = riverZ; AS.canyonCenterX = canyonCenterX;

  /* Raw island height before airfield / city flattening. */
  function rawHeight(x, z) {
    var landT = smoothstep(-260, 900, x - coastX(z));       /* 0 sea -> 1 inland */
    var h = -26 + landT * 46;                               /* seabed to coastal plain */
    h += landT * fbm(x * 0.00045 + 7, z * 0.00045 + 3, 4) * 120;   /* rolling hills */
    h += landT * smoothstep(-600, -2600, z) * 90;           /* rise toward the north */
    for (var i = 0; i < PEAKS.length; i++) {
      var p = PEAKS[i];
      var dx = x - p.x, dz = z - p.z;
      var d2 = (dx * dx + dz * dz) / (p.r * p.r);
      if (d2 < 2.2) {
        var ridge = Math.exp(-d2 * 1.55);
        var jag = 0.72 + 0.55 * fbm(x * 0.0016 + i * 9, z * 0.0016, 4);
        h += p.h * ridge * jag;
      }
    }
    /* South-east canyon: a high red plateau with a winding carved channel. */
    var canyonMask = smoothstep(500, 1500, z) * smoothstep(700, 1500, x);
    if (canyonMask > 0) {
      var plateau = 262 + fbm(x * 0.0008 + 21, z * 0.0008, 3) * 55;
      var dc = Math.abs(x - canyonCenterX(z));
      var channel = Math.pow(Math.exp(-(dc * dc) / (2 * 205 * 205)), 0.62);
      var canyonH = lerp(plateau, 44 + fbm(z * 0.002, 4, 2) * 16, channel);
      h = lerp(h, Math.max(h, canyonH), canyonMask);
    }
    /* River valley from the foothills to the sea. */
    var dr = Math.abs(z - riverZ(x));
    if (x < 2400 && dr < 420) {
      var carve = Math.exp(-(dr * dr) / (2 * 120 * 120));
      h = lerp(h, Math.min(h, 7), carve * smoothstep(-1900, -900, x) * 0.92);
    }
    return h;
  }

  /* Flattened height used by physics, colouring and mesh alike. */
  function terrainHeight(x, z) {
    var h = rawHeight(x, z);
    /* City bench. */
    var dcx = x - CITY.x, dcz = z - CITY.z;
    var dc = Math.sqrt(dcx * dcx + dcz * dcz);
    h = lerp(CITY.elev, h, smoothstep(CITY.radius * 0.72, CITY.radius * 1.25, dc));
    /* Airfield bench around the runway. */
    var rx = x - RUNWAY.x, rz = z - RUNWAY.z;
    var along = Math.abs(rz), across = Math.abs(rx);
    var fieldT = smoothstep(150, 420, across) ;
    fieldT = Math.max(fieldT, smoothstep(RUNWAY.length * 0.62, RUNWAY.length * 0.95, along));
    h = lerp(RUNWAY.elev, h, clamp(fieldT, 0, 1));
    return h;
  }
  AS.terrainHeight = terrainHeight;
  AS.WORLD_HALF = WORLD_HALF;
  AS.SEA_LEVEL = SEA_LEVEL;
  AS.RUNWAY = RUNWAY;
  AS.CITY = CITY;

  function terrainSlope(x, z) {
    var e = 26;
    var dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
    var dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
    return Math.sqrt(dx * dx + dz * dz) / (2 * e);
  }
  AS.terrainSlope = terrainSlope;

  /* ---------- biome colour for one terrain vertex ---------- */
  function mix3(a, b, t) {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }
  var PAL = {
    seabed: [0.10, 0.34, 0.42], sand: [0.93, 0.82, 0.58], wetSand: [0.78, 0.68, 0.48],
    grass: [0.30, 0.58, 0.26], meadow: [0.48, 0.68, 0.30], forestFloor: [0.16, 0.40, 0.20],
    rock: [0.46, 0.42, 0.40], cliff: [0.55, 0.47, 0.40], snow: [0.97, 0.98, 1.00],
    canyonWall: [0.72, 0.38, 0.24], canyonFloor: [0.82, 0.58, 0.38],
    riverBank: [0.55, 0.62, 0.38], riverWater: [0.16, 0.48, 0.62],
    cityGround: [0.52, 0.52, 0.55], fieldA: [0.62, 0.72, 0.28], fieldB: [0.85, 0.72, 0.34],
    fieldC: [0.38, 0.62, 0.30], fieldD: [0.70, 0.58, 0.30]
  };
  function terrainColor(x, z, h, slope) {
    var n = fbm(x * 0.004 + 31, z * 0.004, 3);
    var col;
    if (h < 1.5) col = mix3(PAL.seabed, PAL.wetSand, smoothstep(-16, 1.5, h));
    else if (h < 9) col = mix3(PAL.wetSand, PAL.sand, smoothstep(1.5, 9, h));
    else if (h < 22) col = mix3(PAL.sand, PAL.meadow, smoothstep(9, 22, h));
    else {
      col = mix3(PAL.grass, PAL.meadow, n);
      /* Patchwork farm fields on the gentle southern plains. */
      var fieldMask = smoothstep(0.25, 0.08, slope) * smoothstep(300, 900, z)
        * smoothstep(1500, 700, x) * smoothstep(24, 40, h) * smoothstep(120, 70, h);
      if (fieldMask > 0.02) {
        var cell = hash2(Math.floor(x / 340), Math.floor(z / 340));
        var fc = cell < 0.28 ? PAL.fieldA : cell < 0.52 ? PAL.fieldB
          : cell < 0.78 ? PAL.fieldC : PAL.fieldD;
        col = mix3(col, fc, fieldMask * 0.9);
      }
      var forest = smoothstep(0.52, 0.72, fbm(x * 0.0009 + 51, z * 0.0009, 3))
        * smoothstep(0.55, 0.2, slope) * smoothstep(300, 180, h);
      col = mix3(col, PAL.forestFloor, forest * 0.85);
    }
    /* Canyon reds override by region and steepness. */
    var canyonMask = smoothstep(700, 1500, z) * smoothstep(900, 1600, x);
    if (canyonMask > 0 && h > 26) {
      var band = 0.5 + 0.5 * Math.sin(h * 0.07 + n * 2.0);
      var strata = mix3([0.62, 0.34, 0.22], [0.86, 0.60, 0.40], band);
      var red = mix3(PAL.canyonFloor, strata, clamp(0.30 + slope * 1.05, 0, 1));
      col = mix3(col, red, canyonMask * smoothstep(28, 58, h));
    }
    /* River ribbon. */
    var dr = Math.abs(z - riverZ(x));
    if (x < 2400 && h < 30) {
      col = mix3(col, PAL.riverBank, smoothstep(150, 70, dr) * 0.8);
      col = mix3(col, PAL.riverWater, smoothstep(62, 26, dr));
    }
    /* City ground. */
    var dcx = x - CITY.x, dcz = z - CITY.z;
    var dc = Math.sqrt(dcx * dcx + dcz * dcz);
    col = mix3(col, PAL.cityGround, smoothstep(CITY.radius * 0.95, CITY.radius * 0.7, dc) * 0.92);
    /* Rock then snow with altitude and steepness. */
    col = mix3(col, PAL.cliff, smoothstep(0.45, 0.95, slope) * smoothstep(60, 160, h));
    col = mix3(col, [0.31, 0.30, 0.34], smoothstep(270, 410, h) * 0.85);
    col = mix3(col, PAL.snow, smoothstep(470, 590, h + n * 60) * smoothstep(1.15, 0.55, slope));
    var shade = 0.92 + n * 0.16;
    return [clamp(col[0] * shade, 0, 1), clamp(col[1] * shade, 0, 1), clamp(col[2] * shade, 0, 1)];
  }
  AS.terrainColor = terrainColor;

  /* ---------- city towers, houses, trees (seeded placement) ---------- */
  function buildCity(seed) {
    var rng = mulberry32(seed);
    var buildings = [];
    var step = 118;
    for (var gx = -6; gx <= 6; gx++) {
      for (var gz = -6; gz <= 6; gz++) {
        var x = CITY.x + gx * step + (rng() - 0.5) * 26;
        var z = CITY.z + gz * step + (rng() - 0.5) * 26;
        var d = Math.sqrt((x - CITY.x) * (x - CITY.x) + (z - CITY.z) * (z - CITY.z));
        if (d > CITY.radius * 0.92 || rng() < 0.16) continue;
        var centrality = 1 - d / (CITY.radius * 0.92);
        var height = 30 + Math.pow(centrality, 1.5) * 215 + rng() * 48;
        buildings.push({
          x: x, z: z, w: 38 + rng() * 26, d: 38 + rng() * 26,
          h: height, tone: rng(), rot: (rng() < 0.5 ? 0 : Math.PI / 2)
        });
      }
    }
    return buildings;
  }
  AS.buildCity = buildCity;

  function scatterTrees(seed, count) {
    var rng = mulberry32(seed);
    var trees = [];
    var guard = 0;
    while (trees.length < count && guard++ < count * 30) {
      var x = (rng() * 2 - 1) * (WORLD_HALF - 200);
      var z = (rng() * 2 - 1) * (WORLD_HALF - 200);
      var h = terrainHeight(x, z);
      if (h < 24 || h > 320) continue;
      if (terrainSlope(x, z) > 0.5) continue;
      var dc = Math.sqrt((x - CITY.x) * (x - CITY.x) + (z - CITY.z) * (z - CITY.z));
      if (dc < CITY.radius * 1.05) continue;
      if (Math.abs(x - RUNWAY.x) < 260 && Math.abs(z - RUNWAY.z) < RUNWAY.length * 0.75) continue;
      if (x > 1050 && z > 650) continue; /* bare red rock in the canyon */
      var density = fbm(x * 0.0009 + 51, z * 0.0009, 3);
      if (rng() > density * 1.25) continue;
      trees.push({ x: x, z: z, h: h, s: 0.75 + rng() * 0.9, tone: rng() });
    }
    return trees;
  }
  AS.scatterTrees = scatterTrees;

  function scatterClouds(seed, count) {
    var rng = mulberry32(seed);
    var clouds = [];
    for (var i = 0; i < count; i++) {
      clouds.push({
        x: (rng() * 2 - 1) * 5200, z: (rng() * 2 - 1) * 5200,
        y: 980 + rng() * 460, s: 190 + rng() * 330, puffs: 5 + Math.floor(rng() * 4),
        seed: Math.floor(rng() * 1e9)
      });
    }
    return clouds;
  }
  AS.scatterClouds = scatterClouds;

  /* ---------- missions: ordered glowing rings, then land at home ---------- */
  function ring(x, y, z) { return { x: x, y: y, z: z, r: 58 }; }
  var MISSIONS = [
    {
      id: 'coastal', name: 'Coastal Run', tagline: 'North along the glittering shore, over the river mouth, home down the coast.',
      rings: [
        ring(-650, 210, 520), ring(-1050, 260, -150), ring(-1350, 300, -950),
        ring(-1150, 340, -1750), ring(-350, 380, -2150), ring(650, 420, -1950),
        ring(1050, 400, -1150), ring(350, 340, -450), ring(-450, 290, 250),
        ring(-650, 240, 980)
      ]
    },
    {
      id: 'canyon', name: 'Canyon Slalom', tagline: 'Thread the red-rock channel east, climb out over the plateau, glide home.',
      rings: [
        ring(150, 320, 1550), ring(1150, 380, 2050), ring(2050, 330, 2450),
        ring(canyonCenterX(3050), 240, 3050), ring(canyonCenterX(2500), 225, 2500),
        ring(canyonCenterX(1950), 230, 1950), ring(canyonCenterX(1400), 240, 1400),
        ring(canyonCenterX(850), 260, 850), ring(1750, 420, 250),
        ring(750, 400, 650), ring(-150, 320, 1150), ring(-650, 250, 1050)
      ]
    },
    {
      id: 'city', name: 'Sunset City Circuit', tagline: 'Low passes between the lit towers, a harbour turn, then final approach.',
      rings: [
        ring(-150, 300, 1350), ring(650, 330, 820), ring(1350, 360, 900),
        ring(1600, 300, 1500), ring(1150, 270, 2050), ring(450, 300, 2150),
        ring(150, 380, 1550), ring(950, 430, 1250), ring(250, 340, 850),
        ring(-650, 250, 1000)
      ]
    },
    {
      id: 'free', name: 'Free Flight', tagline: 'No rings, no clock. Explore the island and land when you like.',
      rings: []
    }
  ];
  /* Ring facing: perpendicular to the route through its neighbours. */
  MISSIONS.forEach(function (m) {
    m.rings.forEach(function (r, i) {
      var prev = i === 0 ? { x: RUNWAY.x, z: RUNWAY.z } : m.rings[i - 1];
      var next = i === m.rings.length - 1 ? { x: RUNWAY.x, z: RUNWAY.z - 400 } : m.rings[i + 1];
      r.heading = Math.atan2(next.x - prev.x, -(next.z - prev.z));
    });
  });
  AS.MISSIONS = MISSIONS;

  AS.DIFFICULTIES = [
    { id: 'calm', name: 'Calm', wind: 1.5, gust: 0.4, mult: 1 },
    { id: 'breezy', name: 'Breezy', wind: 5, gust: 1.6, mult: 1.25 },
    { id: 'gusty', name: 'Gusty', wind: 9, gust: 3.4, mult: 1.6 }
  ];
})();
