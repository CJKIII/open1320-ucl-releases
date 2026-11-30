// Anti-Squat Lab physics. Pitch-plane launch model: sprung body (heave + pitch), front wheels, solid rear axle
// on a 4-link (side view: upper + lower bar), tire vertical springs, tire slip curve,
// rear wheel spin. Internal units SI; inputs/outputs imperial.
function simFactory() {
  const G = 9.80665, IN = 0.0254, LBF = 4.448222, LBM = 0.45359237, FT = 0.3048;
  const LBF_IN = LBF / IN; // lbf/in -> N/m

  // Rear tire construction. The sidewalls, with the axle shafts in series, are a torsion spring between the
  // driveline and the tread: they wind up on the hit and unwind after. A tread that stays planted rides that
  // spring out; one that's pushed past its peak slip feeds it, and the driveline rocks on the sidewalls
  // (tire shake). kSide: both sidewalls, N m/rad. zT: damping in the wind-up (bias-ply carcass rubs, radial
  // belts don't). Jt: tread ring, kg m^2 for both. sigma: contact patch relaxation length, m. sp, slide,
  // decay: slip curve (peak slip, sliding grip as a share of peak, how fast grip falls past the peak).
  // kV, cV: vertical rate against the base tire, and vertical damping ratio.
  // shakeDip: shake check, the most rear load (share of the peak) the tire takes coming back off it right
  // after the hit while it's working at its limit. That's a rule of thumb from how drag tires behave, not
  // something the physics here works out: past it the wound-up sidewall lets go and the tire shakes.
  const TIRES = {
    softwall: { kSide: 32000, zT: 0.18, Jt: 1.6, sigma: 0.14, sp: 0.18, slide: 0.78, decay: 0.35, kV: 0.85, cV: 0.12, shakeDip: 0.20 },
    stiffwall: { kSide: 64000, zT: 0.11, Jt: 1.6, sigma: 0.12, sp: 0.15, slide: 0.74, decay: 0.28, kV: 1.0, cV: 0.09, shakeDip: 0.24 },
    radial: { kSide: 100000, zT: 0.05, Jt: 1.8, sigma: 0.10, sp: 0.10, slide: 0.65, decay: 0.16, kV: 1.15, cV: 0.06, shakeDip: 0.30 },
  };
  const K_AXLES = 20000; // N m/rad, both 31-spline axle shafts twisting

  // A lane spec is either a number (anti-squat %, bars solved from the IC length) or
  // { bars: { lLen, lAxle, lFrame, uLen, uAxle, uFrame } } in inches: each bar's side-view
  // length center to center, and its axle-end and frame-end pivot heights off the ground at
  // ride height. Axle-end pivots sit on the axle centerline; frame ends point forward.
  function build(p, spec) {
    const bars = spec && typeof spec === 'object' && spec.bars ? spec.bars : null;
    let asPct = bars ? 0 : +(spec && typeof spec === 'object' ? spec.as : spec);
    const M = p.weight * LBM, W = M * G;
    const L = p.wb * IN, h0 = p.cg * IN;
    const fw = p.frontPct / 100;
    const Wf = W * fw, Wr = W * (1 - fw);
    const muf = p.unsprungF * LBM, mur = p.unsprungR * LBM, ms = M - muf - mur;
    const Rr = p.rearTireDia / 2 * IN, Rf = p.frontTireDia / 2 * IN;
    const tire = TIRES[p.tireType] || TIRES.softwall;
    const ktr = p.rearTireK * tire.kV * LBF_IN, ktf = p.frontTireK * LBF_IN;
    const dr0 = Wr / ktr, df0 = Wf / ktf;
    const yr0 = Rr - dr0, yf0 = Rf - df0;
    const Fsf0 = Wf - muf * G, Fsr0 = Wr - mur * G;
    const xs = Fsf0 * L / (Fsf0 + Fsr0);
    const hs = (W * h0 - muf * G * yf0 - mur * G * yr0) / (ms * G);
    const as_ = L - xs, bs = xs;
    const I = ms * p.di * as_ * bs;
    const kf = p.frontRate * LBF_IN, kr = p.rearRate * LBF_IN;
    const mfs = Fsf0 / G, mrs = Fsr0 / G; // effective station masses
    const ccf = 2 * Math.sqrt(kf * mfs), ccr = 2 * Math.sqrt(kr * mrs);
    // links (static ground frame, origin = rear contact patch)
    let la, lb, ua, ub, tan0, icx, icy;
    if (bars) {
      const bar = (len, ha, hf) => {
        const dy = (hf - ha) * IN, l = Math.max(len * IN, Math.abs(dy) + 0.5 * IN);
        return [{ x: 0, y: ha * IN }, { x: Math.sqrt(l * l - dy * dy), y: hf * IN }];
      };
      [la, lb] = bar(bars.lLen, bars.lAxle, bars.lFrame);
      [ua, ub] = bar(bars.uLen, bars.uAxle, bars.uFrame);
      const g0 = geometry({ la, lb, ua, ub, xs: 0, hs: 0 }, 0, 0, 0);
      tan0 = g0.tanPhi; icx = g0.ic.x; icy = g0.ic.y;
      asPct = tan0 * L / h0 * 100;
    } else {
      tan0 = asPct / 100 * h0 / L;
      icx = p.icLen * IN; icy = tan0 * icx;
      la = { x: 0, y: yr0 - 4.5 * IN }; const lbx = 20 * IN;
      lb = { x: lbx, y: la.y + (icy - la.y) * (lbx - la.x) / (icx - la.x) };
      ua = { x: 0, y: yr0 + 6.5 * IN }; const ubx = 12 * IN;
      ub = { x: ubx, y: ua.y + (icy - ua.y) * (ubx - ua.x) / (icx - ua.x) };
    }
    return {
      p, asPct, bars: !!bars, M, W, L, h0, Wf, Wr, muf, mur, ms, Rr, Rf, ktr, ktf, dr0, df0, yr0, yf0,
      Fsf0, Fsr0, xs, hs, as_, bs, I, kf, kr,
      cfExt: p.frontExtZeta * ccf, cfComp: p.frontCompZeta * ccf,
      crExt: p.rearExtZeta * ccr, crComp: p.rearCompZeta * ccr,
      ctr: tire.cV * 2 * Math.sqrt(ktr * mur), ctf: 0.08 * 2 * Math.sqrt(ktf * muf),
      fExt: p.frontExt * IN, fComp: 2.0 * IN, rExt: p.rearExt * IN, rComp: p.rearComp * IN,
      kStop: 25000 * LBF_IN, cStop: 120 * LBF / IN,
      la, lb, ua, ub, icx, icy, tan0,
      J: p.wheelInertia, P: p.rwhp * 745.7,
      // launch: 2-step rpm and the boost it builds there; full boost and the rpm it is all in by
      launchRpm: p.launchRpm || 3000, bPk: p.peakBoost == null ? 20 : p.peakBoost,
      b0: Math.min(p.launchBoost == null ? 5 : p.launchBoost, p.peakBoost == null ? 20 : p.peakBoost),
      rpmFull: p.fullBoostRpm || 4800,
      // drivetrain for the full pass: rwhp is at the wheels, so no extra driveline loss
      gears: Array.isArray(p.gears) && p.gears.length ? p.gears : [2.48, 1.48, 1.0, 0.75],
      fg: p.rearGear || 3.73, stall: p.stall || 4200, rpk: p.peakRpm || 6000, rshift: p.shiftRpm || 6300,
      cdA: (p.cd == null ? 0.38 : p.cd) * (p.area == null ? 22 : p.area) * 0.09290304,
      coupleRatio: p.coupleRatio, coupleV: p.coupleMph * 0.44704,
      sigma: tire.sigma, cTire: p.cTire == null ? 6000 : p.cTire, decay: tire.decay,
      mup: p.mu, slideRatio: tire.slide, sp: tire.sp,
      // sidewalls + axles in series, damped against the driveline's own inertia
      kS: 1 / (1 / K_AXLES + 1 / tire.kSide), Jt: tire.Jt, kSide: tire.kSide, tireType: TIRES[p.tireType] ? p.tireType : 'softwall',
      spinSlip: 1.33 * tire.sp, shakeDip: tire.shakeDip, // spinning: a third past the peak slip
      cS: tire.zT * 2 * Math.sqrt(1 / (1 / K_AXLES + 1 / tire.kSide) * p.wheelInertia),
    };
  }

  // body point transform (static ground coords -> current), returns [X, Y, Xrel, Yrel]
  function bodyPt(m, px, py, z, th) {
    const dx = px - m.xs, dy = py - m.hs, c = Math.cos(th), s = Math.sin(th);
    const xr = dx * c - dy * s, yr = dx * s + dy * c;
    return [m.xs + xr, m.hs + z + yr, xr, yr];
  }

  function muCurve(m, s, N) {
    const a = Math.abs(s), sp = m.sp;
    const load = 1 - 0.08 * (N / m.Wr - 1);
    let mu;
    if (a <= sp) mu = Math.sin(Math.PI / 2 * a / sp);
    else mu = m.slideRatio + (1 - m.slideRatio) * Math.exp(-(a - sp) / m.decay);
    return Math.sign(s) * mu * m.mup * Math.max(0.6, load);
  }

  function lineIntersect(p1, p2, p3, p4) {
    const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
    if (Math.abs(d) < 1e-9) return null;
    const a = p1.x * p2.y - p1.y * p2.x, b = p3.x * p4.y - p3.y * p4.x;
    return { x: (a * (p3.x - p4.x) - (p1.x - p2.x) * b) / d, y: (a * (p3.y - p4.y) - (p1.y - p2.y) * b) / d };
  }

  function geometry(m, z, th, zr) {
    const LA = { x: m.la.x, y: m.la.y + zr }, UA = { x: m.ua.x, y: m.ua.y + zr };
    const lbp = bodyPt(m, m.lb.x, m.lb.y, z, th), ubp = bodyPt(m, m.ub.x, m.ub.y, z, th);
    const LB = { x: lbp[0], y: lbp[1] }, UB = { x: ubp[0], y: ubp[1] };
    let ic = lineIntersect(LA, LB, UA, UB);
    let tanPhi;
    if (!ic || ic.x < 0.05 || ic.x > 20) {
      tanPhi = (LB.y - LA.y) / (LB.x - LA.x);
      if (!ic || ic.x < 0.05 || ic.x > 20) ic = { x: 20, y: LA.y + tanPhi * (20 - LA.x) };
      tanPhi = ic.y / ic.x;
    } else tanPhi = ic.y / ic.x;
    tanPhi = Math.max(-0.4, Math.min(1.2, tanPhi));
    return { LA, LB, UA, UB, ic, tanPhi };
  }

  // Wheel power against engine rpm, from the peak: P = Ppk (x + x^2 - x^3), x = rpm / peak rpm.
  // That's the usual gas-engine shape: torque peaks below the power peak and falls off past it.
  const powerShape = x => Math.max(0.05, x + x * x - x * x * x);
  const SHIFT_T = 0.16; // s of torque dip while the trans changes gear
  const ATM = 14.7; // psi
  const ENG_I = 0.35; // kg m^2: crank, flexplate and converter impeller
  const RPM = 9.5492966; // rad/s -> rpm
  // Engine torque (N m, rwhp-referenced) at this rpm and boost: the rwhp curve is at full boost,
  // and torque scales with manifold pressure (absolute).
  function engTq(m, rpm, psi) {
    return m.P * powerShape(rpm / m.rpk) * (Math.max(-ATM, psi) + ATM) / (m.bPk + ATM) / (Math.max(rpm, 300) / RPM);
  }
  // Boost the turbo holds at this rpm: the 2-step psi at the launch rpm, rising to full boost by the full-boost rpm.
  function boostLine(m, rpm) {
    if (m.rpmFull <= m.launchRpm + 50) return rpm >= m.launchRpm ? m.bPk : m.b0;
    const u = clamp01((rpm - m.launchRpm) / (m.rpmFull - m.launchRpm));
    return m.b0 + (m.bPk - m.b0) * u * u * (3 - 2 * u);
  }
  // Converter K factor (rpm / sqrt(N m)) from the stall: the rpm it flashes to with full-boost torque.
  // Stalled, it soaks up (rpm/K)^2 from the engine and hands 2x that to the trans.
  const convK = m => m.stall / Math.sqrt(engTq(m, m.stall, m.bPk));
  const startGear = (m, spec) => Math.min(m.gears.length - 1, Math.max(0, ((spec && typeof spec === 'object' && spec.gear) || 1) - 1));
  const MARKS = [60, 330, 594, 660, 1000, 1254, 1320]; // ft; 594-660 and 1254-1320 are the mph traps

  function run(p, spec, opts = {}) {
    const m = build(p, spec);
    const tEnd = opts.tEnd || 2.6, recEvery = 0.002, stopFt = opts.stopFt || 80;
    const pass = !!opts.pass; // keep going to 1,320 ft after the detailed launch record
    const K = convK(m);
    let gear = startGear(m, spec), shiftT = -9, rpm = m.launchRpm, boost = m.b0, Teng = 0, Tc = 0;
    const cross = {}, trace = []; let mi = 0, nextTrace = 0, xPrev = 0, tPrev = 0;
    // Optional foot-brake staging: from -holdT to 0 the front brakes hold the car while the rear
    // tires push with preloadLb (whatever gets past the rear brakes). Zero front anti-dive assumed.
    const Fpre = Math.max(0, opts.preloadLb || 0) * LBF;
    const holdT = Fpre > 0 ? (opts.holdT || 2.0) : 0, holdRamp = Math.min(0.9, holdT * 0.45);
    let hold = null;
    let kap = 0;
    let t = -holdT, x = 0, v = 0, z = 0, zd = 0, th = 0, thd = 0, zf = 0, zfd = 0, zr = 0, zrd = 0, w = 0, wAng = 0;
    // w: driveline and rims; wt: the tread; tw: how far the rims have wound ahead of the tread (axles + sidewalls)
    let wt = 0, tw = 0, Tsw = 0;
    let ax = 0;
    const rec = [];
    let nextRec = -holdT, t60 = null, t30 = null;
    const vmin = 1.0;
    while (t <= tEnd + 1e-9 || (pass && x < 1320 * FT && t < 40)) {
      // fine steps through the launch, coarser once the detailed record is done
      const detail = t <= tEnd + 1e-9 && x < stopFt * FT;
      const dt = detail ? 5e-5 : 2e-4;
      // stations
      const pf = bodyPt(m, m.L, m.yf0, z, th), pr = bodyPt(m, 0, m.yr0, z, th);
      const sf = (pf[1] - m.yf0) - zf, sr = (pr[1] - m.yr0) - zr;
      const sfd = zd + thd * pf[2] - zfd, srd = zd + thd * pr[2] - zrd;
      // front suspension force (on body up, on wheel down)
      let Ff = m.Fsf0 - m.kf * sf - (sfd > 0 ? m.cfExt : m.cfComp) * sfd;
      if (sf > m.fExt) Ff -= m.kStop * (sf - m.fExt) + (sfd > 0 ? m.cStop * sfd : 0);
      if (sf < -m.fComp) Ff += m.kStop * (-m.fComp - sf) - (sfd < 0 ? m.cStop * sfd : 0);
      let Fr = m.Fsr0 - m.kr * sr - (srd > 0 ? m.crExt : m.crComp) * srd;
      if (sr > m.rExt) Fr -= m.kStop * (sr - m.rExt) + (srd > 0 ? m.cStop * srd : 0);
      if (sr < -m.rComp) Fr += m.kStop * (-m.rComp - sr) - (srd < 0 ? m.cStop * srd : 0);
      // tires
      const df = m.df0 - zf, dr = m.dr0 - zr;
      const Nf = df > 0 ? Math.max(0, m.ktf * df - m.ctf * zfd) : 0;
      const Nr = dr > 0 ? Math.max(0, m.ktr * dr - m.ctr * zrd) : 0;
      // drive
      const tr = m.p.rampT || 0.07, ramp = t < 0 ? 0 : t < tr ? (t / tr) * (t / tr) * (3 - 2 * t / tr) : 1;
      // engine + converter. Stalled, the converter pulls (rpm/K)^2 off the engine and multiplies it 2:1;
      // as the turbine (trans input) catches up the multiplication fades and it stops pulling near 1:1.
      // Off the 2-step the engine's own torque at this boost flashes it up (or drags it down).
      const gr = m.gears[gear] * m.fg, SR = w * gr * RPM / Math.max(rpm, 300);
      Tc = (rpm / K) * (rpm / K) * (SR < 0.85 ? 1 : (1 - SR) / 0.15);
      const torqueRatio = 1 + Math.max(0, 1 - SR / 0.9); // 2:1 stalled
      Teng = rpm > m.rshift + 250 ? 0 : engTq(m, rpm, boost); // rev limiter
      let TwEng = Tc * torqueRatio * gr;
      if (t - shiftT < SHIFT_T) TwEng *= 1 - 0.7 * Math.sin(Math.PI * (t - shiftT) / SHIFT_T);
      let Tw;
      if (t < 0) { const u = Math.min(1, (t + holdT) / holdRamp); Tw = Fpre * m.Rr * u * u * (3 - 2 * u); }
      else Tw = Fpre * m.Rr + (TwEng - Fpre * m.Rr) * ramp;
      const slip = kap;
      const kapd = ((wt * m.Rr - v) - Math.max(v, 0.5) * kap) / m.sigma;
      let Fx = muCurve(m, slip, Nr) * Nr + m.cTire * (Nr / m.Wr) * m.sigma * kapd;
      const Fcap = 1.05 * m.mup * Nr; if (Fx > Fcap) Fx = Fcap; if (Fx < -Fcap) Fx = -Fcap;
      const Froll = 0.012 * (Nf + Nr) * (v > 0.01 ? 1 : 0), Faero = 0.5 * 1.2 * m.cdA * v * v;
      ax = (Fx - Froll - Faero) / m.M;
      let Fbrake = 0; // front tires holding the car back while staged
      if (t < 0) { Fbrake = Fx - Froll - Faero; ax = 0; }
      if (v <= 0 && ax < 0) ax = 0;
      const geo = geometry(m, z, th, zr);
      const Flx = Fx - m.mur * ax, Fly = Flx * geo.tanPhi;
      const Ffront = m.muf * ax + 0.012 * Nf;
      // body
      const cgY = m.hs + z;
      const Fbody = Ff + Fr + Fly - m.ms * G;
      let Mb = pf[2] * Ff + pr[2] * Fr;
      Mb += (geo.ic.x - m.xs) * Fly - (geo.ic.y - cgY) * Flx;
      Mb += (pf[1] - cgY) * Ffront;
      Mb -= cgY * Fbrake; // braking force at the front tire patch (ground level)
      const zdd = Fbody / m.ms, thdd = Mb / m.I;
      const zfdd = (Nf - Ff - m.muf * G) / m.muf;
      const zrdd = (Nr - Fr - Fly - m.mur * G) / m.mur;
      Tsw = m.kS * tw + m.cS * (w - wt); // torque the axles and sidewalls hand to the tread
      const wd = (Tw - Tsw) / m.J;
      const wtd = (Tsw - Fx * m.Rr) / m.Jt;

      if (t < 0) hold = { sr: sr / IN, sf: sf / IN, as: geo.tanPhi * m.L / m.h0 * 100, Nr: Nr / LBF, Nf: Nf / LBF, Fx: Fx / LBF };
      if (pass && t >= 0 && t >= nextTrace - 1e-12) {
        trace.push({ t, x: x / FT, mph: v * 2.2369363, rpm, gear: gear + 1, boost });
        nextTrace += 0.01;
      }
      if (detail && t >= nextRec - 1e-12) {
        rec.push({
          t, x: x / FT, v: v / FT, ax: ax / G, z: z / IN, th, zf: zf / IN, zr: zr / IN,
          sf: sf / IN, sr: sr / IN, Nf: Nf / LBF, Nr: Nr / LBF, slip, Fx: Fx / LBF, wAng,
          frontLift: Math.max(0, (zf - m.df0) / IN), as: geo.tanPhi * m.L / m.h0 * 100,
          ic: { x: geo.ic.x / IN, y: geo.ic.y / IN },
          dr: Math.max(0, dr) / IN, df: Math.max(0, df) / IN, rpm, gear: gear + 1, boost,
          wrap: Tsw / m.kSide * 57.29578, // sidewall wrap, degrees
        });
        nextRec += recEvery;
      }
      // integrate (semi-implicit Euler)
      v += ax * dt; if (v < 0) v = 0; x += v * dt;
      zd += zdd * dt; z += zd * dt;
      thd += thdd * dt; th += thd * dt;
      zfd += zfdd * dt; zf += zfd * dt;
      zrd += zrdd * dt; zr += zrd * dt;
      kap += kapd * dt;
      w += wd * dt; if (w < 0) w = 0; wAng += w * dt;
      wt += wtd * dt; if (wt < 0) wt = 0;
      tw += (w - wt) * dt;
      if (t >= 0) {
        rpm += (Teng - Tc) / ENG_I * RPM * dt; if (rpm < 700) rpm = 700;
        const tgt = boostLine(m, rpm); // spools up in about a quarter second, bleeds off slower
        boost += (tgt - boost) * dt / (tgt > boost ? 0.25 : 0.6);
      }
      t += dt;
      if (t30 === null && x >= 30 * FT) t30 = t;
      if (t60 === null && x >= 60 * FT) t60 = t;
      // timing marks, interpolated inside the step
      while (mi < MARKS.length && x >= MARKS[mi] * FT) {
        const xm = MARKS[mi] * FT;
        cross[MARKS[mi]] = tPrev + (t - tPrev) * (xm - xPrev) / Math.max(1e-9, x - xPrev); mi++;
      }
      xPrev = x; tPrev = t;
      // upshift at the shift rpm (the converter can't be past it in the last gear)
      if (t > 0 && gear < m.gears.length - 1 && rpm >= m.rshift && t - shiftT > 0.4) { gear++; shiftT = t; }
      if (!pass && x >= stopFt * FT) break;
    }
    return { m, rec, t60, t30, hold, shake: shakeCheck(rec, m), slip: pass ? timeSlip(cross, trace) : null, trace: pass ? trace : null };
  }
  // Shake check (see TIRES): the hit's peak rear load in the first 0.6 s, then how much of it comes back off
  // over the next 0.35 s while the tire works at 80% of its peak slip or more. t / ft: where it passes the limit.
  function shakeCheck(rec, m) {
    const o = { dip: 0, limit: m.shakeDip * 100, shakes: false, t: null, ft: null };
    let pk = 0, pkT = 0;
    for (const s of rec) { if (s.t < 0) continue; if (s.t > 0.6) break; if (s.Nr > pk) { pk = s.Nr; pkT = s.t; } }
    if (!pk) return o;
    let work = 0;
    for (const s of rec) {
      if (s.t <= pkT) continue;
      if (s.t > pkT + 0.35) break;
      const d = (pk - s.Nr) / pk * 100;
      work = Math.max(work, s.slip / m.sp);
      if (d > o.dip) o.dip = d;
      if (!o.shakes && d > o.limit && work >= 0.8) { o.shakes = true; o.t = s.t; o.ft = s.x; }
    }
    return o;
  }
  const nn = v => (v == null ? null : v);
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  // ET at each mark (s from the green, no reaction time) and trap mph over the last 66 ft.
  function timeSlip(c, trace) {
    const mph = (a, b) => (c[a] != null && c[b] != null ? 66 / (c[b] - c[a]) * 0.68181818 : null);
    const top = trace.length ? trace[trace.length - 1] : null;
    return {
      t60: nn(c[60]), t330: nn(c[330]), t660: nn(c[660]), mph660: mph(594, 660),
      t1000: nn(c[1000]), t1320: nn(c[1320]), mph1320: mph(1254, 1320),
      topGear: top ? top.gear : 1, endRpm: top ? top.rpm : 0,
    };
  }

  // Seconds of wheelspin in the first second after the green: slip past thr (the tire's spinSlip; 0.2 if not given).
  function spinTime(rec, thr) {
    const k = thr || 0.2;
    let sp = 0;
    for (const r of rec) { if (r.t > 1.0) break; if (r.t >= 0 && r.slip > k) sp += 0.002; }
    return sp;
  }
  // How a launch run went: 'spin', 'shake' or 'ok'.
  function launchStatus(r) {
    if (spinTime(r.rec, r.m.spinSlip) >= 0.05) return 'spin';
    return r.shake.shakes ? 'shake' : 'ok';
  }
  // What this lane takes without spinning or shaking: the most 2-step boost at the launch rpm, and the highest
  // launch rpm at the 2-step boost. Each is { v, top } (hooks all the way up), { v, none, why } (fails at the
  // bottom) or { v, why }; why says what stops it past v, 'spin' or 'shake'.
  function hookLimit(p, spec, opts) {
    const o = Object.assign({}, opts, { tEnd: 1.02, stopFt: 400, pass: false });
    const status = q => launchStatus(run(Object.assign({}, p, q), spec, o));
    const search = (key, lo, hi) => {
      const sHi = status({ [key]: hi });
      if (sHi === 'ok') return { v: hi, top: true };
      const sLo = status({ [key]: lo });
      if (sLo !== 'ok') return { v: lo, none: true, why: sLo };
      let why = sHi;
      for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2, s = status({ [key]: mid }); if (s === 'ok') lo = mid; else { hi = mid; why = s; } }
      return { v: lo, why };
    };
    // past the rpm the engine holds on this boost the converter pulls it straight back down,
    // so the rpm search stops there
    const m = build(p, spec), hold = Math.min(m.rshift, launchInfo(p, 1).holdRpm);
    const rpm = hold > 1550 ? search('launchRpm', 1500, hold) : { v: hold, none: true, why: 'spin' };
    rpm.hold = hold;
    return { psi: search('launchBoost', 0, m.bPk), rpm };
  }
  // Suggested launch for the gear, launch rpm and staging in p/opts: for each anti-squat, the most 2-step boost
  // that still hooks without spinning or shaking (right at the edge), then the quickest 60 ft of those. Coarse
  // 10% steps, then 2% steps around the best. best is null when nothing hooks even at 0 psi. why: what stops
  // each anti-squat ('spin' or 'shake') past its boost, or at 0 psi when psi is null.
  function suggest(p, gear, opts) {
    const oh = Object.assign({}, opts, { tEnd: 1.02, stopFt: 400, pass: false });
    const o60 = Object.assign({}, opts, { tEnd: 3.5, stopFt: 61, pass: false });
    const bPk = build(p, 0).bPk;
    const tryAs = as => {
      const spec = { as, gear };
      const status = psi => launchStatus(run(Object.assign({}, p, { launchBoost: psi }), spec, oh));
      let psi, top = false, why = null;
      const sTop = status(bPk);
      if (sTop === 'ok') { psi = bPk; top = true; }
      else {
        const s0 = status(0);
        if (s0 !== 'ok') return { as, psi: null, t60: null, why: s0 };
        let lo = 0, hi = bPk;
        why = sTop;
        for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2, s = status(mid); if (s === 'ok') lo = mid; else { hi = mid; why = s; } }
        psi = Math.floor(lo * 10) / 10;
      }
      const r = run(Object.assign({}, p, { launchBoost: psi }), spec, o60);
      let lift = 0;
      for (const s of r.rec) if (s.t >= 0 && s.t <= 1.2 && s.frontLift > lift) lift = s.frontLift;
      return { as, psi, top, why, t60: r.t60, dipPct: r.shake.dip, dipLimit: r.shake.limit, lift };
    };
    const seen = new Map();
    const get = as => { if (!seen.has(as)) seen.set(as, tryAs(as)); return seen.get(as); };
    // quickest 60 ft; anything within 0.002 s of it counts as a tie, and a tie goes to the one that gives
    // back the least tire load after the hit (then the lower anti-squat) - easiest on a real tire
    const pick = () => {
      const ok = [...seen.values()].filter(r => r.t60); if (!ok.length) return null;
      const t = Math.min(...ok.map(r => r.t60));
      return ok.filter(r => r.t60 <= t + 0.002).sort((x, y) => (x.dipPct - y.dipPct) || (x.as - y.as))[0];
    };
    for (let as = 60; as <= 180; as += 10) get(as);
    let best = pick();
    if (best) for (let as = Math.max(0, best.as - 8); as <= best.as + 8; as += 2) get(as);
    best = pick();
    return { best, gear, all: [...seen.values()].sort((a, b) => a.as - b.as) };
  }
  // The hit off the line in a gear: the stalled converter's pull at the launch rpm, 2:1, through the gears.
  // holdRpm: where the engine settles on 2-step boost before more boost comes (it flashes up to it, or sags).
  function launchInfo(p, gearNo) {
    const m = build(p, 0), K = convK(m);
    const gi = Math.min(m.gears.length - 1, Math.max(0, (gearNo || 1) - 1));
    const lb = 2 * (m.launchRpm / K) * (m.launchRpm / K) * m.gears[gi] * m.fg / m.Rr / LBF;
    let lo = 700, hi = 9500;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (engTq(m, mid, m.b0) > (mid / K) * (mid / K)) lo = mid; else hi = mid; }
    return { lb, g: lb / (m.W / LBF), holdRpm: lo, gears: m.gears.length };
  }

  // Bar numbers (inches) that give this anti-squat % with the solved layout: a starting point
  // when a lane switches from a % to its own bars.
  function barsFromAs(p, asPct) {
    const m = build(p, asPct), r = v => Math.round(v / IN * 10) / 10;
    const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    return { lLen: r(len(m.la, m.lb)), lAxle: r(m.la.y), lFrame: r(m.lb.y), uLen: r(len(m.ua, m.ub)), uAxle: r(m.ua.y), uFrame: r(m.ub.y) };
  }

  return { run, build, bodyPt, geometry, spinTime, launchStatus, hookLimit, suggest, launchInfo, barsFromAs, IN, FT };
}
const SIM = simFactory();
if (typeof module !== 'undefined') module.exports = SIM;
