const test=require('node:test'); const assert=require('node:assert');
const {Rooms,makeCode}=require('../src/rooms');
const S=require('../src/shared');

test('room codes are 6 unambiguous chars',()=>{ for(let i=0;i<50;i++) assert.match(makeCode(),/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/); });
test('create + join two peers, third is full',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code), b=r.join(room.code), c=r.join(room.code);
  assert.ok(a.peer.id); assert.strictEqual(a.isFirst,true); assert.strictEqual(b.isFirst,false);
  assert.strictEqual(c.error,'full');
});
test('join unknown room fails',()=>{ assert.strictEqual(new Rooms().join('ZZZZZZ').error,'not_found'); });
test('rooms expire',()=>{
  let t=0; const r=new Rooms({ttlMs:1000,now:()=>t}); const room=r.create();
  t=2000; assert.strictEqual(r.get(room.code),null); assert.strictEqual(r.join(room.code).error,'not_found');
});
test('signaling relays to other peer only, queues when offline',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code), b=r.join(room.code);
  const got=[]; r.subscribe(room.code,b.peer.id,m=>got.push(m));
  assert.strictEqual(r.signal(room.code,a.peer.id,{type:'offer',payload:{sdp:'x'}}).delivered,1);
  assert.strictEqual(got.length,1); assert.strictEqual(got[0].from,a.peer.id);
  // capture sync message type relays too
  r.signal(room.code,b.peer.id,{type:'capture',payload:{shots:4}});
  assert.strictEqual(got.length,1); // not echoed to sender's listener
});
test('queued signals flush on subscribe',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code), b=r.join(room.code);
  r.signal(room.code,a.peer.id,{type:'ice',payload:{c:1}});
  const got=[]; r.subscribe(room.code,b.peer.id,m=>got.push(m));
  assert.strictEqual(got[0].type,'ice');
});
test('leave frees the room',()=>{
  const r=new Rooms(); const room=r.create(); const a=r.join(room.code);
  r.leave(room.code,a.peer.id); assert.strictEqual(r.get(room.code),null);
});
test('chroma alpha: green keys out, skin stays, edge feathers',()=>{
  assert.strictEqual(S.chromaAlpha(20,220,30),0);
  assert.strictEqual(S.chromaAlpha(220,180,160),255);
  const mid=S.chromaAlpha(100,190,100,60,40); assert.ok(mid>0&&mid<255);
});
test('applyChromaKey despills and clears alpha',()=>{
  const data=new Uint8ClampedArray([20,220,30,255, 220,180,160,255]);
  S.applyChromaKey(data);
  assert.strictEqual(data[3],0); assert.ok(data[1]<=50); assert.strictEqual(data[7],255);
});
test('themes: at least 5, unique ids, fallback works',()=>{
  assert.ok(S.THEMES.length>=5);
  assert.strictEqual(new Set(S.THEMES.map(t=>t.id)).size,S.THEMES.length);
  assert.strictEqual(S.getTheme('nope').id,S.THEMES[0].id);
  for(const t of S.THEMES){ assert.ok(t.caption&&t.frame&&t.stickers.length>=2); }
});
test('strip layout: 4 frames inside canvas, ordered, footer below',()=>{
  const L=S.stripLayout(4,600);
  assert.strictEqual(L.frames.length,4);
  for(const f of L.frames){ assert.ok(f.x+f.w<=L.width); assert.ok(f.y+f.h<L.height); }
  assert.ok(L.frames[3].y>L.frames[0].y);
  assert.strictEqual(S.stripLayout(1,600).frames.length,1);
});
test('coverCrop centers and preserves aspect',()=>{
  const c=S.coverCrop(640,480,300,300);
  assert.strictEqual(c.sw,480); assert.strictEqual(c.sx,80); assert.strictEqual(c.sy,0);
});
