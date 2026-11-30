
// ---------------------------------------------------------------- app
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const IN = 0.0254, LBF = 4.448222, REC_DT = 0.002;
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phoneMQ = window.matchMedia('(max-width: 760px)');
  const IS_APP = !!window.ASL_APP;
  const STORE_KEY = 'asl.v2';
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (_) { return null; } },
    set(v) { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (_) { /* storage unavailable */ } },
  };
  const PRESET_SHORT = { mine: 'My 04 LQ4', fox: 'Fox', sn95: 'SN95', s197: 'S197', s550: 'S550' };
  const TRACK_SHORT = { '2.2': 'Sticky', '1.9': 'Good prep', '1.6': 'Marginal', '1.2': 'Street' };

  // "mine": 2004 V6 Mustang, iron 6.0 LQ4 with a 7875 turbo and 4in front-mount intercooler, 4L80E,
  // 3.73 gears, tubular front end, 10 gal trunk cell, full interior. Weights are estimates from the parts list.
  // Leaves at 2,800 rpm on 5 psi off the foot brake.
  const PRESETS = {
    mine: {
      weight: 3550, wb: 101.3, cg: 20.8, frontPct: 58.4, rwhp: 800, track: '2.2', rearTireDia: 28, tireType: 'softwall', // M/T slicks, soft wall
      // rear: Strange S5248 single-adjustable (10 extension clicks, stud top) coilovers, 10 in 150 lb/in springs.
      // 18.71 / 12.2 are Strange's lengths; ride height is a guess about halfway in until measured on the Shock tab.
      rearShockExt: 18.71, rearShockCol: 12.2, rearShockRide: 15.25, rearClick: 5, clickOne: 'loose',
      frontShock: 'loose', frontExt: 4, rearSpring: 150, rearMount: 'axle', icLen: 55,
      launchMode: 'foot', preloadLb: 1500, as: [27, 100, 110, 120],
      // full pass: 4L80E, 3.73 gears, turbo LQ4 power peak and shift point, New Edge coupe aero
      peakRpm: 5800, shiftRpm: 6300, gears: '2.48, 1.48, 1.00, 0.75', rearGear: 3.73, stall: 4200, cd: 0.38, area: 22,
      // launch: 2-step rpm and the boost it builds there; full boost and the rpm it's all in by
      launchRpm: 2800, launchBoost: 5, peakBoost: 22, fullBoostRpm: 4800,
    },
    fox:  { weight: 3250, wb: 100.5, cg: 20.5, frontPct: 56 },
    sn95: { weight: 3450, wb: 101.3, cg: 20.5, frontPct: 57 },
    s197: { weight: 3750, wb: 107.1, cg: 21.0, frontPct: 53 },
    s550: { weight: 3900, wb: 107.1, cg: 20.5, frontPct: 53 },
  };
  const MAX_LANES = 4;
  // count: lanes on screen. mode[i]: 'pct' (anti-squat %, bars solved from the IC length) or
  // 'bars' (the lane's own bar layout in bars[i], see SIM.build).
  const FORM_DEFAULTS = { preset: 'mine', ...PRESETS.mine, count: 4, mode: ['pct', 'pct', 'pct', 'pct'], bars: [], startGear: [1, 1, 1, 1] };
  const BAR_FIELDS = [
    ['lLen', 'Length', 6, 40], ['lAxle', 'Axle height', 2, 30], ['lFrame', 'Frame height', 2, 30],
    ['uLen', 'Length', 4, 40], ['uAxle', 'Axle height', 2, 36], ['uFrame', 'Frame height', 2, 36],
  ];
  const COUNT_WORDS = ['', 'one launch', 'two launches', 'three launches', 'four launches'];
  const ORD = ['', '1st', '2nd', '3rd', '4th'];
  // Fill lane data missing from older saved setups.
  function ensureLanes(f) {
    f.count = clamp(Math.round(+f.count || MAX_LANES), 1, MAX_LANES);
    f.mode = Array.from({ length: MAX_LANES }, (_, i) => (f.mode && f.mode[i] === 'bars' ? 'bars' : 'pct'));
    f.startGear = Array.from({ length: MAX_LANES }, (_, i) => clamp(Math.round(+(f.startGear && f.startGear[i]) || 1), 1, 3));
    const p = toParams(f);
    f.bars = Array.from({ length: MAX_LANES }, (_, i) => {
      const b = f.bars && f.bars[i];
      return b && BAR_FIELDS.every(([k]) => Number.isFinite(+b[k])) ? { ...b } : SIM.barsFromAs(p, f.as[i]);
    });
    return f;
  }
  // the lane's bars (or anti-squat %) and the gear it leaves in
  const laneSpec = (f, i) => ({ ...(f.mode[i] === 'bars' ? { bars: f.bars[i] } : { as: f.as[i] }), gear: f.startGear[i] });
  const laneSpecs = f => Array.from({ length: f.count }, (_, i) => laneSpec(f, i));
  // Rear spring motion ratio: coilovers on the axle move almost 1:1 with the wheel; the stock spring
  // pocket on the lower arm sits about 72% of the way out from the arm's pivot.
  const SPRING_MR = { axle: 0.95, arm: 0.72 };
  const SHOCK_MR = 0.95; // rear shock on the axle tube: shock travel per inch of wheel travel
  // Rear shock travel at the wheel from its lengths: up to full extension (separation) and down to collapsed.
  function rearTravel(f) {
    const ride = clamp(+f.rearShockRide, +f.rearShockCol, +f.rearShockExt);
    return { ext: (f.rearShockExt - ride) / SHOCK_MR, comp: (ride - f.rearShockCol) / SHOCK_MR };
  }
  // Extension click 1-10 to a damping ratio, loose 0.10 to stiff 0.70 (Strange doesn't publish the curves).
  const clickZeta = f => { const c = clamp(Math.round(+f.rearClick || 5), 1, 10), u = (f.clickOne === 'stiff' ? 10 - c : c - 1) / 9; return 0.1 + 0.6 * u; };
  const FRONT_GRIP = 0.9; // front tire grip when holding the car on the brake
  const FIXED = {
    unsprungF: 110, unsprungR: 260, frontTireDia: 26, rearTireK: 2200, frontTireK: 2400, frontRate: 220, di: 1.05,
    rearComp: 3.0, rearExt: 3.5, wheelInertia: 15, slideRatio: 0.72, peakSlip: 0.15, coupleRatio: 0.7, coupleMph: 40,
    decay: 0.25, rampT: 0.07, cTire: 9000, relax: 0.3, rearCompZeta: 0.35,
  };
  const FRONT_SHOCKS = { loose: { ext: 0.12, comp: 0.7 }, medium: { ext: 0.3, comp: 0.5 } };
  const NUM_FIELDS = ['weight', 'wb', 'cg', 'frontPct', 'launchRpm', 'launchBoost', 'rwhp', 'rearTireDia', 'frontExt', 'rearSpring', 'icLen', 'preloadLb',
    'rearShockExt', 'rearShockCol', 'rearShockRide', 'rearClick',
    'peakRpm', 'shiftRpm', 'rearGear', 'stall', 'cd', 'area', 'peakBoost', 'fullBoostRpm'];
  // "2.48, 1.48, 1.00, 0.75" -> [2.48, 1.48, 1, 0.75]; anything unreadable is dropped
  const parseGears = txt => String(txt || '').split(/[\s,;\/]+/).map(parseFloat).filter(v => v > 0.3 && v < 8).slice(0, 8);
  const SELECT_FIELDS = ['track', 'tireType', 'clickOne', 'frontShock', 'rearMount', 'launchMode'];
  const TIRE_WORDS = { softwall: 'soft-wall slicks', stiffwall: 'stiff-wall slicks', radial: 'drag radials' };

  const S = {
    form: JSON.parse(JSON.stringify(FORM_DEFAULTS)),
    lanes: [], t: 0.42, tMax: 1.9, playing: false, speed: 0.25, exag: 2, geo: true, metric: 'Nr',
    timers: [], dirty: true, view: 'launch', simBusy: false, tMin: 0, staged: false, draft: null,
  };
  let C = {};
  let dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));

  // ------------------------------------------------------------ format helpers
  const MINUS = '−';
  const fmtInt = v => Math.round(v).toLocaleString('en-US');
  const signed = (v, d = 2) => (v < -0.005 ? MINUS : v > 0.005 ? '+' : '') + Math.abs(v).toFixed(d);
  const signedIn = (v, d = 2) => `${signed(v, d)} in`;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ------------------------------------------------------------ theme colors
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = n => cs.getPropertyValue(n).trim();
    C = {
      sky: g('--sky'), pad: g('--pad'), padEdge: g('--pad-edge'), padMark: g('--pad-mark'), padInk: g('--pad-ink'),
      rubber: g('--rubber'), shadow: g('--shadow'), paint: g('--paint'), paintHi: g('--paint-hi'), glass: g('--glass'), trim: g('--trim'),
      tire: g('--tire'), tireWall: g('--tire-wall'), rim: g('--rim'), rimDark: g('--rim-dark'), headlight: g('--headlight'),
      taillight: g('--taillight'), smoke: g('--smoke'), overlay: g('--overlay'), overlay2: g('--overlay-2'), halo: g('--halo'),
      surface: g('--surface'), ink: g('--ink'), ink2: g('--ink-2'), ink3: g('--ink-3'), line: g('--line'),
      series: [g('--s1'), g('--s2'), g('--s3'), g('--s4')],
    };
  }

  // ------------------------------------------------------------ form
  function toParams(f) {
    const fs = FRONT_SHOCKS[f.frontShock] || FRONT_SHOCKS.loose;
    return {
      ...FIXED, weight: f.weight, wb: f.wb, cg: f.cg, frontPct: f.frontPct, rwhp: f.rwhp,
      launchRpm: f.launchRpm, launchBoost: Math.min(f.launchBoost, f.peakBoost), peakBoost: f.peakBoost, fullBoostRpm: f.fullBoostRpm,
      mu: +f.track, rearTireDia: f.rearTireDia, tireType: f.tireType, rearExtZeta: clickZeta(f), frontExtZeta: fs.ext, frontCompZeta: fs.comp,
      rearExt: Math.max(0.25, rearTravel(f).ext), rearComp: Math.max(0.25, rearTravel(f).comp),
      frontExt: f.frontExt, rearRate: 2 * f.rearSpring * Math.pow(SPRING_MR[f.rearMount] || 0.95, 2), icLen: f.icLen,
      gears: parseGears(f.gears), rearGear: f.rearGear, stall: f.stall, peakRpm: f.peakRpm, shiftRpm: f.shiftRpm, cd: f.cd, area: f.area,
    };
  }
  const frontHoldLimit = f => f.weight * f.frontPct / 100 * FRONT_GRIP;
  function simOpts(f) {
    const foot = f.launchMode === 'foot';
    return { tEnd: 2.8, stopFt: 90, preloadLb: foot ? Math.min(f.preloadLb, frontHoldLimit(f)) : 0, holdT: 2.0, pass: true };
  }
  // One block per lane: a switch between a plain anti-squat % and the lane's own bar layout.
  function buildAsInputs() {
    const box = $('#as-inputs');
    box.textContent = '';
    const numField = (id, text, min, max, step, unit) => {
      const d = document.createElement('div'); d.className = 'field';
      const lab = document.createElement('label'); lab.htmlFor = id; lab.textContent = text;
      if (unit) { const o = document.createElement('output'); o.textContent = unit; lab.append(o); }
      const inp = document.createElement('input');
      Object.assign(inp, { type: 'number', id, min, max, step, inputMode: 'decimal' });
      d.append(lab, inp); return d;
    };
    for (let i = 0; i < MAX_LANES; i++) {
      const set = document.createElement('div'); set.className = 'lane-set'; set.dataset.i = i;
      const head = document.createElement('div'); head.className = 'lane-set-head';
      const name = document.createElement('span'); name.className = 'lane-set-name';
      const key = document.createElement('i'); key.style.background = `var(--s${i + 1})`;
      name.append(key, document.createTextNode(`Lane ${i + 1}`));
      const seg = document.createElement('div'); seg.className = 'seg mode-seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', `Lane ${i + 1} input`);
      for (const [v, t] of [['pct', 'Anti-squat %'], ['bars', 'My bars']]) {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.mode = v; b.textContent = t; seg.append(b);
      }
      head.append(name, seg);
      const grow = document.createElement('div'); grow.className = 'gear-row';
      const glab = document.createElement('span'); glab.className = 'gear-lab'; glab.textContent = 'Leaves in';
      const gseg = document.createElement('div'); gseg.className = 'seg gear-seg'; gseg.setAttribute('role', 'group'); gseg.setAttribute('aria-label', `Lane ${i + 1} leaves in`);
      for (const g of [1, 2, 3]) {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.gear = g; b.textContent = ORD[g]; gseg.append(b);
      }
      grow.append(glab, gseg);
      const pct = document.createElement('div'); pct.className = 'mode-pct';
      pct.append(numField(`as${i}`, 'Anti-squat', 0, 300, 1, '%'));
      const bars = document.createElement('div'); bars.className = 'mode-bars bar-grid';
      BAR_FIELDS.forEach(([k, text, min, max], j) => {
        if (j % 3 === 0) {
          const t = document.createElement('div'); t.className = 'bar-title';
          t.textContent = j ? 'Upper bar, inches' : 'Lower bar, inches'; bars.append(t);
        }
        const fld = numField(`b${i}-${k}`, text, min, max, 0.1);
        fld.querySelector('input').setAttribute('aria-label', `Lane ${i + 1} ${j < 3 ? 'lower' : 'upper'} bar ${text.toLowerCase()}, inches`);
        bars.append(fld);
      });
      const calc = document.createElement('p'); calc.className = 'note lane-calc'; calc.id = `calc${i}`;
      set.append(head, grow, pct, bars, calc); box.append(set);
    }
  }
  function syncLaneSets(f) {
    $$('.lane-set').forEach(set => {
      const i = +set.dataset.i, bars = f.mode[i] === 'bars';
      set.hidden = i >= f.count;
      set.querySelector('.mode-pct').hidden = bars;
      set.querySelector('.mode-bars').hidden = !bars;
      set.querySelectorAll('.mode-seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === f.mode[i])));
      const nG = parseGears(f.gears).length || 4;
      set.querySelectorAll('.gear-seg button').forEach(b => {
        b.setAttribute('aria-pressed', String(+b.dataset.gear === f.startGear[i]));
        b.disabled = +b.dataset.gear > nG;
      });
    });
    $$('.lanecount button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === f.count)));
    updateLaneCalcs(f);
  }
  // What each lane's layout works out to, straight from the bar geometry (no launch run needed).
  function updateLaneCalcs(f) {
    const p = toParams(f);
    for (let i = 0; i < MAX_LANES; i++) {
      const el = $(`#calc${i}`); if (!el) continue;
      const m = SIM.build(p, laneSpec(f, i)), icx = m.icx / IN, icy = m.icy / IN;
      const ic = icx >= 700 ? 'the bars are parallel, so the IC is far out' : `IC ${icx.toFixed(1)} in ahead of the axle, ${icy.toFixed(1)} in up`;
      el.textContent = f.mode[i] === 'bars' ? `Works out to ${Math.round(m.asPct)}% anti-squat. ${ic[0].toUpperCase()}${ic.slice(1)}.` : `${ic[0].toUpperCase()}${ic.slice(1)}.`;
    }
  }
  function writeForm(f) {
    $('#preset').value = f.preset;
    for (const k of NUM_FIELDS) $('#' + k).value = f[k];
    for (const k of SELECT_FIELDS) $('#' + k).value = f[k];
    $('#gears').value = f.gears;
    f.as.forEach((v, i) => { $(`#as${i}`).value = v; });
    f.bars.forEach((b, i) => { for (const [k] of BAR_FIELDS) $(`#b${i}-${k}`).value = b[k]; });
    syncStagingFields(f); syncLaneSets(f); updateLaunchNote(f); updateShockNote(f);
  }
  const fmtPsi = v => `${+(+v).toFixed(1)}`;
  // What the launch numbers work out to: the hit off the line in each gear, and where the engine goes
  // when you let go (flashes up on the boost it has, or gets pulled down by the converter).
  function updateLaunchNote(f) {
    const el = $('#launch-note'); if (!el) return;
    const p = toParams(f), n = Math.min(3, parseGears(f.gears).length || 4);
    const hits = [1, 2, 3].slice(0, n).map(g => `${SIM.launchInfo(p, g).g.toFixed(2)} g in ${ORD[g]}`);
    const li = SIM.launchInfo(p, 1), hold = Math.round(li.holdRpm / 10) * 10, lr = +f.launchRpm, b = fmtPsi(p.launchBoost);
    const flash = hold > lr + 50
      ? `Off the 2-step on ${b} psi it flashes up to about ${fmtInt(hold)} rpm, and boost builds from there.`
      : hold < lr - 50
        ? `On ${b} psi the engine can only hold about ${fmtInt(hold)} rpm against this converter, so it gets pulled down from ${fmtInt(lr)} when you let go.`
        : `On ${b} psi it holds right about ${fmtInt(lr)} against this converter.`;
    el.textContent = `Hits the tires with ${hits.join(', ')} (${fmtInt(li.lb)} lb in 1st). ${flash}`;
  }
  // What the shock lengths and click work out to.
  function updateShockNote(f) {
    const el = $('#shock-note'); if (!el) return;
    const tr = rearTravel(f), ride = +f.rearShockRide;
    const off = ride > +f.rearShockExt || ride < +f.rearShockCol ? ' Ride-height length is outside the shock\'s travel, so it\'s held at the end.' : '';
    const z = clickZeta(f), feel = z < 0.25 ? 'loose' : z < 0.45 ? 'medium' : 'stiff';
    el.textContent = `At the wheel: ${tr.ext.toFixed(2)} in to separate before it tops out, ${tr.comp.toFixed(2)} in to squat before it bottoms. Click ${Math.round(+f.rearClick)} is ${feel} extension.${off}`;
  }
  function syncStagingFields(f) {
    const foot = f.launchMode === 'foot';
    $('#preloadLb').disabled = !foot;
    const cap = Math.round(frontHoldLimit(f) / 10) * 10;
    $('#preload-note').textContent = foot
      ? `Your rear brakes soak up most of the engine's push. Only what the front tires hold lifts the car, and on this car they let go at about ${fmtInt(cap)} lb, so the model caps it there.`
      : 'The car launches from a standstill with nothing loaded, like a transbrake car.';
  }
  function readForm() {
    // starts from the unconfirmed draft when there is one (it holds the lane mode switches)
    const base = S.draft || S.form;
    const f = { ...base, as: [...base.as], mode: [...base.mode], startGear: [...base.startGear], bars: base.bars.map(b => ({ ...b })) };
    f.preset = $('#preset').value;
    for (const k of NUM_FIELDS) {
      const el = $('#' + k), v = parseFloat(el.value);
      if (Number.isFinite(v)) f[k] = clamp(v, +el.min, +el.max);
    }
    for (const k of SELECT_FIELDS) f[k] = $('#' + k).value;
    const gs = parseGears($('#gears').value);
    if (gs.length) f.gears = gs.map(g => g.toFixed(2)).join(', ');
    for (let i = 0; i < MAX_LANES; i++) {
      const el = $(`#as${i}`), v = parseFloat(el.value);
      if (Number.isFinite(v)) f.as[i] = clamp(v, 0, 300);
      for (const [k, , min, max] of BAR_FIELDS) {
        const bv = parseFloat($(`#b${i}-${k}`).value);
        if (Number.isFinite(bv)) f.bars[i][k] = clamp(bv, min, max);
      }
    }
    return f;
  }

  // ------------------------------------------------------------ body drawing data
  // Side profile of a 1999-04 New Edge Mustang coupe, inches: X forward from the rear axle on a
  // 101.3 in wheelbase (stretched to the car's own wheelbase between the axles), y up from the ground.
  // 183.2 in long, about 37.5 in behind the rear axle and 44.4 in ahead of the front one.
  function bodyShapes(L, yr0, yf0, Rr, Rf) {
    const FWB = 101.3;
    const mx = X => (X < 0 ? X : X > FWB ? L + (X - FWB) : X * L / FWB);
    const pts = [];
    const P = (X, y) => pts.push([mx(X), y]);
    const wells = new Path2D();
    const arch = (cx, cy, r, yb) => {
      const a = Math.asin(clamp((cy - yb) / r, 0.05, 0.95));
      const a0 = Math.PI + a, a1 = -a, n = 24, ap = [];
      for (let i = 0; i <= n; i++) {
        const ang = a0 + (a1 - a0) * i / n;
        const p = [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
        pts.push(p); ap.push(p);
      }
      wells.moveTo(ap[0][0], ap[0][1]);
      for (const p of ap) wells.lineTo(p[0], p[1]);
      wells.closePath();
    };
    P(-36.8, 12.0); P(-30, 10.6);
    arch(0, yr0, Rr + 2.0, 10.4);
    P(30, 8.4); P(64, 8.3);
    arch(L, yf0, Rf + 2.4, 8.3);
    // nose, hood, windshield, roof, fastback glass, deck, spoiler, tail
    [[122, 8.6], [134, 8.0], [141, 8.8], [144.6, 11.5], [145.6, 15.5], [145.5, 19.5], [144.6, 22.5], [143.6, 24.3],
     [141.6, 27.4], [136, 28.6], [124, 30.4], [108, 32.6], [92, 34.5], [78, 35.6], [70.5, 36.4],
     [60, 41.6], [50, 46.4], [43, 49.8], [38, 51.6], [30, 52.6], [20, 53.0], [11, 52.8], [4, 52.0], [-1, 50.9],
     [-8, 48.4], [-15, 45.4], [-20, 43.2], [-24, 42.3], [-30, 41.6], [-31.5, 42.6], [-33.2, 44.0], [-36.2, 44.1],
     [-37.0, 43.2], [-36.4, 41.8], [-37.3, 40.8], [-37.8, 36.0], [-38.0, 28.0], [-37.8, 20.0], [-37.4, 15.0]].forEach(([x, y]) => P(x, y));
    const outline = new Path2D();
    outline.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts) outline.lineTo(p[0], p[1]);
    outline.closePath();
    const poly = arr => { const p = new Path2D(); arr.forEach(([x, y], i) => (i ? p.lineTo(mx(x), y) : p.moveTo(mx(x), y))); p.closePath(); return p; };
    // door glass and the quarter window, whose bottom edge kicks up toward the C-pillar
    const glass = poly([[66.2, 38.3], [57, 42.7], [48.5, 46.9], [42.6, 49.6], [37, 51.0], [28, 51.8], [18, 52.0], [10, 51.6],
      [4, 50.7], [-3.5, 48.8], [-1.5, 46.6], [6, 42.8], [14, 41.0], [30, 40.0], [48, 39.4], [62, 38.6]]);
    const head = poly([[143.6, 24.3], [141.6, 27.4], [133.5, 28.6], [132.5, 26.6], [136.5, 24.6]]);
    const tail = poly([[-37.8, 36.4], [-38.0, 28.6], [-36.6, 28.8], [-36.4, 36.2]]);
    const mirror = poly([[64.5, 38.6], [61.5, 41.8], [58.2, 41.4], [59.8, 38.4]]);
    const scoop = poly([[21.0, 30.5], [21.5, 23.5], [12, 25.5], [8.5, 28.8]]); // quarter-panel side scoop
    const lines = new Path2D();
    lines.moveTo(mx(66), 37.4); lines.lineTo(mx(68.5), 12);    // door, front cut
    lines.moveTo(mx(22.5), 39.8); lines.lineTo(mx(23.5), 11);  // door, rear cut
    lines.moveTo(mx(124), 28.6); lines.lineTo(mx(23), 32.4);   // body crease
    lines.moveTo(mx(31), 34.4); lines.lineTo(mx(36), 34.4);    // door handle
    lines.moveTo(mx(145.2), 18.5); lines.lineTo(mx(119), 18.2); // front bumper
    lines.moveTo(mx(-37.6), 20.2); lines.lineTo(mx(-27), 20.6); // rear bumper
    lines.moveTo(mx(-20), 43.2); lines.lineTo(mx(-19), 40.6);   // deck lid
    return { outline, wells, glass, head, tail, mirror, scoop, lines, pillar: [[mx(12.6), 41.0], [mx(10.6), 51.6]], roundel: { x: mx(44), y: 25.4, r: 6.1 } };
  }
  function geomInches(m) {
    const q = v => v / IN, pt = p => ({ x: q(p.x), y: q(p.y) });
    const g = {
      L: q(m.L), xs: q(m.xs), hs: q(m.hs), h0: q(m.h0), yr0: q(m.yr0), yf0: q(m.yf0), Rr: q(m.Rr), Rf: q(m.Rf),
      dr0: q(m.dr0), df0: q(m.df0), la: pt(m.la), lb: pt(m.lb), ua: pt(m.ua), ub: pt(m.ub), staticNr: m.Wr / LBF, staticNf: m.Wf / LBF,
    };
    g.body = bodyShapes(g.L, g.yr0, g.yf0, g.Rr, g.Rf);
    return g;
  }

  // ------------------------------------------------------------ simulation
  function summarize(res, g) {
    const r = res.rec;
    const hold = res.hold || null;
    const spinSlip = res.m.spinSlip || 0.2;
    const o = { pass: res.slip || {}, t60: res.t60, staticNr: g.staticNr, holdRise: hold ? hold.sr : 0, holdAs: hold ? hold.as : null, hook: null, peakNr: 0, peakNrT: 0, maxSqu: 0, maxRise: 0, maxLift: 0, maxLiftT: 0,
      peakG: 0, peakGT: 0, spinT: 0, asMin: Infinity, asMax: -Infinity, nr10: g.staticNr, dipPct: 0, spinSlip,
      shake: res.shake || { dip: 0, limit: 100, shakes: false, t: null } };
    for (const s of r) {
      if (s.t < 0) continue; // staging on the brake
      if (s.ax > o.peakG) { o.peakG = s.ax; o.peakGT = s.t; }
      if (s.t > 1.2) continue;
      if (s.Nr > o.peakNr) { o.peakNr = s.Nr; o.peakNrT = s.t; }
      o.maxSqu = Math.min(o.maxSqu, s.sr); o.maxRise = Math.max(o.maxRise, s.sr);
      if (s.frontLift > o.maxLift) { o.maxLift = s.frontLift; o.maxLiftT = s.t; }
      if (s.t <= 1.0 && s.slip > spinSlip) o.spinT += REC_DT;
      if (s.t > 0.02) { o.asMin = Math.min(o.asMin, s.as); o.asMax = Math.max(o.asMax, s.as); }
    }
    o.dipPct = o.shake.dip; // the load the tire gives back after the hit (sim.js shakeCheck)
    // same call as SIM.launchStatus: a spinning tire isn't shaking
    o.status = o.spinT >= 0.05 ? 'spin' : o.shake.shakes ? 'shake' : 'ok';
    const s10 = r[Math.round((0.1 - r[0].t) / REC_DT)];
    if (s10) o.nr10 = s10.Nr;
    return o;
  }
  // Smoke and rubber start where the tire counts as spinning (thr: the tire's spinSlip, past its peak slip).
  function buildPuffs(rec, thr) {
    const puffs = [], k0 = thr * 1.1;
    for (let i = 0; i < rec.length; i += 4) {
      const s = rec[i];
      if (s.t >= 0 && s.slip > k0 && s.t < 2.2) puffs.push({ tb: s.t, x: s.x * 12, k: clamp((s.slip - k0) / 0.6 + 0.3, 0.3, 1) });
    }
    return puffs;
  }
  function buildRubber(rec, thr) {
    const segs = []; let cur = null;
    for (let i = 0; i < rec.length; i += 2) {
      const s = rec[i];
      if (s.t >= 0 && s.slip > thr) {
        const k = clamp((s.slip - thr) / 0.5 + 0.35, 0.35, 1);
        if (!cur) { cur = { x0: s.x * 12 - 2, x1: s.x * 12 + 2, k }; segs.push(cur); }
        else { cur.x1 = s.x * 12 + 2; cur.k = Math.max(cur.k, k); }
      } else cur = null;
    }
    return segs;
  }
  // Physics runs in a background worker when the browser allows one, so typing in the
  // setup sheet never freezes the lanes. Falls back to the main thread.
  let worker = null, workerBroken = false, jobSeq = 0, simSeq = 0, hookSeq = 0;
  const pending = new Map();
  function jobLocal(kind, p, asList, opts) {
    if (kind === 'hook') return asList.map(as => SIM.hookLimit(p, as, opts));
    if (kind === 'suggest') return asList.map(g => SIM.suggest(p, g, opts));
    return asList.map(as => { const r = SIM.run(p, as, opts); return { rec: r.rec, t60: r.t60, m: r.m, hold: r.hold, slip: r.slip, shake: r.shake }; });
  }
  function makeWorker() {
    try {
      if (typeof Worker === 'undefined' || typeof simFactory !== 'function') return null;
      const src = `const SIM=(${simFactory.toString()})();
onmessage=function(e){var d=e.data;try{var out=d.kind==='hook'
  ?d.asList.map(function(as){return SIM.hookLimit(d.p,as,d.opts);})
  :d.kind==='suggest'?d.asList.map(function(g){return SIM.suggest(d.p,g,d.opts);})
  :d.asList.map(function(as){var r=SIM.run(d.p,as,d.opts);return {rec:r.rec,t60:r.t60,m:r.m,hold:r.hold,slip:r.slip,shake:r.shake};});
postMessage({id:d.id,out:out});}catch(err){postMessage({id:d.id,error:String(err)});}};`;
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.addEventListener('message', e => {
        const job = pending.get(e.data.id); if (!job) return;
        pending.delete(e.data.id);
        job.resolve(e.data.error ? jobLocal(job.kind, job.p, job.asList, job.opts) : e.data.out);
      });
      w.addEventListener('error', ev => {
        if (ev && ev.preventDefault) ev.preventDefault();
        workerBroken = true;
        for (const [id, job] of pending) { pending.delete(id); job.resolve(jobLocal(job.kind, job.p, job.asList, job.opts)); }
      });
      return w;
    } catch (_) { return null; }
  }
  function runJob(kind, p, asList, opts) {
    const id = ++jobSeq;
    if (!worker || workerBroken) {
      // main-thread fallback: let the frame paint before the heavier hook search
      return new Promise(resolve => setTimeout(() => resolve(jobLocal(kind, p, asList, opts)), kind === 'run' ? 0 : 60));
    }
    return new Promise(resolve => {
      pending.set(id, { kind, p, asList, opts, resolve });
      worker.postMessage({ id, kind, p, asList, opts });
    });
  }
  // After each run, find the biggest launch hit each lane takes without spinning.
  function findHookLimits() {
    const seq = ++hookSeq;
    const p = toParams(S.form), asList = laneSpecs(S.form), opts = simOpts(S.form);
    S.lanes.forEach(l => { l.sum.hook = null; });
    runJob('hook', p, asList, opts).then(out => {
      if (seq !== hookSeq || out.length !== S.lanes.length) return;
      S.lanes.forEach((l, i) => { l.sum.hook = out[i]; });
      renderSlip();
    });
  }
  function applyResults(out, ms) {
    if (out.length !== S.lanes.length) buildLanes(out.length);
    S.lanes.forEach((l, i) => {
      const res = out[i];
      l.as = res.m.asPct; l.bars = res.m.bars;
      l.rec = res.rec; l.g = geomInches(res.m); l.sum = summarize(res, l.g);
      l.puffs = buildPuffs(res.rec, l.sum.spinSlip); l.rubber = buildRubber(res.rec, l.sum.spinSlip);
      l.el.asText.textContent = `${Math.round(l.as)}%`;
      l.gear = S.form.startGear[i];
      l.el.asSmall.textContent = l.bars ? 'AS · my bars' : 'anti-squat';
      l.el.asSmall.dataset.short = l.bars ? 'AS · bars' : 'AS';
      l.last = {};
    });
    fillLaneEt();
    const t60s = S.lanes.map(l => l.sum.t60).filter(Boolean);
    const lastT = Math.min(...S.lanes.map(l => l.rec[l.rec.length - 1].t));
    S.tMin = Math.round(S.lanes[0].rec[0].t / REC_DT) * REC_DT;
    S.staged = S.tMin < 0;
    S.tMax = Math.round(Math.min(lastT, (t60s.length ? Math.max(...t60s) : 2.5) + 0.15) / REC_DT) * REC_DT;
    S.t = clamp(S.t, S.tMin, S.tMax);
    $('#scrubber').min = S.tMin.toFixed(3);
    $('#scrubber').max = S.tMax.toFixed(3);
    $('#sim-status').textContent = `Ran ${COUNT_WORDS[S.lanes.length]} in ${ms} ms.`;
    const asl = S.lanes.map(l => `${Math.round(l.as)}%`);
    $('#dek-as').textContent = asl.length > 1 ? `${asl.slice(0, -1).join(', ')} and ${asl[asl.length - 1]}` : asl[0];
    updateChip(); syncStagingFields(S.draft || S.form); syncQuick();
    sizeLanes(); renderSlip(); renderChart(); S.dirty = true;
    if (!phoneMQ.matches || S.view === 'shock') runShockFree(); // before the hook search so it isn't queued behind it
    findHookLimits();
  }
  const fmtEt = (t, mph) => (t ? `${t.toFixed(3)} @ ${mph ? mph.toFixed(1) : '–'}` : 'no finish');
  // Each lane's 1/8 and 1/4 mile ET and trap speed; the quickest lane in each is marked when lanes differ.
  function fillLaneEt() {
    const best = k => Math.min(...S.lanes.map(l => l.sum.pass[k] || Infinity));
    const b8 = best('t660'), b4 = best('t1320');
    S.lanes.forEach(l => {
      const ps = l.sum.pass, [e8, e4] = l.el.et;
      e8.b.textContent = fmtEt(ps.t660, ps.mph660);
      e4.b.textContent = fmtEt(ps.t1320, ps.mph1320);
      e8.d.classList.toggle('best', S.lanes.length > 1 && !!ps.t660 && ps.t660 - b8 < 0.0015);
      e4.d.classList.toggle('best', S.lanes.length > 1 && !!ps.t1320 && ps.t1320 - b4 < 0.0015);
      l.el.et[1].d.parentNode.setAttribute('aria-label', `Eighth mile ${fmtEt(ps.t660, ps.mph660)} miles per hour, quarter mile ${fmtEt(ps.t1320, ps.mph1320)} miles per hour`);
    });
  }
  function simulate(sync) {
    const t0 = performance.now();
    const p = toParams(S.form), asList = laneSpecs(S.form), opts = simOpts(S.form);
    if (sync) { applyResults(jobLocal('run', p, asList, opts), Math.round(performance.now() - t0)); return; }
    $('#sim-status').textContent = `Running ${COUNT_WORDS[asList.length].replace(/^one /, 'the ')}…`;
    const seq = ++simSeq;
    runJob('run', p, asList, opts).then(out => {
      if (seq !== simSeq) return; // a newer edit superseded this run
      applyResults(out, Math.round(performance.now() - t0));
    });
  }
  function updateChip() {
    const f = S.form;
    const chip = `${PRESET_SHORT[f.preset] || 'Custom'} · ${fmtInt(f.launchRpm)} on ${fmtPsi(f.launchBoost)} psi · ${f.launchMode === 'foot' ? 'Foot brake' : (TRACK_SHORT[f.track] || '')}`;
    $('#setup-chip').textContent = chip;
    $('#setup-chip').setAttribute('aria-label', `Setup: ${chip}. Open setup sheet`);
  }

  const KEYS = ['x', 'v', 'ax', 'z', 'th', 'zf', 'zr', 'sf', 'sr', 'Nf', 'Nr', 'slip', 'wAng', 'frontLift', 'as', 'dr', 'df'];
  function sampleAt(rec, t) {
    const f = (t - rec[0].t) / REC_DT; const i = Math.floor(f);
    if (i >= rec.length - 1) return rec[rec.length - 1];
    if (i < 0) return rec[0];
    const a = rec[i], b = rec[i + 1], u = f - i, o = { t };
    for (const k of KEYS) o[k] = a[k] + (b[k] - a[k]) * u;
    return o;
  }

  // ------------------------------------------------------------ lanes DOM
  const READOUTS = [
    ['rear', 'Rear height'], ['front', 'Front lift'], ['load', 'Rear tire'], ['accel', 'Accel'], ['slip', 'Slip', 1], ['t60', '60 ft', 1],
  ];
  function buildLanes(count) {
    const box = $('#lanes'); box.textContent = '';
    box.dataset.count = count;
    S.lanes = Array.from({ length: count }, (_, i) => i).map(i => {
      const art = document.createElement('article'); art.className = 'lane';
      art.setAttribute('aria-label', `Lane ${i + 1}`); art.dataset.i = i;
      const head = document.createElement('div'); head.className = 'lane-head';
      const name = document.createElement('div'); name.className = 'lane-name';
      const key = document.createElement('i'); key.className = 'key'; key.style.background = `var(--s${i + 1})`;
      const as = document.createElement('span'); as.className = 'as';
      const asText = document.createElement('span'); const small = document.createElement('small'); small.textContent = 'anti-squat';
      as.append(asText, small);
      const gear = document.createElement('div'); gear.className = 'seg lane-gear'; gear.setAttribute('role', 'group'); gear.setAttribute('aria-label', `Lane ${i + 1} leaves in`);
      for (const g of [1, 2, 3]) { const b = document.createElement('button'); b.type = 'button'; b.dataset.gear = g; b.textContent = ORD[g]; gear.append(b); }
      const step = (d, txt, lab) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'as-step'; b.dataset.d = d; b.textContent = txt; b.setAttribute('aria-label', `Lane ${i + 1} anti-squat ${lab} 2%`); return b; };
      name.append(key, step(-2, '\u2212', 'down'), as, step(2, '+', 'up'), gear);
      const pills = document.createElement('div'); pills.className = 'pills';
      const mk = () => { const p = document.createElement('span'); p.className = 'pill'; const d = document.createElement('i'); const b = document.createElement('b'); b.style.fontWeight = '600'; p.append(d, b); pills.append(p); return { p, b }; };
      const trac = mk(), body = mk();
      const ro = document.createElement('div'); ro.className = 'readouts';
      const vals = {};
      for (const [k, lab, extra] of READOUTS) {
        const d = document.createElement('div'); d.className = extra ? 'ro ro-x' : 'ro';
        const a = document.createElement('span'); a.textContent = lab;
        const b = document.createElement('span'); b.textContent = '–';
        d.append(a, b); ro.append(d); vals[k] = b;
      }
      const et = document.createElement('div'); et.className = 'lane-et';
      const etParts = ['1/8', '1/4'].map(lab => {
        const d = document.createElement('span'); const a = document.createElement('small'); a.textContent = lab;
        const b = document.createElement('b'); b.textContent = '–'; d.append(a, b); et.append(d); return { d, b };
      });
      head.append(name, pills, ro, et);
      const canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      art.append(head, canvas); box.append(art);
      return { i, el: { art, asText, asSmall: small, trac, body, vals, canvas, et: etParts }, ctx: canvas.getContext('2d'), view: { W: 300, H: 120, ppi: 1 }, last: {}, sum: {} };
    });
    // the chart legend follows the lane count
    const lg = $('#chart-legend'); lg.textContent = '';
    for (let i = 0; i < count; i++) {
      const sp = document.createElement('span'); const k = document.createElement('i'); k.style.background = `var(--s${i + 1})`;
      const t = document.createElement('span'); t.dataset.lane = i;
      sp.append(k, t); lg.append(sp);
    }
  }
  // Canvas size depends only on the lane's width, and is only reset when that changes:
  // resetting a canvas blanks it, and re-laying the page every frame made the screen jump.
  function sizeLanes() {
    dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const few = S.lanes.length <= 2;
    for (const l of S.lanes) {
      const cw = l.el.canvas.clientWidth || l.el.art.clientWidth;
      if (!cw) continue; // lanes hidden behind another tab
      const W = Math.max(240, cw);
      // with one or two lanes on a phone, zoom in a little so each car is bigger
      const viewIn = clamp(W / 2.55, few ? 205 : 240, 440);
      const ppi = W / viewIn;
      const H = Math.round(72 * ppi);
      const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
      if (l.el.canvas.width !== bw || l.el.canvas.height !== bh) { l.el.canvas.width = bw; l.el.canvas.height = bh; }
      if (l.el.canvas.style.height !== H + 'px') l.el.canvas.style.height = H + 'px';
      l.view = { W, H, ppi };
    }
    S.dirty = true;
  }
  function setText(l, k, v) { if (l.last[k] !== v) { l.last[k] = v; l.el.vals[k].textContent = v; } }
  function setPill(l, which, text, tone) {
    const key = which + 'P';
    if (l.last[key] === text + tone) return;
    l.last[key] = text + tone;
    const o = l.el[which]; o.b.textContent = text; o.p.dataset.tone = tone;
  }
  function updateHead(l, s) {
    setText(l, 'rear', signedIn(s.sr));
    setText(l, 'front', s.frontLift > 0.02 ? `${s.frontLift.toFixed(2)} in` : 'on track');
    setText(l, 'load', `${fmtInt(s.Nr)} lb`);
    setText(l, 'slip', S.t < 0 ? '–' : `${Math.round(Math.max(0, s.slip) * 100)}%`); // on the brake the tire twists, it doesn't spin
    setText(l, 'accel', `${Math.max(0, s.ax).toFixed(2)} g`);
    setText(l, 't60', l.sum.t60 && S.t >= l.sum.t60 ? `${l.sum.t60.toFixed(3)} s` : '–');
    const best = Math.min(...S.lanes.map(x => x.sum.t60 || Infinity));
    if (S.t < 0) setPill(l, 'trac', 'On the brake', 'neutral');
    else if (S.t < 0.001) setPill(l, 'trac', 'Staged', 'neutral');
    else if (l.sum.t60 && S.t >= l.sum.t60) {
      const q = S.lanes.length > 1 && l.sum.t60 - best < 0.0015;
      setPill(l, 'trac', `${q ? 'Best · ' : '60 ft · '}${l.sum.t60.toFixed(3)} s`, q ? 'good' : 'neutral');
    }
    else if (s.slip > l.sum.spinSlip) setPill(l, 'trac', 'Spinning', 'critical');
    else if (l.sum.status === 'shake' && S.t >= l.sum.shake.t && S.t < l.sum.shake.t + 0.6) setPill(l, 'trac', 'Tire shake', 'critical');
    else setPill(l, 'trac', 'Hooked', 'good');
    let b = 'Level';
    if (s.frontLift > 0.1) b = 'Front up';
    else if (s.sr > 0.3) b = S.t < 0 ? 'Loading up' : 'Separating';
    else if (s.sr < -0.3) b = 'Squatting';
    setPill(l, 'body', b, 'neutral');
  }

  // ------------------------------------------------------------ lane canvas
  function lineIntersect(a, b, c, d) {
    const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]);
    if (Math.abs(den) < 1e-9) return null;
    const p = a[0] * b[1] - a[1] * b[0], q = c[0] * d[1] - c[1] * d[0];
    return [(p * (c[0] - d[0]) - (a[0] - b[0]) * q) / den, (p * (c[1] - d[1]) - (a[1] - b[1]) * q) / den];
  }
  function haloText(ctx, txt, x, y) {
    ctx.lineWidth = 3; ctx.strokeStyle = C.halo; ctx.lineJoin = 'round';
    ctx.strokeText(txt, x, y); ctx.fillText(txt, x, y);
  }
  function drawWheel(ctx, cx, cy, R, rimR, ang, groundY, lw) {
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - R - 4, cy - R - 4, 2 * R + 8, Math.max(0, groundY - (cy - R - 4))); ctx.clip();
    ctx.fillStyle = C.tire; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.tireWall; ctx.lineWidth = Math.max(1, lw * 0.9);
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.83, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = C.rim; ctx.beginPath(); ctx.arc(cx, cy, rimR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.rimDark; ctx.lineWidth = Math.max(1.1, lw);
    ctx.beginPath();
    for (let j = 0; j < 5; j++) {
      const a = ang + j * Math.PI * 2 / 5;
      ctx.moveTo(cx + Math.cos(a) * rimR * 0.32, cy + Math.sin(a) * rimR * 0.32);
      ctx.lineTo(cx + Math.cos(a) * rimR * 0.9, cy + Math.sin(a) * rimR * 0.9);
    }
    ctx.stroke();
    ctx.fillStyle = C.rimDark; ctx.beginPath(); ctx.arc(cx, cy, rimR * 0.26, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawLane(l, s, camX) {
    const { W, H, ppi } = l.view, ctx = l.ctx, g = l.g, k = S.exag, col = C.series[l.i];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const band = Math.max(16, 11 * ppi), groundY = H - band;
    const carX = s.x * 12;
    const originX = W * 0.5 - (g.L * 0.5 + 6) * ppi;
    const sx = X => originX + (X - camX) * ppi, sy = Y => groundY - Y * ppi;
    const mono = Math.max(9, Math.min(11, 4.2 * ppi));
    // sky + pad
    ctx.fillStyle = C.sky; ctx.fillRect(0, 0, W, groundY);
    ctx.fillStyle = C.pad; ctx.fillRect(0, groundY, W, band);
    ctx.fillStyle = C.padEdge; ctx.fillRect(0, groundY, W, 1);
    // distance marks
    const leftX = camX - originX / ppi, rightX = camX + (W - originX) / ppi;
    ctx.font = `500 ${mono}px "IBM Plex Mono", ui-monospace, monospace`; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    for (let f = Math.floor((leftX - g.L) / 60) * 5; g.L + f * 12 <= rightX + 1; f += 5) {
      if (f === 0 || f === 60) continue;
      const X = sx(g.L + f * 12);
      ctx.fillStyle = C.padInk; ctx.globalAlpha = 0.55;
      ctx.fillRect(Math.round(X), groundY + 1, 1, f % 10 === 0 ? band * 0.5 : band * 0.28);
      ctx.globalAlpha = 1;
      if (f % 10 === 0 && f > 0) { ctx.fillStyle = C.padInk; ctx.fillText(`${f} ft`, X + 3, groundY + band - 3); }
    }
    const beam = (Xw, label) => {
      const X = sx(Xw); if (X < -60 || X > W + 60) return;
      ctx.fillStyle = C.padMark; ctx.fillRect(X - 1.5, groundY + 1, 3, band - 1);
      ctx.fillStyle = C.padInk; ctx.font = `600 ${mono + 1}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      ctx.fillText(label, X + 5, groundY + band - 3);
      ctx.font = `500 ${mono}px "IBM Plex Mono", ui-monospace, monospace`;
    };
    beam(g.L, 'START'); beam(g.L + 720, '60 FT');
    // rubber laid down while spinning
    for (const seg of l.rubber) {
      if (seg.x0 > carX) break;
      const x1 = Math.min(seg.x1, carX);
      ctx.fillStyle = `rgba(${C.rubber}, ${0.22 + 0.3 * seg.k})`;
      ctx.fillRect(sx(seg.x0), groundY + 1, Math.max(1, (x1 - seg.x0) * ppi), Math.max(2, band * 0.2));
    }
    // load into the track
    if (S.geo) {
      const barW = Math.max(4, 3.2 * ppi), maxH = band - 3, scale = maxH / 4200;
      const bar = (Xw, N, N0) => {
        const X = sx(Xw);
        ctx.fillStyle = C.ink2; ctx.globalAlpha = 0.55;
        ctx.fillRect(X - barW / 2, groundY + 1, barW, Math.max(0, N * scale));
        ctx.globalAlpha = 1; ctx.fillStyle = C.ink;
        ctx.fillRect(X - barW / 2 - 2, groundY + 1 + N0 * scale, barW + 4, 1);
      };
      bar(carX, s.Nr, g.staticNr); bar(carX + g.L, s.Nf, g.staticNf);
    }
    // body pose (drawn)
    const zD = k * s.z, thD = k * s.th, cth = Math.cos(thD), sth = Math.sin(thD);
    const bw = (px, py) => { const dx = px - g.xs, dy = py - g.hs; return [carX + g.xs + dx * cth - dy * sth, g.hs + zD + dx * sth + dy * cth]; };
    const yR = g.Rr - s.dr + k * Math.max(0, s.zr - g.dr0);
    const yF = g.Rf - s.df + k * s.frontLift;
    const bodyTransform = () => {
      ctx.translate(sx(carX), groundY); ctx.scale(ppi, -ppi);
      ctx.translate(g.xs, g.hs + zD); ctx.rotate(thD); ctx.translate(-g.xs, -g.hs);
    };
    // shadows: one soft pool under the car, and one under each front tire once it leaves the track
    const shadow = (Xw, halfW, a) => {
      ctx.fillStyle = `rgba(${C.shadow}, ${a.toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(sx(Xw), groundY + 0.5, halfW * ppi, Math.max(1.5, 1.6 * ppi), 0, 0, Math.PI * 2); ctx.fill();
    };
    shadow(carX + g.L * 0.5, g.L * 0.5 + 30, 0.16);
    if (s.frontLift > 0.02) { const lift = k * s.frontLift; shadow(carX + g.L, g.Rf * (0.95 - Math.min(0.5, lift / 30)), 0.3 * Math.max(0.15, 1 - lift / 14)); }
    // wheel wells
    ctx.save(); bodyTransform(); ctx.fillStyle = C.trim; ctx.fill(g.body.wells); ctx.restore();
    // wheels
    const lw = 0.9 * ppi, rimR = 7.6 * ppi;
    drawWheel(ctx, sx(carX), sy(yR), g.Rr * ppi, rimR, s.wAng, groundY, lw);
    drawWheel(ctx, sx(carX + g.L), sy(yF), g.Rf * ppi, rimR, (s.x * 12) / g.Rf, groundY, lw);
    if (S.t < 0) { // foot brake on: calipers clamp all four wheels
      ctx.strokeStyle = C.taillight; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(3, 2.2 * ppi);
      for (const [cx, cy] of [[sx(carX), sy(yR)], [sx(carX + g.L), sy(yF)]]) {
        ctx.beginPath(); ctx.arc(cx, cy, rimR * 0.78, -Math.PI * 0.82, -Math.PI * 0.58); ctx.stroke();
      }
    }
    // body
    ctx.save(); bodyTransform();
    ctx.fillStyle = C.paint; ctx.fill(g.body.outline);
    ctx.save(); ctx.clip(g.body.outline);
    ctx.fillStyle = C.trim; ctx.globalAlpha = 0.32; ctx.fillRect(-60, -5, g.L + 220, 15.6); ctx.globalAlpha = 1;
    ctx.fillStyle = col; ctx.fillRect(-60, 17.4, g.L + 220, 1.7);
    ctx.restore();
    ctx.fillStyle = C.glass; ctx.fill(g.body.glass);
    ctx.fillStyle = C.paintHi; ctx.fill(g.body.mirror);
    ctx.fillStyle = C.trim; ctx.globalAlpha = 0.8; ctx.fill(g.body.scoop); ctx.globalAlpha = 1;
    ctx.strokeStyle = C.paint; ctx.lineWidth = 2.4; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(...g.body.pillar[0]); ctx.lineTo(...g.body.pillar[1]); ctx.stroke();
    ctx.strokeStyle = C.trim; ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(0.35, 0.9 / ppi); ctx.stroke(g.body.lines); ctx.globalAlpha = 1;
    ctx.fillStyle = C.headlight; ctx.fill(g.body.head);
    ctx.fillStyle = C.taillight; ctx.fill(g.body.tail);
    const rd = g.body.roundel;
    ctx.fillStyle = C.surface; ctx.beginPath(); ctx.arc(rd.x, rd.y, rd.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
    // roundel number
    const rp = bw(rd.x, rd.y);
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.max(9, 6.6 * ppi)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.fillText(String(Math.round(l.as)), sx(rp[0]), sy(rp[1]) + 0.5);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    // smoke
    for (const p of l.puffs) {
      if (p.tb > S.t) break;
      const age = S.t - p.tb; if (age > 1.1) continue;
      const X = p.x - 8 - 46 * age, Y = 4 + 30 * age, r = (4 + 34 * age) * (0.7 + 0.45 * p.k);
      const a = 0.26 * p.k * Math.pow(1 - age / 1.1, 1.4);
      ctx.fillStyle = `rgba(${C.smoke}, ${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx(X), sy(Y), r * ppi, 0, Math.PI * 2); ctx.fill();
    }
    // geometry overlay
    if (S.geo) {
      const P = q => [sx(q[0]), sy(q[1])];
      const LA = [carX + g.la.x, g.la.y - g.yr0 + yR], UA = [carX + g.ua.x, g.ua.y - g.yr0 + yR];
      const LB = bw(g.lb.x, g.lb.y), UB = bw(g.ub.x, g.ub.y);
      const CP = [carX, 0];
      let IC = lineIntersect(LA, LB, UA, UB);
      const icOk = IC && IC[0] - carX > 4 && IC[0] - carX < 900 && Math.abs(IC[1]) < 200;
      const tanPhi = icOk ? IC[1] / (IC[0] - carX) : (s.as / 100) * g.h0 / g.L;
      const endX = carX + g.L + 44, endY = tanPhi * (endX - carX);
      const cg = bw(g.xs, g.hs);
      const p100 = [endX, (g.h0 + zD) * (endX - carX) / g.L];
      ctx.lineCap = 'round';
      // construction lines to IC
      if (icOk) {
        ctx.setLineDash([3, 4]); ctx.strokeStyle = C.overlay2; ctx.lineWidth = 1; ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.moveTo(...P(LB)); ctx.lineTo(...P(IC)); ctx.moveTo(...P(UB)); ctx.lineTo(...P(IC)); ctx.stroke();
        ctx.globalAlpha = 1; ctx.setLineDash([]);
      }
      // 100% line
      ctx.setLineDash([6, 4]); ctx.strokeStyle = C.overlay2; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(...P(CP)); ctx.lineTo(...P(p100)); ctx.stroke(); ctx.setLineDash([]);
      // anti-squat line
      ctx.strokeStyle = C.halo; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(...P(CP)); ctx.lineTo(...P([endX, endY])); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(...P(CP)); ctx.lineTo(...P([endX, endY])); ctx.stroke();
      // bars
      for (const [a, b] of [[LA, LB], [UA, UB]]) {
        ctx.strokeStyle = C.halo; ctx.lineWidth = 5.5; ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke();
        ctx.strokeStyle = C.overlay; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke();
      }
      for (const q of [LA, LB, UA, UB]) {
        ctx.fillStyle = C.surface; ctx.strokeStyle = C.overlay; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(...P(q), 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      // CG
      const [cx, cy] = P(cg), cr = 5;
      ctx.fillStyle = C.surface; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.overlay;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, cr, -Math.PI / 2, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, cr, Math.PI / 2, Math.PI); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = C.overlay; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
      // IC marker
      ctx.font = `500 ${mono}px "IBM Plex Mono", ui-monospace, monospace`;
      if (icOk) {
        const [ix, iy] = P(IC);
        if (ix > -20 && ix < W + 20) {
          ctx.fillStyle = C.surface; ctx.strokeStyle = C.overlay; ctx.lineWidth = 1.7;
          ctx.beginPath(); ctx.arc(ix, iy, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = C.ink; haloText(ctx, 'IC', ix + 7, iy - 6);
        }
      }
      // labels at the front end of the lines
      const [ex, ey] = P([endX, endY]), [hx, hy] = P(p100);
      ctx.fillStyle = C.ink;
      const asLab = `AS ${Math.round(s.as)}%`, lab100 = '100%';
      const above = ey < hy;
      haloText(ctx, asLab, ex + 5, ey + (above ? -2 : 11));
      ctx.fillStyle = C.ink2;
      haloText(ctx, lab100, hx + 5, hy + (above ? 11 : -2));
    }
    l.el.canvas.setAttribute('aria-label',
      `${Math.round(l.as)}% anti-squat at ${S.t.toFixed(2)} s: rear ${signedIn(s.sr)}, front tires ${s.frontLift > 0.02 ? s.frontLift.toFixed(2) + ' in up' : 'on the track'}, rear tire load ${fmtInt(s.Nr)} lb`);
  }

  // ------------------------------------------------------------ chart
  const METRICS = [
    { key: 'Nr', name: 'Rear tire load', fmt: v => `${fmtInt(v)} lb`, tick: v => fmtInt(v), zero: true,
      desc: 'Load on both rear tires. The jump in the first tenth of a second is the hit from the bars; the hairline marks the car sitting still.' },
    { key: 'frontLift', name: 'Front tire height', fmt: v => `${v.toFixed(2)} in`, tick: v => v.toFixed(1), zero: true,
      desc: 'How far the front tires are off the track. Zero means they are still touching.' },
    { key: 'sr', name: 'Rear ride height', fmt: v => signedIn(v), tick: v => signed(v, 1), zero: true,
      desc: 'Change in rear ride height. Below zero the rear squats; above zero the body separates from the axle.' },
    { key: 'ax', name: 'Acceleration', fmt: v => `${v.toFixed(2)} g`, tick: v => v.toFixed(1), zero: true,
      desc: 'Forward acceleration of the whole car.' },
    { key: 'slip', name: 'Tire slip', scale: 100, fmt: v => `${Math.round(v)}%`, tick: v => `${Math.round(v)}%`, zero: true, cap: [-20, 160],
      desc: 'How much faster the tread moves than the car. These tires grip best near 15%; well past that they are spinning.' },
    { key: 'as', name: 'Live anti-squat', fmt: v => `${Math.round(v)}%`, tick: v => `${Math.round(v)}%`, zero: false,
      desc: 'Anti-squat recalculated from where the bars sit at each instant. It climbs as a car separates and drops as it squats.' },
  ];
  const chart = { W: 600, H: 260, m: { l: 52, r: 14, t: 12, b: 30 }, x: null, y: null, els: {} };
  const svgNS = 'http://www.w3.org/2000/svg';
  const mkS = (tag, attrs = {}, style = {}) => { const e = document.createElementNS(svgNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); Object.assign(e.style, style); return e; };
  function niceTicks(lo, hi, n = 5) {
    if (hi - lo < 1e-9) { hi = lo + 1; }
    const step0 = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(step0))), err = step0 / mag;
    const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, ticks = [];
    for (let v = a; v <= b + step * 1e-6; v += step) ticks.push(+v.toFixed(10));
    return { ticks, lo: a, hi: b };
  }
  function metricVal(M, s) { let v = s[M.key] * (M.scale || 1); if (M.cap) v = clamp(v, M.cap[0], M.cap[1]); return v; }
  function buildMetricTabs() {
    const box = $('#metric-tabs'); box.textContent = '';
    for (const M of METRICS) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = M.name; b.dataset.k = M.key;
      b.setAttribute('aria-pressed', String(M.key === S.metric));
      b.addEventListener('click', () => { S.metric = M.key; save(); $$('#metric-tabs button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.k === S.metric))); renderChart(); });
      box.append(b);
    }
  }
  function renderChart() {
    if (!S.lanes.length || !S.lanes[0].rec) return;
    const M = METRICS.find(m => m.key === S.metric);
    $('#metric-desc').textContent = M.desc;
    $$('#chart-legend span[data-lane]').forEach(el => { el.textContent = `${Math.round(S.lanes[+el.dataset.lane].as)}% anti-squat`; });
    const wrap = $('#chart-wrap'), svg = $('#chart');
    // hidden behind another tab: drop the old playhead and dots (they belong to the old lanes)
    if (!wrap.clientWidth) { chart.stale = true; chart.els = {}; return; }
    chart.stale = false;
    const W = Math.max(280, wrap.clientWidth), H = W < 520 ? 220 : 270;
    const m = chart.m; m.l = W < 520 ? 46 : 54;
    chart.W = W; chart.H = H;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.textContent = '';
    let lo = Infinity, hi = -Infinity;
    for (const l of S.lanes) for (const s of l.rec) { if (s.t > S.tMax) break; const v = metricVal(M, s); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (M.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (M.key === 'Nr') lo = 0;
    const pad = (hi - lo) * 0.06; if (!M.zero || lo < 0) lo -= pad; hi += pad;
    const yt = niceTicks(lo, hi, W < 520 ? 4 : 5);
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const span = S.tMax - S.tMin;
    const X = t => m.l + ((t - S.tMin) / span) * pw, Y = v => m.t + (1 - (v - yt.lo) / (yt.hi - yt.lo)) * ph;
    chart.X = X; chart.Y = Y; chart.M = M;
    const grid = mkS('g');
    if (S.tMin < 0) {
      grid.append(mkS('rect', { x: X(S.tMin), y: m.t, width: X(0) - X(S.tMin), height: ph }, { fill: 'var(--surface-2)' }));
      const lab = mkS('text', { x: X(S.tMin) + 6, y: m.t + 14 }); lab.textContent = 'on the brake'; grid.append(lab);
    }
    for (const v of yt.ticks) {
      const y = Y(v);
      grid.append(mkS('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, 'stroke-width': 1 }, { stroke: Math.abs(v) < 1e-9 ? 'var(--axis)' : 'var(--line)' }));
      const tx = mkS('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }); tx.textContent = M.tick(v); grid.append(tx);
    }
    const xstep = W < 520 ? (span > 2.6 ? 1 : 0.5) : span > 2.4 ? 0.5 : span > 1.6 ? 0.25 : 0.2;
    for (let t = Math.ceil(S.tMin / xstep - 1e-9) * xstep; t <= S.tMax + 1e-6; t += xstep) {
      const x = X(t), first = t - S.tMin < 1e-6;
      const label = Math.abs(t) < 1e-9 ? '0 s' : (t < 0 ? MINUS : '') + Math.abs(t).toFixed(2).replace(/0$/, '');
      const tx = mkS('text', { x, y: H - 10, 'text-anchor': first ? 'start' : 'middle' }); tx.textContent = label; grid.append(tx);
      grid.append(mkS('line', { x1: x, x2: x, y1: H - m.b, y2: H - m.b + 4, 'stroke-width': 1 }, { stroke: 'var(--axis)' }));
    }
    grid.append(mkS('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, 'stroke-width': 1 }, { stroke: 'var(--axis)' }));
    svg.append(grid);
    if (M.key === 'Nr') {
      const y = Y(S.lanes[0].g.staticNr);
      svg.append(mkS('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, 'stroke-width': 1 }, { stroke: 'var(--ink-3)' }));
      const tx = mkS('text', { x: W - m.r - 2, y: y - 5, 'text-anchor': 'end' }); tx.textContent = 'sitting still'; svg.append(tx);
    }
    const lines = mkS('g', { fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    S.lanes.forEach((l, i) => {
      let d = '';
      for (let j = 0; j < l.rec.length; j += 2) {
        const s = l.rec[j]; if (s.t > S.tMax) break;
        d += (j ? 'L' : 'M') + X(s.t).toFixed(1) + ' ' + Y(metricVal(M, s)).toFixed(1);
      }
      lines.append(mkS('path', { d }, { stroke: `var(--s${i + 1})` }));
    });
    svg.append(lines);
    const hover = mkS('line', { y1: m.t, y2: H - m.b, 'stroke-width': 1, visibility: 'hidden' }, { stroke: 'var(--ink-3)' });
    const play = mkS('line', { y1: m.t, y2: H - m.b, 'stroke-width': 1.5 }, { stroke: 'var(--ink)' });
    svg.append(hover, play);
    const dots = S.lanes.map((l, i) => { const c = mkS('circle', { r: 4, 'stroke-width': 2 }, { fill: `var(--s${i + 1})`, stroke: 'var(--surface)' }); svg.append(c); return c; });
    const hit = mkS('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent' }, { cursor: 'crosshair' });
    svg.append(hit);
    chart.els = { hover, play, dots, hit, pw };
    hit.addEventListener('pointermove', onChartMove);
    hit.addEventListener('pointerdown', e => { hit.setPointerCapture(e.pointerId); chart.drag = true; setPlaying(false); onChartMove(e); });
    hit.addEventListener('pointerup', e => { chart.drag = false; try { hit.releasePointerCapture(e.pointerId); } catch (_) {} });
    hit.addEventListener('pointerleave', () => { if (!chart.drag) { hover.setAttribute('visibility', 'hidden'); $('#tooltip').hidden = true; } });
    updatePlayhead();
  }
  function tFromEvent(e) {
    const r = $('#chart').getBoundingClientRect();
    const x = (e.clientX - r.left) * (chart.W / r.width);
    return clamp(S.tMin + (x - chart.m.l) / chart.els.pw * (S.tMax - S.tMin), S.tMin, S.tMax);
  }
  function onChartMove(e) {
    const t = Math.round(tFromEvent(e) / REC_DT) * REC_DT;
    if (chart.drag) { S.t = t; S.dirty = true; }
    const x = chart.X(t);
    chart.els.hover.setAttribute('x1', x); chart.els.hover.setAttribute('x2', x); chart.els.hover.setAttribute('visibility', 'visible');
    const tt = $('#tooltip'); tt.textContent = '';
    const head = document.createElement('div'); head.className = 'tt-time'; head.textContent = `${t.toFixed(3)} s`; tt.append(head);
    S.lanes.forEach((l, i) => {
      const s = sampleAt(l.rec, t);
      const row = document.createElement('div'); row.className = 'tt-row';
      const k = document.createElement('i'); k.style.background = `var(--s${i + 1})`;
      const b = document.createElement('b'); b.textContent = chart.M.fmt(metricVal(chart.M, s));
      const n = document.createElement('span'); n.textContent = `${Math.round(l.as)}% AS`;
      row.append(k, b, n); tt.append(row);
    });
    tt.hidden = false;
    const wrapR = $('#chart-wrap').getBoundingClientRect(), svgR = $('#chart').getBoundingClientRect();
    const px = svgR.left - wrapR.left + x * (svgR.width / chart.W);
    const w = tt.offsetWidth;
    tt.style.left = (px + 14 + w > wrapR.width ? Math.max(0, px - 14 - w) : px + 14) + 'px';
    tt.style.top = '8px';
  }
  function updatePlayhead() {
    if (!chart.els.play || chart.els.dots.length !== S.lanes.length) return;
    const x = chart.X(S.t);
    chart.els.play.setAttribute('x1', x); chart.els.play.setAttribute('x2', x);
    S.lanes.forEach((l, i) => {
      const s = sampleAt(l.rec, S.t);
      chart.els.dots[i].setAttribute('cx', x); chart.els.dots[i].setAttribute('cy', chart.Y(metricVal(chart.M, s)));
    });
  }

  // ------------------------------------------------------------ launch slip
  function renderSlip() {
    const L = S.lanes;
    const t60s = L.map(l => l.sum.t60 || Infinity), best = Math.min(...t60s);
    const maxDip = Math.max(...L.map(l => l.sum.dipPct));
    const W = S.form.weight;
    const r50 = v => fmtInt(Math.floor(v / 50) * 50);
    const fails = why => (why === 'shake' ? 'shakes' : 'spins');
    const hookPsi = l => { const h = l.sum.hook; return !h ? 'working…' : h.psi.none ? `${fails(h.psi.why)} at 0 psi` : h.psi.top ? `all ${fmtPsi(h.psi.v)} psi` : `${fmtPsi(Math.floor(h.psi.v * 10) / 10)} psi`; };
    const hookRpm = l => { const h = l.sum.hook; return !h ? 'working…' : h.rpm.none ? `${fails(h.rpm.why)} at any` : h.rpm.top ? `any, to ${fmtInt(Math.round(h.rpm.hold / 10) * 10)}` : `${r50(h.rpm.v)} rpm`; };
    const past = h => (h && !h.top && !h.none && h.why ? `then it ${fails(h.why)}` : '');
    const rows = [
      ...(S.staged ? [
        ['Rear rise on the foot brake', l => signedIn(l.sum.holdRise), l => 'before the green'],
        ['Anti-squat at the line', l => `${Math.round(l.sum.holdAs)}%`, l => 'after loading up'],
      ] : []),
      ['Most 2-step boost that hooks', hookPsi, l => [`at ${fmtInt(S.form.launchRpm)} rpm`, past(l.sum.hook && l.sum.hook.psi)].filter(Boolean).join(', ')],
      ['Highest launch rpm that hooks', hookRpm, l => [`on ${fmtPsi(Math.min(S.form.launchBoost, S.form.peakBoost))} psi`, past(l.sum.hook && l.sum.hook.rpm)].filter(Boolean).join(', ')],
      ['Time to 60 ft, from a dead stop', l => (l.sum.t60 ? `${l.sum.t60.toFixed(3)} s` : 'over 2.8 s'), null, l => L.length > 1 && l.sum.t60 && l.sum.t60 - best < 0.0015],
      ...[['330 ft', 't330'], ['1/8 mile ET', 't660', 'mph660'], ['1,000 ft', 't1000'], ['1/4 mile ET', 't1320', 'mph1320']].map(([name, k, mk]) => {
        const bestK = Math.min(...L.map(l => l.sum.pass[k] || Infinity));
        return [name, l => (l.sum.pass[k] ? `${l.sum.pass[k].toFixed(3)} s` : '–'),
          mk ? (l => (l.sum.pass[mk] ? `${l.sum.pass[mk].toFixed(1)} mph` : '')) : null,
          l => L.length > 1 && l.sum.pass[k] && l.sum.pass[k] - bestK < 0.0015];
      }),
      ['Peak acceleration', l => `${l.sum.peakG.toFixed(2)} g`, l => `at ${l.sum.peakGT.toFixed(2)} s`],
      ['Rear tire load 0.10 s in', l => `${fmtInt(l.sum.nr10)} lb`, l => `${signed((l.sum.nr10 / l.sum.staticNr - 1) * 100, 0)}% vs sitting`],
      ['Peak rear tire load', l => `${fmtInt(l.sum.peakNr)} lb`, l => `at ${l.sum.peakNrT.toFixed(2)} s`],
      ['Load given back after the peak', l => `${Math.round(l.sum.dipPct)}%`, l => (l.sum.status === 'shake' ? `shakes at ${l.sum.shake.t.toFixed(2)} s (over ${Math.round(l.sum.shake.limit)}%)`
        : l.sum.status === 'spin' ? 'within 0.35 s, spinning'
          : l.sum.dipPct > l.sum.shake.limit ? 'grip to spare, no shake' : `within 0.35 s, shakes over ${Math.round(l.sum.shake.limit)}%`)],
      ['Rear squat (−) or separation (+)', l => (-l.sum.maxSqu > l.sum.maxRise ? signedIn(l.sum.maxSqu) : signedIn(l.sum.maxRise)), null],
      ['Front tire lift', l => (l.sum.maxLift > 0.02 ? `${l.sum.maxLift.toFixed(2)} in` : 'stays down'), l => (l.sum.maxLift > 0.02 ? `at ${l.sum.maxLiftT.toFixed(2)} s` : '')],
      ['Time spinning in the first second', l => `${l.sum.spinT.toFixed(2)} s`, null],
      ['Live anti-squat range', l => `${Math.round(l.sum.asMin)}–${Math.round(l.sum.asMax)}%`, null],
    ];
    const tb = $('#slip-table'); tb.textContent = '';
    const thead = document.createElement('thead'), hr = document.createElement('tr');
    const th0 = document.createElement('th'); th0.scope = 'col'; th0.textContent = 'Setting'; hr.append(th0);
    L.forEach((l, i) => {
      const th = document.createElement('th'); th.scope = 'col';
      const k = document.createElement('span'); k.className = 'key'; k.style.background = `var(--s${i + 1})`;
      th.append(k, document.createTextNode(`${Math.round(l.as)}%`)); hr.append(th);
    });
    thead.append(hr); tb.append(thead);
    const tbody = document.createElement('tbody');
    for (const [name, val, sub, isBest] of rows) {
      const tr = document.createElement('tr');
      const td0 = document.createElement('td'); td0.textContent = name; tr.append(td0);
      for (const l of L) {
        const td = document.createElement('td'); td.textContent = val(l);
        if (sub) { const sm = document.createElement('small'); sm.textContent = sub(l); td.append(sm); }
        if (isBest && isBest(l)) td.className = 'best';
        tr.append(td);
      }
      tbody.append(tr);
    }
    tb.append(tbody);
    const reads = $('#reads'); reads.textContent = '';
    L.forEach((l, i) => {
      const d = document.createElement('div'); d.className = 'read';
      const bar = document.createElement('div'); bar.className = 'bar'; bar.style.background = `var(--s${i + 1})`;
      const body = document.createElement('div');
      const h = document.createElement('h3'); h.textContent = `${Math.round(l.as)}% anti-squat${l.bars ? ', from your bars' : ''}`;
      const p = document.createElement('p'); p.textContent = describe(l, maxDip, best);
      body.append(h, p); d.append(bar, body); reads.append(d);
    });
  }
  function describe(l, maxDip, best) {
    const s = l.sum, out = [];
    if (S.staged) out.push(`On the foot brake the rear comes up ${s.holdRise.toFixed(1)} in, and it reads ${Math.round(s.holdAs)}% anti-squat by the green.`);
    const squ = -s.maxSqu, rise = s.maxRise;
    if (squ > 0.5 && squ > rise) out.push(`The rear squats ${squ.toFixed(1)} in and the nose pitches up.`);
    else if (rise > 0.5) out.push(`The bars lift the body ${rise.toFixed(1)} in off the axle.`);
    else out.push('The rear stays within half an inch of ride height.');
    out.push(`At 0.10 s the rear tires carry ${fmtInt(s.nr10)} lb, ${Math.round((s.nr10 / s.staticNr - 1) * 100)}% more than sitting still.`);
    if (s.spinT > 0.6) out.push('At this launch hit the tires spin through most of the first second.');
    else if (s.spinT > 0.04) out.push(`The tires spin for ${s.spinT.toFixed(2)} s, then hook.`);
    else out.push('The tires hook without spinning.');
    if (s.maxLift > 0.1) out.push(`Front tires come up ${s.maxLift.toFixed(1)} in, highest at ${s.maxLiftT.toFixed(2)} s.`);
    else out.push('The front tires stay on the track.');
    const tw = TIRE_WORDS[S.form.tireType] || 'these tires', sh = s.shake;
    if (s.status === 'spin') { /* spinning: the give-back doesn't matter, it never hooks to shake */ }
    else if (s.status === 'shake') out.push(`Right after the hit it gives back ${Math.round(sh.dip)}% of its peak tire load while the tires work at their limit. On ${tw} past about ${Math.round(sh.limit)}% that's where tire shake starts, so expect it about ${sh.t.toFixed(2)} s in. Come down on anti-squat or boost.`);
    else if (s.dipPct > sh.limit) out.push(`Right after the hit it gives back ${Math.round(s.dipPct)}% of its peak tire load, past the ${Math.round(sh.limit)}% where ${tw} start to shake, but the tires have grip to spare there, so it shouldn't.`);
    else if (s.dipPct === maxDip && s.dipPct > sh.limit * 0.75) out.push(`Right after the hit it gives back ${Math.round(s.dipPct)}% of its peak tire load${S.lanes.length > 1 ? `, the biggest swing of the ${['', '', 'two', 'three', 'four'][S.lanes.length]}` : ''}. On ${tw} shake starts around ${Math.round(sh.limit)}%.`);
    if (S.lanes.length > 1 && s.t60 && Number.isFinite(best) && s.t60 - best > 0.01) out.push(`Reaches 60 ft ${(s.t60 - best).toFixed(3)} s behind the quickest lane.`);
    if (s.pass.t660) out.push(`It runs ${fmtEt(s.pass.t660, s.pass.mph660)} mph in the 1/8${s.pass.t1320 ? ` and ${fmtEt(s.pass.t1320, s.pass.mph1320)} mph in the 1/4` : ''}.`);
    if (s.hook) {
      const lr = fmtInt(S.form.launchRpm), b = fmtPsi(Math.min(S.form.launchBoost, S.form.peakBoost)), hp = s.hook.psi, hr = s.hook.rpm;
      const hold = fmtInt(Math.round(hr.hold / 10) * 10);
      const more = h => (h.why === 'shake' ? ' (more shakes the tires)' : h.why === 'spin' ? ' (more spins them)' : '');
      if (hp.none && hr.none) out.push(hp.why === 'shake'
        ? `It shakes the tires at any launch rpm and any 2-step boost: this much anti-squat slams the tires, then takes the load back off. Come down on anti-squat.`
        : `It spins at any launch rpm and any 2-step boost: with this little anti-squat (or this track) the hit is more than the tire takes. Go up on anti-squat or leave in a taller gear.`);
      else {
      out.push(hp.top ? `At ${lr} rpm it hooks with all ${fmtPsi(hp.v)} psi on the 2-step.`
        : hp.none ? `At ${lr} rpm it ${hp.why === 'shake' ? 'shakes the tires' : 'spins'} even with no boost on the 2-step, so the rpm is the problem.`
          : Math.floor(hp.v * 10) / 10 === 0 ? `At ${lr} rpm it only hooks with no boost on the 2-step${more(hp).replace('more', 'any boost')}; you're on ${b}.`
            : `At ${lr} rpm it hooks with up to ${fmtPsi(Math.floor(hp.v * 10) / 10)} psi on the 2-step${more(hp)}; you're on ${b}.`);
      out.push(hr.top ? `On ${b} psi it hooks at any launch rpm it can hold, up to about ${hold}.`
        : hr.none ? (hr.why === 'shake' ? `On ${b} psi it shakes the tires whatever the launch rpm. Take boost out.`
          : `On ${b} psi it spins whatever the launch rpm, because it flashes to about ${hold} as soon as you let go. Take boost out.`)
          : `On ${b} psi it hooks leaving at ${fmtInt(Math.floor(hr.v / 50) * 50)} rpm or lower${more(hr)}.`);
      }
    }
    return out.join(' ');
  }

  // ------------------------------------------------------------ playback
  function lanesVisible() { return $('#lanes').offsetParent !== null; }
  function drawAll() {
    const samples = S.lanes.map(l => sampleAt(l.rec, S.t));
    if (lanesVisible()) {
      const camX = samples.reduce((a, s) => a + s.x * 12, 0) / samples.length;
      S.lanes.forEach((l, i) => { drawLane(l, samples[i], camX); updateHead(l, samples[i]); });
    }
    $('#scrubber').value = S.t.toFixed(3);
    $('#clock').textContent = `${S.t < -0.0005 ? MINUS : ''}${Math.abs(S.t).toFixed(3)} s`;
    treeFromTime();
    updatePlayhead();
  }
  function setPlaying(v) {
    S.playing = v;
    if (v && S.t >= S.tMax - 1e-6) S.t = S.tMin;
    $('#pp-text').textContent = v ? 'Pause' : 'Play';
    $('#playpause').setAttribute('aria-label', v ? 'Pause' : 'Play');
    $('#pp-icon').setAttribute('d', v ? 'M3 1.5h3v11H3zM8 1.5h3v11H8z' : 'M3 1.5v11l9-5.5z');
  }
  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* no haptics */ } }
  function bulbs(which, on) { $$(`.bulb[data-b="${which}"]`).forEach(b => b.classList.toggle('on', on)); }
  function clearTree() { S.timers.forEach(clearTimeout); S.timers = []; if (!S.staged) ['s1', 's2', 'a', 'g'].forEach(b => bulbs(b, false)); }
  // Staged on the foot brake, the tree runs on simulation time: stage bulbs while the car loads,
  // a 0.4 s pro-tree amber, green at t = 0.
  function treeFromTime() {
    if (!S.staged) return;
    const t = S.t;
    const stage = t < 0.6, amber = t >= -0.4 && t < 0, green = t >= 0 && t < 0.6;
    bulbs('s1', stage); bulbs('s2', stage); bulbs('a', amber); bulbs('g', green);
  }
  function launch() {
    clearTree(); setPlaying(false); S.t = S.tMin; S.dirty = true;
    if (S.view !== 'launch' && phoneMQ.matches) setView('launch');
    if (S.staged || reduceMotion) { setPlaying(true); return; }
    bulbs('s1', true); bulbs('s2', true);
    S.timers.push(setTimeout(() => bulbs('a', true), 450));
    S.timers.push(setTimeout(() => { bulbs('a', false); bulbs('g', true); buzz(30); setPlaying(true); }, 850));
    S.timers.push(setTimeout(() => clearTree(), 2600));
  }
  let lastNow = performance.now();
  function frame(now) {
    // book the next frame first: an error while drawing must never stop playback for good
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
    if (S.playing) {
      const before = S.t;
      // loading up on the brake plays in real time so the wait stays short
      S.t += dt * (S.t < 0 ? Math.max(S.speed, 1) : S.speed);
      if (before < 0 && S.t >= 0) buzz(30);
      if (S.t >= S.tMax) { S.t = S.tMax; setPlaying(false); }
      S.dirty = true;
    }
    if (S.dirty) {
      S.dirty = false;
      try { drawAll(); } catch (err) { if (window.console) console.error(err); }
    }
  }

  // ------------------------------------------------------------ views (phone tabs)
  const VIEWS = ['launch', 'traces', 'results', 'setup', 'shock', 'guide'];
  function setView(v) {
    if (!VIEWS.includes(v)) v = 'launch';
    const changed = S.view !== v;
    S.view = v;
    $('#app').dataset.view = v;
    $$('#tabbar button').forEach(b => { if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (phoneMQ.matches && changed) window.scrollTo(0, 0);
    if (v === 'shock') runShockFree();
    requestAnimationFrame(() => {
      if (v === 'launch') sizeLanes();
      if (v === 'traces' || chart.stale) renderChart();
      S.dirty = true;
    });
  }
  // Android back button: step back to the Launch tab before leaving the app.
  window.aslBack = () => {
    if (phoneMQ.matches && S.view !== 'launch') { setView('launch'); return true; }
    if ($('#controls').classList.contains('open')) { toggleOpts(false); return true; }
    return false;
  };
  function toggleOpts(open) {
    const c = $('#controls'); const o = open === undefined ? !c.classList.contains('open') : open;
    c.classList.toggle('open', o); $('#opts-toggle').setAttribute('aria-expanded', String(o));
  }

  // ------------------------------------------------------------ static pieces
  function buildLegendKeys() {
    const items = [
      ['<line x1="1" y1="5" x2="21" y2="5" stroke-width="2.4" stroke-linecap="round" style="stroke:var(--overlay)"/>', 'Upper and lower bars'],
      ['<circle cx="11" cy="5" r="4" stroke-width="1.6" style="fill:var(--surface);stroke:var(--overlay)"/>', 'Instant center (IC)'],
      ['<line x1="1" y1="5" x2="21" y2="5" stroke-width="2" style="stroke:var(--s4)"/>', 'Anti-squat line, tire patch through IC (lane color)'],
      ['<line x1="1" y1="5" x2="21" y2="5" stroke-width="1.5" stroke-dasharray="4 3" style="stroke:var(--overlay-2)"/>', '100% line, tire patch through CG height at the front axle'],
      ['<rect x="7" y="1" width="8" height="8" opacity="0.6" style="fill:var(--ink-2)"/>', 'Tire load into the track'],
    ];
    for (const box of $$('.legend-key')) {
      box.textContent = '';
      for (const [svg, text] of items) {
        const sp = document.createElement('span');
        const sv = document.createElementNS(svgNS, 'svg'); sv.setAttribute('viewBox', '0 0 22 10'); sv.setAttribute('aria-hidden', 'true');
        sv.innerHTML = svg; // static markup defined above, no user data
        sp.append(sv, document.createTextNode(text)); box.append(sp);
      }
    }
  }
  function buildDiagram() {
    const box = $('#diagram'); box.textContent = '';
    const svg = mkS('svg', { viewBox: '0 0 600 250', role: 'img', 'aria-label': 'Diagram: lines from the rear tire patch through the instant center. Below the 100% line the rear squats, on it the rear stays level, above it the rear separates.' });
    const gy = 212, rx = 70, fx = 430, cgx = 250, cgy = 132;
    const slope100 = (gy - cgy) / (fx - rx);
    const yAt = (frac, x) => gy - frac * slope100 * (x - rx);
    const add = (tag, a, st) => { const e = mkS(tag, a, st); svg.append(e); return e; };
    const text = (x, y, str, cls, anchor) => { const t = add('text', { x, y, 'text-anchor': anchor || 'start' }); if (cls) t.setAttribute('class', cls); t.textContent = str; return t; };
    add('rect', { x: 0, y: gy, width: 600, height: 38 }, { fill: 'var(--pad)' });
    add('line', { x1: 0, x2: 600, y1: gy, y2: gy, 'stroke-width': 1 }, { stroke: 'var(--pad-edge)' });
    add('path', { d: `M${rx - 50} ${gy - 40} L${rx - 30} ${gy - 70} L${cgx - 50} ${gy - 112} L${cgx + 60} ${gy - 112} L${fx + 10} ${gy - 78} L${fx + 66} ${gy - 66} L${fx + 72} ${gy - 34} L${rx - 50} ${gy - 34} Z`, 'stroke-width': 1.5 }, { fill: 'var(--surface-2)', stroke: 'var(--line)' });
    for (const [x, r] of [[rx, 28], [fx, 25]]) {
      add('circle', { cx: x, cy: gy - r, r }, { fill: 'var(--tire)' });
      add('circle', { cx: x, cy: gy - r, r: r * 0.5 }, { fill: 'var(--rim)' });
    }
    add('line', { x1: fx, x2: fx, y1: gy, y2: cgy, 'stroke-width': 1, 'stroke-dasharray': '3 3' }, { stroke: 'var(--ink-3)' });
    add('line', { x1: cgx, x2: fx, y1: cgy, y2: cgy, 'stroke-width': 1, 'stroke-dasharray': '3 3' }, { stroke: 'var(--ink-3)' });
    text(fx + 12, cgy + 26, 'CG height');
    const cg = add('g');
    cg.append(mkS('circle', { cx: cgx, cy: cgy, r: 9, 'stroke-width': 1.5 }, { fill: 'var(--surface)', stroke: 'var(--overlay)' }));
    cg.append(mkS('path', { d: `M${cgx} ${cgy}V${cgy - 9}A9 9 0 0 1 ${cgx + 9} ${cgy}ZM${cgx} ${cgy}V${cgy + 9}A9 9 0 0 1 ${cgx - 9} ${cgy}Z` }, { fill: 'var(--overlay)' }));
    text(cgx - 15, cgy - 10, 'CG', 't-strong', 'end');
    const icx = 250, endX = 590;
    const cases = [[0.27, 'var(--s1)', '27%: IC below the line, the rear squats'], [1.0, null, '100%: IC on the line, the rear stays level'], [1.6, 'var(--s4)', '160%: IC above the line, the rear separates']];
    const lg = $('#diagram-legend'); lg.textContent = '';
    for (const [frac, col, lab] of cases) {
      add('line', { x1: rx, y1: gy, x2: endX, y2: yAt(frac, endX), 'stroke-width': col ? 3 : 2, 'stroke-dasharray': col ? '' : '7 5' }, { stroke: col || 'var(--overlay-2)' });
      add('circle', { cx: icx, cy: yAt(frac, icx), r: 6, 'stroke-width': 2 }, { fill: 'var(--surface)', stroke: 'var(--overlay)' });
      const sp = document.createElement('span'); const k = document.createElement('i');
      k.style.background = col || 'var(--overlay-2)'; if (!col) { k.style.background = 'none'; k.style.borderTop = '2px dashed var(--overlay-2)'; k.style.height = '0'; }
      sp.append(k, document.createTextNode(lab)); lg.append(sp);
    }
    text(icx + 12, yAt(1.6, icx) + 16, 'IC');
    text(rx, gy + 27, 'Rear tire patch', null, 'middle');
    text(fx, gy + 27, 'Front axle', null, 'middle');
    box.append(svg);
  }

  // ------------------------------------------------------------ launch bar
  // Launch rpm, 2-step boost, foot brake or transbrake, track prep and each lane's gear, changed right on
  // the Launch screen. They apply to the running setup at once (and to an unconfirmed Setup draft too,
  // so Confirm doesn't undo them), and the lanes re-run once the taps stop.
  let quickTimer = 0;
  function quickSet(mutate) {
    const copy = f => ({ ...f, startGear: [...f.startGear], as: [...f.as], mode: [...f.mode] });
    S.form = copy(S.form); mutate(S.form);
    if (S.draft) { S.draft = copy(S.draft); mutate(S.draft); }
    writeForm(S.draft || S.form); if (S.draft) setDraft(S.draft);
    syncQuick(); updateChip(); save(); staleSuggest();
    clearTimeout(quickTimer); quickTimer = setTimeout(() => simulate(), 450);
  }
  function syncQuick() {
    const f = S.form;
    $('#q-rpm').textContent = fmtInt(f.launchRpm);
    $('#q-psi').textContent = `${fmtPsi(Math.min(f.launchBoost, f.peakBoost))} psi`;
    $$('#q-brake button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === f.launchMode)));
    $('#q-track').value = f.track;
    const nG = parseGears(f.gears).length || 4;
    S.lanes.forEach((l, i) => {
      l.el.art.querySelectorAll('.lane-gear button').forEach(b => {
        b.setAttribute('aria-pressed', String(+b.dataset.gear === f.startGear[i])); b.disabled = +b.dataset.gear > nG;
      });
      // show the new % straight away; the run that follows fills in the rest
      if (f.mode[i] === 'pct' && l.el.asText.textContent !== `${Math.round(f.as[i])}%`) {
        l.el.asText.textContent = `${Math.round(f.as[i])}%`;
        l.el.asSmall.textContent = 'anti-squat'; l.el.asSmall.dataset.short = 'AS';
      }
    });
  }
  // ------------------------------------------------------------ suggested setup
  // For your launch rpm, staging, track and car in the gear you pick: the anti-squat and 2-step boost
  // (right at the spin edge) with the quickest 60 ft. "Put on lane 1" loads it.
  const SG = { gear: 1, result: null, seq: 0 };
  function syncSgGear() { $$('#sg-gear button').forEach(b => { b.setAttribute('aria-pressed', String(+b.dataset.gear === SG.gear)); b.disabled = +b.dataset.gear > (parseGears(S.form.gears).length || 4); }); }
  function staleSuggest() {
    if (!SG.result) return;
    SG.result = null; SG.seq++;
    $('#sg-out').textContent = 'The setup changed. Tap Find best again.';
    $('#sg-table').hidden = true; $('#sg-apply').hidden = true;
  }
  function runSuggest() {
    const f = S.form, seq = ++SG.seq, gear = SG.gear;
    const brake = f.launchMode === 'foot' ? 'the foot brake' : 'the transbrake';
    $('#sg-run').disabled = true; $('#sg-run').textContent = 'Working…';
    const tw = TIRE_WORDS[f.tireType] || 'these tires';
    $('#sg-out').textContent = `Trying anti-squat 60% to 180% at ${fmtInt(f.launchRpm)} rpm on ${brake} in ${ORD[gear]} on ${tw}…`;
    $('#sg-table').hidden = true; $('#sg-apply').hidden = true;
    runJob('suggest', toParams(f), [gear], simOpts(f)).then(out => {
      if (seq !== SG.seq) return;
      $('#sg-run').disabled = false; $('#sg-run').textContent = 'Find best';
      const r = out[0], b = r.best;
      SG.result = b ? { ...b, gear } : null;
      if (!b) {
        // what stops each anti-squat at 0 psi: spinning (too little) or shaking (too much)
        const spinTop = Math.max(...r.all.filter(a => a.why === 'spin').map(a => a.as));
        const shakeBot = Math.min(...r.all.filter(a => a.why === 'shake').map(a => a.as));
        const why = Number.isFinite(spinTop) && Number.isFinite(shakeBot)
          ? `it spins up to ${spinTop}% anti-squat and shakes the tires from ${shakeBot}% up, even with no boost on the 2-step`
          : Number.isFinite(shakeBot) ? 'it shakes the tires at every anti-squat, even with no boost on the 2-step'
            : 'it spins even with no boost on the 2-step at every anti-squat';
        $('#sg-out').textContent = `At ${fmtInt(f.launchRpm)} rpm in ${ORD[gear]} on ${tw}, ${why}. Bring the launch rpm down or leave in a taller gear.`;
        return;
      }
      const boost = b.top ? `all ${fmtPsi(b.psi)} psi` : `${fmtPsi(b.psi)} psi`;
      const warn = [];
      if (b.lift > 3) warn.push(`the front comes up ${b.lift.toFixed(1)} in`);
      const out1 = $('#sg-out'); out1.textContent = '';
      const strong = t => { const e = document.createElement('b'); e.textContent = t; return e; };
      const edge = b.top ? ' (it hooks with full boost)' : b.why === 'shake' ? ': more shakes the tires' : ': more spins them';
      out1.append(`At ${fmtInt(f.launchRpm)} rpm on ${brake} in ${ORD[gear]} on ${tw}: `, strong(`${b.as}% anti-squat`), ' with ', strong(`${boost} on the 2-step`),
        `, ${b.t60.toFixed(3)} to 60 ft. That boost is right at the edge${edge}. It gives back ${Math.round(b.dipPct)}% of its tire load after the hit; the model calls it shake past ${Math.round(b.dipLimit)}% (a rule of thumb, not measured).`
        + (warn.length ? ` Watch it: ${warn.join(', and ')}.` : ''));
      // the anti-squat steps around the winner, with the boost each takes
      const tbl = $('#sg-table'); tbl.textContent = '';
      for (const h of ['Anti-squat', 'Boost', '60 ft', 'Gives back']) { const d = document.createElement('span'); d.className = 'h'; d.textContent = h; tbl.append(d); }
      const rows = r.all.filter(a => a.t60).sort((x, y) => x.t60 - y.t60).slice(0, 5).sort((x, y) => x.as - y.as);
      for (const a of rows) for (const t of [`${a.as}%`, `${fmtPsi(a.psi)} psi`, a.t60.toFixed(3), `${Math.round(a.dipPct)}%`]) {
        const d = document.createElement('span'); d.textContent = t; if (a === b) d.className = 'best'; tbl.append(d);
      }
      tbl.hidden = false;
      $('#sg-apply').textContent = `Put on lane 1: ${b.as}% in ${ORD[gear]}, ${fmtPsi(b.psi)} psi for all lanes`;
      $('#sg-apply').hidden = false;
    });
  }
  function wireSuggest() {
    $('#sg-toggle').addEventListener('click', () => {
      const open = $('#suggest').hidden;
      $('#suggest').hidden = !open; $('#sg-toggle').setAttribute('aria-expanded', String(open));
      if (open) { SG.gear = S.form.startGear[0] || 1; syncSgGear(); }
    });
    $$('#sg-gear button').forEach(b => b.addEventListener('click', () => { if (b.disabled) return; SG.gear = +b.dataset.gear; syncSgGear(); staleSuggest(); }));
    $('#sg-run').addEventListener('click', runSuggest);
    $('#sg-apply').addEventListener('click', () => {
      const b = SG.result; if (!b) return;
      quickSet(f => { f.mode[0] = 'pct'; f.as[0] = b.as; f.startGear[0] = b.gear; f.launchBoost = b.psi; });
      $('#sg-out').textContent = `Lane 1 is now ${b.as}% anti-squat in ${ORD[b.gear]}, and the 2-step is at ${fmtPsi(b.psi)} psi for every lane.`;
      $('#sg-table').hidden = true; $('#sg-apply').hidden = true;
    });
  }
  function wireQuick() {
    wireSuggest();
    $$('#quick .qbtn').forEach(b => b.addEventListener('click', () => {
      const k = b.closest('.qstep').dataset.k, d = +b.dataset.d;
      quickSet(f => {
        if (k === 'launchRpm') f.launchRpm = clamp(Math.round((+S.form.launchRpm + d) / 50) * 50, 1500, 8000);
        else f.launchBoost = clamp(Math.round((Math.min(+S.form.launchBoost, +S.form.peakBoost) + d) * 2) / 2, 0, +f.peakBoost);
      });
    }));
    $$('#q-brake button').forEach(b => b.addEventListener('click', () => { if (b.dataset.v !== S.form.launchMode) quickSet(f => { f.launchMode = b.dataset.v; }); }));
    $('#q-track').addEventListener('change', e => { const v = e.target.value; quickSet(f => { f.track = v; }); });
    $('#lanes').addEventListener('click', e => {
      const st = e.target.closest('.as-step');
      if (st) {
        const i = +st.closest('.lane').dataset.i, d = +st.dataset.d;
        quickSet(f => {
          // a "My bars" lane turns into a plain % lane, starting from what its bars work out to
          if (f.mode[i] === 'bars') { f.as[i] = Math.round(SIM.build(toParams(f), { bars: f.bars[i] }).asPct); f.mode[i] = 'pct'; }
          f.as[i] = clamp(Math.round(f.as[i] + d), 0, 300);
        });
        return;
      }
      const b = e.target.closest('.lane-gear button'); if (!b || b.disabled) return;
      const i = +b.closest('.lane').dataset.i, g = +b.dataset.gear;
      if (S.form.startGear[i] !== g) quickSet(f => { f.startGear[i] = g; });
    });
  }

  // ------------------------------------------------------------ rear shocks
  // Measure the rear coilovers spring seat to spring seat, at ride height and topped out: the difference is
  // the room to separate. The stroke less that (and less a bump stop) is the room to squat, unless the spring
  // goes solid first. A launch run with the travel stops taken off says how much of each this launch uses,
  // and that sets where the spring seats go. Measurements live apart from the setup form.
  const S5248 = { ext: 18.71, col: 12.2 }; // Strange S5248, 79-04 Mustang rear single-adjustable, stud top
  const SH_FIELDS = ['gRideL', 'gRideR', 'gTopL', 'gTopR', 'coils', 'wire', 'free', 'bumper', 'stroke', 'tpi', 'ringSep', 'ringSqu', 'zip'];
  const SHOCK_DEFAULTS = { gRideL: '', gRideR: '', gTopL: '', gTopR: '', coils: '', wire: '', free: '10', bumper: '0', stroke: '6.51', tpi: '', ringSep: '', ringSqu: '', zip: '', lane: 0, passes: [] };
  const SH_MARGIN = 0.5, SH_FLOOR = 2.25; // in at the shock: room past what the launch uses, and the least room each way
  const SH = { data: { ...SHOCK_DEFAULTS, passes: [] }, free: null, freeKey: '', seq: 0 };
  function loadShock(d) {
    SH.data = { ...SHOCK_DEFAULTS, passes: [] };
    if (!d || typeof d !== 'object') return;
    for (const k of SH_FIELDS) if (d[k] != null) SH.data[k] = String(d[k]);
    SH.data.lane = clamp(Math.round(+d.lane || 0), 0, MAX_LANES - 1);
    if (Array.isArray(d.passes)) SH.data.passes = d.passes.filter(p => p && typeof p === 'object').slice(0, 20);
  }
  const shNum = k => { const v = parseFloat(SH.data[k]); return Number.isFinite(v) ? v : null; };
  const avg2 = (a, b) => (a != null && b != null ? (a + b) / 2 : a != null ? a : b);
  const in2 = v => `${v.toFixed(2)} in`;
  // 0.4375 -> "7/16", 1.5 -> "1 1/2"
  function frac16(v) {
    v = Math.abs(v);
    let whole = Math.floor(v + 1e-9), n = Math.round((v - whole) * 16), d = 16;
    if (n === 16) { whole++; n = 0; }
    if (!n) return `${whole}`;
    while (n % 2 === 0) { n /= 2; d /= 2; }
    return `${whole ? `${whole} ` : ''}${n}/${d}`;
  }
  // what one rear spring carries at ride height, from the car's weight and split
  const springLoadFromWeight = f => (f.weight * (1 - f.frontPct / 100) - FIXED.unsprungR) / 2 / (SPRING_MR[f.rearMount] || 0.95);
  function shockCalc() {
    const gRide = avg2(shNum('gRideL'), shNum('gRideR')), gTop = avg2(shNum('gTopL'), shNum('gTopR'));
    const stroke = shNum('stroke') > 0 ? shNum('stroke') : S5248.ext - S5248.col, bump = Math.max(0, shNum('bumper') || 0);
    const o = { ok: false, gRide, gTop, stroke, bump };
    if (gRide == null || gTop == null) { o.msg = 'Put in both measurements, at ride height and topped out, to see how much room your shocks have.'; return o; }
    o.E = gTop - gRide;
    if (o.E <= 0) { o.msg = 'Topped out should measure longer than at ride height. Check the two numbers.'; return o; }
    if (o.E > stroke + 0.1) { o.msg = `Those are ${o.E.toFixed(2)} in apart, more than the shock's ${stroke.toFixed(2)} in of travel. Check them, and the shock travel in step 3.`; return o; }
    o.ok = true;
    o.Cshock = stroke - bump - o.E; // to the bump stop, or to full collapse with none
    const coils = shNum('coils'), wire = shNum('wire');
    o.solid = coils > 0 && wire > 0 ? coils * wire : null;
    o.Cspring = o.solid != null ? gRide - o.solid : null; // squat left before the spring goes solid
    o.bind = o.Cspring != null && o.Cspring < o.Cshock;
    o.C = o.bind ? o.Cspring : o.Cshock;
    o.limit = o.bind ? 'coil bind' : bump > 0 ? 'the bump stop' : 'full collapse';
    o.pct = o.E / stroke; // how far it's compressed at ride height
    const free = shNum('free');
    o.load = free > gRide ? S.form.rearSpring * (free - gRide) : null;
    o.loose = free > 0 ? gTop - free : null; // spring hanging loose between the seats when topped out
    const d = (a, b) => (shNum(a) != null && shNum(b) != null ? Math.abs(shNum(a) - shNum(b)) : 0);
    o.sideDiff = Math.max(d('gRideL', 'gRideR'), d('gTopL', 'gTopR'));
    return o;
  }
  // What the launch needs at the shock: what it uses plus the margin, and never under the floor.
  function shockNeeds(fr) {
    if (!fr) return null;
    const sep = Math.max(0, fr.rise) * SHOCK_MR, squ = Math.max(0, -fr.squ) * SHOCK_MR;
    return { sep, squ, needE: Math.max(SH_FLOOR, sep + SH_MARGIN), needC: Math.max(SH_FLOOR, squ + SH_MARGIN) };
  }
  // The picked lane's launch with the travel stops taken off: how far the rear wants to go each way
  // (inches at the wheel, the foot-brake lift counted) in the first 1.2 s.
  function runShockFree() {
    const f = S.form, lane = clamp(SH.data.lane | 0, 0, f.count - 1);
    const p = { ...toParams(f), rearExt: 8, rearComp: 8 }, spec = laneSpec(f, lane);
    const opts = { ...simOpts(f), pass: false, tEnd: 1.25, stopFt: 400 };
    const key = JSON.stringify([lane, p, spec, opts]);
    if (key === SH.freeKey) { renderShock(); return; }
    const seq = ++SH.seq;
    SH.freeKey = key; SH.free = null; renderShock();
    runJob('run', p, [spec], opts).then(out => {
      if (seq !== SH.seq) return;
      const r = out[0]; let rise = 0, squ = 0;
      for (const s of r.rec) { if (s.t > 1.2) break; if (s.sr > rise) rise = s.sr; if (s.sr < squ) squ = s.sr; }
      SH.free = { rise, squ, brake: r.hold ? Math.max(0, r.hold.sr) : 0, as: r.m.asPct, lane };
      renderShock();
    });
  }
  const warnSpan = t => { const e = document.createElement('span'); e.className = 'shock-warn'; e.textContent = t; return e; };
  const boldEl = t => { const e = document.createElement('b'); e.textContent = t; return e; };
  function renderShock() {
    const c = shockCalc(), f = S.form, fr = SH.free, nd = shockNeeds(fr);
    const lane = clamp(SH.data.lane | 0, 0, f.count - 1), col = `var(--s${lane + 1})`;
    const put = (id, t) => { const e = $(id); if (e) e.textContent = t; };
    const C0 = c.ok ? Math.max(0, c.C) : 0;
    // what you've got
    put('#sh-E', c.ok ? in2(c.E) : '–'); put('#sh-E2', c.ok ? `${(c.E / SHOCK_MR).toFixed(2)} in at the wheel` : '');
    put('#sh-C', c.ok ? in2(C0) : '–'); put('#sh-C2', c.ok ? `to ${c.limit}, ${(C0 / SHOCK_MR).toFixed(2)} in at the wheel` : '');
    put('#sh-pct', c.ok ? `${Math.round(c.pct * 100)}%` : '–');
    put('#sh-pct2', c.ok ? 'compressed at ride height. Strange runs their S5206 at 48–59%' : '');
    const want = springLoadFromWeight(f);
    put('#sh-load', c.ok && c.load ? `${fmtInt(c.load)} lb` : '–');
    put('#sh-load2', c.ok && c.load ? `at ${f.rearSpring} lb/in. The car's weight says about ${fmtInt(want)}` : '');
    const notes = [];
    if (!c.ok) notes.push(c.msg);
    else {
      if (c.C <= 0) notes.push(`At ride height it's already ${c.bind ? 'coil bound' : c.bump > 0 ? 'on the bump stop' : 'bottomed'}.`);
      if (c.bind) notes.push(`The springs go solid (${c.solid.toFixed(2)} in, coils × wire) before the shock runs out of travel.`);
      if (c.sideDiff > 0.125) notes.push(`The two sides differ by ${c.sideDiff.toFixed(2)} in; this uses the average.`);
      if (c.load && Math.abs(c.load - want) > 0.25 * want) notes.push('That spring load is well off what the car\'s weight puts on them: check the spring rate on Setup, the free length, or the car\'s weight and split.');
      if (c.loose != null && c.loose > 0.05) notes.push(`Topped out, the springs hang ${c.loose.toFixed(2)} in loose between the seats.`);
    }
    put('#sh-room-note', notes.join(' '));
    renderTravel(c, nd, col);
    // lane to size it for
    const seg = $('#sh-lane');
    if (seg.childElementCount !== f.count) {
      seg.textContent = '';
      for (let i = 0; i < f.count; i++) {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.i = i;
        const k = document.createElement('i'); k.style.background = `var(--s${i + 1})`;
        b.append(k, document.createElement('span')); seg.append(b);
      }
    }
    $$('#sh-lane button').forEach((b, i) => {
      const l = S.lanes[i], has = !!l && Number.isFinite(l.as), as = has ? `${Math.round(l.as)}%` : `Lane ${i + 1}`;
      b.setAttribute('aria-pressed', String(i === lane)); b.lastChild.textContent = as;
      b.setAttribute('aria-label', `Lane ${i + 1}${has ? `, ${as} anti-squat` : ''}`);
    });
    // your launch
    const lo = $('#sh-launch-out'); lo.textContent = '';
    if (!nd) lo.textContent = 'Working out this launch…';
    else {
      lo.append(`With nothing to stop it, ${Math.round(fr.as)}% in ${ORD[f.startGear[lane]]} at ${fmtInt(f.launchRpm)} rpm on ${fmtPsi(Math.min(f.launchBoost, f.peakBoost))} psi wants to `,
        boldEl(`separate ${in2(nd.sep)}`), ' and ', boldEl(`squat ${in2(nd.squ)}`), ' at the shock');
      lo.append(f.launchMode === 'foot' && fr.brake > 0.05 ? `, counting the ${(fr.brake * SHOCK_MR).toFixed(2)} in it lifts on the foot brake. ` : '. ');
      if (c.ok) {
        const shortE = nd.sep - c.E, shortC = nd.squ - C0, w = [];
        if (shortE > 0) w.push(`tops out ${in2(shortE)} short`);
        if (shortC > 0) w.push(`${c.bind ? 'coil binds' : c.bump > 0 ? 'hits the bump stop' : 'bottoms'} ${in2(shortC)} short`);
        lo.append(w.length ? warnSpan(`As set now it ${w.join(' and ')}.`) : `As set now it has ${in2(c.E - nd.sep)} to spare separating and ${in2(C0 - nd.squ)} squatting.`);
      }
    }
    // where to set it
    const so = $('#sh-set-out'); so.textContent = '';
    if (!c.ok) so.textContent = 'Measure first (steps 1 and 2).';
    else if (!nd) so.textContent = 'Working…';
    else {
      const lowE = nd.needE, highE = c.stroke - c.bump - nd.needC, fits = lowE <= highE;
      const target = Math.round((lowE + highE) / 2 * 16) / 16, dE = target - c.E, inWin = c.E >= lowE - 1e-6 && c.E <= highE + 1e-6;
      const tpi = shNum('tpi');
      // squat room once the seat is moved: the shock's, unless the spring goes solid first (seats can't change that)
      const cAfter = e => Math.max(0, Math.min(c.stroke - c.bump - e, c.Cspring != null ? c.Cspring : Infinity));
      const spare = v => (v >= 0 ? `${in2(v)} to spare` : `${in2(-v)} short`);
      const now = `${spare(c.E - nd.sep)} separating and ${spare(C0 - nd.squ)} squatting`;
      const move = () => {
        const turns = tpi > 0 ? `, about ${(Math.abs(dE) * tpi).toFixed(1)} turns` : '';
        return [`move the lower spring seat `, boldEl(`${dE > 0 ? 'down' : 'up'} ${Math.abs(dE).toFixed(2)} in (${frac16(dE)})`),
          `${turns}. That ${dE > 0 ? 'drops' : 'raises'} the rear about ${(Math.abs(dE) / SHOCK_MR).toFixed(2)} in and leaves ${in2(target)} to separate and ${in2(cAfter(target))} to squat. `];
      };
      if (!fits) {
        so.append(warnSpan(`This shock is short for this launch: it wants ${in2(lowE)} to separate and ${in2(nd.needC)} to squat with room to spare, and it has ${in2(c.stroke - c.bump)}${c.bump > 0 ? ' above the bump stop' : ''}. `));
        so.append('Splitting the difference, ', ...move(), 'Less separation takes less anti-squat or a stiffer extension click; less squat takes more anti-squat; or a longer-travel shock. ');
      } else if (inWin && Math.abs(dE) < 0.125) {
        so.append(boldEl('Leave the seats where they are: '), `${now}. `);
      } else if (inWin) {
        so.append(`The seats work where they are (${now}). To center them, `, ...move());
      } else {
        so.append(c.E < lowE ? 'Not enough room to separate. ' : 'Not enough room to squat. ', 'To fix it, ', ...move());
      }
      if (c.Cspring != null && c.Cspring < nd.needC) {
        so.append(warnSpan(`Coil bind: the springs have only ${in2(Math.max(0, c.Cspring))} before they go solid, and you want ${in2(nd.needC)}. Moving the seats can't change that; it takes longer springs (Strange lists 14 in springs for this shock) or stiffer ones. `));
      }
      so.append('Loosen the jam nut, move both sides the same, snug it, then redo steps 1 and 2. A new ride height moves the bar pivots too, so re-measure My bars heights.');
    }
    $('#sh-use').disabled = !c.ok;
    // after a pass
    const sep = shNum('ringSep'), sq = shNum('ringSqu'), zip = shNum('zip');
    const squat = sq != null && zip != null ? Math.max(sq, zip) : sq != null ? sq : zip;
    const po = $('#sh-pass-out'); po.textContent = '';
    if (sep == null && squat == null) po.textContent = 'Put in the gaps after a pass to see how close it came to the ends.';
    else {
      if (sep != null) {
        po.append(`Separated ${in2(sep)} at the shock (${(sep / SHOCK_MR).toFixed(2)} at the wheel)`);
        if (c.ok) po.append(sep >= c.E - 0.125 ? warnSpan(`: it topped out, or came within 1/8 in of its ${in2(c.E)}`) : ` of the ${in2(c.E)} it has`);
        po.append(nd ? `; the model's ${Math.round(fr.as)}% lane says ${in2(nd.sep)}. ` : '. ');
      }
      if (squat != null) {
        po.append(`Squatted ${in2(squat)} at the shock (${(squat / SHOCK_MR).toFixed(2)} at the wheel)`);
        if (c.ok) po.append(squat >= C0 - 0.125 ? warnSpan(`: it ${c.bind ? 'coil bound' : c.bump > 0 ? 'hit the bump stop' : 'bottomed'}, or came within 1/8 in`) : ` of the ${in2(C0)} it has`);
        po.append(nd ? `; the model says ${in2(nd.squ)}. ` : '. ');
      }
      if (sq != null && zip != null && Math.abs(sq - zip) > 0.125) po.append(`The squat ring and the zip tie differ by ${in2(Math.abs(sq - zip))}: check the ring isn't slipping on the rod.`);
    }
    $('#sh-save').disabled = sep == null && sq == null && zip == null;
    renderPassLog();
  }
  // Ride height on the shock's travel: collapsed on the left, topped out on the right.
  function renderTravel(c, nd, col) {
    const box = $('#sh-travel'); box.textContent = '';
    $('#sh-travel-key').hidden = !c.ok;
    if (!c.ok) return;
    const st = c.stroke, X0 = 22, X1 = 578, X = u => X0 + clamp(u, 0, st) * (X1 - X0) / st;
    const ur = st - c.E, uLim = ur - Math.max(0, c.C); // ride height and where squat stops, up from collapsed
    const yT = 60, yB = 92;
    const svg = mkS('svg', { viewBox: '0 0 600 162', role: 'img',
      'aria-label': `Shock travel: ${in2(c.E)} to separate and ${in2(Math.max(0, c.C))} to squat from ride height${nd ? `; this launch uses ${in2(nd.sep)} and ${in2(nd.squ)}` : ''}.` });
    const add = (tag, a, s) => { const e = mkS(tag, a, s); svg.append(e); return e; };
    const text = (x, y, s, anchor, cls, fill) => {
      const t = add('text', { x, y, 'text-anchor': anchor || 'middle' }, fill ? { fill } : {});
      if (cls) t.setAttribute('class', cls); t.textContent = s; return t;
    };
    add('rect', { x: X0, y: yT, width: X1 - X0, height: yB - yT, rx: 5 }, { fill: 'var(--surface-2)', stroke: 'var(--line)' });
    if (c.bump > 0) {
      add('rect', { x: X0, y: yT, width: X(c.bump) - X0, height: yB - yT }, { fill: 'var(--pad)' });
      text(clamp(X(c.bump / 2), X0 + 50, X1 - 50), 154, 'bump stop');
    }
    if (nd) {
      const lo = c.bump + nd.needC, hi = st - nd.needE; // where ride height should sit, up from collapsed
      if (hi > lo) add('rect', { x: X(lo), y: yB + 6, width: X(hi) - X(lo), height: 8, rx: 3 }, { fill: 'var(--good)', opacity: 0.55 });
      const a = ur - nd.squ, b = ur + nd.sep;
      add('rect', { x: X(a), y: yT + 7, width: Math.max(2, X(b) - X(a)), height: yB - yT - 14, rx: 3 }, { fill: col, opacity: 0.65 });
      if (a < uLim) add('rect', { x: X(a), y: yT + 7, width: Math.max(3, X(uLim) - X(a)), height: yB - yT - 14 }, { fill: 'var(--critical)' });
      if (b > st) add('rect', { x: X1 - 8, y: yT, width: 8, height: yB - yT }, { fill: 'var(--critical)' });
    }
    if (c.Cspring != null) {
      const ub = ur - c.Cspring;
      if (ub > 0 && ub < st) {
        add('line', { x1: X(ub), x2: X(ub), y1: yT - 6, y2: yB + 6, 'stroke-width': 3 }, { stroke: 'var(--critical)' });
        text(clamp(X(ub), X0 + 50, X1 - 50), 154, 'coil bind', 'middle', null, 'var(--critical)');
      }
    }
    add('line', { x1: X(ur), x2: X(ur), y1: yT - 10, y2: yB + 18, 'stroke-width': 3.5, 'stroke-linecap': 'round' }, { stroke: 'var(--ink)' });
    text(clamp(X(ur), X0 + 60, X1 - 60), yT - 16, 'Ride height', 'middle', 't-strong');
    text(X0, 20, `Squat room ${in2(Math.max(0, c.C))}`, 'start');
    text(X1, 20, `Separate room ${in2(c.E)}`, 'end');
    text(X0, 132, 'Collapsed', 'start');
    text(X1, 132, 'Topped out', 'end');
    box.append(svg);
  }
  const fmtDay = ms => { try { return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (_) { return ''; } };
  function renderPassLog() {
    const box = $('#sh-log'); box.textContent = '';
    const n2 = v => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : null);
    SH.data.passes.forEach((p, k) => {
      const row = document.createElement('div'); row.className = 'pass-row';
      const txt = document.createElement('div');
      const top = [n2(p.sep) && `sep ${n2(p.sep)}`, n2(p.squ) && `squat ${n2(p.squ)}`, n2(p.zip) && `zip ${n2(p.zip)}`].filter(Boolean).join(' · ');
      const sub = [fmtDay(p.d), p.as != null && `${p.as}% AS`, ORD[p.gear], p.rpm && `${fmtInt(p.rpm)} rpm`, p.psi != null && `${fmtPsi(p.psi)} psi`,
        p.click && `click ${p.click}`, n2(p.E) && `${n2(p.E)} to separate`].filter(Boolean).join(' · ');
      const sm = document.createElement('small'); sm.textContent = sub;
      txt.append(boldEl(top), sm);
      const del = document.createElement('button'); del.type = 'button'; del.dataset.k = k; del.textContent = '×';
      del.setAttribute('aria-label', `Delete the ${fmtDay(p.d)} pass`);
      row.append(txt, del); box.append(row);
    });
  }
  function wireShock() {
    for (const k of SH_FIELDS) { const el = $('#sh-' + k); if (el) el.value = SH.data[k]; }
    for (const k of SH_FIELDS) {
      const el = $('#sh-' + k); if (!el) continue;
      el.addEventListener('input', () => { SH.data[k] = el.value; $('#sh-use-note').textContent = ''; $('#sh-save-note').textContent = ''; save(); renderShock(); });
    }
    $('#sh-lane').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const i = +b.dataset.i; if (i === SH.data.lane) return;
      SH.data.lane = i; save(); runShockFree();
    });
    // put the measured travel into Setup: Strange's extended length, ride height from it, and where squat stops
    $('#sh-use').addEventListener('click', () => {
      const c = shockCalc(); if (!c.ok) return;
      const ride = +(S5248.ext - c.E).toFixed(2), coll = +(ride - Math.max(0.25, c.C)).toFixed(2);
      quickSet(f => { f.rearShockExt = S5248.ext; f.rearShockRide = ride; f.rearShockCol = coll; });
      $('#sh-use-note').textContent = `Setup now has ${S5248.ext} extended, ${ride.toFixed(2)} at ride height and ${coll.toFixed(2)} where the squat stops.`;
      buzz(15);
    });
    $('#sh-save').addEventListener('click', () => {
      const sep = shNum('ringSep'), squ = shNum('ringSqu'), zip = shNum('zip');
      if (sep == null && squ == null && zip == null) return;
      const f = S.form, lane = clamp(SH.data.lane | 0, 0, f.count - 1), c = shockCalc(), l = S.lanes[lane];
      SH.data.passes = [{ d: Date.now(), sep, squ, zip, as: l ? Math.round(l.as) : null, gear: f.startGear[lane], rpm: f.launchRpm,
        psi: Math.min(f.launchBoost, f.peakBoost), click: Math.round(+f.rearClick), E: c.ok ? +c.E.toFixed(3) : null }, ...SH.data.passes].slice(0, 20);
      for (const k of ['ringSep', 'ringSqu', 'zip']) { SH.data[k] = ''; $('#sh-' + k).value = ''; }
      save(); renderShock(); buzz(15);
      $('#sh-save-note').textContent = 'Saved. Reset the rings and the zip tie before the next pass.';
    });
    $('#sh-log').addEventListener('click', e => {
      const b = e.target.closest('button[data-k]'); if (!b) return;
      SH.data.passes.splice(+b.dataset.k, 1); save(); renderShock();
    });
    renderShock();
  }

  // ------------------------------------------------------------ setup draft + confirm
  const sameForm = (a, b) => {
    const skip = (k, v) => (k === 'fromPct' ? undefined : v);
    return JSON.stringify(a, skip) === JSON.stringify(b, skip);
  };
  function setDraft(f) { S.draft = sameForm(f, S.form) ? null : f; syncPending(); }
  function syncPending() {
    const pending = !!S.draft;
    $('#confirm').disabled = !pending;
    $('#cancel').hidden = !pending;
    $('#pending-note').textContent = pending ? 'Changes not run yet. Tap Confirm to run them.' : 'Everything on this sheet is running.';
    $('#setup-foot').classList.toggle('pending', pending);
    const tab = $('#tabbar button[data-view="setup"]'); if (tab) tab.classList.toggle('pending', pending);
  }
  function confirmSetup() {
    const f = readForm();
    S.draft = null; S.form = f;
    writeForm(f); updateChip(); syncQuick(); staleSuggest(); save(); simulate(); syncPending(); buzz(15);
  }

  // ------------------------------------------------------------ persistence
  let saveT = null;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => store.set({ form: S.form, speed: S.speed, exag: S.exag, geo: S.geo, metric: S.metric, shock: SH.data }), 300);
  }

  // ------------------------------------------------------------ wiring
  function wire() {
    $('#launch').addEventListener('click', launch);
    $('#playpause').addEventListener('click', () => { clearTree(); setPlaying(!S.playing); });
    $('#scrubber').addEventListener('input', e => { clearTree(); setPlaying(false); S.t = clamp(+e.target.value, S.tMin, S.tMax); S.dirty = true; });
    const seg = (id, key, after) => $$(`#${id} button`).forEach(b => b.addEventListener('click', () => {
      S[key] = +b.dataset.v; $$(`#${id} button`).forEach(x => x.setAttribute('aria-pressed', String(x === b))); S.dirty = true; save(); after && after();
    }));
    seg('speed', 'speed'); seg('exag', 'exag', updateExagNote);
    $('#geo').addEventListener('change', e => { S.geo = e.target.checked; S.dirty = true; save(); });
    $('#opts-toggle').addEventListener('click', () => toggleOpts());
    $$('#tabbar button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
    $('#setup-chip').addEventListener('click', () => setView('setup'));
    // Setup edits are a draft: the lanes only re-run when Confirm is tapped (or Enter / Go on the keyboard).
    const onForm = () => {
      const f = readForm();
      syncStagingFields(f); updateLaneCalcs(f); updateLaunchNote(f); updateShockNote(f);
      setDraft(f);
    };
    $('#setup').addEventListener('input', e => { if (e.target.id !== 'preset') onForm(); });
    $('#cancel').addEventListener('click', () => { S.draft = null; writeForm(S.form); syncPending(); });
    // lanes on screen (the same buttons sit in the Setup sheet and in the playback options):
    // a view choice, so it applies right away and leaves any draft as it is
    $$('.lanecount button').forEach(b => b.addEventListener('click', () => {
      const n = +b.dataset.v; if (n === S.form.count) return;
      S.form = { ...S.form, count: n };
      if (S.draft) S.draft.count = n;
      syncLaneSets(S.draft || S.form); save(); simulate();
    }));
    // each lane: plain anti-squat % or its own bars
    $('#as-inputs').addEventListener('click', e => {
      const gb = e.target.closest('.gear-seg button');
      if (gb) {
        const gi = +gb.closest('.lane-set').dataset.i, f = readForm();
        if (f.startGear[gi] === +gb.dataset.gear) return;
        f.startGear[gi] = +gb.dataset.gear; setDraft(f); syncLaneSets(f); return;
      }
      const b = e.target.closest('.mode-seg button'); if (!b) return;
      const i = +b.closest('.lane-set').dataset.i, mode = b.dataset.mode;
      const f = readForm(); if (f.mode[i] === mode) return;
      // switching to bars starts from the layout that gives this lane's current %
      if (mode === 'bars' && f.bars[i].fromPct !== false) {
        f.bars[i] = { ...SIM.barsFromAs(toParams(f), f.as[i]), fromPct: false };
        for (const [k] of BAR_FIELDS) $(`#b${i}-${k}`).value = f.bars[i][k];
      }
      f.mode[i] = mode; setDraft(f); syncLaneSets(f);
    });
    $('#setup').addEventListener('submit', e => { e.preventDefault(); confirmSetup(); });
    $('#preset').addEventListener('change', () => {
      const key = $('#preset').value, pr = PRESETS[key];
      const f = { ...readForm(), ...JSON.parse(JSON.stringify(pr)), preset: key };
      S.draft = f; writeForm(f);
      onForm();
    });
    $('#reset').addEventListener('click', () => {
      const f = ensureLanes(JSON.parse(JSON.stringify(FORM_DEFAULTS)));
      f.count = S.form.count; S.draft = f; writeForm(f); onForm();
    });
    document.addEventListener('keydown', e => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (['input', 'select', 'textarea', 'button'].includes(tag)) return;
      e.preventDefault(); clearTree(); setPlaying(!S.playing);
    });
    const ro = new ResizeObserver(() => { sizeLanes(); renderChart(); });
    ro.observe($('#lanes')); ro.observe($('#chart-wrap'));
    const onPhoneChange = () => setView(S.view);
    phoneMQ.addEventListener ? phoneMQ.addEventListener('change', onPhoneChange) : phoneMQ.addListener(onPhoneChange);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const retheme = () => { readColors(); S.dirty = true; };
    mq.addEventListener ? mq.addEventListener('change', retheme) : mq.addListener(retheme);
    new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { S.dirty = true; renderChart(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTree(); setPlaying(false); } });
  }
  function updateExagNote() {
    const t = S.exag === 1 ? 'Vertical motion drawn to true scale.' : `Vertical motion drawn ×${S.exag}. Readouts are true inches.`;
    $$('.exag-note').forEach(el => { el.textContent = t; });
  }
  function syncControls() {
    $$('#speed button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === S.speed)));
    $$('#exag button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === S.exag)));
    $('#geo').checked = S.geo; updateExagNote();
  }

  function start(data) {
    const saved = (data && Object.keys(data).length) ? data : (store.get() || {});
    if (saved.form && Array.isArray(saved.form.as) && saved.form.as.length === 4) S.form = { ...S.form, ...saved.form };
    ensureLanes(S.form);
    for (const k of ['speed', 'exag', 'geo', 'metric']) if (saved[k] !== undefined) S[k] = saved[k];
    if (!METRICS.some(m => m.key === S.metric)) S.metric = 'Nr';
    loadShock(saved.shock);
    readColors(); buildAsInputs(); buildLanes(S.form.count); buildMetricTabs(); buildLegendKeys(); buildDiagram();
    writeForm(S.form); syncControls(); wire(); wireQuick(); wireShock(); syncPending(); syncQuick();
    setView(data && data.view ? data.view : 'launch');
    sizeLanes();
    simulate(true);
    worker = makeWorker();
    if (data && typeof data.t === 'number') S.t = clamp(data.t, S.tMin, S.tMax);
    else {
      const l4 = S.lanes[S.lanes.length - 1].sum;
      S.t = l4.maxLift > 0.1 ? clamp(Math.round(l4.maxLiftT / REC_DT) * REC_DT, 0.3, 0.6) : 0.42;
    }
    S.dirty = true;
    requestAnimationFrame(frame);
    window.claude?.hot?.snapshot?.(() => ({ form: S.form, t: S.t, speed: S.speed, exag: S.exag, geo: S.geo, metric: S.metric, view: S.view, shock: SH.data }));
  }
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
})();
