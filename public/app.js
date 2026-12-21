'use strict';
const S = window.PicloopShared;
const $ = id => document.getElementById(id);
const canvas = $('booth'), ctx = canvas.getContext('2d');
let theme = S.THEMES[0], roomCode=null, peerId=null, es=null, capturing=false, lastStripUrl=null;
let localStream=null, demoImg=null;
let me = { name:'you', color:S.PEER_COLORS[0], slot:0 };
let capacity = 4;
// Full mesh: one RTCPeerConnection per remote peer (max 3 at capacity 4).
const peers = new Map(); // id -> {id,name,color,slot,pc,video,stream,pendingIce:[]}
const DEMO = [
  { name:'demo buddy', color:'#6fbfff' },
  { name:'demo bestie', color:'#ffb59e' },
  { name:'demo pal', color:'#8fd0a8' },
];

// ---- themes UI ----
S.THEMES.forEach(t=>{
  const b=document.createElement('button'); b.textContent=t.name;
  if(t.id===theme.id) b.className='on';
  b.onclick=()=>{ theme=t; document.querySelectorAll('#themes button').forEach(x=>x.classList.toggle('on',x===b)); sendSignal('theme',{themeId:t.id}); };
  $('themes').appendChild(b);
});
$('tol').oninput=e=>$('tolVal').textContent=e.target.value;
$('upload').onchange=e=>{ const f=e.target.files[0]; if(!f)return; const img=new Image(); img.onload=()=>demoImg=img; img.src=URL.createObjectURL(f); };

// ---- camera ----
async function startCamera(){
  try{ localStream=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:false});
    $('localVideo').srcObject=localStream;
  }catch(e){ $('roomInfo').textContent='No camera — showing animated demo you. Allow camera for real pics.'; }
}
startCamera();

// ---- room + signaling (SSE + POST) ----
async function api(path,opts={}){ const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(opts)}); return {status:r.status,data:await r.json().catch(()=>({}))}; }
// No `to` = broadcast to all other peers (theme/capture). With `to` = targeted
// (offer/answer/ICE for one mesh connection).
function sendSignal(type,payload,to){ if(roomCode&&peerId) api(`/rooms/${roomCode}/signal`,{from:peerId,type,payload,to}); }
function esc(s){ const d=document.createElement('span'); d.textContent=s; return d.innerHTML; }
function updateRoomInfo(note){
  if(!roomCode) return;
  const people=[me,...[...peers.values()].sort((a,b)=>a.slot-b.slot)];
  const chips=people.map(p=>`<span class="chip" style="background:${p.color}33;outline:2px solid ${p.color}">${esc(p.name)}${p===me?' (you)':''}</span>`).join(' ');
  $('roomInfo').innerHTML=`Room <span class="code">${roomCode}</span> · ${people.length}/${capacity} people · share: ${location.href}<br>${chips}${note?'<br>'+esc(note):''}`;
}
async function joinRoom(code){
  const {status,data}=await api(`/rooms/${code}/join`,{name:$('nameInput').value});
  if(status!==200){ $('roomInfo').textContent = data.error==='full'
    ? `That room is full (${data.capacity||capacity} people max).` : 'Room not found — check the code.'; return; }
  roomCode=data.code; peerId=data.peerId; capacity=data.capacity;
  me={ name:data.name, color:data.color, slot:data.slot };
  history.replaceState(null,'',`?room=${roomCode}`);
  es=new EventSource(`/rooms/${roomCode}/events?peer=${peerId}`);
  es.onmessage=async ev=>{ const m=JSON.parse(ev.data); await onSignal(m); };
  // New joiner initiates an offer to each existing peer — existing peers never
  // offer to the joiner, so there is no glare, even as the mesh grows.
  for(const info of data.peers){ addPeer(info); await startPeer(info.id,true); }
  updateRoomInfo(data.peers.length ? 'connecting…' : 'waiting for your friends…');
}
$('createBtn').onclick=async()=>{
  const {data}=await api('/rooms',{capacity:Number($('capacity').value)});
  if(data.code) joinRoom(data.code);
};
$('joinBtn').onclick=()=>{ const c=$('joinCode').value.trim().toUpperCase(); if(c) joinRoom(c); };
const preset=new URLSearchParams(location.search).get('room');
if(preset){ $('joinCode').value=preset.toUpperCase(); joinRoom(preset.toUpperCase()); }
window.addEventListener('beforeunload',()=>{ if(roomCode) navigator.sendBeacon(`/rooms/${roomCode}/leave`,JSON.stringify({peerId})); });

