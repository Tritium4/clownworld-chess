// A battle as both phones store it: the orders given so far. Each phone replays them through
// rules.js, so both always reach the same board. No DOM and no network here.
//
// Code: one version character, 22 random characters, orders per turn.
// State text: round.log.resigned.offers.accepts.joined, then |previous round while it may still be news.
const VERSION='1',ABC='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const newCode=orders=>VERSION+Array.from(crypto.getRandomValues(new Uint8Array(22)),x=>ABC[x&63]).join('')+orders;
const goodCode=c=>/^[\w-]{23}[123]$/.test(c);
// Seat 0 started the battle and plays Ivory first. Sides swap every round.
const sideOf=(seat,round)=>seat^(round&1);

// The same code and round give the same scattered armies on both phones.
function dice(text){
  let a=1779033703,b=3144134277,c=1013904242,d=2773480762;
  for(let i=0;i<text.length;i++){const k=text.charCodeAt(i);
    a=b^Math.imul(a^k,597399067);b=c^Math.imul(b^k,2869860233);c=d^Math.imul(c^k,951274213);d=a^Math.imul(d^k,2716044179)}
  const next=()=>{const t=(a+b|0)+d|0;d=d+1|0;a=b^b>>>9;b=c+(c<<3)|0;c=(c<<21|c>>>11)+t|0;return(t>>>0)/4294967296};
  for(let i=0;i<20;i++)next();
  return next;
}
const blank=(round,joined=0)=>({round,log:'',res:[0,0],offer:[0,0],acc:[0,0],joined,prev:null});
const pair=v=>ABC[v>>6]+ABC[v&63];
const ORDER=(id,q,r)=>pair(id<<7|(r*8+q)<<1),END=pair(1);

// Plays one log entry. A turn with no orders left ends by itself: nothing waits for the phone to change hands.
function step(g,entry){
  const v=ABC.indexOf(entry[0])*64+ABC.indexOf(entry[1]);
  if(g.over||v<0||g.no>2000)return null;
  if(v&1){if(v!==1)return null;endTurn(g);return{}}
  const res=order(g,v>>7,(v>>1&63)%8,(v>>1&63)>>3);
  if(res&&!g.over&&!g.left)endTurn(g);
  return res;
}
// The board for a state, or null if the log breaks the rules. g.turns counts ended turns,
// g.told is the part of the log the other player may have: nothing from an unfinished turn.
function replay(code,s){
  const g=newGame('board',+code.at(-1),dice(code+'/'+s.round));
  g.turns=0;g.told=0;
  if(s.log.length%2)return null;
  for(let i=0;i<s.log.length;i+=2){const t=g.turn;if(!step(g,s.log.slice(i,i+2)))return null;if(g.turn!==t){g.turns++;g.told=i+2}}
  judge(g,s);return g;
}
// Resigning and agreeing a draw can happen on either player's turn, so they sit outside the log.
function judge(g,s){
  if(!g.over){
    if(s.res[0]&&s.res[1])g.over={win:null,why:'both'};
    else if(s.res[0]||s.res[1])g.over={win:s.res[0]?1:0,why:'resign'};
    else if([0,1].some(i=>s.acc[i]&&s.acc[i]===s.offer[1-i]))g.over={win:null,why:'draw'};
  }
  if(g.over)g.told=s.log.length;
}
// An offer stands until the player who got it has ended their next turn.
const offered=(g,s,by)=>!g.over&&s.offer[by]>0&&g.turns<=s.offer[by]&&s.acc[1-by]!==s.offer[by];

const one=(s,log=s.log)=>[s.round,log,s.res.join(''),s.offer.join('-'),s.acc.join('-'),s.joined].join('.');
// What the other player gets. The previous round goes along until they have surely seen how it ended.
function pack(s,g){return one(s,s.log.slice(0,g.told))+(s.prev&&g.turns<2?'|'+one(s.prev):'')}
function unpack(text){
  const parse=t=>{
    const m=/^(\d{1,4})\.([\w-]*)\.([01])([01])\.(\d{1,5})-(\d{1,5})\.(\d{1,5})-(\d{1,5})\.([01])$/.exec(t||'');
    return m&&{round:+m[1],log:m[2],res:[+m[3],+m[4]],offer:[+m[5],+m[6]],acc:[+m[7],+m[8]],joined:+m[9],prev:null};
  };
  const[a,b]=String(text).split('|'),s=parse(a);if(s)s.prev=parse(b);return s;
}
// Joins two copies of the same round. Only the player on turn adds to the log, so the longer one is newer.
function join(a,b){
  const max=k=>[0,1].map(i=>Math.max(a[k][i],b[k][i]));
  const log=a.log.length!==b.log.length?(a.log.length>b.log.length?a.log:b.log):a.log<b.log?a.log:b.log;
  return{round:a.round,log,res:max('res'),offer:max('offer'),acc:max('acc'),joined:a.joined|b.joined,prev:a.prev||b.prev};
}
// Takes in a copy from elsewhere. Returns {now, next}: next is a later round the player has yet to enter,
// kept apart so that they first see how this one ended.
function absorb(code,now,next,got){
  if(!got||!replay(code,got))return{now,next};
  const joined=now.joined|got.joined;
  if(joined!==now.joined)now={...now,joined};
  if(got.round<now.round)return{now,next};
  if(got.round===now.round)return{now:join(now,got),next};
  if(got.prev&&got.prev.round===now.round&&replay(code,got.prev))now=join(now,got.prev);
  next=next&&next.round===got.round?join(next,got):!next||next.round<got.round?got:next;
  return replay(code,now).over?{now,next}:{now:next,next:null};
}
