/* Lockdown game flow: modes, UI, storage, stats, sharing, leaderboard, tutorial, replay. */
'use strict';

/* ============================== helpers ============================== */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('lockdown:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('lockdown:' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('lockdown:' + k); } catch (e) {} },
};
function toast(m, ms = 1700) { const el = $('toast'); el.textContent = m; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), ms); }
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n];
const clockStr = c => Math.floor(c / 60) + ':' + String(c % 60).padStart(2, '0');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* Leaderboard lives in its own table so it never mixes with 17-0's leaderboard rows. See leaderboard.sql. */
const LB_CFG = {
  url: 'https://gesdoqojcycsjkbyflhh.supabase.co',
  key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imdlc2RvcW9qY3ljc2prYnlmbGhoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMDk4NjIsImV4cCI6MjA5ODY4NTg2Mn0.1KWgIIloj7sMzjY-iOROI_BPPsxkh4auhW558CmSzLY',
  table: 'lockdown_scores',
};

const TODAY = etDateStr(), DAY = dayNumber(TODAY);
const DAY_KEY = 'day2:' + TODAY; // day2: snaps come from real 2025 situations
const shortTeam = t => t && TEAM_NAMES[t] ? TEAM_NAMES[t].split(' ').slice(-1)[0] : '';
const TUTORIAL_SNAP = { sit: { down: 3, dist: 8, ytg: 58, q: 2, clock: 402, lead: 3 }, formId: 'trips', playId: 'verts', seed: 11143 };

const G = {
  mode: null, snap: null, w: null, cov: null, youId: store.get('youId', 'FS'),
  running: false, paused: false, frames: [], replaying: false,
  day: null, dailySnaps: null, drive: null, practice: [], tut: null, after: null, lastRes: null,
};

/* ============================== stats ============================== */
function getStats() {
  return Object.assign({ snaps: 0, ints: 0, sacks: 0, pbus: 0, tds: 0, days: {}, drive: { runs: 0, best: 0, bestPts: 0, totalHeld: 0 } }, store.get('stats', {}));
}
function saveStats(s) { store.set('stats', s); }
function streaks(days) {
  const has = d => !!days[d];
  let cur = 0, d = has(DAY) ? DAY : DAY - 1;
  while (has(d)) { cur++; d--; }
  let max = 0, run = 0; const keys = Object.keys(days).map(Number).sort((a, b) => a - b);
  for (let i = 0; i < keys.length; i++) { run = (i > 0 && keys[i] === keys[i - 1] + 1) ? run + 1 : 1; max = Math.max(max, run); }
  return { cur, max };
}

/* ============================== screens ============================== */
function showHome() {
  stopLoop(); G.mode = null;
  $('home').classList.remove('hidden'); $('game').classList.add('hidden');
  $('dots').innerHTML = ''; $('totalPill').classList.add('hidden');
  const st = getStats(); const day = store.get(DAY_KEY, { results: [] });
  $('dailyTitle').textContent = 'DAILY #' + DAY;
  $('dailyDesc').textContent = NFL ? `Today: the 2025 ${TEAM_NAMES[dailyTeam(DAY)]} offense in five of their real situations.` : 'Five snaps. The same five for everyone.';
  const tot = day.results.reduce((a, r) => a + r.score, 0);
  const sk = streaks(st.days).cur;
  $('dailyStat').innerHTML = day.results.length >= 5 ? `<b>${tot}</b>done${sk > 1 ? ' · 🔥' + sk : ''}` : day.results.length ? `<b>${day.results.length}/5</b>in progress` : (sk ? `<b>🔥${sk}</b>streak` : '<b>▶</b>play');
  const run = store.get('driveRun', null);
  $('driveStat').innerHTML = run ? `<b>${run.st.held}</b>in progress` : st.drive.best ? `<b>${st.drive.best}</b>best` : '';
  window.scrollTo(0, 0);
}
function showGame() {
  $('home').classList.add('hidden'); $('game').classList.remove('hidden');
  resizeField();
}

function needTutorial(next) {
  if (store.get('tutorialDone', false)) return false;
  startTutorial(next); return true;
}

/* ============================== header ============================== */
function renderHeader() {
  const dots = $('dots'), pill = $('totalPill');
  dots.innerHTML = ''; pill.classList.remove('hidden');
  if (G.mode === 'daily') {
    const res = G.day.results;
    for (let i = 0; i < 5; i++) { const d = document.createElement('div'); d.className = 'dot'; if (res[i]) d.classList.add(res[i].score >= 80 ? 'g' : res[i].score >= 50 ? 'y' : 'r'); else if (i === res.length) d.classList.add('cur'); dots.appendChild(d); }
    pill.innerHTML = `<b>${res.reduce((a, r) => a + r.score, 0)}</b>/${res.length * 100}`;
  } else if (G.mode === 'drive') {
    pill.innerHTML = `HELD <b>${G.drive.st.held}</b>`;
  } else if (G.mode === 'practice') {
    const n = G.practice.length; pill.innerHTML = n ? `AVG <b>${Math.round(G.practice.reduce((a, r) => a + r.score, 0) / n)}</b>` : 'PRACTICE';
  } else if (G.mode === 'tutorial') { pill.innerHTML = 'TUTORIAL'; }
  else pill.classList.add('hidden');
}
function fieldPos(sit) { return sit.ytg > 50 ? 'THEIR ' + (100 - sit.ytg) : sit.ytg === 50 ? 'MIDFIELD' : 'YOUR ' + sit.ytg; }
function sitHTML(sit, snap) {
  const dd = sit.dist >= sit.ytg ? `${ord(sit.down)} &amp; GOAL` : `${ord(sit.down)} &amp; ${sit.dist}`;
  let meta;
  if (G.mode === 'drive') { const st = G.drive.st; meta = `Ball at <b>${fieldPos(sit)}</b>${st.team ? ' · vs ' + esc(shortTeam(st.team)) : ''}<br>Drive ${st.drive} · Held ${st.held} · ${st.pts} pts allowed`; }
  else if (snap && snap.real) { const score = sit.lead === 0 ? 'Tied' : sit.lead > 0 ? `You lead by ${sit.lead}` : `You trail by ${-sit.lead}`; meta = `Ball at <b>${fieldPos(sit)}</b> · Q${sit.q} ${clockStr(sit.clock)}<br>${score} · Wk ${snap.real.week} vs ${esc(snap.real.opp)}`; }
  else { const score = sit.lead === 0 ? 'Tied' : sit.lead > 0 ? `You lead by ${sit.lead}` : `You trail by ${-sit.lead}`; meta = `Ball at <b>${fieldPos(sit)}</b><br>Q${sit.q} ${clockStr(sit.clock)} · ${score}`; }
  return `<span class="dd">${dd}</span><span class="meta">${meta}</span>`;
}
function setBanner(txt, color, sub) { const b = $('banner'); b.innerHTML = txt ? esc(txt) + (sub ? `<small>${esc(sub)}</small>` : '') : ''; b.style.color = color || '#fff'; b.classList.toggle('on', !!txt); }
function setCoach(html) { const c = $('coach'); c.innerHTML = html || ''; c.classList.toggle('on', !!html); }