// ---- WebRTC mesh (STUN only; strict NATs need TURN — see README) ----
function addPeer(info){
  if(peers.has(info.id)) return peers.get(info.id);
  const video=document.createElement('video');
  video.autoplay=true; video.playsInline=true; video.style.display='none';
  $('videos').appendChild(video);
  const peer={ ...info, pc:null, video, stream:null, pendingIce:[] };
  peers.set(info.id,peer);
  return peer;
}
function removePeer(id){
  const peer=peers.get(id); if(!peer) return;
  if(peer.pc) peer.pc.close();
  peer.video.remove();
  peers.delete(id);
  updateRoomInfo(`${peer.name} left`);
}
async function startPeer(remoteId,initiator){
  const peer=peers.get(remoteId); if(!peer||peer.pc) return peer&&peer.pc;
  const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  peer.pc=pc;
  if(localStream) localStream.getTracks().forEach(t=>pc.addTrack(t,localStream));
  pc.ontrack=e=>{ peer.stream=e.streams[0]; peer.video.srcObject=peer.stream; updateRoomInfo('connected ♡ pick a theme and shoot!'); };
  pc.onicecandidate=e=>{ if(e.candidate) sendSignal('ice',e.candidate.toJSON(),remoteId); };
  pc.onconnectionstatechange=()=>{ if(['failed','closed'].includes(pc.connectionState)) updateRoomInfo(`connection to ${peer.name} ${pc.connectionState}`); };
  if(initiator){
    const offer=await pc.createOffer(); await pc.setLocalDescription(offer);
    sendSignal('offer',offer,remoteId);
  }
  return pc;
}
async function flushIce(peer){
  for(const c of peer.pendingIce.splice(0)){ try{ await peer.pc.addIceCandidate(c); }catch{} }
}
async function onSignal(m){
  if(m.type==='peer-joined'&&m.peer){
    addPeer(m.peer); // they will offer to us; we just wait (no glare)
    updateRoomInfo(`${m.peer.name} joined, connecting…`);
  }
  else if(m.type==='peer-left'){ removePeer(m.from); }
  else if(m.type==='offer'){
    const peer=addPeer(m.peer||{id:m.from,name:'friend',color:'#6fbfff',slot:99});
    const pc=await startPeer(m.from,false);
    await pc.setRemoteDescription(m.payload); await flushIce(peer);
    const ans=await pc.createAnswer(); await pc.setLocalDescription(ans);
    sendSignal('answer',ans,m.from);
  }
  else if(m.type==='answer'){
    const peer=peers.get(m.from); if(!peer||!peer.pc) return;
    await peer.pc.setRemoteDescription(m.payload); await flushIce(peer);
  }
  else if(m.type==='ice'){
    const peer=peers.get(m.from); if(!peer) return;
    if(peer.pc&&peer.pc.remoteDescription){ try{ await peer.pc.addIceCandidate(m.payload); }catch{} }
    else peer.pendingIce.push(m.payload);
  }
  else if(m.type==='theme'){ theme=S.getTheme(m.payload.themeId);
    document.querySelectorAll('#themes button').forEach((x,i)=>x.classList.toggle('on',S.THEMES[i].id===theme.id)); }
  else if(m.type==='capture') runCapture(m.payload.shots,false);
}

