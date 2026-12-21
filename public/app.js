'use strict';
const S = window.PicloopShared;
const $ = id => document.getElementById(id);
const canvas = $('booth'), ctx = canvas.getContext('2d');
let theme = S.THEMES[0], roomCode=null, peerId=null, isFirst=false, pc=null, es=null;
let localStream=null, remoteStream=null, demoImg=null, capturing=false, lastStripUrl=null;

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
function sendSignal(type,payload){ if(roomCode&&peerId) api(`/rooms/${roomCode}/signal`,{from:peerId,type,payload}); }
async function joinRoom(code){
  const {status,data}=await api(`/rooms/${code}/join`);
  if(status!==200){ $('roomInfo').textContent = data.error==='full' ? 'That room is full (2 people max).' : 'Room not found — check the code.'; return; }
  roomCode=data.code; peerId=data.peerId; isFirst=data.isFirst;
  history.replaceState(null,'',`?room=${roomCode}`);
  $('roomInfo').innerHTML=`Room <span class="code">${roomCode}</span> — share this link: ${location.href} ${isFirst?'· waiting for your friend…':'· connecting…'}`;
  es=new EventSource(`/rooms/${roomCode}/events?peer=${peerId}`);
  es.onmessage=async ev=>{ const m=JSON.parse(ev.data); await onSignal(m); };
  if(!isFirst) await startPeer(true); // second joiner offers
}
$('createBtn').onclick=async()=>{ const {data}=await api('/rooms'); if(data.code) joinRoom(data.code); };
$('joinBtn').onclick=()=>{ const c=$('joinCode').value.trim().toUpperCase(); if(c) joinRoom(c); };
const preset=new URLSearchParams(location.search).get('room');
if(preset){ $('joinCode').value=preset.toUpperCase(); joinRoom(preset.toUpperCase()); }
window.addEventListener('beforeunload',()=>{ if(roomCode) navigator.sendBeacon(`/rooms/${roomCode}/leave`,JSON.stringify({peerId})); });

// ---- WebRTC (STUN only; strict NATs need TURN — see README) ----
async function startPeer(initiator){
  pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  if(localStream) localStream.getTracks().forEach(t=>pc.addTrack(t,localStream));
  pc.ontrack=e=>{ remoteStream=e.streams[0]; $('remoteVideo').srcObject=remoteStream;
    $('roomInfo').innerHTML=`Room <span class="code">${roomCode}</span> — connected ♡ pick a theme and shoot!`; };
  pc.onicecandidate=e=>{ if(e.candidate) sendSignal('ice',e.candidate.toJSON()); };
  if(initiator){ const offer=await pc.createOffer(); await pc.setLocalDescription(offer); sendSignal('offer',offer); }
}
async function onSignal(m){
  if(m.type==='peer-joined'&&isFirst) $('roomInfo').innerHTML=`Room <span class="code">${roomCode}</span> — friend joined, connecting…`;
  else if(m.type==='offer'){ if(!pc) await startPeer(false); await pc.setRemoteDescription(m.payload);
    const ans=await pc.createAnswer(); await pc.setLocalDescription(ans); sendSignal('answer',ans); }
  else if(m.type==='answer'&&pc) await pc.setRemoteDescription(m.payload);
  else if(m.type==='ice'&&pc){ try{ await pc.addIceCandidate(m.payload); }catch{} }
  else if(m.type==='theme'){ theme=S.getTheme(m.payload.themeId);
    document.querySelectorAll('#themes button').forEach((x,i)=>x.classList.toggle('on',S.THEMES[i].id===theme.id)); }
  else if(m.type==='capture') runCapture(m.payload.shots,false);
}

