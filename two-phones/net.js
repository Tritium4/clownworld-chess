// Carries one small text (the state of a battle) between the two phones.
//
// There is no game server. Each player leaves their latest copy, encrypted, on several free
// public Nostr relays, and picks up the other player's copy from there. The relays keep it, so
// the phones need not be online together. Anyone with the battle code can read and write it.
// https://github.com/nostr-protocol/nips: 01 (events, relays), 78 (app data, kind 30078)
const RELAYS=['wss://nos.lol','wss://relay.primal.net','wss://relay.ditto.pub','wss://nostr.mom','wss://purplerelay.com','wss://relay.damus.io'];
const KIND=30078,BEAT=25e3,PATIENCE=8e3;
const enc=new TextEncoder(),dec=new TextDecoder();
const sha=async t=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(t)));
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const b64=b=>btoa(String.fromCharCode(...b));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));

// read() gives the text to leave for the other player, or '' for nothing yet.
// take(text) is called with every text found. changed() is called when the status may differ.
class Net{
  constructor(code,seat,{read,take,changed},relays=RELAYS){
    Object.assign(this,{code,seat,read,take,changed,closed:false,mail:null,last:0,since:0});
    this.links=relays.map(url=>({url,ws:null,ready:false,ok:false,fails:0}));
    this.start=this.keys();
  }
  async keys(){
    const name=p=>sha(`classic-fog-chess|${this.code}|${p}`);
    this.aes=await crypto.subtle.importKey('raw',await name('box'),'AES-GCM',false,['encrypt','decrypt']);
    this.sk=await name('seat'+this.seat);this.tag=hex(await name('room'));
    this.pubs=[];for(const s of[0,1])this.pubs.push(hex(nobleSchnorr.getPublicKey(await name('seat'+s))));
    this.links.forEach(l=>this.dial(l));
    this.beat=setInterval(()=>{if(document.visibilityState==='visible')this.links.forEach(l=>l.ready&&this.ask(l))},BEAT);
  }
  get online(){return this.links.filter(l=>l.ready).length}
  get sent(){return!!this.mail&&this.mail.text===this.read()&&this.links.some(l=>l.ok)}
  dial(l){
    if(this.closed)return;
    clearTimeout(l.timer);this.drop(l);
    let ws;try{ws=new WebSocket(l.url)}catch(e){return}
    l.ws=ws;
    ws.onopen=()=>{if(l.ws===ws)this.ask(l)};
    ws.onmessage=e=>{if(l.ws===ws)this.hear(l,e.data)};
    ws.onclose=()=>{if(l.ws===ws)this.lost(l)};
    l.wait=setTimeout(()=>this.lost(l),PATIENCE);
  }
  drop(l){clearTimeout(l.wait);const ws=l.ws;l.ws=null;l.ready=false;if(ws)try{ws.close()}catch(e){}}
  lost(l){this.drop(l);if(this.closed)return;l.fails++;l.timer=setTimeout(()=>this.dial(l),Math.min(30e3,1000*2**Math.min(l.fails,5)));this.changed()}
  // Ask for both players' copies. A relay that stays silent is taken for a dead connection,
  // which is how a phone notices that it was asleep.
  ask(l){
    clearTimeout(l.wait);l.wait=setTimeout(()=>this.lost(l),PATIENCE);
    this.say(l,['REQ','fog',{kinds:[KIND],authors:this.pubs,'#d':[this.tag]}]);
  }
  say(l,m){try{l.ws.send(JSON.stringify(m))}catch(e){}}
  async hear(l,data){
    let m;try{m=JSON.parse(data)}catch(e){return}
    if(!Array.isArray(m))return;
    if(m[0]==='EVENT'&&m[2]){
      l.busy=(l.busy||Promise.resolve()).then(()=>this.open(m[2])).catch(()=>{});
    }else if(m[0]==='EOSE'){
      clearTimeout(l.wait);await l.busy;   // read what is there before leaving our own copy
      if(this.closed||!l.ws)return;
      l.ready=true;l.fails=0;await this.post(l);this.changed();
    }else if(m[0]==='OK'&&this.mail&&m[1]===this.mail.event.id){
      if(m[2]||/^duplicate/.test(m[3]||'')){l.ok=true;this.changed()}
    }else if(m[0]==='CLOSED')this.lost(l);
  }
  async open(ev){
    if(ev.kind!==KIND||!this.pubs.includes(ev.pubkey)||typeof ev.content!=='string')return;
    const b=unb64(ev.content);
    const text=dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},this.aes,b.slice(12)));
    if(this.closed)return;
    const mine=ev.pubkey===this.pubs[this.seat];
    if(mine)this.last=Math.max(this.last,ev.created_at);
    this.take(text);
    // The same player's other device left something newer that lacks our moves: leave a fresh copy.
    if(mine&&this.mail&&ev.created_at>=this.mail.event.created_at&&ev.id!==this.mail.event.id&&text!==this.read()){this.mail=null;this.send()}
  }
  send(){this.queue=(this.queue||this.start).then(()=>Promise.all(this.links.filter(l=>l.ready).map(l=>this.post(l)))).catch(()=>{}).then(()=>this.changed())}
  async post(l){
    const text=this.read();if(!text||this.closed)return;
    if(!this.mail||this.mail.text!==text){
      if(!this.making||this.making.text!==text)this.making={text,done:this.seal(text)};
      const mail=await this.making.done;
      if(text!==this.read())return this.post(l);
      if(this.mail!==mail){this.mail=mail;this.links.forEach(x=>x.ok=false)}
    }
    if(!l.ok&&l.ws)this.say(l,['EVENT',this.mail.event]);
  }
  async seal(text){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},this.aes,enc.encode(text)));
    const content=b64(new Uint8Array([...iv,...box]));
    // Relays keep only the newest copy, by whole seconds, so each one must be later than the last.
    const created_at=this.last=Math.max(Math.floor(Date.now()/1000),this.last+1);
    const pubkey=this.pubs[this.seat],tags=[['d',this.tag]];
    const id=await sha(JSON.stringify([0,pubkey,created_at,KIND,tags,content]));
    const sig=hex(await nobleSchnorr.signAsync(id,this.sk));
    return{text,event:{id:hex(id),pubkey,created_at,kind:KIND,tags,content,sig}};
  }
  wake(){if(!this.closed&&this.pubs)this.links.forEach(l=>{l.fails=0;this.dial(l)})}
  close(){this.closed=true;clearInterval(this.beat);this.links.forEach(l=>{clearTimeout(l.timer);this.drop(l)})}
}
