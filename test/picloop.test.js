const test=require('node:test'); const assert=require('node:assert');
const {Rooms,makeCode}=require('../src/rooms');
const S=require('../src/shared');

test('room codes are 6 unambiguous chars',()=>{ for(let i=0;i<50;i++) assert.match(makeCode(),/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/); });
test('default capacity 4: four join, fifth is full',()=>{
  const r=new Rooms(); const room=r.create();
  assert.strictEqual(room.capacity,4);
  const joins=[1,2,3,4].map(()=>r.join(room.code));
  assert.ok(joins.every(j=>j.peer&&j.peer.id));
  assert.strictEqual(joins[0].isFirst,true); assert.strictEqual(joins[1].isFirst,false);
  const fifth=r.join(room.code);
  assert.strictEqual(fifth.error,'full'); assert.strictEqual(fifth.capacity,4);
});
test('host-chosen capacity 2 and 3 enforced; invalid defaults to 4',()=>{
  const r=new Rooms();
  const two=r.create({capacity:2});
  r.join(two.code); r.join(two.code);
  assert.strictEqual(r.join(two.code).error,'full');
  const three=r.create({capacity:3});
  r.join(three.code); r.join(three.code); r.join(three.code);
  assert.strictEqual(r.join(three.code).error,'full');
  assert.strictEqual(r.create({capacity:99}).capacity,4);
  assert.strictEqual(r.create({capacity:'3'}).capacity,3);
});
test('join returns existing peers with names/colors/slots; slot reused after leave',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code,{name:'Kaitlyn'});
  assert.deepStrictEqual(a.peers,[]);
  const b=r.join(room.code,{name:'Lia'});
  assert.strictEqual(b.peers.length,1);
  assert.strictEqual(b.peers[0].name,'Kaitlyn');
  assert.strictEqual(b.peers[0].slot,0);
  assert.ok(S.PEER_COLORS.includes(b.peers[0].color));
  assert.notStrictEqual(a.peer.color,b.peer.color);
  assert.strictEqual(b.peer.slot,1);
  const c=r.join(room.code); // no name -> default
  assert.match(c.peer.name,/bestie 3/);
  assert.strictEqual(c.peers.length,2);
  r.leave(room.code,b.peer.id);
  const d=r.join(room.code,{name:'Elaine'});
  assert.strictEqual(d.peer.slot,1); // freed slot/color reused
  assert.strictEqual(d.peer.color,b.peer.color);
});
test('join unknown room fails',()=>{ assert.strictEqual(new Rooms().join('ZZZZZZ').error,'not_found'); });
test('rooms expire',()=>{
  let t=0; const r=new Rooms({ttlMs:1000,now:()=>t}); const room=r.create();
  t=2000; assert.strictEqual(r.get(room.code),null); assert.strictEqual(r.join(room.code).error,'not_found');
});
test('targeted signaling reaches only the addressed peer',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code), b=r.join(room.code), c=r.join(room.code);
  const gotB=[], gotC=[];
  r.subscribe(room.code,b.peer.id,m=>gotB.push(m));
  r.subscribe(room.code,c.peer.id,m=>gotC.push(m));
  const res=r.signal(room.code,a.peer.id,{type:'offer',to:b.peer.id,payload:{sdp:'x'}});
  assert.strictEqual(res.delivered,1);
  assert.strictEqual(gotB.length,1); assert.strictEqual(gotB[0].from,a.peer.id);
  assert.strictEqual(gotC.length,0); // mesh offer not leaked to third peer
  assert.strictEqual(r.signal(room.code,a.peer.id,{type:'ice',to:'nope'}).error,'unknown_recipient');
  assert.strictEqual(r.signal(room.code,a.peer.id,{type:'ice',to:a.peer.id}).error,'unknown_recipient');
});
test('broadcast signaling reaches all other peers, not sender',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code), b=r.join(room.code), c=r.join(room.code), d=r.join(room.code);
  const got={}; for(const j of [a,b,c,d]){ got[j.peer.id]=[]; r.subscribe(room.code,j.peer.id,m=>got[j.peer.id].push(m)); }
  assert.strictEqual(r.signal(room.code,a.peer.id,{type:'capture',payload:{shots:4}}).delivered,3);
  assert.strictEqual(got[a.peer.id].length,0);
  for(const j of [b,c,d]) assert.strictEqual(got[j.peer.id][0].type,'capture');
});
test('peer-left broadcasts to remaining peers with identity',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code,{name:'Kaitlyn'}), b=r.join(room.code,{name:'Lia'}), c=r.join(room.code);
  const gotA=[], gotC=[];
  r.subscribe(room.code,a.peer.id,m=>gotA.push(m));
  r.subscribe(room.code,c.peer.id,m=>gotC.push(m));
  const res=r.leave(room.code,b.peer.id);
  assert.strictEqual(res.ok,true); assert.strictEqual(res.remaining,2);
  for(const got of [gotA,gotC]){
    assert.strictEqual(got.length,1);
    assert.strictEqual(got[0].type,'peer-left');
    assert.strictEqual(got[0].from,b.peer.id);
    assert.strictEqual(got[0].peer.name,'Lia');
  }
  assert.strictEqual(r.leave(room.code,b.peer.id).ok,false); // already gone
});
test('queued signals flush on subscribe',()=>{
  const r=new Rooms(); const room=r.create();
  const a=r.join(room.code), b=r.join(room.code);
  r.signal(room.code,a.peer.id,{type:'ice',payload:{c:1}});
  const got=[]; r.subscribe(room.code,b.peer.id,m=>got.push(m));
  assert.strictEqual(got[0].type,'ice');
});
test('leave frees the room when last peer goes; capacity frees a seat',()=>{
  const r=new Rooms(); const room=r.create({capacity:2});
  const a=r.join(room.code), b=r.join(room.code);
  assert.strictEqual(r.join(room.code).error,'full');
  r.leave(room.code,b.peer.id);
  assert.ok(r.join(room.code).peer); // seat freed
  const solo=r.create(); const s=r.join(solo.code);
  r.leave(solo.code,s.peer.id); assert.strictEqual(r.get(solo.code),null);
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

test('boothLayout 1-4: counts, inside frame, no overlaps',()=>{
  for(const n of [1,2,3,4]){
    const cells=S.boothLayout(n,960,640);
    assert.strictEqual(cells.length,n);
    for(const c of cells){
      assert.ok(c.x>=30&&c.y>=30&&c.x+c.w<=930&&c.y+c.h<=520, `cell inside frame n=${n}`);
      assert.ok(c.w>100&&c.h>100);
    }
    for(let i=0;i<n;i++) for(let j=i+1;j<n;j++){
      const A=cells[i],B=cells[j];
      const overlap=A.x<B.x+B.w&&B.x<A.x+A.w&&A.y<B.y+B.h&&B.y<A.y+A.h;
      assert.strictEqual(overlap,false,`no overlap n=${n} ${i}/${j}`);
    }
  }
});
test('boothLayout shapes: 1 centered, 2 side-by-side, 3 bottom-center, 4 grid',()=>{
  const one=S.boothLayout(1,960,640)[0];
  assert.strictEqual(one.x+one.w/2,480); // horizontally centered
  const two=S.boothLayout(2,960,640);
  assert.strictEqual(two[0].y,two[1].y); assert.ok(two[1].x>two[0].x);
  assert.strictEqual(two[0].w,two[1].w);
  const three=S.boothLayout(3,960,640);
  assert.strictEqual(three[0].y,three[1].y);
  assert.ok(three[2].y>three[0].y);
  assert.strictEqual(three[2].x+three[2].w/2,480); // bottom centered
  const four=S.boothLayout(4,960,640);
  assert.strictEqual(four[0].y,four[1].y); assert.strictEqual(four[2].y,four[3].y);
  assert.strictEqual(four[0].x,four[2].x); assert.strictEqual(four[1].x,four[3].x);
  assert.strictEqual(S.boothLayout(9,960,640).length,4); // clamped
  assert.strictEqual(S.boothLayout(0,960,640).length,1);
});
test('capacity/name helpers',()=>{
  assert.strictEqual(S.normalizeCapacity(2),2);
  assert.strictEqual(S.normalizeCapacity(undefined),4);
  assert.strictEqual(S.normalizeCapacity(5),4);
  assert.strictEqual(S.sanitizeName('  Kaitlyn  ',0),'Kaitlyn');
  assert.strictEqual(S.sanitizeName('',2),'bestie 3');
  assert.ok(S.sanitizeName('x'.repeat(50),0).length<=24);
  assert.ok(!/[<>]/.test(S.sanitizeName('<script>',0)));
});
