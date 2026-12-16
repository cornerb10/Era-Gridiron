/* Lockdown field renderer: canvas drawing, camera, particles and screen shake. */
'use strict';
const VIEW_H = 36;
const cv = document.getElementById('field'), ctx = cv.getContext('2d');
let S = 8, CW = 400, CH = 300, camB = -9;
const FX = { parts: [], shake: 0, flash: 0, flashColor: '#fff' };

function resizeField() {
  const wrap = document.getElementById('fieldWrap');
  CW = wrap.clientWidth || 400; S = CW / W; CH = Math.round(VIEW_H * S);
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr); cv.style.height = CH + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const sx = x => x * S, sy = y => (camB + VIEW_H - y) * S;
function screenToField(clientX, clientY) {
  const r = cv.getBoundingClientRect();
  return { x: (clientX - r.left) / S, y: camB + VIEW_H - (clientY - r.top) / S };
}

function burst(x, y, color, n = 26, speed = 9) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.75);
    FX.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7 + Math.random() * 0.5, age: 0, color, r: 0.18 + Math.random() * 0.22 });
  }
}
function shake(a) { FX.shake = Math.max(FX.shake, a); }
function flash(color, a = 0.35) { FX.flash = a; FX.flashColor = color; }
function updateFx(dt) {
  for (const p of FX.parts) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; }
  FX.parts = FX.parts.filter(p => p.age < p.life);
  FX.shake = Math.max(0, FX.shake - dt * 30);
  FX.flash = Math.max(0, FX.flash - dt * 1.2);
}
function fxActive() { return FX.parts.length > 0 || FX.shake > 0.05 || FX.flash > 0.01; }

function yardLabel(sit, y) { const fromGoal = Math.round(sit.ytg - y); return fromGoal > 50 ? 100 - fromGoal : fromGoal; }

