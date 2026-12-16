/* Lockdown engine: situations, playbook, defense logic and the play simulation.
   No DOM access, so it runs in the browser and in Node (for the balance tests). */
'use strict';

/* ============================== constants ============================== */
const W = 53.333, C = W / 2;
const SP = { WR: 7.7, TE: 6.9, RB: 7.3, CB: 7.55, S: 7.3, NB: 7.45, LB: 6.9, DL: 5.6 };
const YOU_BOOST = 0.35;
const BALL_SPEED = 21;
const LAUNCH = '2026-12-14';

/* ============================== rng / dates ============================== */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function hashStr(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
function etDateStr(d=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(d)}
function dayNumber(s){return Math.round((Date.parse(s+'T00:00:00Z')-Date.parse(LAUNCH+'T00:00:00Z'))/864e5)+1}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function pickW(rng, weights){let tot=0;for(const k in weights)tot+=weights[k];let r=rng()*tot;for(const k in weights){r-=weights[k];if(r<=0)return k}return Object.keys(weights)[0]}
function gauss(rng){let u=0,v=0;while(!u)u=rng();while(!v)v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}

/* ============================== offense ============================== */
const FORMS = {
  spread:{name:'Spread 2x2',qbY:-5,players:[
    {id:'X',pos:'WR',x:C-20,y:-0.6},{id:'H',pos:'WR',x:C-10,y:-1.2},
    {id:'Y',pos:'TE',x:C+9,y:-1.2},{id:'Z',pos:'WR',x:C+20,y:-1.2},
    {id:'RB',pos:'RB',x:C+1.6,y:-5}]},
  trips:{name:'Trips Right',qbY:-5,players:[
    {id:'X',pos:'WR',x:C-20,y:-0.6},{id:'H',pos:'WR',x:C+7,y:-1.2},
    {id:'Y',pos:'TE',x:C+12.5,y:-1.2},{id:'Z',pos:'WR',x:C+20,y:-0.6},
    {id:'RB',pos:'RB',x:C-1.6,y:-5}]},
  bunch:{name:'Bunch Left',qbY:-5,players:[
    {id:'X',pos:'WR',x:C-12,y:-0.6},{id:'H',pos:'WR',x:C-13.6,y:-2},
    {id:'Y',pos:'TE',x:C-10.4,y:-2},{id:'Z',pos:'WR',x:C+20,y:-0.6},
    {id:'RB',pos:'RB',x:C+1.6,y:-5}]},
  empty:{name:'Empty',qbY:-5,players:[
    {id:'X',pos:'WR',x:C-21,y:-0.6},{id:'H',pos:'WR',x:C-12,y:-1.2},
    {id:'RB',pos:'RB',x:C+8,y:-1.2},{id:'Y',pos:'WR',x:C+14,y:-1.2},
    {id:'Z',pos:'WR',x:C+21,y:-0.6}]},
  heavy:{name:'Pistol Heavy',qbY:-4,players:[
    {id:'X',pos:'WR',x:C-19,y:-0.6},{id:'F',pos:'TE',x:C-4.6,y:-0.8},
    {id:'Y',pos:'TE',x:C+4.6,y:-0.8},{id:'Z',pos:'WR',x:C+19,y:-0.6},
    {id:'RB',pos:'RB',x:C,y:-7}]},
};

// waypoints are cumulative [out, up] from the alignment; "out" = toward that player's sideline
const ROUTES = {
  go:[[0.5,45]], seam:[[0,45]],
  slant:[[0,1.5],[-9,9],[-16,15]],
  hitch:[[0,6],[0.3,5]],
  curl:[[0,11],[-1,9.5]],
  dig:[[0,12],[-30,12.5]],
  deepout:[[0,13],[0.6,14],[14,13.5]],
  corner:[[0,10],[10,20],[14,30]],
  post:[[0,11],[-12,26],[-16,45]],
  flat:[[1.5,1],[9,3],[16,3.5]],
  dragLo:[[0,1.5],[-1.5,3.5],[-32,4.5]],
  dragHi:[[0,1.5],[-1.5,6.5],[-32,7.5]],
  sit:[[0,7],[-0.5,7]],
  stick:[[0,5.5],[-1.2,5.8]],
  cross:[[0,5],[-4,10],[-36,15]],
  check:[[2,1.5],[3,5],[3.2,5.5]],
  swing:[[3,-1.5],[8,-1],[14,2]],
  screen:[[3,-1.8],[6.5,-2.5]],
  flatPA:[[0,1],[3,2],[16,4]],
};

/* beats: the coverages this play tends to hurt (from the balance matrix, used by the adaptive OC) */
const PLAYS = {
  mesh:{name:'Mesh',type:'pass',forms:['spread','bunch','empty'],tags:['quick'],beats:[],
    routes:{X:'go',Z:'go',H:'dragLo',Y:'dragHi',RB:'check'},reads:['H','Y','RB'],readStart:1.05,
    tip:'Mesh runs two shallow crossers that rub past each other. It\'s a safe, short completion against anything, and rarely more. Rally and tackle. <b>Cover 3/4</b> limit it best.'},
  smash:{name:'Smash',type:'pass',forms:['spread','bunch','heavy','empty'],tags:[],beats:['c0','c1'],
    routes:{X:'hitch',Z:'hitch',H:'corner',Y:'sit',RB:'check'},reads:['H','X','Y','Z','RB'],readStart:1.15,
    tip:'Smash is a hitch outside and a corner route from the slot. Man defenders lose the slot when he breaks to the corner. Zone keeps a defender over the top and holds it to short gains, especially <b>Cover 3/4</b>.'},
  verts:{name:'Four Verticals',type:'pass',forms:['spread','trips','empty','heavy'],tags:['deep'],beats:['c0','c1','c2','c3'],
    routes:{X:'go',Z:'go',H:'seam',Y:'seam',RB:'check'},reads:['H','Y','Z','X','RB'],readStart:1.8,
    tip:'Four Verticals sends four receivers deep. <b>Cover 4</b> has a deep defender for each one. Cover 0 has none, and that\'s a touchdown waiting to happen.'},
  flood:{name:'Flood',type:'pass',forms:['trips'],tags:['deep'],beats:['c1','c2','c3'],
    routes:{X:'dig',Z:'go',Y:'deepout',H:'flat',RB:'block'},reads:['Y','H','X'],readStart:1.6,
    tip:'Flood stacks three levels on one sideline to overload a zone. <b>Quarters</b> matches it, and a <b>Cover 0</b> blitz gets home before the deep routes develop.'},
  slants:{name:'Quick Slants',type:'pass',forms:['spread','trips','empty'],tags:['quick'],beats:['c0'],
    routes:{X:'slant',Z:'slant',H:'slant',Y:'slant',RB:'block'},reads:['Z','X','H','Y'],readStart:0.7,
    tip:'Slants come out before any blitz gets home, so there\'s no easy answer. Defenders sitting in the windows, like <b>Cover 4</b> and tight <b>Cover 1</b>, contest them best.'},
  curlflat:{name:'Curl-Flat',type:'pass',forms:['spread','bunch','empty','trips','heavy'],tags:[],beats:['c3','c4'],
    routes:{X:'curl',Z:'curl',H:'flat',Y:'sit',RB:'swing'},reads:['X','H','Z','Y','RB'],readStart:1.3,
    tip:'Curl-Flat stretches one underneath defender between two routes. Tight <b>man coverage</b> (Cover 0/1) sits on both. Cover 3 and Cover 4 give up the flat.'},
  stick:{name:'Stick',type:'pass',forms:['trips','spread','bunch','heavy','empty'],tags:['quick'],beats:['c0','c3','c4'],
    routes:{X:'slant',Z:'go',Y:'stick',H:'flat',RB:'check'},reads:['Y','H','X','RB'],readStart:0.85,
    tip:'Stick puts a quick sit route and a flat on the same defender. Soft zones (<b>Cover 3/4</b>) give it up every time. Tight man coverage or flat-squatting <b>Cover 2</b> corners take it away.'},
  dagger:{name:'Dagger',type:'pass',forms:['spread','trips','empty','heavy'],tags:['deep'],beats:['c1','c3'],
    routes:{X:'dig',Z:'go',H:'seam',Y:'curl',RB:'check'},reads:['X','H','Y','RB'],readStart:1.6,
    tip:'Dagger clears the seam to pull the safety, then throws the deep dig behind the linebackers. It carves up <b>zone</b>. Man coverage and a blitz don\'t give it time.'},
  ycross:{name:'Y-Cross',type:'pass',forms:['spread','heavy'],tags:['deep'],beats:['c2','c3'],
    routes:{X:'post',Z:'curl',Y:'cross',F:'flatPA',H:'flat',RB:'check'},reads:['Y','X','H','F','RB'],readStart:1.7,
    tip:'Y-Cross drags the tight end across the field at 15 yards, behind the linebackers and under the safeties. A single high safety (<b>Cover 1/3</b>) struggles. Two-high shells squeeze it.'},
  screen:{name:'RB Screen',type:'pass',forms:['spread','trips','bunch','heavy'],tags:['screen'],beats:['c0'],
    routes:{X:'go',Z:'go',H:'go',Y:'block',RB:'screen'},reads:['RB'],readStart:1.0,
    tip:'Screens let the rush in on purpose and dump it behind them. Blitzing (<b>Cover 0</b>) plays right into it. Zones keep eyes on the back.'},
  pa:{name:'Play-Action Post-Dig',type:'pass',forms:['heavy'],tags:['deep'],pa:true,beats:['c0','c1'],
    routes:{X:'post',Z:'dig',Y:'dragLo',F:'flatPA',RB:'block'},reads:['X','Z','Y','F'],readStart:2.0,
    tip:'Play-action freezes the second level, then shoots a post behind it. A blitz or single-high man gets burned deep. Two-high shells (<b>Cover 2/4</b>) keep a lid on it.'},
  iz:{name:'Inside Zone',type:'run',forms:['heavy','spread','trips'],tags:['run'],hole:0.8,beats:['c2','c4'],
    tip:'Runs attack light boxes. <b>Cover 0</b> and <b>Cover 1</b> put an extra defender near the line. Two-high shells (Cover 2/4) leave fewer to fill the gaps.'},
  oz:{name:'Outside Zone',type:'run',forms:['heavy','bunch'],tags:['run'],hole:5.5,beats:['c1','c2','c4'],
    tip:'Outside zone stretches the edge. A loaded box (<b>Cover 0/1</b>) gets more bodies to the ball. Cover 2 is lightest on the edge.'},
  power:{name:'Power',type:'run',forms:['heavy'],tags:['run'],hole:2.4,beats:['c2','c4'],runBonus:{c0:-1,c1:0.5,c2:1,c3:0.5,c4:1},
    tip:'Power pulls a guard to add a blocker at the point of attack. It wins against a normal box. Only an all-out <b>Cover 0</b> blitz outnumbers it.'},
  draw:{name:'RB Draw',type:'run',forms:['spread','empty','trips'],tags:['run','draw'],hole:0.5,beats:['c2','c4'],runBonus:{c0:-2.5,c1:-0.5,c2:2,c3:2,c4:2.5},delay:0.65,
    tip:'The draw shows pass, lets linebackers drop into zones, then hands it off behind them. <b>Man coverage</b> keeps defenders facing the backfield. A <b>Cover 0</b> blitz runs straight into the mesh point.'},
};

const COVS = {
  c0:{name:'C0',full:'Cover 0',sub:'Blitz',desc:'<b>Cover 0:</b> six rushers, man coverage everywhere, nobody deep. You get home fast or you give up a touchdown.'},
  c1:{name:'C1',full:'Cover 1',sub:'Man + FS',desc:'<b>Cover 1:</b> man coverage with one deep middle safety and a robber. Strong against the run, vulnerable to picks and crossers.'},
  c2:{name:'C2',full:'Cover 2',sub:'2 deep',desc:'<b>Cover 2:</b> two deep halves, five underneath, corners squatting in the flats. Soft between the corner and the safety.'},
  c3:{name:'C3',full:'Cover 3',sub:'3 deep',desc:'<b>Cover 3:</b> three deep thirds, four underneath. Solid all-around, stressed by four verticals and floods.'},
  c4:{name:'C4',full:'Cover 4',sub:'Quarters',desc:'<b>Cover 4:</b> four deep quarters, three underneath. Kills deep shots, gives up the flats and the run.'},
};
const COV_IDS=['c0','c1','c2','c3','c4'];

const DEF_NAMES={M:'Mike linebacker',W:'Will linebacker',NB:'nickel corner',CBL:'left corner',CBR:'right corner',SS:'strong safety',FS:'free safety'};
const REC_NAMES={X:'the X receiver',Z:'the Z receiver',H:'the slot',Y:'the tight end',F:'the second tight end',RB:'the running back'};
function recName(r){ if(!r) return 'the receiver'; if(r.id==='Y'&&r.pos==='WR') return 'the slot'; return REC_NAMES[r.id]||r.id; }

/* ============================== real NFL data (2025 season, see data/build_tendencies.py) ============================== */
const TEAM_NAMES={ARI:'Arizona Cardinals',ATL:'Atlanta Falcons',BAL:'Baltimore Ravens',BUF:'Buffalo Bills',CAR:'Carolina Panthers',CHI:'Chicago Bears',CIN:'Cincinnati Bengals',CLE:'Cleveland Browns',DAL:'Dallas Cowboys',DEN:'Denver Broncos',DET:'Detroit Lions',GB:'Green Bay Packers',HOU:'Houston Texans',IND:'Indianapolis Colts',JAX:'Jacksonville Jaguars',KC:'Kansas City Chiefs',LA:'Los Angeles Rams',LAC:'Los Angeles Chargers',LV:'Las Vegas Raiders',MIA:'Miami Dolphins',MIN:'Minnesota Vikings',NE:'New England Patriots',NO:'New Orleans Saints',NYG:'New York Giants',NYJ:'New York Jets',PHI:'Philadelphia Eagles',PIT:'Pittsburgh Steelers',SEA:'Seattle Seahawks',SF:'San Francisco 49ers',TB:'Tampa Bay Buccaneers',TEN:'Tennessee Titans',WAS:'Washington Commanders'};
const FORM_GROUP={spread:'spread',trips:'spread',bunch:'spread',heavy:'heavy',empty:'empty'};
const GROUP_LABEL={spread:'11 personnel',heavy:'heavy personnel',empty:'empty'};
const FORM_SHARE={spread:0.5,trips:0.35,bunch:0.15,heavy:1,empty:1};
const COV_BOX={c0:'loaded',c1:'loaded',c2:'light',c3:'normal',c4:'light'};
let NFL=null;
function setNFL(d){ NFL=d; NFL.teamIds=Object.keys(d.teams).sort(); return NFL; }
function nflBucket(sit){ const d=sit.dist<=3?0:sit.dist<=7?1:2; return (sit.down-1)*6+d*2+(sit.ytg<=20?1:0); }
function vecAdd(a,b,k){ for(let i=0;i<a.length;i++) a[i]+=b[i]*k; }
function norm(v){ const s=v.reduce((a,b)=>a+b,0); return s? v.map(x=>x/s) : v.slice(); }
// a team's real play mix for this formation group and situation, smoothed toward the
// same team's mix at that distance (any down) and toward the league
function realWeights(team, formId, sit){
  const g=FORM_GROUP[formId], b=nflBucket(sit), T=NFL.teams[team], C=NFL.concepts, Z=()=>new Array(C.length).fill(0);
  const tb=(T.c[g][b]||Z()), tdc=Z(), lb=(NFL.league[g][b]||Z());
  for(let dn=0;dn<4;dn++){ const v=T.c[g][dn*6+(b%6)]; if(v) vecAdd(tdc,v,1); }
  const w=tb.slice(); vecAdd(w,norm(tdc),3); vecAdd(w,norm(lb),1.5);
  const out={}; C.forEach((c,i)=>{ if(PLAYS[c]&&PLAYS[c].forms.includes(formId)) out[c]=w[i]+0.02; });
  return {w:out, n:tb.reduce((a,x)=>a+x,0)};
}
function realFormWeights(team,sit){
  const T=NFL.teams[team], b=nflBucket(sit); const gv=(T.g[b]||[0,0,0]).slice();
  for(let dn=0;dn<4;dn++){ const v=T.g[dn*6+(b%6)]; if(v) vecAdd(gv,norm(v),2); }
  const gp=norm(gv.map(x=>x+0.05)); const out={};
  for(const f in FORM_GROUP) out[f]=gp[NFL.groups.indexOf(FORM_GROUP[f])]*FORM_SHARE[f];
  return out;
}
function teamOrder(){ const ids=NFL.teamIds.slice(); const rng=mulberry32(20250917); for(let i=ids.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];} return ids; }
function dailyTeam(dayNo){ const o=teamOrder(); return o[(((dayNo-1)%o.length)+o.length)%o.length]; }
function poolSnap(team,row,seed){ const [,down,dist,ytg,q,clock,lead,week,opp,formId,playId]=row; return {sit:{down,dist,ytg,q,clock,lead},formId,playId,seed:seed>>>0,team,real:{week,opp}}; }
function genDailyReal(dayNo,seed){
  const team=dailyTeam(dayNo), pool=NFL.teams[team].pool, kinds=['first','second','long','short','red'];
  // real situations from that team's 2025 season; leans to their pass plays,
  // since a run gives the defender less to do, but keeps their runs in the mix
  const rng=mulberry32(seed^0x51ed270b);
  return kinds.map((k,i)=>{ let rows=pool.filter(r=>r[0]===k); if(!rows.length) rows=pool;
    const passes=rows.filter(r=>PLAYS[r[10]].type==='pass');
    if(passes.length && rng()<0.65) rows=passes;
    return poolSnap(team,rows[Math.floor(rng()*rows.length)],seed+i*977); });
}
function randomRealSnap(seed){ const rng=mulberry32(seed); const team=NFL.teamIds[Math.floor(rng()*NFL.teamIds.length)]; const pool=NFL.teams[team].pool; return poolSnap(team,pool[Math.floor(rng()*pool.length)],seed); }
// how much better (+) or worse (-) this concept did against this coverage than against all coverages, as a fraction
function realEdge(playId,covId){
  if(!NFL||!covId) return 0;
  if(PLAYS[playId]&&PLAYS[playId].type==='run'){ const v=NFL.box[playId]; const r=v&&v[COV_BOX[covId]]; if(!r) return 0; let n=0,sm=0; for(const k in v){n+=v[k][0];sm+=v[k][0]*v[k][1];} return (r[1]-sm/n)/100; }
  const v=NFL.vs[playId]; const r=v&&v[covId]; if(!r) return 0; let n=0,sm=0; for(const k in v){n+=v[k][0];sm+=v[k][0]*v[k][1];} return (r[1]-sm/n)/100;
}
function realStat(playId,covId){
  if(!NFL||!covId) return null;
  const run=PLAYS[playId].type==='run', v=run?NFL.box[playId]:NFL.vs[playId]; if(!v) return null;
  const key=run?COV_BOX[covId]:covId, r=v[key]; if(!r) return null;
  let n=0,sm=0,y=0; for(const k in v){n+=v[k][0];sm+=v[k][0]*v[k][1];y+=v[k][0]*v[k][2];}
  return {run,key,n:r[0],succ:r[1],ypp:r[2],allSucc:Math.round(sm/n),allYpp:Math.round(y/n*10)/10,allN:n};
}