// ---- compositing ----
const keyCanvas=document.createElement('canvas'); keyCanvas.width=320; keyCanvas.height=240;
function drawLabel(cell,name,color){
  ctx.save(); ctx.font='800 15px system-ui'; ctx.textAlign='center';
  const w=Math.min(cell.w-16, ctx.measureText(name).width+28), x=cell.x+cell.w/2-w/2, y=cell.y+cell.h-34;
  ctx.fillStyle=color; ctx.beginPath(); ctx.roundRect(x,y,w,24,12); ctx.fill();
  ctx.fillStyle='#173a5e'; ctx.fillText(name,cell.x+cell.w/2,y+17); ctx.restore();
}
function drawPerson(video,cell,mirror){
  const {x,y,w,h}=cell;
  ctx.save(); ctx.beginPath(); ctx.roundRect(x,y,w,h,18); ctx.clip();
  const grad=ctx.createLinearGradient(x,y,x,y+h); grad.addColorStop(0,theme.bg[0]); grad.addColorStop(1,theme.bg[1]);
  ctx.fillStyle=grad; ctx.fillRect(x,y,w,h);
  const ready=video&&video.readyState>=2&&video.videoWidth;
  if(ready){
    const c=S.coverCrop(video.videoWidth,video.videoHeight,w,h);
    ctx.save();
    if(mirror){ ctx.translate(x+w,y); ctx.scale(-1,1); ctx.translate(-x,-y); }
    if($('mode').value==='chroma'){
      // Chroma key applied per person, sequentially reusing the key canvas.
      const k=keyCanvas.getContext('2d'); k.drawImage(video,c.sx,c.sy,c.sw,c.sh,0,0,320,240);
      const img=k.getImageData(0,0,320,240); S.applyChromaKey(img.data,Number($('tol').value),40); k.putImageData(img,0,0);
      ctx.drawImage(keyCanvas,x,y,w,h);
    } else ctx.drawImage(video,c.sx,c.sy,c.sw,c.sh,x,y,w,h);
    ctx.restore();
  }
  ctx.restore();
}
function drawDemo(cell,t,idx){
  const {x,y,w,h}=cell;
  ctx.save(); ctx.beginPath(); ctx.roundRect(x,y,w,h,18); ctx.clip();
  const grad=ctx.createLinearGradient(x,y,x,y+h); grad.addColorStop(0,theme.bg[0]); grad.addColorStop(1,theme.bg[1]);
  ctx.fillStyle=grad; ctx.fillRect(x,y,w,h);
  if(demoImg&&idx===0){ const c=S.coverCrop(demoImg.width,demoImg.height,w,h); ctx.drawImage(demoImg,c.sx,c.sy,c.sw,c.sh,x,y,w,h); }
  else{
    const bob=Math.sin(t/500+idx*1.7)*8, cx=x+w/2, cy=y+h/2+bob, r=Math.min(w,h)*0.22;
    ctx.fillStyle='#ffe3d3'; ctx.beginPath(); ctx.arc(cx,cy,r,0,7); ctx.fill();
    ctx.fillStyle='#173a5e'; [-0.35,0.35].forEach(o=>{ctx.beginPath();ctx.arc(cx+o*r,cy-r*0.1,Math.max(3,r*0.09),0,7);ctx.fill();});
    ctx.strokeStyle='#ff8fab'; ctx.lineWidth=4; ctx.beginPath(); ctx.arc(cx,cy+r*0.25,r*0.4,0.15*Math.PI,0.85*Math.PI); ctx.stroke();
    ctx.fillStyle='#ffd1dc'; ctx.beginPath();
    ctx.ellipse(cx-r*0.95,cy+r*0.3,r*0.3,r*0.16,0,0,7); ctx.ellipse(cx+r*0.95,cy+r*0.3,r*0.3,r*0.16,0,0,7); ctx.fill();
  }
  ctx.restore();
}
// Everyone in the booth, ordered by slot so all devices draw the same layout.
// Demo buddies fill empty spots (up to room capacity) for solo layout testing.
function boothPeople(){
  const real=[{kind:'local',name:me.name,color:me.color,slot:me.slot,video:$('localVideo'),mirror:true,ready:!!localStream},
    ...[...peers.values()].map(p=>({kind:'remote',name:p.name,color:p.color,slot:p.slot,video:p.video,mirror:false,ready:!!p.stream}))]
    .sort((a,b)=>a.slot-b.slot);
  const cap=roomCode?capacity:Number($('capacity').value);
  const demoWanted=Math.min(Number($('demoCount').value), Math.max(0,cap-real.length));
  const demos=DEMO.slice(0,demoWanted).map((d,i)=>({kind:'demo',...d,slot:10+i,demoIdx:i}));
  return [...real,...demos].slice(0,4);
}
function drawBooth(t=performance.now()){
  const W=canvas.width,H=canvas.height;
  ctx.fillStyle=theme.frame; ctx.fillRect(0,0,W,H);
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.roundRect(18,18,W-36,H-110,22); ctx.fill();
  const people=boothPeople(), cells=S.boothLayout(people.length,W,H);
  people.forEach((person,i)=>{
    const cell=cells[i];
    if(person.kind==='demo') drawDemo(cell,t,person.demoIdx);
    else if(person.ready) drawPerson(person.video,cell,person.mirror);
    else drawDemo(cell,t,person.slot); // camera not ready yet: labeled placeholder face
    drawLabel(cell,person.kind==='local'?person.name+' (you)':person.name,person.color);
  });
  theme.stickers.forEach((k,i)=>sticker(k,70+i*(W-140)/Math.max(1,theme.stickers.length-1||1),58,20));
  ctx.fillStyle='#173a5e'; ctx.font='800 34px ui-rounded,system-ui'; ctx.textAlign='center';
  ctx.fillText(theme.caption,W/2,H-38);
  ctx.font='700 16px system-ui'; ctx.fillStyle='rgba(23,58,94,.6)';
  ctx.fillText('picloop ♡ '+new Date().toLocaleDateString(),W/2,H-14);
}
function sticker(kind,x,y,s){
  ctx.save(); ctx.translate(x,y); ctx.fillStyle=theme.accent; ctx.strokeStyle=theme.frame; ctx.lineWidth=2.5;
  if(kind==='heart'){ ctx.beginPath(); ctx.moveTo(0,s*0.35); ctx.bezierCurveTo(-s,-s*0.3,-s*0.3,-s,0,-s*0.35); ctx.bezierCurveTo(s*0.3,-s,s,-s*0.3,0,s*0.35); ctx.fill(); }
  else if(kind==='star'||kind==='sparkle'){ ctx.beginPath(); for(let i=0;i<10;i++){ const r=i%2?s*0.45:s,a=i*Math.PI/5-Math.PI/2; ctx[i?'lineTo':'moveTo'](Math.cos(a)*r,Math.sin(a)*r);} ctx.closePath(); ctx.fill(); }
  else if(kind==='bow'){ ctx.beginPath(); ctx.ellipse(-s*0.55,0,s*0.55,s*0.38,-0.4,0,7); ctx.ellipse(s*0.55,0,s*0.55,s*0.38,0.4,0,7); ctx.fill(); ctx.beginPath(); ctx.arc(0,0,s*0.28,0,7); ctx.fillStyle=theme.frame; ctx.fill(); }
  else if(kind==='confetti'){ const cols=['#ff9ebb','#6fbfff','#ffd166','#8fd0a8']; for(let i=0;i<8;i++){ ctx.fillStyle=cols[i%4]; ctx.save(); ctx.translate((i%4-1.5)*s*0.7,(Math.floor(i/4)-0.5)*s); ctx.rotate(i); ctx.fillRect(-4,-2,8,4); ctx.restore(); } }
  ctx.restore();
}
(function loop(t){ drawBooth(t); requestAnimationFrame(loop); })(0);