/* ============================== snap setup ============================== */
function scoutHTML(snap) {
  const adapt = G.mode === 'drive' ? { calls: G.drive.st.calls, level: G.drive.st.level } : null;
  const pw = playWeights(snap.formId, snap.sit, adapt, snap.bias, snap.team);
  const top = Object.entries(pw).sort((a, b) => b[1] - a[1]);
  const shown = top.slice(0, 3); const other = top.slice(3).reduce((a, x) => a + x[1], 0);
  const ddKind = `${ord(snap.sit.down)} &amp; ${snap.sit.dist >= snap.sit.ytg ? 'goal' : snap.sit.dist}`;
  let oc = '';
  if (adapt && adapt.calls.length >= 3 && adapt.level >= 0.6) {
    const recent = adapt.calls.slice(-6); const cnt = {}; recent.forEach(c => cnt[c] = (cnt[c] || 0) + 1);
    const [c, n] = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    if (n / recent.length >= 0.5) oc = `<span class="oc">Their coordinator has seen a lot of ${COVS[c].full} from you and is adjusting.</span>`;
  }
  let intro = `On ${ddKind} from <b>${FORMS[snap.formId].name}</b>, this offense calls:`, src = '';
  if (snap.team && NFL && NFL.teams[snap.team]) {
    const n = realWeights(snap.team, snap.formId, snap.sit).n;
    intro = `On ${ddKind} from <b>${FORMS[snap.formId].name}</b>, the <b>2025 ${esc(shortTeam(snap.team))}</b> call:`;
    src = `<span class="src">Real 2025 tendencies: ${n} ${esc(shortTeam(snap.team))} plays from ${GROUP_LABEL[FORM_GROUP[snap.formId]]} in this down and distance${n < 12 ? ', blended with similar downs and the league' : ''}.</span>`;
  }
  return `<div class="label">Scouting report</div><div class="scout">${intro}
    <div class="bars">${shown.map(([id, p]) => `<div class="bar"><span>${PLAYS[id].name}</span><div class="tr"><div class="fl" style="width:${Math.round(p * 100)}%"></div></div><span class="pc">${Math.round(p * 100)}%</span></div>`).join('')}
    ${other > 0.005 ? `<div class="bar"><span style="color:var(--muted)">Other</span><div class="tr"><div class="fl" style="width:${Math.round(other * 100)}%;background:var(--muted)"></div></div><span class="pc">${Math.round(other * 100)}%</span></div>` : ''}</div>${src}${oc}</div>`;
}

function startSnap() {
  stopLoop(); G.frames = []; G.cov = null; G.paused = false; FX.parts = [];
  let snap;
  if (G.mode === 'daily') snap = G.dailySnaps[G.day.results.length];
  else if (G.mode === 'drive') snap = G.drive.cur;
  else if (G.mode === 'tutorial') snap = TUTORIAL_SNAP;
  else { const seed = (Math.random() * 2 ** 32) >>> 0; const kinds = ['first', 'second', 'long', 'short', 'red']; snap = NFL ? randomRealSnap(seed) : makeSnap(seed, kinds[Math.floor(Math.random() * kinds.length)]); }
  G.snap = snap;
  const youId = G.mode === 'tutorial' ? 'FS' : G.youId;
  G.w = makeWorld(snap, null, youId);
  $('sit').innerHTML = sitHTML(snap.sit, snap);
  renderHeader(); setBanner(''); setCoach('');
  const lock = G.mode === 'tutorial';
  const p = $('panel'); p.classList.remove('fade-in'); void p.offsetWidth; p.classList.add('fade-in');
  p.innerHTML = scoutHTML(snap) +
    `<div class="label">Your call</div><div class="covs">` +
    COV_IDS.map((id, i) => `<button class="cov${lock && id === 'c4' ? ' pulse' : ''}" data-cov="${id}" ${lock && id !== 'c4' ? 'disabled style="opacity:.35"' : ''}><span class="k">${i + 1}</span><span class="n">${COVS[id].name}</span><span class="s">${COVS[id].sub}</span></button>`).join('') +
    `</div><div class="covdesc" id="covdesc">Pick a coverage. Then pick your player, or keep the gold one.</div><div class="job hidden" id="job"></div>
    <button class="btn" id="snapBtn" disabled>SNAP IT <span class="kbd">SPACE</span></button>
    ${G.mode === 'tutorial' ? '<button class="btn ghost" id="skipTut">Skip tutorial</button>' : ''}`;
  p.querySelectorAll('.cov').forEach(b => b.onclick = () => chooseCov(b.dataset.cov));
  $('snapBtn').onclick = snapIt;
  if ($('skipTut')) $('skipTut').onclick = finishTutorial;
  if (G.mode === 'tutorial') setCoach('On 3rd &amp; long from Trips, they love <b>Four Verticals</b>. Four deep routes need four deep defenders. <b>Call Cover 4.</b>');
  draw(G.w, { snapCam: true });
  idleAnim();
}

function chooseCov(id) {
  if (G.running) return;
  G.cov = id; G.w = makeWorld(G.snap, id, G.mode === 'tutorial' ? 'FS' : G.youId);
  document.querySelectorAll('.cov').forEach(b => b.classList.toggle('sel', b.dataset.cov === id));
  $('covdesc').innerHTML = COVS[id].desc; $('snapBtn').disabled = false;
  updateJob();
  SFX.play('select'); buzz(8);
  if (G.mode === 'tutorial') { document.querySelectorAll('.cov').forEach(b => b.classList.remove('pulse')); setCoach('You\'re the <b>gold free safety</b>. Your zone is shaded on the field. Now <b>snap it</b>.'); }
}
function updateJob() {
  const j = $('job'); if (!j) return;
  j.classList.remove('hidden');
  j.innerHTML = esc(youJob(G.w)) + (G.mode === 'tutorial' ? '' : ' <span class="sw">Tap another defender to play him.</span>');
}
function pickDefender(x, y) {
  let best = null, bd = 2.6;
  for (const d of G.w.defs) { if (d.pos === 'DL' || d.you) continue; const dd = Math.hypot(d.x - x, d.y - y); if (dd < bd) { bd = dd; best = d; } }
  if (!best) return false;
  G.youId = best.id; store.set('youId', best.id);
  G.w = makeWorld(G.snap, G.cov, best.id); updateJob(); SFX.play('tick'); buzz(6);
  draw(G.w, { snapCam: true, selectable: true });
  return true;
}

