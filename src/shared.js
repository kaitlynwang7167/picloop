// Shared pure logic: themes, chroma key, strip + booth layouts. Browser + tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PicloopShared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const THEMES = [
    { id:'seoul-cafe', name:'Seoul Cafe', bg:['#ffeef5','#ffd9e8'], frame:'#ff9ebb', accent:'#6fbfff', caption:'seoul cafe ♡', stickers:['heart','bow','star'] },
    { id:'y2k-digicam', name:'Y2K Digicam', bg:['#d9eefb','#bfe3f7'], frame:'#6fbfff', accent:'#ff9ebb', caption:'digicam diaries ✧', stickers:['star','heart','sparkle'] },
    { id:'paris', name:'Paris', bg:['#fff3e2','#ffe0d6'], frame:'#ffb59e', accent:'#6fbfff', caption:'paris, je t’aime', stickers:['heart','sparkle','bow'] },
    { id:'beach-sunset', name:'Beach Sunset', bg:['#ffe3c2','#ffb7cb'], frame:'#ff9ebb', accent:'#ffd166', caption:'golden hour', stickers:['star','heart','sparkle'] },
    { id:'birthday', name:'Birthday Confetti', bg:['#eef7fe','#ffeef5'], frame:'#ffd166', accent:'#ff9ebb', caption:'happy birthday!', stickers:['confetti','star','heart'] },
    { id:'picnic', name:'Spring Picnic', bg:['#eafff1','#d9eefb'], frame:'#8fd0a8', accent:'#ff9ebb', caption:'picnic day', stickers:['bow','heart','sparkle'] },
  ];
  function getTheme(id){ return THEMES.find(t=>t.id===id) || THEMES[0]; }

  // Chroma key one pixel: returns alpha 0..255. Green-dominant pixels key out,
  // with a soft edge between tolerance and tolerance+feather. Also despills green.
  function chromaAlpha(r,g,b,tolerance=60,feather=40){
    const dominance = g - Math.max(r,b);
    if (dominance <= tolerance) return 255;
    if (dominance >= tolerance + feather) return 0;
    return Math.round(255 * (1 - (dominance - tolerance) / feather));
  }
  function applyChromaKey(data, tolerance=60, feather=40){
    for (let i=0;i<data.length;i+=4){
      const a = chromaAlpha(data[i],data[i+1],data[i+2],tolerance,feather);
      if (a < 255){
        data[i+3] = Math.min(data[i+3], a);
        // despill: cap green at max(r,b) + small allowance
        const cap = Math.max(data[i], data[i+2]) + 20;
        if (data[i+1] > cap) data[i+1] = cap;
      }
    }
    return data;
  }

  // Classic 4-shot strip layout math.
  function stripLayout(shots=4, width=600){
    const pad = Math.round(width*0.06), gap = Math.round(width*0.04);
    const photoW = width - pad*2, photoH = Math.round(photoW*0.72);
    const footer = Math.round(width*0.22);
    const height = pad + shots*(photoH+gap) - gap + footer;
    const frames = Array.from({length:shots},(_,i)=>({x:pad,y:pad+i*(photoH+gap),w:photoW,h:photoH}));
    return { width, height, pad, gap, photoW, photoH, footer, frames };
  }
  function coverCrop(srcW,srcH,dstW,dstH){
    const scale = Math.max(dstW/srcW, dstH/srcH);
    const w = dstW/scale, h = dstH/scale;
    return { sx:(srcW-w)/2, sy:(srcH-h)/2, sw:w, sh:h };
  }

  const PEER_COLORS = ['#ff9ebb','#6fbfff','#ffb59e','#8fd0a8'];
  const CAPACITIES = [2,3,4];
  function normalizeCapacity(capacity){
    const n = Number(capacity);
    return CAPACITIES.includes(n) ? n : 4;
  }
  function sanitizeName(name, slot=0){
    const clean = String(name||'').replace(/[<>&"']/g,'').trim().slice(0,24);
    return clean || ('bestie '+(slot+1));
  }
  // Adaptive booth layout inside the frame (caption strip reserved at bottom).
  // 1 centered · 2 side-by-side · 3 two top + one bottom-center · 4 = 2x2 grid.
  function boothLayout(count, width=960, height=640){
    const n = Math.max(1, Math.min(4, Math.floor(count)||1));
    const gap=12, x0=30, y0=30, w=width-60, h=height-150;
    if(n===1){
      const cw=Math.round(Math.min(w, h*1.25)/2)*2;
      return [{x:Math.round(x0+(w-cw)/2), y:y0, w:cw, h}];
    }
    const cw=Math.round((w-gap)/2);
    if(n===2) return [0,1].map(i=>({x:x0+i*(cw+gap), y:y0, w:cw, h}));
    const ch=Math.round((h-gap)/2);
    const top=[0,1].map(i=>({x:x0+i*(cw+gap), y:y0, w:cw, h:ch}));
    if(n===3) return [...top, {x:Math.round(x0+(w-cw)/2), y:y0+ch+gap, w:cw, h:ch}];
    return [...top, ...[0,1].map(i=>({x:x0+i*(cw+gap), y:y0+ch+gap, w:cw, h:ch}))];
  }
  return { THEMES, getTheme, chromaAlpha, applyChromaKey, stripLayout, coverCrop, PEER_COLORS, CAPACITIES, normalizeCapacity, sanitizeName, boothLayout };
});