/* ============================== situations ============================== */
function formWeights(sit){
  if(sit.dist<=3) return {heavy:3,spread:1,bunch:1,trips:0.7,empty:0.4};
  if(sit.dist>=8) return {empty:1.6,trips:1.6,spread:1.4,bunch:1,heavy:0.3};
  return {spread:1.6,trips:1.2,bunch:1,heavy:1,empty:0.6};
}
// each offense has its own taste: a few favorite concepts, a few it rarely calls
function offenseBias(seed){ const rng=mulberry32(seed^0x5bd1e995); const b={}; for(const id in PLAYS) b[id]=Math.round(Math.exp(gauss(rng)*0.85)*100)/100; return b; }
function playWeights(formId, sit, adapt, bias, team){
  const out={}; const short=sit.dist<=3, long=sit.dist>=8;
  const real = team&&NFL&&NFL.teams[team] ? realWeights(team,formId,sit).w : null;
  for(const id in PLAYS){const p=PLAYS[id]; if(!p.forms.includes(formId)) continue;
    const tg=p.tags; let w=1;
    if(real){ w=real[id]||0.02; }
    else {
      if(tg.includes('run')) w = short?3.2:long?0.35:1.3;
      if(tg.includes('draw')) w *= long?2.2:0.6;
      if(tg.includes('quick')) w *= short?1.6:long?0.7:1.2;
      if(tg.includes('deep')) w *= short?0.5:long?2.2:1;
      if(tg.includes('screen')) w *= long?1.4:0.7;
      if(sit.down===1 && tg.includes('run')) w*=1.4;
      if(sit.ytg<=12 && tg.includes('deep')) w*=0.6;
      if(bias && bias[id]) w*=bias[id];
    }
    // adaptive coordinator: lean toward plays that beat what you've been calling
    if(adapt && adapt.calls.length){
      const recent=adapt.calls.slice(-6);
      const share=recent.filter(c=>p.beats.includes(c)).length/recent.length;
      w *= 1+adapt.level*share*2;
    }
    out[id]=w;}
  let tot=0; for(const k in out) tot+=out[k]; for(const k in out) out[k]/=tot;
  return out;
}
function makeSit(rng, kind){
  let down, d, ytg;
  if(kind==='first'){down=1;d=10;ytg=Math.round(55+rng()*20)}
  else if(kind==='second'){down=2;d=Math.round(4+rng()*6);ytg=Math.round(40+rng()*25)}
  else if(kind==='long'){down=3;d=Math.round(8+rng()*6);ytg=Math.round(35+rng()*35)}
  else if(kind==='short'){down=rng()<0.65?3:4;d=Math.round(1+rng()*2);ytg=Math.round(30+rng()*30)}
  else {down=1+Math.floor(rng()*3);ytg=Math.round(9+rng()*9);d=down===1?10:Math.round(3+rng()*6)}
  d=Math.min(d,ytg);
  const q=1+Math.floor(rng()*4), clock=Math.floor(rng()*900);
  const lead=[-7,-3,0,3,7,10,-10][Math.floor(rng()*7)];
  return {down,dist:d,ytg,q,clock,lead};
}
function makeSnap(seed, kind, bias){
  const rng=mulberry32(seed);
  const sit=makeSit(rng,kind);
  bias=bias||offenseBias(seed);
  const formId=pickW(rng,formWeights(sit));
  const playId=pickW(rng,playWeights(formId,sit,null,bias));
  return {sit,formId,playId,seed:(seed*31+7)>>>0,bias};
}
function genDaily(seed){
  const kinds=['first','second','long','short','red'];
  const bias=offenseBias(seed);
  return kinds.map((k,i)=>makeSnap((seed+i*977)>>>0,k,bias));
}

