const http=require('node:http'); const fs=require('node:fs'); const path=require('node:path');
const { Rooms }=require('./rooms');
const INDEX=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const APP=fs.readFileSync(path.join(__dirname,'..','public','app.js'),'utf8');
const SHARED=fs.readFileSync(path.join(__dirname,'shared.js'),'utf8');
const rooms=new Rooms(); const started=Date.now();
const metrics={requests:0,roomsCreated:0,joins:0,signals:0,rateLimited:0};
const buckets=new Map();
function log(event,extra={}){ console.log(JSON.stringify({ts:new Date().toISOString(),event,...extra})); }
function rateLimited(ip){
  const now=Date.now(); const cap=10, refillMs=6000; // 10 burst, 1 per 6s
  let b=buckets.get(ip); if(!b){b={tokens:cap,last:now};buckets.set(ip,b);}
  b.tokens=Math.min(cap,b.tokens+(now-b.last)/refillMs); b.last=now;
  if(b.tokens<1) return true; b.tokens-=1; return false;
}
function json(res,code,obj){ const s=JSON.stringify(obj); res.writeHead(code,{'content-type':'application/json'}); res.end(s); }
function body(req){ return new Promise((resolve)=>{ let d=''; req.on('data',c=>{d+=c; if(d.length>1e6) req.destroy();}); req.on('end',()=>{ try{resolve(JSON.parse(d||'{}'));}catch{resolve({});} }); }); }
setInterval(()=>rooms.sweep(),60000).unref();
const server=http.createServer(async(req,res)=>{
  metrics.requests++;
  const url=new URL(req.url,'http://x'); const p=url.pathname;
  const ip=req.socket.remoteAddress||'unknown';
  try{
    if(req.method==='GET'&&(p==='/'||p==='/index.html')){ res.writeHead(200,{'content-type':'text/html'}); return res.end(INDEX); }
    if(req.method==='GET'&&p==='/app.js'){ res.writeHead(200,{'content-type':'text/javascript'}); return res.end(APP); }
    if(req.method==='GET'&&p==='/shared.js'){ res.writeHead(200,{'content-type':'text/javascript'}); return res.end(SHARED); }
    if(req.method==='GET'&&p==='/health') return json(res,200,{ok:true,uptimeSeconds:Math.round((Date.now()-started)/1000),...rooms.stats()});
    if(req.method==='GET'&&p==='/metrics') return json(res,200,{...metrics,...rooms.stats(),uptimeSeconds:Math.round((Date.now()-started)/1000)});
    if(req.method==='POST'&&p==='/rooms'){
      if(rateLimited(ip)){ metrics.rateLimited++; res.setHeader('retry-after','6'); return json(res,429,{error:'rate_limited'}); }
      const b=await body(req);
      if(b.capacity!==undefined && ![2,3,4].includes(Number(b.capacity)))
        return json(res,400,{error:'capacity_must_be_2_3_or_4'});
      const room=rooms.create({capacity:b.capacity}); metrics.roomsCreated++;
      log('room_created',{code:room.code,capacity:room.capacity});
      return json(res,201,{code:room.code,capacity:room.capacity,expiresAt:room.expiresAt});
    }
    const m=p.match(/^\/rooms\/([A-Za-z0-9]{6})\/(join|signal|events|leave)$/);
    if(m){
      const code=m[1].toUpperCase(), action=m[2];
      if(req.method==='POST'&&action==='join'){
        const b=await body(req);
        const r=rooms.join(code,{name:b.name});
        if(r.error) return json(res,r.error==='full'?409:404,{error:r.error,capacity:r.capacity});
        metrics.joins++; log('peer_joined',{code,slot:r.peer.slot,capacity:r.capacity});
        const me={id:r.peer.id,name:r.peer.name,color:r.peer.color,slot:r.peer.slot};
        rooms.signal(code,r.peer.id,{type:'peer-joined',peer:me});
        return json(res,200,{code,peerId:r.peer.id,name:me.name,color:me.color,slot:me.slot,
          capacity:r.capacity,peers:r.peers,isFirst:r.isFirst});
      }
      if(req.method==='POST'&&action==='signal'){
        const b=await body(req);
        if(!b.from||!b.type) return json(res,400,{error:'from_and_type_required'});
        const r=rooms.signal(code,b.from,{type:b.type,to:b.to,payload:b.payload,peer:b.peer});
        if(r.error) return json(res,404,{error:r.error});
        metrics.signals++; return json(res,200,{delivered:r.delivered});
      }
      if(req.method==='POST'&&action==='leave'){
        const b=await body(req); const r=rooms.leave(code,b.peerId); // broadcasts peer-left
        return json(res,200,{ok:r.ok});
      }
      if(req.method==='GET'&&action==='events'){
        const peerId=url.searchParams.get('peer');
        res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});
        const unsub=rooms.subscribe(code,peerId,(msg)=>res.write(`data: ${JSON.stringify(msg)}\n\n`));
        if(!unsub){ res.write(`data: ${JSON.stringify({type:'error',error:'unknown_peer'})}\n\n`); return res.end(); }
        res.write(`data: ${JSON.stringify({type:'connected'})}\n\n`);
        const ping=setInterval(()=>res.write(': ping\n\n'),25000);
        req.on('close',()=>{ clearInterval(ping); unsub(); });
        return;
      }
    }
    return json(res,404,{error:'not_found'});
  }catch(e){ log('error',{message:String(e)}); return json(res,500,{error:'server_error'}); }
});
if(require.main===module){
  const port=Number(process.env.PORT||3000);
  server.listen(port,()=>log('listening',{port}));
}
module.exports={server,rooms};