// ---- capture (countdown syncs to everyone in the room) ----
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function countdown(){ for(const n of [3,2,1]){ $('count').textContent=n+'…'; await sleep(750);} $('count').textContent='📸'; await sleep(200); $('count').textContent=''; }
async function runCapture(shots,sync=true){
  if(capturing) return; capturing=true;
  if(sync) sendSignal('capture',{shots}); // broadcast: all peers count down together
  const frames=[];
  for(let i=0;i<shots;i++){ await countdown(); drawBooth();
    const f=document.createElement('canvas'); f.width=canvas.width; f.height=canvas.height;
    f.getContext('2d').drawImage(canvas,0,0); frames.push(f); await sleep(350); }
  const L=S.stripLayout(shots,600);
  const strip=document.createElement('canvas'); strip.width=L.width; strip.height=L.height;
  const g=strip.getContext('2d'); g.fillStyle=theme.frame; g.fillRect(0,0,L.width,L.height);
  frames.forEach((f,i)=>{ const r=L.frames[i]; g.save(); g.beginPath(); g.roundRect(r.x,r.y,r.w,r.h,14); g.clip();
    g.drawImage(f,0,0,f.width,f.height-92,r.x,r.y,r.w,r.h); g.restore(); });
  g.fillStyle='#173a5e'; g.font='800 30px ui-rounded,system-ui'; g.textAlign='center';
  g.fillText(theme.caption,L.width/2,L.height-L.footer/2+2);
  g.font='700 16px system-ui'; g.fillStyle='rgba(23,58,94,.65)';
  g.fillText('picloop ♡ '+new Date().toLocaleDateString(),L.width/2,L.height-L.footer/2+30);
  strip.toBlob(b=>{ if(lastStripUrl) URL.revokeObjectURL(lastStripUrl);
    lastStripUrl=URL.createObjectURL(b); $('stripImg').src=lastStripUrl; $('stripWrap').style.display='block';
    $('stripWrap').scrollIntoView({behavior:'smooth'}); },'image/png');
  capturing=false;
}
$('stripBtn').onclick=()=>runCapture(4);
$('singleBtn').onclick=()=>runCapture(1);
$('retakeBtn').onclick=()=>{ $('stripWrap').style.display='none'; window.scrollTo({top:0,behavior:'smooth'}); };
$('downloadBtn').onclick=()=>{ if(!lastStripUrl)return; const a=document.createElement('a');
  a.href=lastStripUrl; a.download=`picloop-${theme.id}-${Date.now()}.png`; a.click(); };
