// Kept in step with the rules in the classic-board branch. Differences: view() takes a side, and
// moves() doesn't use what an enemy piece knows.
// ---------- Rules engine: no DOM here. Change the numbers in CONFIG to tune the game. ----------
// W columns, H rows, zone = depth of each side's deployment area.
const CONFIG={
  sizes:{board:{name:'Chessboard',W:8,H:8,zone:3,army:'KQRRBBNNPPPPPPPP'}},
  orders:[1,2,3],
  // rows each type may start in: [first, end), 0 = back row
  band:{K:[0,1],Q:[0,2],R:[0,2],B:[0,3],N:[0,3],P:[1,3]}};
const NAMES={K:'king',Q:'queen',R:'rook',B:'bishop',N:'knight',P:'pawn'};
const SIDES=['Ivory','Crimson'];
const DIR=[[0,-1],[1,0],[0,1],[-1,0]];
const DIA=[[1,-1],[1,1],[-1,1],[-1,-1]];
const LEAP=[[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]];
// Squares are q = file from the left, r = row from the top, as Ivory sees them.
const key=(q,r)=>q+','+r;
const dist=(a,b)=>Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r));
const inside=(g,q,r)=>{const c=CONFIG.sizes[g.size];return q>=0&&q<c.W&&r>=0&&r<c.H};
const cells=g=>{const c=CONFIG.sizes[g.size],o=[];for(let r=0;r<c.H;r++)for(let q=0;q<c.W;q++)o.push({q,r});return o};
const tint=(q,r)=>(q+r)%2;   // 0 light, 1 dark

// Both armies get the same pieces in the same depth bands, but independent random spots,
// so a player can't work out the enemy layout from their own.
function scatter(g,side,rnd){
  const c=CONFIG.sizes[g.size],out=[],shades=[];
  const depth=p=>side?p.r:c.H-1-p.r;
  const all=cells(g).filter(p=>depth(p)<c.zone);
  for(const t of c.army){
    const[lo,hi]=CONFIG.band[t];
    const free=all.filter(p=>depth(p)>=lo&&depth(p)<hi&&!out.some(o=>o.q===p.q&&o.r===p.r)&&
      (t!=='B'||!shades.includes(tint(p.q,p.r))));
    let best,bd=-1;
    for(let i=0;i<5;i++){const p=free[Math.floor(rnd()*free.length)],d=Math.min(9,...out.map(o=>dist(o,p)));if(d>bd)best=p,bd=d}
    if(t==='B')shades.push(tint(best.q,best.r));
    out.push({side,t,q:best.q,r:best.r});
  }
  return out;
}
function newGame(size,orders,rnd=Math.random){
  const g={v:1,size,orders,pieces:[],turn:0,no:1,left:Math.ceil(orders/2),moved:[],spotted:[],ghosts:[[],[]],losses:[[],[]],trail:[[],[]],over:null};
  g.pieces=[...scatter(g,0,rnd),...scatter(g,1,rnd)].map((p,id)=>({id,...p}));
  blaze(g);return g;
}
const own=(g,s)=>g.pieces.filter(p=>p.side===s);
// A player sees the squares their own pieces have stood on, and whatever is there now.
// Squares a piece only passed over don't count.
const sight=(g,s)=>new Set(g.trail[s]);
function blaze(g){for(const p of g.pieces){const t=g.trail[p.side],k=key(p.q,p.r);if(!t.includes(k))t.push(k)}}
// Everything one player may know, also while the other is on turn. Drawing and move hints use only this.
function view(g,s=g.turn){
  const lit=sight(g,s),foes=g.pieces.filter(p=>p.side!==s&&(s===g.turn&&g.spotted.includes(p.id)||lit.has(key(p.q,p.r))));
  const at=new Map();for(const p of[...own(g,s),...foes])at.set(key(p.q,p.r),p);
  return{side:s,lit,at,foes,ghosts:g.ghosts[s].filter(h=>!lit.has(key(h.q,h.r))&&!at.has(key(h.q,h.r))),losses:g.losses[s]};
}
// Marches as they look to the player on turn. Hidden enemies never change this list.
// quiet = may not capture, strike = pawn's diagonal, which moves only if it captures.
// foe = the viewer is looking at an enemy piece: where that piece has been must not show.
function moves(g,p,at=view(g).at,foe=false){
  const out=[],lit=foe?new Set():sight(g,p.side);
  const ray=([a,b],n,take=true)=>{
    const path=[];
    for(let i=1;i<=n;i++){
      const q=p.q+a*i,r=p.r+b*i;if(!inside(g,q,r))return;
      const o=at.get(key(q,r));if(o&&(o.side===p.side||!take))return;
      path.push({q,r});out.push({q,r,path:path.slice(),hit:!!o,quiet:!take});if(o)return;
    }};
  if(p.t==='P'){
    const up=p.side?1:-1;ray([0,up],p.gone&&!foe?1:2,false);
    for(const a of[-1,1]){const q=p.q+a,r=p.r+up,o=at.get(key(q,r));if(inside(g,q,r)&&(o?o.side!==p.side:!lit.has(key(q,r))))out.push({q,r,path:[{q,r}],hit:!!o,strike:true})}
  }else if(p.t==='N')LEAP.forEach(d=>ray(d,1));
  else if(p.t==='K')[...DIR,...DIA].forEach(d=>ray(d,1));
  else{if(p.t!=='B')DIR.forEach(d=>ray(d,8));if(p.t!=='R')DIA.forEach(d=>ray(d,8))}
  return out;
}
const canOrder=(g,p)=>!g.over&&g.left>0&&p.side===g.turn&&!g.moved.includes(p.id);
function order(g,id,q,r){
  const p=g.pieces.find(x=>x.id===id);if(!p||!canOrder(g,p))return null;
  const m=moves(g,p).find(m=>m.q===q&&m.r===r);if(!m)return null;
  const res={from:{q:p.q,r:p.r},hit:null,met:null,miss:false,short:false,crowned:false};
  for(const h of m.path){
    const o=g.pieces.find(x=>x!==p&&x.q===h.q&&x.r===h.r);
    if(m.strike&&!o){res.miss=true;break}
    if(o&&m.quiet){res.met=o;if(!g.spotted.includes(o.id))g.spotted.push(o.id);break}   // a blocked pawn reveals what blocks it
    p.q=h.q;p.r=h.r;p.gone=1;
    if(o){   // the first enemy in the way is captured, and the piece stops there
      res.hit=o;res.short=h!==m.path.at(-1);g.pieces.splice(g.pieces.indexOf(o),1);g.losses[o.side].push({t:o.t,q:o.q,r:o.r});break;
    }
  }
  if(p.t==='P'&&!inside(g,p.q,p.r+(p.side?1:-1))){p.t='Q';res.crowned=true}
  blaze(g);g.moved.push(id);g.left--;
  const foe=own(g,1-g.turn);
  if(res.hit&&res.hit.t==='K')g.over={win:g.turn,why:'king'};
  else if(foe.length===1)g.over={win:g.turn,why:'alone'};
  return res;
}
function endTurn(g){
  const s=g.turn;
  g.ghosts[s]=view(g).foes.map(p=>({t:p.t,q:p.q,r:p.r}));g.losses[s]=[];
  g.turn=1-s;if(s)g.no++;
  g.left=g.orders;g.moved=[];g.spotted=[];
}