/* idle animation before the snap (pulsing YOU ring, selectable defenders) */
let idleRaf = 0;
function idleAnim() {
  cancelAnimationFrame(idleRaf);
  const tick = () => {
    if (G.running || G.replaying || !G.w || G.w.phase !== 'pre' || $('game').classList.contains('hidden')) return;
    draw(G.w, { selectable: G.mode !== 'tutorial' });
    idleRaf = requestAnimationFrame(tick);
  };
  idleRaf = requestAnimationFrame(tick);
}

/* ============================== snap + loop ============================== */
let loopRaf = 0, last = 0, hitstop = 0, prevPhase = 'pre';
function stopLoop() { G.running = false; cancelAnimationFrame(loopRaf); cancelAnimationFrame(idleRaf); }

function snapIt() {
  if (!G.cov || G.running) return;
  G.running = true; SFX.unlock();
  $('snapBtn').disabled = true;
  if (G.mode === 'daily') { G.day.pending = { idx: G.day.results.length, cov: G.cov, youId: G.w.youId }; store.set(DAY_KEY, G.day); }
  if (G.mode === 'drive') { G.drive.st.calls.push(G.cov); G.drive.pending = { cov: G.cov, youId: G.w.youId }; store.set('driveRun', G.drive); }
  setBanner('SET', '#fff'); SFX.play('set');
  setTimeout(() => {
    setBanner('HUT!', '#f2c230'); SFX.play('hut'); buzz(15);
    setTimeout(() => setBanner(''), 380);
    G.w.phase = 'live'; prevPhase = 'live'; G.w.events = [];
    $('panel').innerHTML = `<div class="hint"><b>Tap the field</b> to move your player.<br><b>Tap a receiver</b> to jump his route.<br><span style="color:var(--muted)">The dotted line shows who the QB is reading.</span></div>`;
    if (G.mode === 'tutorial') setCoach('Watch the <b>dotted line</b>. That\'s who the quarterback is reading. Wait for the throw…');
    last = performance.now(); loopRaf = requestAnimationFrame(loop);
  }, 420);
}

