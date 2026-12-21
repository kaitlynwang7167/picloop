// Room registry: 6-char codes, max 2 peers, expiry, signaling relay queues.
const crypto = require('node:crypto');
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no ambiguous chars
function makeCode(rand = crypto.randomInt){
  let s=''; for(let i=0;i<6;i++) s+=ALPHABET[rand(ALPHABET.length)]; return s;
}
class Rooms {
  constructor({ ttlMs = 2*60*60*1000, now = () => Date.now() } = {}){
    this.ttlMs=ttlMs; this.now=now; this.rooms=new Map();
  }
  create(){
    let code; do { code=makeCode(); } while(this.rooms.has(code));
    const room={ code, createdAt:this.now(), expiresAt:this.now()+this.ttlMs, peers:new Map() };
    this.rooms.set(code,room); return room;
  }
  get(code){
    const room=this.rooms.get(String(code||'').toUpperCase());
    if(!room) return null;
    if(this.now()>room.expiresAt){ this.rooms.delete(room.code); return null; }
    return room;
  }
  join(code){
    const room=this.get(code); if(!room) return {error:'not_found'};
    if(room.peers.size>=2) return {error:'full'};
    const peerId=crypto.randomUUID();
    const peer={ id:peerId, queue:[], listener:null, joinedAt:this.now() };
    room.peers.set(peerId,peer);
    return { room, peer, isFirst: room.peers.size===1 };
  }
  leave(code,peerId){
    const room=this.get(code); if(!room) return false;
    const ok=room.peers.delete(peerId);
    if(room.peers.size===0) this.rooms.delete(room.code);
    return ok;
  }
  // Relay a signaling message to the other peer (or a specific peer).
  signal(code, fromId, message){
    const room=this.get(code); if(!room) return {error:'not_found'};
    if(!room.peers.has(fromId)) return {error:'unknown_peer'};
    let delivered=0;
    for(const peer of room.peers.values()){
      if(peer.id===fromId) continue;
      if(message.to && message.to!==peer.id) continue;
      const msg={...message, from:fromId, at:this.now()};
      if(peer.listener) peer.listener(msg); else peer.queue.push(msg);
      delivered++;
    }
    return { delivered };
  }
  subscribe(code,peerId,listener){
    const room=this.get(code); if(!room) return null;
    const peer=room.peers.get(peerId); if(!peer) return null;
    peer.listener=listener;
    const queued=peer.queue.splice(0); queued.forEach(listener);
    return () => { if(peer.listener===listener) peer.listener=null; };
  }
  sweep(){
    let removed=0;
    for(const [code,room] of this.rooms) if(this.now()>room.expiresAt){ this.rooms.delete(code); removed++; }
    return removed;
  }
  stats(){ return { rooms:this.rooms.size, peers:[...this.rooms.values()].reduce((n,r)=>n+r.peers.size,0) }; }
}
module.exports={ Rooms, makeCode };
