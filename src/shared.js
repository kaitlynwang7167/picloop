// Shared pure logic: themes, chroma key, strip layout. Used by browser + tests.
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
  return { THEMES, getTheme, chromaAlpha, applyChromaKey, stripLayout, coverCrop };
});