/* ============================== drive mode ============================== */
function driveStart(seed,team){ if(!team&&NFL) team=NFL.teamIds[seed%NFL.teamIds.length]; const st={seed,team:team||null,bias:offenseBias(seed),drive:0,held:0,fgs:0,pts:0,ints:0,sacks:0,score:0,snapN:0,calls:[],over:false}; driveNext(st); return st; }
function driveNext(st){
  st.drive++; st.ytg=Math.max(40,75-5*(st.drive-1)); st.down=1; st.dist=10; st.driveSnaps=0;
  st.level=Math.min(2.2,0.3+0.3*(st.drive-1));
}
function driveSnap(st){
  const rng=mulberry32((st.seed+st.snapN*7919)>>>0); st.snapN++;
  const q=Math.min(4,1+Math.floor((st.drive-1)/2));
  const sit={down:st.down,dist:Math.min(st.dist,st.ytg),ytg:st.ytg,q,clock:Math.max(15,880-((st.snapN*37)%860)),lead:0,drive:true};
  const real=st.team&&NFL&&NFL.teams[st.team];
  const formId=pickW(rng,real?realFormWeights(st.team,sit):formWeights(sit));
  const playId=pickW(rng,playWeights(formId,sit,{calls:st.calls,level:st.level},st.bias,real?st.team:null));
  return {sit,formId,playId,seed:(st.seed*31+st.snapN*104729)>>>0,bias:st.bias,team:real?st.team:null};
}
// apply a snap result; returns {event, text, driveOver}
function driveAdvance(st,res,score,rng){
  st.score+=score; st.driveSnaps++;
  if(res.kind==='sack') st.sacks++;
  if(res.kind==='int'){ st.ints++; st.held++; return {event:'int',text:'Interception. Drive over.',driveOver:true}; }
  if(res.td){ st.pts+=7; st.over=true; return {event:'td',text:'Touchdown. Your run is over.',driveOver:true}; }
  const g = (res.kind==='catch'||res.kind==='run'||res.kind==='sack') ? res.yards : 0;
  st.ytg=Math.min(99,st.ytg-g);
  if(g>=st.dist){ st.down=1; st.dist=Math.min(10,st.ytg); return {event:'first',text:'First down.',driveOver:false}; }
  if(st.down===4){ st.held++; return {event:'downs',text:'Turnover on downs. Drive over.',driveOver:true}; }
  st.down++; st.dist-=g;
  if(st.down<4) return {event:'next',text:'',driveOver:false};
  // 4th down: the offense decides
  const goLimit = st.drive>=4 ? 3 : 2;
  const kick=st.ytg+17;
  if(st.dist<=1 || (st.dist<=goLimit && st.ytg<=65)) return {event:'goforit',text:`They're going for it on 4th & ${st.dist}.`,driveOver:false};
  if(kick<=55){
    const p = kick<=35?0.95:kick<=45?0.85:kick<=50?0.72:0.55;
    st.held++;
    if(rng()<p){ st.pts+=3; st.fgs++; return {event:'fg',text:`${kick}-yard field goal is good. Held to three.`,driveOver:true}; }
    return {event:'fgmiss',text:`${kick}-yard field goal is no good!`,driveOver:true};
  }
  st.held++;
  return {event:'punt',text:'Punt. Drive over.',driveOver:true};
}