function loop(now) {
  if (!G.running) return;
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  const w = G.w;
  updateFx(dt);
  if (hitstop > 0) { hitstop -= dt; dt = 0; }
  if (!G.paused && dt > 0) {
    const speed = w.phase === 'air' ? 0.55 : 0.8;
    let sim = dt * speed;
    while (sim > 0 && w.phase !== 'done') { const h = Math.min(1 / 120, sim); step(w, h); sim -= h; onPhase(w); }
    G.frames.push(Object.assign(captureFrame(w), { wall: dt }));
  }
  draw(w, { coachRing: G.paused });
  if (w.phase === 'done' && hitstop <= 0) { G.running = false; onResult(); fxTail(); return; }
  loopRaf = requestAnimationFrame(loop);
}
function onPhase(w) {
  if (w.phase === prevPhase) return;
  if (w.phase === 'air') {
    SFX.play('throw');
    if (G.mode === 'tutorial' && !G.tut.paused) { G.tut.paused = true; G.paused = true; setCoach('The ball is in the air! <b>Tap the white ring</b> to send your safety there.'); }
  }
  if (w.phase === 'yac') SFX.play('catch');
  if (w.phase === 'done') resultFx(w);
  prevPhase = w.phase;
}
function fxTail() {
  const tick = () => { if (G.running || G.replaying || !fxActive() || !G.w) return; updateFx(1 / 60); draw(G.w); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
function resultFx(w) {
  const r = w.result, sit = w.sit;
  const at = r.at || (r.r ? { x: r.r.x, y: r.r.y } : r.kind === 'sack' ? { x: w.qb.x, y: w.qb.y } : w.byId.RB ? { x: w.byId.RB.x, y: w.byId.RB.y } : { x: C, y: 0 });
  if (r.kind === 'int') { hitstop = 0.18; burst(at.x, at.y, '#f2c230', 40, 12); burst(at.x, at.y, '#fff', 16, 8); shake(9); flash('#fff', 0.3); SFX.play('pick'); SFX.play('cheer'); buzz([30, 40, 70]); }
  else if (r.kind === 'sack') { hitstop = 0.12; burst(at.x, at.y, '#e2432b', 30, 10); shake(11); SFX.play('hit'); SFX.play('cheer'); buzz([40, 30, 40]); }
  else if (r.kind === 'pbu') { burst(at.x, at.y, '#fff', 16, 7); shake(4); SFX.play('good'); SFX.play('whistle'); buzz(25); }
  else if (r.kind === 'inc') { SFX.play('whistle'); }
  else if (r.td) { flash('#e2432b', 0.28); SFX.play('groan'); buzz(80); }
  else if (r.yards >= sit.dist) { SFX.play('hit'); SFX.play('whistle'); SFX.play('bad'); }
  else { hitstop = 0.06; burst(at.x, at.y, '#e2432b', 14, 6); shake(5); SFX.play('hit'); SFX.play('whistle'); if (sit.down >= 3) SFX.play('cheer'); buzz(30); }
}

/* input on the field */
cv.addEventListener('pointerdown', e => {
  if (!G.w || G.replaying) { if (G.replaying) G.replaySkip = true; return; }
  SFX.unlock();
  const { x, y } = screenToField(e.clientX, e.clientY);
  const w = G.w;
  if (!G.running && w.phase === 'pre' && w.covId && G.mode !== 'tutorial') { pickDefender(x, y); e.preventDefault(); return; }
  if (!G.running || w.phase === 'done') return;
  if (G.mode === 'tutorial' && w.phase === 'live') return;
  const you = w.defs.find(d => d.you);
  let best = null, bd = 2.6;
  for (const r of w.recs) { if (r.mode !== 'route' && r !== w.carrier && r.mode !== 'run') continue; const dd = Math.hypot(r.x - x, r.y - y); if (dd < bd) { bd = dd; best = r; } }
  if (w.ball && Math.hypot(w.ball.cp.x - x, w.ball.cp.y - y) < 2.4) best = null;
  you.ctrl = best ? { type: 'rec', r: best } : { type: 'pt', x: clamp(x, 0.5, W - 0.5), y: Math.max(y, -2) };
  if (G.paused) { G.paused = false; setCoach('Go get it!'); setTimeout(() => setCoach(''), 900); }
  SFX.play('tick'); buzz(8);
  e.preventDefault();
});

/* ============================== results ============================== */
function describe(w) {
  const res = w.result, sit = w.sit;
  let head = '', color = '#fff', detail = '';
  const g = res.yards, yds = Math.abs(g) === 1 ? 'yard' : 'yards';
  if (res.kind === 'int') { head = res.byYou ? 'PICKED OFF!' : 'INTERCEPTED!'; color = '#3fbf6f'; detail = res.byYou ? `You jumped ${recName(res.r)} and took it away.` : `Your defense picked off the pass to ${recName(res.r)}.`; }
  else if (res.kind === 'pbu') { head = res.byYou ? 'BROKEN UP' : 'INCOMPLETE'; color = '#3fbf6f'; detail = res.byYou ? `You got a hand on the throw to ${recName(res.r)}.` : `A teammate broke up the throw to ${recName(res.r)}.`; }
  else if (res.kind === 'inc') { head = 'INCOMPLETE'; color = '#3fbf6f'; detail = res.text === 'drop' ? `${cap(recName(res.r))} dropped it.` : 'Nobody was open. The QB threw it away.'; }
  else if (res.kind === 'sack') { head = 'SACK!'; color = '#3fbf6f'; detail = (res.byYou ? 'You got home' : 'The rush got home') + ` for a loss of ${-g} ${yds}.`; }
  else {
    const who = res.kind === 'run' ? (PLAYS[w.playId].name) : `Complete to ${recName(res.r)}`;
    if (res.td) { head = 'TOUCHDOWN'; color = '#e2432b'; detail = `${who}. Into the end zone.`; }
    else if (g >= sit.dist) { head = sit.down === 4 ? 'CONVERTED' : 'FIRST DOWN'; color = '#e2432b'; detail = `${who} for ${g} ${yds}.`; }
    else {
      head = sit.down === 4 ? 'TURNOVER ON DOWNS' : sit.down === 3 ? 'GET OFF THE FIELD' : 'STOPPED'; color = '#3fbf6f';
      detail = g <= 0 ? `${who}, stuffed for ${g === 0 ? 'no gain' : 'a loss of ' + (-g)}.` : `${who} for ${g} ${yds}, short of the sticks.`;
    }
    if (res.byYou && !res.td) detail += ' You made the tackle.';
  }
  return { head, color, detail };
}
function emojiFor(res, score) { if (res.kind === 'int') return '🔒'; if (res.kind === 'sack') return '💥'; return score >= 80 ? '🟩' : score >= 50 ? '🟨' : '🟥'; }

function onResult() {
  const w = G.w, res = w.result, score = grade(res, w.sit), d = describe(w);
  G.lastRes = { score, d };
  setBanner(d.head, d.color);
  setCoach('');
  // lifetime stats
  const st = getStats(); st.snaps++;
  if (res.kind === 'int' && res.byYou) st.ints++;
  if (res.kind === 'sack') st.sacks++;
  if (res.kind === 'pbu' && res.byYou) st.pbus++;
  if (res.td) st.tds++;
  const rec = { score, emoji: emojiFor(res, score), line: `${COVS[w.covId].full} vs ${PLAYS[w.playId].name}: ${d.head.toLowerCase()}`, kind: res.kind };
  let driveEv = null, nextLabel = 'NEXT SNAP', nextFn = startSnap;

  if (G.mode === 'daily') {
    G.day.results.push(rec); G.day.pending = null; store.set(DAY_KEY, G.day);
    if (G.day.results.length >= 5) {
      const tot = G.day.results.reduce((a, r) => a + r.score, 0);
      st.days[DAY] = { score: tot, e: G.day.results.map(r => r.emoji).join('') };
      nextLabel = 'SEE YOUR DAY'; nextFn = showDailySummary;
    }
  } else if (G.mode === 'drive') {
    const ds = G.drive.st; G.drive.pending = null;
    driveEv = driveAdvance(ds, res, score, mulberry32(ds.seed + ds.snapN * 13));
    if (ds.over) {
      finalizeDriveRun(st);
      nextLabel = 'SEE YOUR RUN'; nextFn = showDriveSummary;
    } else {
      if (driveEv.driveOver) { driveNext(ds); nextLabel = 'NEXT DRIVE'; }
      G.drive.cur = driveSnap(ds); store.set('driveRun', G.drive);
    }
  } else if (G.mode === 'practice') {
    G.practice.push(rec);
  }
  saveStats(st); renderHeader();

  const p = $('panel'); p.classList.remove('fade-in'); void p.offsetWidth; p.classList.add('fade-in');
  if (G.mode === 'tutorial') {
    store.set('tutorialDone', true);
    p.innerHTML = `<div class="res-row"><div><div class="label">Tutorial</div><div class="res-head" style="color:${d.color}">${esc(d.head)}</div></div><div class="res-score">+${score}<small>of 100</small></div></div>
      <div class="res-detail">${esc(d.detail)}</div>
      <div class="tip">That's the whole game: <b>read</b> the scouting report, <b>call</b> the coverage, <b>take over</b> when the ball goes up. Every snap after this one is live.</div>
      <button class="btn" id="tutNext">${G.after === 'drive' ? 'START DRIVE MODE' : G.after === 'practice' ? 'START PRACTICE' : 'PLAY TODAY\'S SNAPS'}</button>
      <div class="row2"><button class="btn ghost" id="replayBtn">▶ Replay <span class="kbd">R</span></button><button class="btn ghost" id="tutAgain">Try again</button></div>`;
    $('tutNext').onclick = finishTutorial; $('tutAgain').onclick = () => { G.tut.paused = false; startSnap(); };
    $('replayBtn').onclick = playReplay;
    return;
  }
  const evHTML = driveEv && driveEv.text ? `<div class="drive-ev ${driveEv.event === 'td' || driveEv.event === 'first' || driveEv.event === 'fg' || driveEv.event === 'goforit' ? 'bad' : driveEv.driveOver ? 'good' : ''}">${esc(driveEv.text)}</div>` : '';
  p.innerHTML = `<div class="res-row"><div><div class="label">Snap result</div><div class="res-head" style="color:${d.color}">${esc(d.head)}</div></div>
    <div class="res-score">+${score}<small>of 100</small></div></div>
    <div class="res-detail">${esc(d.detail)}</div>${evHTML}
    <div class="tip">Their call: <b>${PLAYS[w.playId].name}</b> from ${FORMS[w.formId].name}${G.snap && G.snap.real ? ` (what the ${esc(shortTeam(G.snap.team))} ran on this snap in Week ${G.snap.real.week})` : ''}. You called <b>${COVS[w.covId].full}</b>.<br>${PLAYS[w.playId].tip}${realHTML(w.playId, w.covId)}</div>
    <button class="btn" id="nextBtn">${nextLabel} <span class="kbd">SPACE</span></button>
    <div class="row2"><button class="btn ghost" id="replayBtn">▶ Replay <span class="kbd">R</span></button><button class="btn ghost" id="quitBtn">${G.mode === 'practice' ? 'Done practicing' : 'Home'}</button></div>`;
  $('nextBtn').onclick = () => { setBanner(''); nextFn(); };
  $('replayBtn').onclick = playReplay;
  $('quitBtn').onclick = showHome;
}

/* ============================== replay ============================== */
function playReplay() {
  if (G.running || G.replaying || !G.frames.length) return;
  G.replaying = true; G.replaySkip = false; setBanner('');
  const final = captureFrame(G.w); const frames = G.frames; let i = 0, acc = 0, prev = performance.now();
  camB = -9;
  const tick = now => {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now; acc += dt; updateFx(dt);
    while (i < frames.length - 1 && acc >= frames[i].wall) { acc -= frames[i].wall; i++; }
    applyFrame(G.w, frames[i]);
    draw(G.w, { tag: '▶ REPLAY', tagColor: '#f2c230' });
    if (i >= frames.length - 1 || G.replaySkip) {
      applyFrame(G.w, final); G.w.phase = 'done'; G.replaying = false; draw(G.w, { snapCam: true });
      if (G.lastRes) setBanner(G.lastRes.d.head, G.lastRes.d.color); return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* ============================== daily ============================== */
const BOX_LABEL = { light: 'a light box (6 or fewer)', normal: 'a 7-man box', loaded: 'a loaded box (8 or more)' };
function realHTML(playId, covId) {
  const r = realStat(playId, covId); if (!r) return '';
  const what = r.run ? `${PLAYS[playId].name} runs into ${BOX_LABEL[r.key]}` : `Throws like this against ${COVS[covId].full}`;
  const cmp = r.succ > r.allSucc + 2 ? 'better than' : r.succ < r.allSucc - 2 ? 'worse than' : 'about the same as';
  return `<span class="real"><b>Real 2025 NFL:</b> ${what} succeeded <b>${r.succ}%</b> of the time, ${r.ypp} yards a play over ${r.n.toLocaleString()} plays. That's ${cmp} the ${r.allSucc}% ${r.run ? 'for that run overall' : 'against every coverage'}.</span>`;
}
function startDaily() {
  if (needTutorial('daily')) return;
  if (!NFL) { G.waitFor = 'daily'; toast('Loading real 2025 NFL data…'); return; }
  G.mode = 'daily'; G.dailySnaps = genDailyReal(DAY, hashStr('lockdown-' + TODAY));
  G.day = store.get(DAY_KEY, { results: [], pending: null });
  showGame();
  // a snap that was abandoned mid-play (reload) plays out with no input, so refreshing can't re-roll it
  if (G.day.pending && G.day.pending.idx === G.day.results.length && G.day.results.length < 5) {
    const pd = G.day.pending, snap = G.dailySnaps[pd.idx];
    const r = simulate(snap, pd.cov, { youId: pd.youId }); const w = makeWorld(snap, pd.cov, pd.youId); w.result = r.res; w.playId = snap.playId;
    const d = describe(Object.assign(w, { result: r.res }));
    G.day.results.push({ score: r.score, emoji: emojiFor(r.res, r.score), line: `${COVS[pd.cov].full} vs ${PLAYS[snap.playId].name}: ${d.head.toLowerCase()}`, kind: r.res.kind });
    G.day.pending = null; store.set(DAY_KEY, G.day);
    toast('Your unfinished snap was played out without you.', 2600);
    if (G.day.results.length >= 5) { const st = getStats(); st.days[DAY] = { score: G.day.results.reduce((a, x) => a + x.score, 0), e: G.day.results.map(x => x.emoji).join('') }; saveStats(st); }
  }
  if (G.day.results.length >= 5) return showDailySummary();
  startSnap();
}
function rankFor(t) { return t >= 450 ? 'SHUTDOWN UNIT' : t >= 390 ? 'PRO BOWL DEFENSE' : t >= 320 ? 'STARTER' : t >= 230 ? 'ROTATION PLAYER' : 'PRACTICE SQUAD'; }
let countdownTimer = 0;
function showDailySummary() {
  G.mode = 'daily'; stopLoop(); showGame();
  G.day = G.day || store.get(DAY_KEY, { results: [] });
  const res = G.day.results, tot = res.reduce((a, r) => a + r.score, 0);
  const st = getStats(); const sk = streaks(st.days);
  renderHeader(); setBanner(''); setCoach('');
  $('sit').innerHTML = `<span class="dd">DAILY #${DAY}</span><span class="meta">${NFL ? 'vs the 2025 ' + esc(TEAM_NAMES[dailyTeam(DAY)]) : 'Same five snaps for everyone'}<br>New snaps at midnight ET</span>`;
  if (!G.dailySnaps && NFL) G.dailySnaps = genDailyReal(DAY, hashStr('lockdown-' + TODAY));
  G.w = makeWorld(G.dailySnaps ? G.dailySnaps[4] : genDaily(hashStr('lockdown-' + TODAY))[4], null); camB = -9; draw(G.w, { snapCam: true });
  const ints = res.filter(r => r.kind === 'int').length, sacks = res.filter(r => r.kind === 'sack').length;
  const p = $('panel'); p.classList.remove('fade-in'); void p.offsetWidth; p.classList.add('fade-in');
  p.innerHTML = `<div class="label" style="justify-content:center">Today's defense</div>
    <div class="summary-total">${tot}<small>/500</small></div>
    <div class="summary-rank">${rankFor(tot)}</div>
    <div class="chips"><span class="chip">🔥 streak <b>${sk.cur}</b></span><span class="chip">🔒 picks <b>${ints}</b></span><span class="chip">💥 sacks <b>${sacks}</b></span></div>
    <div class="sumrows">${res.map((r, i) => `<div class="sumrow"><span class="e">${r.emoji}</span><span>${i + 1}. ${esc(r.line)}</span><span class="p">${r.score}</span></div>`).join('')}</div>
    <button class="btn" id="shareBtn">SHARE</button>
    <div class="row2"><button class="btn ghost" id="postBtn">Post to leaderboard</button><button class="btn ghost" id="lbOpen">Leaderboard</button></div>
    <div class="row2"><button class="btn ghost" id="toDrive">Drive mode</button><button class="btn ghost" id="toPrac">Practice</button></div>
    <div class="next" id="nextIn"></div>`;
  $('shareBtn').onclick = () => shareResult('daily');
  $('postBtn').onclick = () => postScore('daily');
  $('lbOpen').onclick = () => openLeaderboard('daily');
  $('toDrive').onclick = startDrive; $('toPrac').onclick = startPractice;
  if (store.get('posted:daily:' + DAY, false)) { $('postBtn').disabled = true; $('postBtn').textContent = 'Posted ✓'; }
  else if (store.get('name', '')) postScore('daily', true);
  clearInterval(countdownTimer); tickCountdown(); countdownTimer = setInterval(tickCountdown, 1000);
}
function tickCountdown() {
  const el = $('nextIn'); if (!el) { clearInterval(countdownTimer); return; }
  const now = new Date(); const et = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const ms = 864e5 - ((et.getHours() * 3600 + et.getMinutes() * 60 + et.getSeconds()) * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
  el.textContent = `Next snaps in ${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/* ============================== drive mode ============================== */
function startDrive() {
  if (needTutorial('drive')) return;
  if (!NFL && !store.get('driveRun', null)) { G.waitFor = 'drive'; toast('Loading real 2025 NFL data…'); return; }
  G.mode = 'drive'; showGame();
  const saved = store.get('driveRun', null);
  if (saved && saved.st && !saved.st.over) {
    G.drive = saved;
    if (G.drive.pending) { // abandoned mid-snap: play it out with no input
      const pd = G.drive.pending, snap = G.drive.cur, ds = G.drive.st;
      const r = simulate(snap, pd.cov, { youId: pd.youId });
      const ev = driveAdvance(ds, r.res, r.score, mulberry32(ds.seed + ds.snapN * 13));
      G.drive.pending = null;
      toast('Your unfinished snap was played out without you.', 2600);
      if (ds.over) { const st = getStats(); finalizeDriveRun(st); saveStats(st); return showDriveSummary(); }
      if (ev.driveOver) driveNext(ds);
      G.drive.cur = driveSnap(ds); store.set('driveRun', G.drive);
    }
  } else {
    const st = driveStart((Math.random() * 2 ** 32) >>> 0);
    G.drive = { st, cur: null, pending: null }; G.drive.cur = driveSnap(st); store.set('driveRun', G.drive);
    toast(st.team ? `Drive 1 vs the 2025 ${TEAM_NAMES[st.team]}. They start at their own 25.` : 'Drive 1: they start at their own 25.', 2600);
  }
  startSnap();
}
function finalizeDriveRun(st) {
  const ds = G.drive.st;
  st.drive.runs++; st.drive.totalHeld += ds.held;
  if (ds.held > st.drive.best || (ds.held === st.drive.best && ds.pts < st.drive.bestPts)) { st.drive.best = ds.held; st.drive.bestPts = ds.pts; G.drive.newBest = true; }
  store.set('lastDrive', { team: ds.team || null, held: ds.held, pts: ds.pts, fgs: ds.fgs, ints: ds.ints, sacks: ds.sacks, drives: ds.drive, newBest: !!G.drive.newBest });
  store.del('driveRun');
}
function driveRank(h) { return h >= 15 ? 'LEGENDARY DEFENSE' : h >= 10 ? 'SHUTDOWN UNIT' : h >= 6 ? 'PRO BOWL DEFENSE' : h >= 3 ? 'STARTER' : 'ROTATION PLAYER'; }
function showDriveSummary() {
  G.mode = 'drive'; stopLoop(); showGame(); setCoach('');
  const L = store.get('lastDrive', { held: 0, pts: 0, fgs: 0, ints: 0, sacks: 0, drives: 1 });
  const st = getStats();
  $('dots').innerHTML = ''; $('totalPill').classList.remove('hidden'); $('totalPill').innerHTML = `BEST <b>${st.drive.best}</b>`;
  $('sit').innerHTML = `<span class="dd">DRIVE MODE</span><span class="meta">Run over after ${L.drives} drive${L.drives === 1 ? '' : 's'}<br>${L.pts} points allowed</span>`;
  const p = $('panel'); p.classList.remove('fade-in'); void p.offsetWidth; p.classList.add('fade-in');
  p.innerHTML = `<div class="label" style="justify-content:center">Drives held without a touchdown</div>
    <div class="summary-total">${L.held}</div>
    <div class="summary-rank">${driveRank(L.held)}${L.newBest ? ' · NEW BEST!' : ''}</div>
    <div class="chips"><span class="chip">🔒 picks <b>${L.ints}</b></span><span class="chip">💥 sacks <b>${L.sacks}</b></span><span class="chip">FGs allowed <b>${L.fgs}</b></span><span class="chip">best <b>${st.drive.best}</b></span></div>
    <div class="summary-sub">Each drive starts closer to your end zone, and their coordinator keeps adjusting to your calls.</div>
    <button class="btn" id="againBtn">PLAY AGAIN</button>
    <div class="row2"><button class="btn ghost" id="shareBtn">Share</button><button class="btn ghost" id="postBtn">Post to leaderboard</button></div>
    <div class="row2"><button class="btn ghost" id="lbOpen">Leaderboard</button><button class="btn ghost" id="homeB">Home</button></div>`;
  $('againBtn').onclick = startDrive;
  $('shareBtn').onclick = () => shareResult('drive');
  $('postBtn').onclick = () => postScore('drive');
  $('lbOpen').onclick = () => openLeaderboard('drive');
  $('homeB').onclick = showHome;
  if (store.get('posted:drive:' + st.drive.runs, false)) { $('postBtn').disabled = true; $('postBtn').textContent = 'Posted ✓'; }
  else if (store.get('name', '') && L.held > 0) postScore('drive', true);
  if (L.held >= 3) SFX.play('cheer');
}

/* ============================== practice + tutorial ============================== */
function startPractice() { if (needTutorial('practice')) return; G.mode = 'practice'; G.practice = []; showGame(); startSnap(); }
function startTutorial(after) { G.after = after || 'daily'; G.mode = 'tutorial'; G.tut = { paused: false }; showGame(); startSnap(); }
function finishTutorial() {
  store.set('tutorialDone', true); setCoach('');
  const a = G.after; G.after = null;
  if (a === 'drive') startDrive(); else if (a === 'practice') startPractice(); else startDaily();
}

/* ============================== sharing ============================== */
function shareText(kind) {
  if (kind === 'drive') { const L = store.get('lastDrive', {}); return `LOCKDOWN Drive Mode 🔒${L.team ? ' vs the 2025 ' + shortTeam(L.team) : ''}\nHeld ${L.held} drive${L.held === 1 ? '' : 's'} without a TD (${L.ints} picks, ${L.sacks} sacks)\n17-0.football/lockdown`; }
  const res = G.day.results, tot = res.reduce((a, r) => a + r.score, 0);
  return `LOCKDOWN #${DAY}${NFL ? ' vs the 2025 ' + shortTeam(dailyTeam(DAY)) : ''} 🔒 ${tot}/500\n${res.map(r => r.emoji).join('')}\n17-0.football/lockdown`;
}
function shareCard(kind) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 1350); g.addColorStop(0, '#0d1622'); g.addColorStop(1, '#05070a'); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  // field stripes
  for (let i = 0; i < 9; i++) { x.fillStyle = i % 2 ? '#1b5a2d' : '#1f6131'; x.fillRect(0, 980 + i * 42, 1080, 42); }
  x.fillStyle = 'rgba(5,7,10,0.55)'; x.fillRect(0, 980, 1080, 370);
  x.textAlign = 'center'; x.fillStyle = '#f5f1e8'; x.font = '120px Anton, sans-serif';
  x.fillText('LOCK', 430, 180); x.fillStyle = '#f2c230'; x.fillText('DOWN', 700, 180);
  x.fillStyle = '#9aa3b2'; x.font = '600 44px "Barlow Condensed", sans-serif';
  if (kind === 'drive') {
    const L = store.get('lastDrive', {});
    x.fillText('DRIVE MODE', 540, 260);
    x.fillStyle = '#f5f1e8'; x.font = '320px Anton, sans-serif'; x.fillText(String(L.held), 540, 600);
    x.fillStyle = '#9aa3b2'; x.font = '600 52px "Barlow Condensed", sans-serif'; x.fillText(`DRIVE${L.held === 1 ? '' : 'S'} HELD WITHOUT A TOUCHDOWN`, 540, 690);
    x.fillStyle = '#f2c230'; x.font = '700 60px "Barlow Condensed", sans-serif'; x.fillText(driveRank(L.held), 540, 790);
    x.fillStyle = '#f5f1e8'; x.font = '600 46px "JetBrains Mono", monospace'; x.fillText(`🔒 ${L.ints}   💥 ${L.sacks}   FG ${L.fgs}`, 540, 890);
  } else {
    const res = G.day.results, tot = res.reduce((a, r) => a + r.score, 0);
    x.fillText(`DAILY #${DAY}`, 540, 260);
    x.fillStyle = '#f5f1e8'; x.font = '260px Anton, sans-serif'; x.fillText(String(tot), 540, 540);
    x.fillStyle = '#9aa3b2'; x.font = '600 52px "Barlow Condensed", sans-serif'; x.fillText('OUT OF 500', 540, 610);
    x.fillStyle = '#f2c230'; x.font = '700 60px "Barlow Condensed", sans-serif'; x.fillText(rankFor(tot), 540, 700);
    const col = s => s >= 80 ? '#3fbf6f' : s >= 50 ? '#f2c230' : '#e2432b';
    res.forEach((r, i) => {
      const bx = 140 + i * 166, by = 760;
      x.fillStyle = col(r.score); x.beginPath(); x.roundRect ? x.roundRect(bx, by, 140, 140, 18) : x.rect(bx, by, 140, 140); x.fill();
      x.fillStyle = '#111'; x.font = '64px Anton, sans-serif'; x.fillText(r.kind === 'int' ? 'INT' : r.kind === 'sack' ? 'SACK' : String(r.score), bx + 70, by + 95);
    });
  }
  x.fillStyle = '#f5f1e8'; x.font = '700 50px "Barlow Condensed", sans-serif'; x.fillText('Call the coverage. Jump the route.', 540, 1150);
  x.fillStyle = '#f2c230'; x.font = '600 44px "JetBrains Mono", monospace'; x.fillText('17-0.football/lockdown', 540, 1240);
  return c;
}
async function shareResult(kind) {
  const text = shareText(kind);
  try {
    const blob = await new Promise(r => shareCard(kind).toBlob(r, 'image/png'));
    const file = blob && new File([blob], 'lockdown.png', { type: 'image/png' });
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    if (navigator.share) { await navigator.share({ text }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Result copied. Paste it anywhere.'); }
  catch (e) { toast('Could not copy. Long-press to select the text.'); }
}

/* ============================== leaderboard ============================== */
function lbHeaders() { return { apikey: LB_CFG.key, Authorization: 'Bearer ' + LB_CFG.key, 'Content-Type': 'application/json' }; }
async function lbFetch(kind) {
  const q = kind === 'daily'
    ? `select=name,score,detail&mode=eq.daily&day=eq.${DAY}&order=score.desc,created_at.asc&limit=50`
    : `select=name,score,detail&mode=eq.drive&order=score.desc,created_at.asc&limit=50`;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(`${LB_CFG.url}/rest/v1/${LB_CFG.table}?${q}`, { headers: lbHeaders(), signal: ctl.signal });
    if (!r.ok) throw new Error('lb ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function openLeaderboard(kind = 'daily') {
  $('lb').classList.add('on');
  document.querySelectorAll('[data-lbtab]').forEach(b => b.classList.toggle('on', b.dataset.lbtab === kind));
  const body = $('lbBody'); body.innerHTML = '<div class="small">Loading…</div>';
  try {
    const rows = await lbFetch(kind); const me = store.get('name', '');
    if (!rows.length) { body.innerHTML = `<div class="small">No scores yet${kind === 'daily' ? ' today' : ''}. Be the first.</div>`; return; }
    body.innerHTML = `<table class="lb">${rows.map((r, i) => `<tr class="${me && r.name === me ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}<div style="font-size:12px;color:var(--muted)">${esc(r.detail || '')}</div></td><td>${Number(r.score) | 0}</td></tr>`).join('')}</table>
      <div class="small" style="margin-top:10px">${kind === 'daily' ? `Daily #${DAY}. Resets at midnight ET.` : 'All-time drives held without a touchdown.'}</div>`;
  } catch (e) {
    body.innerHTML = '<div class="small">The leaderboard isn\'t available right now. Your scores are still saved on this device.</div>';
  }
}
function postScore(kind, silent) {
  const name = store.get('name', '');
  if (!name) { if (!silent) { $('nameModal').classList.add('on'); $('nameInput').focus(); G.pendingPost = kind; } return; }
  let payload;
  if (kind === 'daily') {
    const res = G.day.results; payload = { mode: 'daily', day: DAY, name, score: res.reduce((a, r) => a + r.score, 0), detail: res.map(r => r.emoji).join('') };
  } else {
    const L = store.get('lastDrive', {}); payload = { mode: 'drive', day: DAY, name, score: L.held | 0, detail: `${L.pts | 0} pts allowed · ${L.ints | 0} INT` };
  }
  const key = kind === 'daily' ? 'posted:daily:' + DAY : 'posted:drive:' + getStats().drive.runs;
  if (store.get(key, false)) return;
  fetch(`${LB_CFG.url}/rest/v1/${LB_CFG.table}`, { method: 'POST', headers: Object.assign(lbHeaders(), { Prefer: 'return=minimal' }), body: JSON.stringify(payload) })
    .then(r => {
      if (!r.ok) throw new Error('post ' + r.status);
      store.set(key, true);
      const b = $('postBtn'); if (b) { b.disabled = true; b.textContent = 'Posted ✓'; }
      if (!silent) toast('Posted to the leaderboard.');
    })
    .catch(() => { if (!silent) toast('Couldn\'t reach the leaderboard. Try again later.'); });
}
$('nameSave').onclick = () => {
  const n = $('nameInput').value.replace(/[^\w .'\-]/g, '').trim().slice(0, 20);
  if (!n) { toast('Pick a name first.'); return; }
  store.set('name', n); $('nameModal').classList.remove('on');
  if (G.pendingPost) { postScore(G.pendingPost); G.pendingPost = null; }
};
$('nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('nameSave').click(); });
document.querySelectorAll('[data-lbtab]').forEach(b => b.onclick = () => openLeaderboard(b.dataset.lbtab));

/* ============================== stats modal ============================== */
function openStats() {
  const st = getStats(); const sk = streaks(st.days);
  const days = Object.values(st.days); const played = days.length;
  const avg = played ? Math.round(days.reduce((a, d) => a + d.score, 0) / played) : 0;
  const best = played ? Math.max(...days.map(d => d.score)) : 0;
  const buckets = [['450+', 450, 501], ['390–449', 390, 450], ['320–389', 320, 390], ['230–319', 230, 320], ['0–229', 0, 230]];
  const today = st.days[DAY] ? st.days[DAY].score : -1;
  const counts = buckets.map(([, lo, hi]) => days.filter(d => d.score >= lo && d.score < hi).length);
  const mx = Math.max(1, ...counts);
  $('statsBody').innerHTML = `<div class="label">Daily</div>
    <div class="statgrid"><div><b>${played}</b><span>played</span></div><div><b>${avg}</b><span>average</span></div><div><b>${sk.cur}</b><span>current streak</span></div><div><b>${sk.max}</b><span>best streak</span></div></div>
    <div class="dist">${buckets.map(([lab, lo, hi], i) => `<div class="bar"><span>${lab}</span><div class="tr"><div class="fl ${today >= lo && today < hi ? 'me' : ''}" style="width:${Math.round(counts[i] / mx * 100)}%"></div></div><span class="pc">${counts[i]}</span></div>`).join('')}</div>
    <div class="label">Drive mode</div>
    <div class="statgrid"><div><b>${st.drive.runs}</b><span>runs</span></div><div><b>${st.drive.best}</b><span>best held</span></div><div><b>${st.drive.runs ? (st.drive.totalHeld / st.drive.runs).toFixed(1) : 0}</b><span>avg held</span></div><div><b>${best}</b><span>best daily</span></div></div>
    <div class="label">Career</div>
    <div class="statgrid"><div><b>${st.snaps}</b><span>snaps</span></div><div><b>${st.ints}</b><span>your picks</span></div><div><b>${st.sacks}</b><span>sacks</span></div><div><b>${st.tds}</b><span>TDs allowed</span></div></div>`;
  $('stats').classList.add('on');
}

/* ============================== wiring ============================== */
function soundIcon() {
  $('soundBtn').innerHTML = SFX.muted
    ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';
}
$('soundBtn').onclick = () => { SFX.toggle(); soundIcon(); };
$('homeBtn').onclick = showHome;
$('statsBtn').onclick = openStats;
$('helpBtn').onclick = $('helpBtn2').onclick = () => $('help').classList.add('on');
$('lbBtn').onclick = () => openLeaderboard('daily');
$('tutBtn').onclick = () => startTutorial('daily');
$('dailyCard').onclick = startDaily;
$('driveCard').onclick = startDrive;
$('pracCard').onclick = startPractice;
document.querySelectorAll('.modal').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.classList.remove('on'); });
});
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const open = document.querySelector('.modal.on');
  if (e.key === 'Escape') { if (open) open.classList.remove('on'); return; }
  if (open) return;
  if (e.key === 'm' || e.key === 'M') { SFX.toggle(); soundIcon(); return; }
  if ($('game').classList.contains('hidden')) return;
  if (/^[1-5]$/.test(e.key) && G.w && G.w.phase === 'pre' && !G.running) { const b = document.querySelector(`.cov[data-cov="c${+e.key - 1}"]`); if (b && !b.disabled) b.click(); return; }
  if (e.key === ' ' || e.key === 'Enter') {
    const b = $('snapBtn') && !$('snapBtn').disabled ? $('snapBtn') : $('nextBtn') || $('tutNext');
    if (b) { e.preventDefault(); b.click(); }
    return;
  }
  if ((e.key === 'r' || e.key === 'R') && $('replayBtn')) $('replayBtn').click();
});
window.addEventListener('resize', () => { if (!$('game').classList.contains('hidden')) { resizeField(); if (G.w) draw(G.w, { snapCam: true }); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.running) last = performance.now(); });

// real 2025 data: tendencies, situations and results (built by data/build_tendencies.py)
fetch('data/nfl2025.json').then(r => { if (!r.ok) throw new Error('data ' + r.status); return r.json(); }).then(d => {
  setNFL(d);
  if (!$('home').classList.contains('hidden')) showHome();
  const w = G.waitFor; G.waitFor = null;
  if (w === 'daily') startDaily(); else if (w === 'drive') startDrive();
}).catch(() => toast('Couldn\'t load the NFL data. Check your connection and reload.', 4000));

// test hook
window.LD = Object.assign({}, LD_ENGINE, { G, startDaily, startDrive, startPractice, startTutorial, showHome });

soundIcon(); showHome();
