import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, ctx: c.getContext('2d') };
}
function finalizeTex(canvas, rx = 1, ry = 1, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry); if (srgb) tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
function addNoise(ctx, w, h, alpha = 0.08, dark = true) {
  for (let i = 0; i < (w * h) / 14; i++) {
    const v = dark ? Math.floor(Math.random() * 90) : 160 + Math.floor(Math.random() * 95);
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * Math.random()})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

export function createTextures() {
  const road = makeCanvas(256, 256);
  road.ctx.fillStyle = '#33363b'; road.ctx.fillRect(0, 0, 256, 256);
  addNoise(road.ctx, 256, 256, 0.22, true); addNoise(road.ctx, 256, 256, 0.08, false);
  road.ctx.fillStyle = 'rgba(18,20,22,0.22)'; road.ctx.fillRect(42, 0, 34, 256); road.ctx.fillRect(180, 0, 34, 256);
  const asphalt = finalizeTex(road.c, 1, 1, true);

  const roadB = makeCanvas(256, 256);
  roadB.ctx.fillStyle = '#808080'; roadB.ctx.fillRect(0, 0, 256, 256);
  addNoise(roadB.ctx, 256, 256, 0.45, false); addNoise(roadB.ctx, 256, 256, 0.45, true);
  const asphaltBump = finalizeTex(roadB.c, 1, 1, false);

  const conc = makeCanvas(256, 256);
  conc.ctx.fillStyle = '#a8a296'; conc.ctx.fillRect(0, 0, 256, 256); addNoise(conc.ctx, 256, 256, 0.14, true);
  conc.ctx.strokeStyle = 'rgba(65,62,56,0.35)'; conc.ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) { conc.ctx.beginPath(); conc.ctx.moveTo(i, 0); conc.ctx.lineTo(i, 256); conc.ctx.stroke(); conc.ctx.beginPath(); conc.ctx.moveTo(0, i); conc.ctx.lineTo(256, i); conc.ctx.stroke(); }
  const concrete = finalizeTex(conc.c, 4, 4, true);

  const gr = makeCanvas(256, 256);
  gr.ctx.fillStyle = '#476e36'; gr.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) { gr.ctx.fillStyle = Math.random() > 0.45 ? 'rgba(92,135,58,0.45)' : 'rgba(42,68,28,0.42)'; gr.ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 2); }
  const grass = finalizeTex(gr.c, 18, 18, true);

  const vs = makeCanvas(256, 256);
  vs.ctx.fillStyle = '#d8cbb8'; vs.ctx.fillRect(0, 0, 256, 256); addNoise(vs.ctx, 256, 256, 0.1, true);
  vs.ctx.strokeStyle = 'rgba(120,104,84,0.28)'; vs.ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 16) { vs.ctx.beginPath(); vs.ctx.moveTo(0, y); vs.ctx.lineTo(256, y); vs.ctx.stroke(); }
  for (let row = 0; row < 2; row++) {
    const by = row === 0 ? 48 : 162;
    for (let col = 0; col < 4; col++) {
      const bx = 18 + col * 60; vs.ctx.fillStyle = '#383028'; vs.ctx.fillRect(bx, by, 30, 56);
      vs.ctx.beginPath(); vs.ctx.arc(bx + 15, by, 15, Math.PI, 0); vs.ctx.fill();
      vs.ctx.strokeStyle = '#9e8d75'; vs.ctx.lineWidth = 3; vs.ctx.strokeRect(bx - 1, by, 32, 57);
      vs.ctx.fillStyle = 'rgba(255,220,150,0.22)'; vs.ctx.fillRect(bx + 4, by + 6, 22, 42);
    }
  }
  vs.ctx.fillStyle = '#b9a890'; vs.ctx.fillRect(0, 118, 256, 12); vs.ctx.fillRect(0, 236, 256, 18);
  const vidhanaFacade = finalizeTex(vs.c, 2, 1, true);

  const gl = makeCanvas(256, 256);
  const grad = gl.ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#1f4964'); grad.addColorStop(0.5, '#3b7a9e'); grad.addColorStop(1, '#18374d');
  gl.ctx.fillStyle = grad; gl.ctx.fillRect(0, 0, 256, 256);
  gl.ctx.fillStyle = 'rgba(210,240,255,0.16)'; gl.ctx.beginPath(); gl.ctx.moveTo(0, 40); gl.ctx.lineTo(140, 0); gl.ctx.lineTo(200, 0); gl.ctx.lineTo(0, 95); gl.ctx.fill();
  for (let y = 0; y < 256; y += 32) {
    gl.ctx.fillStyle = '#0e1d28'; gl.ctx.fillRect(0, y, 256, 5);
    for (let x = 0; x < 256; x += 32) {
      if (Math.random() > 0.62) { gl.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,235,190,0.22)' : 'rgba(130,210,250,0.18)'; gl.ctx.fillRect(x + 3, y + 7, 26, 21); }
      gl.ctx.fillStyle = '#142634'; gl.ctx.fillRect(x, y, 3, 32);
    }
  }
  const glassTower = finalizeTex(gl.c, 2, 3, true);

  const buildFacade = (baseColor, shutterColor) => {
    const f = makeCanvas(256, 256); f.ctx.fillStyle = baseColor; f.ctx.fillRect(0, 0, 256, 256); addNoise(f.ctx, 256, 256, 0.1, true);
    for (let r = 0; r < 2; r++) {
      const y = 26 + r * 72;
      for (let c = 0; c < 4; c++) {
        const x = 16 + c * 60; f.ctx.fillStyle = '#24303c'; f.ctx.fillRect(x, y, 34, 42);
        f.ctx.fillStyle = 'rgba(180,215,240,0.28)'; f.ctx.fillRect(x + 3, y + 3, 13, 36);
        f.ctx.strokeStyle = '#ece6dc'; f.ctx.lineWidth = 2; f.ctx.strokeRect(x, y, 34, 42);
      }
      f.ctx.fillStyle = 'rgba(0,0,0,0.18)'; f.ctx.fillRect(0, y + 48, 256, 8);
    }
    for (let c = 0; c < 3; c++) {
      const x = 14 + c * 82; f.ctx.fillStyle = shutterColor; f.ctx.fillRect(x, 180, 62, 74);
      f.ctx.strokeStyle = 'rgba(0,0,0,0.28)'; f.ctx.lineWidth = 2;
      for (let sy = 188; sy < 252; sy += 8) { f.ctx.beginPath(); f.ctx.moveTo(x, sy); f.ctx.lineTo(x + 62, sy); f.ctx.stroke(); }
    }
    return finalizeTex(f.c, 1, 1, true);
  };
  const facadeCream = buildFacade('#dfd5c3', '#52606d');
  const facadeTerracotta = buildFacade('#c47458', '#42474e');
  const facadeMustard = buildFacade('#d4b168', '#3e4c59');
  const facadeLibraryRed = buildFacade('#9e342f', '#5a2220');

  const wt = makeCanvas(256, 256); wt.ctx.fillStyle = '#155c78'; wt.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 180; i++) { wt.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(90,190,220,0.16)' : 'rgba(10,48,68,0.22)'; wt.ctx.fillRect(Math.random() * 256, Math.random() * 256, 14 + Math.random() * 28, 2); }
  const water = finalizeTex(wt.c, 6, 6, true);

  const hex = makeCanvas(256, 256); hex.ctx.fillStyle = '#176b8c'; hex.ctx.fillRect(0, 0, 256, 256);
  hex.ctx.strokeStyle = 'rgba(130, 240, 255, 0.72)'; hex.ctx.lineWidth = 3;
  const r = 22, hStep = r * 1.5, vStep = r * Math.sqrt(3);
  for (let row = -1; row < 10; row++) for (let col = -1; col < 10; col++) {
    const cx = col * hStep * 1.15, cy = row * vStep + (col % 2 ? vStep / 2 : 0);
    hex.ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i; if (i === 0) hex.ctx.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); else hex.ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    hex.ctx.closePath(); hex.ctx.stroke();
  }
  const glooHex = finalizeTex(hex.c, 2, 1, true);

  const sky = makeCanvas(32, 512);
  const sg = sky.ctx.createLinearGradient(0, 0, 0, 512);
  sg.addColorStop(0.0, '#2a629a'); sg.addColorStop(0.32, '#5a99c9'); sg.addColorStop(0.52, '#bcd6e6'); sg.addColorStop(0.62, '#f0d8b8'); sg.addColorStop(1.0, '#d9c5ab');
  sky.ctx.fillStyle = sg; sky.ctx.fillRect(0, 0, 32, 512);
  const skyTex = new THREE.CanvasTexture(sky.c); skyTex.colorSpace = THREE.SRGBColorSpace;

  const bk = makeCanvas(128, 256); bk.ctx.fillStyle = '#4a3626'; bk.ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 60; i++) { bk.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(30,20,12,0.45)' : 'rgba(110,85,62,0.35)'; bk.ctx.fillRect(Math.random() * 124, Math.random() * 256, 2 + Math.random() * 5, 18 + Math.random() * 44); }
  const bark = finalizeTex(bk.c, 1, 2, true);

  const makeLeafCard = (palette) => {
    const lf = makeCanvas(256, 256); lf.ctx.clearRect(0, 0, 256, 256);
    lf.ctx.strokeStyle = 'rgba(58,40,26,0.8)'; lf.ctx.lineWidth = 4;
    lf.ctx.beginPath(); lf.ctx.moveTo(128, 240); lf.ctx.lineTo(128, 60); lf.ctx.stroke();
    lf.ctx.beginPath(); lf.ctx.moveTo(128, 170); lf.ctx.lineTo(64, 96); lf.ctx.stroke();
    lf.ctx.beginPath(); lf.ctx.moveTo(128, 150); lf.ctx.lineTo(192, 92); lf.ctx.stroke();
    for (let i = 0; i < 165; i++) {
      const a = Math.random() * Math.PI * 2, rad = Math.sqrt(Math.random()) * 98;
      lf.ctx.save(); lf.ctx.translate(128 + Math.cos(a) * rad, 124 + Math.sin(a) * rad * 0.9);
      lf.ctx.rotate(Math.random() * Math.PI); lf.ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
      lf.ctx.beginPath(); lf.ctx.ellipse(0, 0, 12 + Math.random() * 10, 6 + Math.random() * 6, 0, 0, Math.PI * 2); lf.ctx.fill(); lf.ctx.restore();
    }
    const tex = new THREE.CanvasTexture(lf.c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
  };
  const leafGreen = makeLeafCard(['#1f5425', '#2a6b2e', '#3a8238', '#4a913d', '#1b4720']);
  const leafPink = makeLeafCard(['#e06c9f', '#f28fb6', '#f7b2cd', '#d4588c', '#3c7036']);

  const bmp = makeCanvas(256, 256); bmp.ctx.fillStyle = '#d0d0d0'; bmp.ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 2; r++) {
    const y = 26 + r * 72;
    for (let c = 0; c < 4; c++) { bmp.ctx.fillStyle = '#383838'; bmp.ctx.fillRect(16 + c * 60, y, 34, 42); }
    bmp.ctx.fillStyle = '#f8f8f8'; bmp.ctx.fillRect(0, y + 48, 256, 8);
  }
  const facadeBump = finalizeTex(bmp.c, 1, 1, false);

  return { asphalt, asphaltBump, concrete, grass, vidhanaFacade, glassTower, facadeCream, facadeTerracotta, facadeMustard, facadeLibraryRed, facadeBump, bark, leafGreen, leafPink, water, glooHex, skyTex };
}

export function createSignTexture(title, subtitle = '', bg = '#132a4a', fg = '#ffffff', accent = '#ffbf3f') {
  const { c, ctx } = makeCanvas(512, 128);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent; ctx.fillRect(0, 0, 512, 10); ctx.fillRect(0, 118, 512, 10);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.font = 'bold 44px sans-serif';
  ctx.fillText(title, 256, subtitle ? 64 : 78);
  if (subtitle) { ctx.fillStyle = accent; ctx.font = 'bold 22px sans-serif'; ctx.fillText(subtitle, 256, 100); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