// ---- compositing ----
const keyCanvas=document.createElement('canvas'); keyCanvas.width=320; keyCanvas.height=240;
function drawPerson(video,x,y,w,h,t){
  ctx.save(); ctx.beginPath(); ctx.roundRect(x,y,w,h,18); ctx.clip();
  const grad=ctx.createLinearGradient(x,y,x,y+h); grad.addColorStop(0,theme.bg[0]); grad.addColorStop(1,theme.bg[1]);
  ctx.fillStyle=grad; ctx.fillRect(x,y,w,h);
  const ready=video&&video.readyState>=2&&video.videoWidth;
  if(ready){
    const c=S.coverCrop(video.videoWidth,video.videoHeight,w,h);
    if($('mode').value==='chroma'){
      const k=keyCanvas.getContext('2d'); k.drawImage(video,c.sx,c.sy,c.sw,c.sh,0,0,320,240);
      const img=k.getImageData(0,0,320,240); S.applyChromaKey(img.data,Number($('tol').value),40); k.putImageData(img,0,0);
      ctx.drawImage(keyCanvas,x,y,w,h);
    } else { ctx.save(); ctx.translate(x+w,y); ctx.scale(-1,1); ctx.drawImage(video,c.sx,c.sy,c.sw,c.sh,0,0,w,h); ctx.restore(); }
  }
  ctx.restore();
}
function drawDemo(x,y,w,h,t,label){
  ctx.save(); ctx.beginPath(); ctx.roundRect(x,y,w,h,18); ctx.clip();
  const grad=ctx.createLinearGradient(x,y,x,y+h); grad.addColorStop(0,theme.bg[0]); grad.addColorStop(1,theme.bg[1]);
  ctx.fillStyle=grad; ctx.fillRect(x,y,w,h);
  if(demoImg&&label==='demo buddy'){ const c=S.coverCrop(demoImg.width,demoImg.height,w,h); ctx.drawImage(demoImg,c.sx,c.sy,c.sw,c.sh,x,y,w,h); }
  else{
    const bob=Math.sin(t/500)*8, cx=x+w/2, cy=y+h/2+bob;
    ctx.fillStyle='#ffe3d3'; ctx.beginPath(); ctx.arc(cx,cy,Math.min(w,h)*0.22,0,7); ctx.fill();
    ctx.fillStyle='#173a5e'; [-0.08,0.08].forEach(o=>{ctx.beginPath();ctx.arc(cx+o*w,cy-6,5,0,7);ctx.fill();});
    ctx.strokeStyle='#ff8fab'; ctx.lineWidth=4; ctx.beginPath(); ctx.arc(cx,cy+12,20,0.15*Math.PI,0.85*Math.PI); ctx.stroke();
    ctx.fillStyle='#ffd1dc'; ctx.beginPath(); ctx.ellipse(cx-52,cy+16,16,9,0,0,7); ctx.ellipse(cx+52,cy+16,16,9,0,0,7); ctx.fill();
  }
  ctx.fillStyle='rgba(23,58,94,.75)'; ctx.font='700 15px system-ui'; ctx.textAlign='center';
  ctx.fillText(label,x+w/2,y+h-16); ctx.restore();
}
function sticker(kind,x,y,s){
  ctx.save(); ctx.translate(x,y); ctx.fillStyle=theme.accent; ctx.strokeStyle=theme.frame; ctx.lineWidth=2.5;
  if(kind==='heart'){ ctx.beginPath(); ctx.moveTo(0,s*0.35); ctx.bezierCurveTo(-s,-s*0.3,-s*0.3,-s,0,-s*0.35); ctx.bezierCurveTo(s*0.3,-s,s,-s*0.3,0,s*0.35); ctx.fill(); }
  else if(kind==='star'||kind==='sparkle'){ ctx.beginPath(); for(let i=0;i<10;i++){ const r=i%2?s*0.45:s,a=i*Math.PI/5-Math.PI/2; ctx[i?'lineTo':'moveTo'](Math.cos(a)*r,Math.sin(a)*r);} ctx.closePath(); ctx.fill(); }
  else if(kind==='bow'){ ctx.beginPath(); ctx.ellipse(-s*0.55,0,s*0.55,s*0.38,-0.4,0,7); ctx.ellipse(s*0.55,0,s*0.55,s*0.38,0.4,0,7); ctx.fill(); ctx.beginPath(); ctx.arc(0,0,s*0.28,0,7); ctx.fillStyle=theme.frame; ctx.fill(); }
  else if(kind==='confetti'){ const cols=['#ff9ebb','#6fbfff','#ffd166','#8fd0a8']; for(let i=0;i<8;i++){ ctx.fillStyle=cols[i%4]; ctx.save(); ctx.translate((i%4-1.5)*s*0.7,(Math.floor(i/4)-0.5)*s); ctx.rotate(i); ctx.fillRect(-4,-2,8,4); ctx.restore(); } }
  ctx.restore();
}
function drawBooth(t=performance.now()){
  const W=canvas.width,H=canvas.height;
  ctx.fillStyle=theme.frame; ctx.fillRect(0,0,W,H);
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.roundRect(18,18,W-36,H-110,22); ctx.fill();
  const pw=(W-72)/2, ph=H-150;
  if(localStream) drawPerson($('localVideo'),30,30,pw,ph,t); else drawDemo(30,30,pw,ph,t,'demo you');
  if(remoteStream) drawPerson($('remoteVideo'),42+pw,30,pw,ph,t); else drawDemo(42+pw,30,pw,ph,t,'demo buddy');
  theme.stickers.forEach((k,i)=>sticker(k,70+i*(W-140)/Math.max(1,theme.stickers.length-1||1),58,20));
  ctx.fillStyle='#173a5e'; ctx.font='800 34px ui-rounded,system-ui'; ctx.textAlign='center';
  ctx.fillText(theme.caption,W/2,H-38);
  ctx.font='700 16px system-ui'; ctx.fillStyle='rgba(23,58,94,.6)';
  ctx.fillText('picloop ♡ '+new Date().toLocaleDateString(),W/2,H-14);
}
(function loop(t){ drawBooth(t); requestAnimationFrame(loop); })(0);

// ---- capture ----
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function countdown(){ for(const n of [3,2,1]){ $('count').textContent=n+'…'; await sleep(750);} $('count').textContent='📸'; await sleep(200); $('count').textContent=''; }
async function runCapture(shots,sync=true){
  if(capturing) return; capturing=true;
  if(sync) sendSignal('capture',{shots});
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
