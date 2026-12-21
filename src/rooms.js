// Room registry: 6-char codes, up to 4 peers, expiry, targeted signaling relay.
const crypto = require('node:crypto');
const { PEER_COLORS, normalizeCapacity, sanitizeName } = require('./shared');
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no ambiguous chars
function makeCode(rand = crypto.randomInt){
  let s=''; for(let i=0;i<6;i++) s+=ALPHABET[rand(ALPHABET.length)]; return s;
}
function peerInfo(peer){
  return { id:peer.id, name:peer.name, color:peer.color, slot:peer.slot, joinedAt:peer.joinedAt };
}
class Rooms {
  constructor({ ttlMs = 2*60*60*1000, now = () => Date.now() } = {}){
    this.ttlMs=ttlMs; this.now=now; this.rooms=new Map();
  }
  create({ capacity } = {}){
    let code; do { code=makeCode(); } while(this.rooms.has(code));
    const room={ code, capacity:normalizeCapacity(capacity), createdAt:this.now(),
      expiresAt:this.now()+this.ttlMs, peers:new Map() };
    this.rooms.set(code,room); return room;
  }
  get(code){
    const room=this.rooms.get(String(code||'').toUpperCase());
    if(!room) return null;
    if(this.now()>room.expiresAt){ this.rooms.delete(room.code); return null; }
    return room;
  }
  join(code, { name } = {}){
    const room=this.get(code); if(!room) return {error:'not_found'};
    if(room.peers.size>=room.capacity) return {error:'full', capacity:room.capacity};
    const used=new Set([...room.peers.values()].map(p=>p.slot));
    let slot=0; while(used.has(slot)) slot++;
    const peer={ id:crypto.randomUUID(), name:sanitizeName(name, slot), slot,
      color:PEER_COLORS[slot % PEER_COLORS.length],
      queue:[], listener:null, joinedAt:this.now() };
    const existing=[...room.peers.values()].map(peerInfo).sort((a,b)=>a.slot-b.slot);
    room.peers.set(peer.id,peer);
    return { room, peer, peers:existing, capacity:room.capacity, isFirst: existing.length===0 };
  }
  leave(code,peerId){
    const room=this.get(code); if(!room) return {ok:false};
    const peer=room.peers.get(peerId); if(!peer) return {ok:false};
    room.peers.delete(peerId);
    // Broadcast to everyone left so they can tear down that mesh connection.
    const msg={ type:'peer-left', from:peerId, peer:peerInfo(peer), at:this.now() };
    for(const other of room.peers.values()){
      if(other.listener) other.listener(msg); else other.queue.push(msg);
    }
    if(room.peers.size===0) this.rooms.delete(room.code);
    return { ok:true, peer:peerInfo(peer), remaining:room.peers.size };
  }
  // Relay a signaling message. With `to`, only that peer gets it (offer/answer/ICE
  // in the mesh); without, it broadcasts to all other peers (theme/capture).
  signal(code, fromId, message){
    const room=this.get(code); if(!room) return {error:'not_found'};
    if(!room.peers.has(fromId)) return {error:'unknown_peer'};
    if(message.to && !room.peers.has(message.to)) return {error:'unknown_recipient'};
    if(message.to===fromId) return {error:'unknown_recipient'};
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
module.exports={ Rooms, makeCode, peerInfo };