/* ============================== world setup ============================== */
function buildPath(r, wps, endY){
  const side = r.x0 < C-0.1 ? -1 : 1;
  const pts=[[r.x0,r.y0]];
  for(const [o,u] of wps) pts.push([clamp(r.x0+side*o,0.8,W-0.8), Math.min(r.y0+u,endY)]);
  return withLens(pts);
}
function withLens(pts){
  const lens=[0];
  for(let i=1;i<pts.length;i++) lens.push(lens[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
  return {pts,lens};
}
function posAt(r,t){
  if(!r.path) return {x:r.x0,y:r.y0};
  const tt=t-r.start; const {pts,lens}=r.path;
  if(tt<=0) return {x:pts[0][0],y:pts[0][1]};
  const d=tt*r.speed;
  for(let i=1;i<pts.length;i++){
    if(d<=lens[i]){const f=(d-lens[i-1])/((lens[i]-lens[i-1])||1);
      return {x:pts[i-1][0]+(pts[i][0]-pts[i-1][0])*f,y:pts[i-1][1]+(pts[i][1]-pts[i-1][1])*f};}
  }
  const l=pts[pts.length-1]; return {x:l[0],y:l[1]};
}

function zone(xa,xb,y0,y1,lx,ly,deep){return {x0:Math.min(xa,xb),x1:Math.max(xa,xb),y0,y1,lx,ly,deep:!!deep}}

function makeWorld(snap, covId, youId){
  const {sit,formId,playId}=snap;
  const F=FORMS[formId], P=PLAYS[playId];
  const rng=mulberry32(snap.seed ^ hashStr(covId||'x'));
  const endY=sit.ytg+9.5;
  const w={snap,sit,formId,playId,covId,F,P,rng,t:0,phase:'pre',endY,result:null,ball:null,carrier:null,
           readIdx:0,nextRead:P.readStart||0,thrown:false,eyes:null,youId:youId||'FS'};
  w.recs=F.players.map(p=>{
    const r={id:p.id,pos:p.pos,x0:p.x,y0:p.y,x:p.x,y:p.y,vx:0,vy:0,speed:SP[p.pos],start:0,path:null,mode:'route',route:null};
    let rn;
    if(P.type==='run') rn = p.id==='RB' ? 'RUN' : 'block';
    else { rn = P.routes[p.id]; if(rn===undefined && p.id==='F') rn=P.routes.H; if(rn===undefined) rn='block'; }
    r.route=rn;
    if(rn==='block'){ r.mode='block'; }
    else if(rn!=='RUN'){ r.path=buildPath(r,ROUTES[rn],endY); if(P.pa && p.id!=='RB') r.start=0.3; }
    return r;
  });
  w.byId={}; for(const r of w.recs) w.byId[r.id]=r;
  w.ol=[-4.4,-2.2,0,2.2,4.4].map(dx=>({x:C+dx,y:-0.7,x0:C+dx,y0:-0.7,vx:0,vy:0}));
  w.qb={x:C,y:F.qbY,x0:C,y0:F.qbY,vx:0,vy:0};
  let L=0,R=0; for(const r of w.recs){ if(r.y0<-3) continue; if(r.x0<C)L++; else R++; }
  w.strong = R>=L?1:-1;
  buildDefense(w, covId||'neutral');
  const blockers=5+w.recs.filter(r=>r.mode==='block').length;
  const rushers=w.defs.filter(d=>d.role.type==='rush').length;
  w.blockers=blockers; w.rushers=rushers;
  w.sackTime = rushers>blockers ? 1.75+rng()*0.25 : 2.75+0.45*(blockers-rushers)+rng()*0.6;
  if(P.pa) w.sackTime+=0.5;
  if(P.type==='run'){
    const side = rng()<0.6 ? w.strong : -w.strong;
    const rb=w.byId.RB;
    const box=w.defs.filter(d=>d.y<=8.5 && Math.abs(d.x-C)<=9.5).length;
    const tes=w.recs.filter(r=>r.pos==='TE' && Math.abs(r.x0-C)<7).length;
    const runBlockers=5+tes;
    let g=3.4+2.1*(runBlockers+1-box)+gauss(rng)*2.8+((P.runBonus&&covId&&P.runBonus[covId])||0)+realEdge(playId,covId)*15;
    if(rng()< (box<=6?0.12:0.06)) g+=12+rng()*25;
    if(rng()<0.1) g=-1-rng()*2.5;
    g=Math.round(clamp(g,-3.5,sit.ytg+0.5)*2)/2;
    w.run={side,g,box,runBlockers};
    const hx=C+side*P.hole;
    rb.path=withLens([[rb.x0,rb.y0],[C+side*1,w.qb.y0-0.3],[hx,-0.3],[hx+side*1.5,Math.min(g, endY)]]);
    rb.start=P.delay||0.15; rb.speed=6.8; rb.mode='run';
  }
  return w;
}

function buildDefense(w, cov){
  const s=w.strong, recs=w.recs;
  const D=(id,pos,x,y)=>({id,pos,x,y,x0:x,y0:y,vx:0,vy:0,speed:SP[pos],role:{type:'rush'},you:false,lag:0.22,cush:0,ctrl:null});
  const field=recs.filter(r=>r.y0>-3);
  const sorted=[...field].sort((a,b)=>a.x0-b.x0);
  const outL=sorted[0].x0<C?sorted[0]:null, outR=sorted[sorted.length-1].x0>C?sorted[sorted.length-1]:null;
  const others=field.filter(r=>r!==outL&&r!==outR).sort((a,b)=>Math.abs(b.x0-C)-Math.abs(a.x0-C));
  const backs=recs.filter(r=>r.y0<=-3);
  const slotStrong=others.find(r=>Math.sign(r.x0-C)===s);
  const nbX = slotStrong ? slotStrong.x0 : C+s*9;
  const defs={
    DE1:D('DE1','DL',C-4.8,0.9), DT1:D('DT1','DL',C-1.6,0.9), DT2:D('DT2','DL',C+1.6,0.9), DE2:D('DE2','DL',C+4.8,0.9),
    M:D('M','LB',C-s*2.5,5), W:D('W','LB',C+s*2.5,5),
    NB:D('NB','NB',nbX,5), CBL:D('CBL','CB',outL?outL.x0:C-18,6.5), CBR:D('CBR','CB',outR?outR.x0:C+18,6.5),
    SS:D('SS','S',C-11,12.5), FS:D('FS','S',C+11,12.5),
  };
  const you=defs[w.youId]&&defs[w.youId].pos!=='DL'?defs[w.youId]:defs.FS;
  you.you=true; you.speed+=YOU_BOOST; w.youId=you.id;
  const set=(d,x,y)=>{d.x=d.x0=x;d.y=d.y0=y};
  const zr=(d,z)=>{d.role={type:'zone',z}};
  if(cov==='neutral'){ w.defs=Object.values(defs); for(const d of w.defs){ d.role={type:'none'}; d.sx=d.x; d.sy=d.y; } return; }
  if(cov==='c2'){
    set(defs.CBL,defs.CBL.x,4.5); set(defs.CBR,defs.CBR.x,4.5);
    set(defs.SS,C-9,13); set(defs.FS,C+9,13);
    zr(defs.SS,zone(0,C+2,9,99,C-10,17,1)); zr(defs.FS,zone(C-2,W,9,99,C+10,17,1));
    zr(defs.CBL,zone(0,C-13,-2,12,C-19,4)); zr(defs.CBR,zone(C+13,W,-2,12,C+19,4));
    zr(defs.NB,zone(C+s*4,C+s*17,-2,15,C+s*10,9)); zr(defs.W,zone(C-s*4,C-s*17,-2,15,C-s*10,9));
    zr(defs.M,zone(C-7,C+7,-2,24,C,13)); set(defs.W,C-s*4,5); set(defs.M,C,5.5);
  } else if(cov==='c3'){
    set(defs.CBL,defs.CBL.x,7); set(defs.CBR,defs.CBR.x,7);
    set(defs.FS,C,14); set(defs.SS,C-s*8,7.5);
    zr(defs.CBL,zone(0,C-8,7,99,C-17,16,1)); zr(defs.CBR,zone(C+8,W,7,99,C+17,16,1));
    zr(defs.FS,zone(C-10,C+10,8,99,C,18,1));
    zr(defs.NB,zone(C+s*8,C+s*26.6,-2,13,C+s*14,7)); zr(defs.SS,zone(C-s*8,C-s*26.6,-2,13,C-s*14,7));
    zr(defs.W,zone(C,C+s*12,-2,14,C+s*5,8)); zr(defs.M,zone(C+s*1,C-s*12,-2,14,C-s*5,8));
  } else if(cov==='c4'){
    set(defs.CBL,defs.CBL.x,7); set(defs.CBR,defs.CBR.x,7);
    set(defs.SS,C-8,10); set(defs.FS,C+8,10);
    zr(defs.CBL,zone(0,C-11,6,99,C-18,15,1)); zr(defs.SS,zone(C-15,C+1,6,99,C-7,15,1));
    zr(defs.FS,zone(C-1,C+15,6,99,C+7,15,1)); zr(defs.CBR,zone(C+11,W,6,99,C+18,15,1));
    zr(defs.NB,zone(C+s*10,C+s*26.6,-2,10,C+s*15,5));
    zr(defs.W,zone(C,C+s*12,-2,13,C+s*5,7)); zr(defs.M,zone(C+s*1,C-s*15,-2,13,C-s*6,7));
  } else { // man: c1 / c0
    const pool = cov==='c1' ? [defs.NB,defs.SS,defs.W,defs.M] : [defs.NB,defs.SS,defs.FS,defs.W,defs.M];
    const assign=(d,r,cush)=>{
      d.role={type:'man',r}; d.cush=cush;
      const inside=r.x0<C?1:-1;
      set(d, r.x0+inside*0.8, r.y0<-3 ? 4.5 : (r.y0+cush+1.2));
      if(d.pos==='LB'){d.lag=0.34}
    };
    const press = cov==='c0' ? 1.2 : 3.5;
    if(outL) assign(defs.CBL,outL,press); else set(defs.CBL,C-17,7);
    if(outR) assign(defs.CBR,outR,press); else set(defs.CBR,C+17,7);
    const targets=[...others,...backs];
    const used=new Set();
    for(const cb of [defs.CBL,defs.CBR]){ if(cb.role.type==='man') continue; const side=cb===defs.CBL?-1:1;
      const r=targets.find(t=>!used.has(t)&&Math.sign(t.x0-C)===side&&t.y0>-3); if(r){used.add(r);assign(cb,r,press)} }
    for(const r of targets){ if(used.has(r)) continue;
      const d = r.y0<=-3 ? (pool.find(p=>p.role.type==='rush'&&p.pos==='LB')||pool.find(p=>p.role.type==='rush'))
                         : (pool.find(p=>p.role.type==='rush'&&p.pos!=='LB')||pool.find(p=>p.role.type==='rush'));
      if(!d) break; used.add(r); assign(d,r,press+0.5);
    }
    if(cov==='c1'){
      set(defs.FS,C,15); zr(defs.FS,zone(C-13,C+13,9,99,C,17,1));
      for(const d of pool){ if(d.role.type==='rush'){ zr(d,zone(C-9,C+9,-2,12,C,7)); set(d,C+(d.id==='M'?-2:2),5); } }
    } else {
      for(const d of pool){ if(d.role.type==='rush'){ set(d,C+(d.id==='M'?-1.5:1.5),2.2); } }
    }
    if(cov==='c0' && w.playId==='screen') for(const d of pool) if(d.role.type==='man'&&d.role.r.id==='RB') d.role={type:'rush'};
    for(const d of [defs.CBL,defs.CBR,...pool]) if(d.role.type==='man' && d.role.r.mode==='block'){
      if(cov==='c1' && d.pos!=='CB') { zr(d,zone(C-9,C+9,-2,12,C,7)); } else d.role={type:'rush'};
    }
  }
  w.defs=Object.values(defs);
  for(const d of w.defs){ d.sx=d.x; d.sy=d.y; }
  if(w.P.pa) for(const d of w.defs){ if(d.role.type==='zone'&&!d.role.z.deep) d.freeze=0.85; if(d.role.type==='man') d.lag+=0.2; }
}

// plain-English description of what the player's defender is doing on this call
function youJob(w){
  const d=w.defs.find(x=>x.you); if(!d||!w.covId) return '';
  const who=DEF_NAMES[d.id]||d.id; const r=d.role;
  if(r.type==='man') return `You're the ${who}: man coverage on ${recName(r.r)}.`;
  if(r.type==='rush') return `You're the ${who}: you're blitzing the quarterback.`;
  if(r.type==='zone'){
    const z=r.z;
    if(z.deep){ const wd=z.x1-z.x0; const part = wd>36?'the deep middle':wd>22?'a deep half':wd>17?'a deep third':'a deep quarter'; return `You're the ${who}: you have ${part}. Nothing gets behind you.`; }
    const mid=(z.x0+z.x1)/2; const part = z.y1>=20?'the deep middle hole (Tampa)':Math.abs(mid-C)<4?'the middle hook':Math.abs(mid-C)>14?'the flat':'the hook-curl';
    return `You're the ${who}: you have ${part} zone underneath.`;
  }
  return '';
}

/* ============================== simulation ============================== */
function steer(d,tx,ty,sp,dt,k=9){
  const dx=tx-d.x, dy=ty-d.y, dd=Math.hypot(dx,dy);
  const want=Math.min(sp,dd*5);
  const dvx=dd>1e-6?dx/dd*want:0, dvy=dd>1e-6?dy/dd*want:0;
  const a=Math.min(1,dt*k);
  d.vx+=(dvx-d.vx)*a; d.vy+=(dvy-d.vy)*a;
  const v=Math.hypot(d.vx,d.vy); if(v>sp){d.vx*=sp/v;d.vy*=sp/v}
  d.x+=d.vx*dt; d.y+=d.vy*dt;
}
function recVel(r,t){const a=posAt(r,t),b=posAt(r,t+0.05);return {x:(b.x-a.x)/0.05,y:(b.y-a.y)/0.05}}
function inZone(p,z,pad){return p.x>=z.x0-pad&&p.x<=z.x1+pad&&p.y>=z.y0-pad&&p.y<=z.y1+pad}

function defTarget(w,d,t){
  const role=d.role;
  if(role.type==='man'){
    const r=role.r;
    if(r.mode!=='route') return {x:w.qb.x,y:w.qb.y+1};
    const p0=posAt(r,t-d.lag), v0=recVel(r,t-d.lag-0.05);
    const p={x:p0.x+v0.x*d.lag*0.9,y:p0.y+v0.y*d.lag*0.9};
    const cush=Math.max(0,d.cush-t*2.2);
    const inside=r.x0<C?1:-1;
    return {x:p.x+inside*0.6,y:p.y+cush};
  }
  if(role.type==='zone'){
    const z=role.z;
    if(d.freeze && t<d.freeze) return {x:d.sx,y:d.sy-1.2};
    if(t<0.25) return {x:d.x,y:d.y};
    const lagZ = z.deep ? 0.45 : 0.2;
    let best=null,bs=-1e9;
    for(const r of w.recs){ if(r.mode!=='route') continue; const p=posAt(r,t-lagZ);
      if(!inZone(p,z,1.5)) continue;
      let sc = z.deep ? p.y : -Math.hypot(p.x-d.x,p.y-d.y);
      if(d.zt===r) sc+=2;
      if(sc>bs){bs=sc;best=r}}
    d.zt=best;
    if(!best) return {x:z.lx,y:Math.min(z.ly,w.endY-1)};
    const p=posAt(best,t-lagZ);
    if(z.deep){
      let second=null; for(const r of w.recs){ if(r===best||r.mode!=='route') continue; const q=posAt(r,t-lagZ); if(inZone(q,z,1.5)&&q.y>8&&(!second||q.y>second.y)) second=q; }
      if(second&&p.y>8) return {x:clamp((p.x+second.x)/2,z.x0,z.x1),y:Math.min(Math.max(Math.max(p.y,second.y)+5,z.ly*0.85),w.endY-0.5)};
      const v=recVel(best,t-lagZ);
      return {x:clamp(p.x+v.x*0.3,z.x0,z.x1),y:Math.min(Math.max(p.y+3+Math.max(0,v.y)*0.45,z.ly*0.85),w.endY-0.5)};
    }
    const v=recVel(best,t-lagZ);
    return {x:clamp(p.x+v.x*0.3,z.x0,z.x1),y:clamp(p.y+0.6,z.y0,z.y1)};
  }
  if(role.type==='rush'){
    const f=clamp(t/w.sackTime,0,1);
    return {x:d.sx+(w.qb.x-d.sx)*f,y:d.sy+(w.qb.y+0.6-d.sy)*f};
  }
  return {x:d.x,y:d.y};
}

function youTarget(w,d,t){
  const c=d.ctrl;
  if(c.type==='pt') return {x:c.x,y:c.y};
  const r=c.r;
  if(r===w.carrier||r.mode==='run') return {x:r.x+r.vx*0.25,y:r.y+r.vy*0.25};
  if(r.mode!=='route') return {x:r.x,y:r.y};
  const p=posAt(r,t+0.35); return {x:p.x,y:p.y};
}

function step(w,dt){
  if(w.phase==='pre'||w.phase==='done') return;
  w.t+=dt; const t=w.t, P=w.P;
  for(const r of w.recs){
    if(r===w.carrier) continue;
    if(r.mode==='route'||r.mode==='run'){ const p=posAt(r,t); r.vx=(p.x-r.x)/dt; r.vy=(p.y-r.y)/dt; r.x=p.x; r.y=p.y; }
    else if(r.mode==='block'){ steer(r,r.x0,r.y0-(r.pos==='RB'?0:0.6),3,dt); }
  }
  if(P.type==='pass'&&!w.thrown){
    if(P.pa){ if(t<0.6) steer(w.qb,C+0.8,w.qb.y0-0.5,3,dt); else steer(w.qb,C,w.qb.y0-2.5,4,dt); }
    else steer(w.qb,C,w.qb.y0-1.6,4,dt);
  } else if(P.type==='run'){
    if(P.delay) steer(w.qb,C,w.qb.y0-1.4,3,dt); else steer(w.qb,C-(w.run.side)*1.5,w.qb.y0-1,3,dt);
  }
  for(const o of w.ol) steer(o,o.x0,o.y0-(P.type==='pass'||P.delay&&t<P.delay?1.2:-0.8),2.5,dt);

  if(P.type==='run') stepRun(w,dt);
  else if(w.phase==='live') stepPass(w,dt);
  else if(w.phase==='air') stepAir(w,dt);
  else if(w.phase==='yac') stepCarrier(w,dt);
}

function moveDefs(w,dt,targetFn){
  const t=w.t;
  for(const d of w.defs){
    let tg, sp=d.speed;
    if(d.you&&d.ctrl){ tg=youTarget(w,d,t); }
    else tg=targetFn(d);
    if(!tg) continue;
    if(d.role.type==='man'&&!d.ctrl&&w.phase==='live'){
      for(const o of w.recs){ if(o!==d.role.r&&o.mode==='route'&&o.y<9&&d.y<10&&Math.hypot(o.x-d.x,o.y-d.y)<2.2){sp*=0.3;break;} }
    }
    if(d.slow) sp*=d.slow;
    steer(d,tg.x,tg.y,sp,dt);
    d.x=clamp(d.x,0.3,W-0.3);
  }
}

function windowSep(w,r,t){
  let cp=posAt(r,t+0.5), f=0.5;
  for(let i=0;i<2;i++){ f=Math.hypot(cp.x-w.qb.x,cp.y-w.qb.y)/BALL_SPEED+0.12; cp=posAt(r,t+f); }
  let sep=1e9;
  for(const d of w.defs){ if(d.role.type==='rush'&&!d.you) continue;
    const s1=Math.hypot(d.x-cp.x,d.y-cp.y)-d.speed*Math.max(0,f-0.3)*0.7;
    const s2=Math.hypot(d.x+d.vx*f-cp.x,d.y+d.vy*f-cp.y)-0.6;
    const s=Math.min(s1,s2); if(s<sep) sep=s; }
  return {sep,cp,f};
}

function stepPass(w,dt){
  const t=w.t,P=w.P;
  moveDefs(w,dt,d=>defTarget(w,d,t));
  const reads=P.reads;
  const cur=w.byId[reads[Math.min(w.readIdx,reads.length-1)]];
  w.eyes=t>0.35?cur:null;
  if(t>=w.nextRead){
    if(w.readIdx<reads.length){
      const last=w.readIdx===reads.length-1;
      const thr = w.playId==='screen'||reads.length===1 ? -99 : last ? 0.5 : 1.3;
      let best=null,bs=-1e9;
      for(let i=0;i<=w.readIdx;i++){ const r=w.byId[reads[i]]; if(!r||r.mode!=='route') continue; const ws=windowSep(w,r,t); const sc=ws.sep-(i<w.readIdx?0.4:0); if(sc>bs){bs=sc;best={r,ws}} }
      if(best&&bs>=thr) return throwTo(w,best.r,best.ws);
      w.readIdx++; w.nextRead=t+0.42;
      if(w.readIdx>=reads.length) w.nextRead=t+0.3;
    } else {
      let best=null,bs=-1e9;
      for(const id of reads){const r=w.byId[id]; if(!r||r.mode!=='route') continue; const ws=windowSep(w,r,t); if(ws.sep>bs){bs=ws.sep;best={r,ws}}}
      if(best&&bs>=0.7) return throwTo(w,best.r,best.ws);
      w.nextRead=t+0.3;
    }
  }
  if(t>=w.sackTime){
    if(w.rng()<0.72){
      let nd=null,ndd=1e9; for(const d of w.defs){ if(d.role.type!=='rush') continue; const x=Math.hypot(d.x-w.qb.x,d.y-w.qb.y); if(x<ndd){ndd=x;nd=d} }
      return finish(w,{kind:'sack',yards:Math.round(w.qb.y-0.5),tackler:nd,byYou:!!(nd&&nd.you)});
    }
    return finish(w,{kind:'inc',text:'throwaway'});
  }
}

function throwTo(w,r,ws){
  w.thrown=true; w.phase='air'; w.eyes=null;
  w.ball={x0:w.qb.x,y0:w.qb.y,cp:ws.cp,t0:w.t,t1:w.t+ws.f,r};
  for(const d of w.defs) d.breakAt = w.t+0.15+w.rng()*0.15;
}

function stepAir(w,dt){
  const t=w.t,b=w.ball;
  moveDefs(w,dt,d=>{
    if(d.role.type==='rush') return w.P.tags.includes('screen')?{x:d.x,y:d.y}:{x:w.qb.x,y:w.qb.y};
    const dd=Math.hypot(d.x-b.cp.x,d.y-b.cp.y);
    if(t>=d.breakAt && dd<9){ d.slow=d.ctrl?1:1.12; return b.cp; }
    return defTarget(w,d,t);
  });
  if(t>=b.t1) resolveCatch(w);
}

function resolveCatch(w){
  const b=w.ball, r=b.r, cp={x:r.x,y:r.y};
  const you=w.defs.find(d=>d.you);
  const dy=Math.hypot(you.x-cp.x,you.y-cp.y);
  if(you.ctrl){
    if(dy<=0.95) return finish(w,{kind:'int',byYou:true,r,at:cp});
    if(dy<=1.75) return finish(w,{kind:'pbu',byYou:true,r,at:cp});
  }
  let nd=null,ndd=1e9;
  for(const d of w.defs){ if((d.you&&d.ctrl)||d.role.type==='rush') continue; const x=Math.hypot(d.x-cp.x,d.y-cp.y); if(x<ndd){ndd=x;nd=d} }
  const rr=w.rng();
  // real-data nudge: in matchups where this concept did better than usual in 2025, some breakups become
  // catches; where it did worse, some catches become breakups
  const edge=realEdge(w.playId,w.covId);
  const keep=()=>!(edge>0 && w.rng()<Math.min(0.3,edge*2.5));
  if(ndd<=0.8){ if(rr<0.18) return finish(w,{kind:'int',by:nd,r,at:cp}); if(rr<0.8&&keep()) return finish(w,{kind:'pbu',by:nd,r,at:cp}); }
  else if(ndd<=1.5){ if(rr<0.42&&keep()) return finish(w,{kind:'pbu',by:nd,r,at:cp}); }
  else if(ndd<=2.2){ if(rr<0.2&&keep()) return finish(w,{kind:'pbu',by:nd,r,at:cp}); }
  if(edge<0 && nd && ndd<=4 && w.rng()<Math.min(0.3,-edge*2.5)) return finish(w,{kind:'pbu',by:nd,r,at:cp});
  if(w.rng()<0.04) return finish(w,{kind:'inc',text:'drop',r,at:cp});
  if(r.y>=w.sit.ytg) return finish(w,{kind:'catch',yards:w.sit.ytg,r,td:true,at:cp});
  w.carrier=r; r.mode='carrier'; w.phase='yac'; w.catchT=w.t; w.ball=null;
  const v=recVel(r,w.t-0.05); r.vx=v.x; r.vy=v.y;
  for(const d of w.defs) d.slow = (w.P.tags.includes('screen') && !d.ctrl) ? (d.role.type==='rush'?0.1:0.45) : (d.ctrl?1:1.08);
  w.events&&w.events.push({type:'catch',x:r.x,y:r.y});
}

function stepCarrier(w,dt){
  const r=w.carrier,t=w.t;
  let nd=null,ndd=1e9; for(const d of w.defs){const x=Math.hypot(d.x-r.x,d.y-r.y); if(x<ndd){ndd=x;nd=d}}
  let dx=0; if(nd&&ndd<7) dx=clamp(r.x-nd.x,-1,1)*2.2;
  steer(r,r.x+dx,r.y+5,r.speed*0.8,dt,6);
  if(w.P.tags.includes('screen') && t-w.catchT>1.4) for(const d of w.defs) if(!d.ctrl) d.slow=d.role.type==='rush'?0.5:0.95;
  moveDefs(w,dt,d=>{ const dd=Math.hypot(d.x-r.x,d.y-r.y); const k=Math.min(0.9,dd/d.speed); return {x:r.x+r.vx*k,y:r.y+r.vy*k}; });
  for(const d of w.defs){ if(Math.hypot(d.x-r.x,d.y-r.y)<0.95) return finish(w,{kind:'catch',yards:r.y,r,tackler:d,byYou:d.you}); }
  if(r.y>=w.sit.ytg) return finish(w,{kind:'catch',yards:w.sit.ytg,r,td:true});
  if(r.x<0.4||r.x>W-0.4) return finish(w,{kind:'catch',yards:r.y,r,oob:true});
  if(t-w.catchT>7) return finish(w,{kind:'catch',yards:r.y,r});
}

function stepRun(w,dt){
  const t=w.t, rb=w.byId.RB, g=w.run.g, P=w.P;
  const tp={x:rb.path.pts[rb.path.pts.length-1][0], y:Math.min(g,w.endY)+0.6};
  const react=(P.delay||0)+0.45;
  moveDefs(w,dt,d=>{
    if(d.pos==='DL') return P.delay&&t<P.delay ? defTarget(w,d,t) : {x:d.sx+(rb.x>d.sx?0.6:-0.6),y:0.2};
    if(t<react) return P.delay ? defTarget(w,d,t) : (d.role.type==='rush'?{x:d.x,y:Math.max(0.5,d.y-0.5)}:defTarget(w,d,t));
    if(rb.y>tp.y-1) { const k=Math.min(0.8,Math.hypot(d.x-rb.x,d.y-rb.y)/d.speed); return {x:rb.x+rb.vx*k,y:rb.y+rb.vy*k}; }
    return tp;
  });
  for(const d of w.defs) if(!d.you&&d.pos!=='DL') d.slow=0.8;
  w.eyes=null;
  if(t>0.5){
    const you=w.defs.find(d=>d.you);
    if(rb.y>-1.5 && Math.hypot(you.x-rb.x,you.y-rb.y)<1.0 && (you.ctrl||rb.y<tp.y-1)) return finish(w,{kind:'run',yards:Math.min(rb.y,g),tackler:you,byYou:true});
  }
  const end=rb.path.pts[rb.path.pts.length-1];
  if(Math.hypot(rb.x-end[0],rb.y-end[1])<0.05 && t>0.5){
    if(g>=w.sit.ytg) return finish(w,{kind:'run',yards:w.sit.ytg,td:true});
    let nd=null,ndd=1e9; for(const d of w.defs){const x=Math.hypot(d.x-rb.x,d.y-rb.y); if(x<ndd){ndd=x;nd=d}}
    return finish(w,{kind:'run',yards:g,tackler:nd,byYou:!!(nd&&nd.you&&ndd<1.5)});
  }
}

function finish(w,res){
  res.yards = res.yards===undefined ? 0 : Math.round(res.yards);
  if(res.kind==='catch'||res.kind==='run'){ if(res.yards>=w.sit.ytg){res.td=true;res.yards=w.sit.ytg} }
  w.result=res; w.phase='done';
}

function grade(res,sit){
  if(res.kind==='int') return 100;
  if(res.kind==='sack') return 90;
  if(res.kind==='pbu') return res.byYou?88:75;
  if(res.kind==='inc') return 70;
  const g=res.yards;
  if(res.td) return 0;
  if(g>=sit.dist) return clamp(Math.round(40-1.6*(g-sit.dist)),5,40);
  let sc = g<=0 ? 88 : 60+Math.round(25*(1-g/sit.dist));
  if(sit.down>=3) sc+=10;
  return Math.min(sc,95);
}

function simulate(snap,covId,opts={}){
  const w=makeWorld(snap,covId,opts.youId); w.phase='live';
  const you=w.defs.find(d=>d.you);
  let n=0; while(w.phase!=='done'&&n<60*20){
    if(opts.jump && w.ball && !you.ctrl) you.ctrl={type:'pt',x:w.ball.cp.x,y:w.ball.cp.y};
    step(w,1/60); n++; }
  return {res:w.result,score:grade(w.result,snap.sit),thrownTo:w.ball?w.ball.r.id:(w.result.r?w.result.r.id:null)};
}

const LD_ENGINE={W,C,SP,LAUNCH,FORMS,ROUTES,PLAYS,COVS,COV_IDS,DEF_NAMES,REC_NAMES,recName,
  mulberry32,hashStr,etDateStr,dayNumber,clamp,pickW,formWeights,playWeights,offenseBias,TEAM_NAMES,FORM_GROUP,GROUP_LABEL,setNFL,realWeights,realFormWeights,dailyTeam,genDailyReal,randomRealSnap,realEdge,realStat,nflBucket,makeSit,makeSnap,genDaily,
  driveStart,driveNext,driveSnap,driveAdvance,makeWorld,buildDefense,youJob,step,posAt,grade,simulate,windowSep};
if(typeof module!=='undefined') module.exports=LD_ENGINE;