function draw(w, opts = {}) {
  const sit = w.sit;
  let target = -9;
  const focus = w.carrier || (w.P.type === 'run' && w.phase !== 'pre' ? w.byId.RB : null) || (w.ball ? { y: w.ball.cp.y } : null);
  if (focus) target = Math.max(-9, focus.y - 24);
  if (opts.snapCam) camB = target; else camB += (target - camB) * 0.08;

  ctx.save();
  if (FX.shake > 0.05) ctx.translate((Math.random() - 0.5) * FX.shake, (Math.random() - 0.5) * FX.shake);
  ctx.clearRect(-20, -20, CW + 40, CH + 40);

  // grass, in 5-yard bands
  for (let y = Math.floor(camB) - 1; y < camB + VIEW_H + 1; y++) {
    const abs = Math.floor((sit.ytg - y) / 5);
    ctx.fillStyle = abs % 2 === 0 ? '#1f6131' : '#1b5a2d';
    ctx.fillRect(-20, sy(y + 1), CW + 40, S + 1);
  }
  // end zone
  if (sit.ytg < camB + VIEW_H) {
    ctx.fillStyle = '#123220'; ctx.fillRect(-20, sy(sit.ytg + 10), CW + 40, 10 * S);
    ctx.save(); ctx.fillStyle = 'rgba(245,241,232,0.16)'; ctx.font = `${Math.round(S * 3.4)}px Anton, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('LOCKDOWN', CW / 2, sy(sit.ytg + 5)); ctx.restore();
  }
  // yard lines and numbers
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
  ctx.font = `${Math.round(S * 2)}px 'Barlow Condensed', sans-serif`; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let k = 0; k < 40; k++) {
    const yy = sit.ytg - 5 * k;
    if (yy > camB + VIEW_H + 1) continue; if (yy < camB - 1) break;
    const ten = (5 * k) % 10 === 0;
    ctx.globalAlpha = ten ? 0.7 : 0.4;
    ctx.beginPath(); ctx.moveTo(0, sy(yy)); ctx.lineTo(CW, sy(yy)); ctx.stroke();
    const lab = yardLabel(sit, yy);
    if (ten && lab > 0) { ctx.globalAlpha = 0.45; ctx.fillText(String(lab), sx(5), sy(yy)); ctx.fillText(String(lab), sx(W - 5), sy(yy)); }
    ctx.globalAlpha = 1;
  }
  if (sit.ytg < camB + VIEW_H) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(0, sy(sit.ytg)); ctx.lineTo(CW, sy(sit.ytg)); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1;
  for (let y = Math.floor(camB); y < camB + VIEW_H; y++) { if (y > sit.ytg) break; for (const hx of [C - 3.1, C + 3.1, 1, W - 1]) { ctx.beginPath(); ctx.moveTo(sx(hx - 0.5), sy(y)); ctx.lineTo(sx(hx + 0.5), sy(y)); ctx.stroke(); } }
  // line of scrimmage + line to gain
  ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(80,150,255,0.9)'; ctx.beginPath(); ctx.moveTo(0, sy(0)); ctx.lineTo(CW, sy(0)); ctx.stroke();
  if (sit.dist < sit.ytg) { ctx.strokeStyle = 'rgba(242,194,48,0.95)'; ctx.beginPath(); ctx.moveTo(0, sy(sit.dist)); ctx.lineTo(CW, sy(sit.dist)); ctx.stroke(); }

  const you = w.defs.find(d => d.you);
  // your assignment
  if (w.covId && you.role.type === 'zone' && (w.phase === 'pre' || w.t < 1.2)) {
    const z = you.role.z; ctx.fillStyle = 'rgba(242,194,48,0.10)';
    const top = Math.min(z.y1, camB + VIEW_H), bot = Math.max(z.y0, 0);
    ctx.fillRect(sx(z.x0), sy(top), (z.x1 - z.x0) * S, (top - bot) * S);
    ctx.strokeStyle = 'rgba(242,194,48,0.35)'; ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
    ctx.strokeRect(sx(z.x0), sy(top), (z.x1 - z.x0) * S, (top - bot) * S); ctx.setLineDash([]);
  }
  if (w.covId && you.role.type === 'man' && w.phase === 'pre') {
    const r = you.role.r; ctx.strokeStyle = 'rgba(242,194,48,0.7)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(sx(you.x), sy(you.y)); ctx.lineTo(sx(r.x), sy(r.y)); ctx.stroke(); ctx.setLineDash([]);
  }
  if (w.covId && you.role.type === 'rush' && w.phase === 'pre') {
    ctx.strokeStyle = 'rgba(242,194,48,0.7)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(sx(you.x), sy(you.y)); ctx.lineTo(sx(w.qb.x), sy(w.qb.y)); ctx.stroke(); ctx.setLineDash([]);
  }
  // route trails
  if (w.phase !== 'pre') {
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.26)';
    for (const r of w.recs) {
      if (!r.path || r.mode === 'block') continue;
      ctx.beginPath(); const tEnd = r === w.carrier ? w.catchT : w.t; let first = true;
      for (let tt = 0; tt <= tEnd; tt += 0.08) { const p = posAt(r, tt); if (first) { ctx.moveTo(sx(p.x), sy(p.y)); first = false; } else ctx.lineTo(sx(p.x), sy(p.y)); }
      ctx.stroke();
    }
  }
  // QB eyes
  if (w.eyes && w.phase === 'live') {
    ctx.strokeStyle = 'rgba(242,194,48,0.6)'; ctx.lineWidth = 2; ctx.setLineDash([2, 5]);
    ctx.beginPath(); ctx.moveTo(sx(w.qb.x), sy(w.qb.y)); ctx.lineTo(sx(w.eyes.x), sy(w.eyes.y)); ctx.stroke(); ctx.setLineDash([]);
  }
  // your target marker
  if (you.ctrl && w.phase !== 'done') {
    const tg = you.ctrl.type === 'pt' ? you.ctrl : you.ctrl.r;
    ctx.strokeStyle = 'rgba(242,194,48,0.95)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(sx(tg.x), sy(tg.y), S * 0.6, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(sx(you.x), sy(you.y)); ctx.lineTo(sx(tg.x), sy(tg.y)); ctx.stroke(); ctx.setLineDash([]);
  }
  // landing ring
  if (w.ball) {
    const b = w.ball; const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 60);
    ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.4 * pulse})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(sx(b.cp.x), sy(b.cp.y), S * 1.3, 0, Math.PI * 2); ctx.stroke();
    if (opts.coachRing) {
      ctx.strokeStyle = `rgba(242,194,48,${0.5 + 0.5 * pulse})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(sx(b.cp.x), sy(b.cp.y), S * (2.2 + pulse * 0.8), 0, Math.PI * 2); ctx.stroke();
    }
  }
  // players
  const R = Math.max(5.5, S * 0.95);
  for (const o of w.ol) drawSquare(o.x, o.y, '#d8d4cc');
  drawDot(w.qb.x, w.qb.y, '#f5f1e8', '#111', 'QB', R);
  for (const r of w.recs) drawDot(r.x, r.y, '#f5f1e8', '#111', r.id, R, r === w.carrier);
  const pick = opts.selectable && w.covId && w.phase === 'pre';
  for (const d of w.defs) {
    if (d.you) continue;
    if (pick && d.pos !== 'DL') { ctx.strokeStyle = 'rgba(242,194,48,0.55)'; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.arc(sx(d.x), sy(d.y), R + 3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    drawDot(d.x, d.y, '#e2432b', '#fff', labelFor(d), R);
  }
  if (w.phase === 'pre' || w.phase === 'live') {
    const pr = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    ctx.strokeStyle = `rgba(242,194,48,${0.25 + 0.35 * pr})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx(you.x), sy(you.y), R * 1.15 + 4 + pr * 2, 0, Math.PI * 2); ctx.stroke();
  }
  drawDot(you.x, you.y, '#f2c230', '#111', 'YOU', R * 1.15, true);
  // ball
  if (w.ball) {
    const b = w.ball; const f = clamp((w.t - b.t0) / (b.t1 - b.t0), 0, 1);
    const x = b.x0 + (b.cp.x - b.x0) * f, y = b.y0 + (b.cp.y - b.y0) * f, h = Math.sin(Math.PI * f) * Math.min(4, (b.t1 - b.t0) * 3);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(sx(x), sy(y), S * 0.45, S * 0.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a4b1f'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(sx(x), sy(y + h), S * 0.55, S * 0.36, -0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // particles
  for (const p of FX.parts) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), p.r * S, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (FX.flash > 0.01) { ctx.globalAlpha = FX.flash; ctx.fillStyle = FX.flashColor; ctx.fillRect(0, 0, CW, CH); ctx.globalAlpha = 1; }
  if (opts.tag) {
    ctx.font = `700 ${Math.round(S * 1.6)}px 'JetBrains Mono', monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; const tw = ctx.measureText(opts.tag).width; ctx.fillRect(8, 8, tw + 14, S * 2.3);
    ctx.fillStyle = opts.tagColor || '#e2432b'; ctx.fillText(opts.tag, 15, 8 + S * 0.35);
  }
}
function labelFor(d) { return { DE1: '', DT1: '', DT2: '', DE2: '', M: 'LB', W: 'LB', NB: 'NB', CBL: 'CB', CBR: 'CB', SS: 'S', FS: 'S' }[d.id]; }
function drawDot(x, y, fill, txt, label, R, ring) {
  ctx.beginPath(); ctx.arc(sx(x), sy(y), R, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = ring ? 2.5 : 1; ctx.strokeStyle = ring ? '#111' : 'rgba(0,0,0,0.5)'; ctx.stroke();
  if (label) { ctx.fillStyle = txt; ctx.font = `700 ${Math.round(R * (label.length > 2 ? 0.85 : 1.05))}px 'Barlow Condensed', sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, sx(x), sy(y) + 0.5); }
}
function drawSquare(x, y, fill) { const r = Math.max(4, S * 0.75); ctx.fillStyle = fill; ctx.fillRect(sx(x) - r, sy(y) - r, r * 2, r * 2); ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.strokeRect(sx(x) - r, sy(y) - r, r * 2, r * 2); }

/* replay recording: capture positions each rendered frame */
function captureFrame(w) {
  return {
    t: w.t, phase: w.phase, qb: [w.qb.x, w.qb.y], ol: w.ol.map(o => [o.x, o.y]),
    recs: w.recs.map(r => [r.x, r.y, r.mode]), defs: w.defs.map(d => [d.x, d.y]),
    ball: w.ball ? { ...w.ball } : null, carrier: w.carrier ? w.carrier.id : null, eyes: w.eyes ? w.eyes.id : null,
    catchT: w.catchT, ctrl: (w.defs.find(d => d.you).ctrl ? { ...w.defs.find(d => d.you).ctrl } : null),
  };
}
function applyFrame(w, f) {
  w.t = f.t; w.phase = f.phase; w.qb.x = f.qb[0]; w.qb.y = f.qb[1];
  f.ol.forEach((p, i) => { w.ol[i].x = p[0]; w.ol[i].y = p[1]; });
  f.recs.forEach((p, i) => { w.recs[i].x = p[0]; w.recs[i].y = p[1]; w.recs[i].mode = p[2]; });
  f.defs.forEach((p, i) => { w.defs[i].x = p[0]; w.defs[i].y = p[1]; });
  w.ball = f.ball; w.carrier = f.carrier ? w.byId[f.carrier] : null; w.eyes = f.eyes ? w.byId[f.eyes] : null; w.catchT = f.catchT;
  w.defs.find(d => d.you).ctrl = f.ctrl;
}
