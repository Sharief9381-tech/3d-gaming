import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

function finalizeTex(canvas, rx = 1, ry = 1, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function addNoise(ctx, w, h, alpha = 0.08, dark = true) {
  const count = Math.min(2800, Math.floor((w * h) / 110));
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const v = dark ? Math.floor(Math.random() * 90) : 160 + Math.floor(Math.random() * 95);
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * Math.random()})`;
    ctx.fillRect(x, y, 2, 2);
  }
}

export function createTextures() {
  // 1. Realistic Asphalt Road
  const road = makeCanvas(256, 256);
  road.ctx.fillStyle = '#33363b';
  road.ctx.fillRect(0, 0, 256, 256);
  addNoise(road.ctx, 256, 256, 0.22, true);
  addNoise(road.ctx, 256, 256, 0.08, false);
  // Subtle wheel tracks
  road.ctx.fillStyle = 'rgba(18,20,22,0.22)';
  road.ctx.fillRect(42, 0, 34, 256);
  road.ctx.fillRect(180, 0, 34, 256);
  const asphalt = finalizeTex(road.c, 1, 1, true);

  // Asphalt Bump
  const roadB = makeCanvas(256, 256);
  roadB.ctx.fillStyle = '#808080';
  roadB.ctx.fillRect(0, 0, 256, 256);
  addNoise(roadB.ctx, 256, 256, 0.45, false);
  addNoise(roadB.ctx, 256, 256, 0.45, true);
  const asphaltBump = finalizeTex(roadB.c, 1, 1, false);

  // 2. Concrete Sidewalk / Plaza Paving (512x512 crisp tiled detail)
  const conc = makeCanvas(512, 512);
  conc.ctx.fillStyle = '#aba69c';
  conc.ctx.fillRect(0, 0, 512, 512);
  addNoise(conc.ctx, 512, 512, 0.16, true);
  addNoise(conc.ctx, 512, 512, 0.08, false);
  // Subtle paving slab variation
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const shade = Math.floor((Math.random() - 0.5) * 18);
      conc.ctx.fillStyle = shade > 0 ? `rgba(255,250,240,${shade / 255})` : `rgba(40,38,34,${-shade / 255})`;
      conc.ctx.fillRect(col * 128 + 2, row * 128 + 2, 124, 124);
    }
  }
  conc.ctx.strokeStyle = 'rgba(58,54,48,0.42)';
  conc.ctx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    conc.ctx.beginPath(); conc.ctx.moveTo(i, 0); conc.ctx.lineTo(i, 512); conc.ctx.stroke();
    conc.ctx.beginPath(); conc.ctx.moveTo(0, i); conc.ctx.lineTo(512, i); conc.ctx.stroke();
  }
  const concrete = finalizeTex(conc.c, 3, 3, true);

  // 3. Natural Lush Cubbon Park Grass (512x512 fine blades & dappled soil — never pixelated!)
  const gr = makeCanvas(512, 512);
  gr.ctx.fillStyle = '#476832';
  gr.ctx.fillRect(0, 0, 512, 512);
  // Soft organic dappled soil & moss patches
  for (let i = 0; i < 42; i++) {
    const px = Math.random() * 512;
    const py = Math.random() * 512;
    const rad = 26 + Math.random() * 68;
    const gPatch = gr.ctx.createRadialGradient(px, py, 2, px, py, rad);
    const warm = Math.random() > 0.55;
    gPatch.addColorStop(0, warm ? 'rgba(98,128,54,0.28)' : 'rgba(42,66,28,0.3)');
    gPatch.addColorStop(1, 'rgba(71,104,50,0)');
    gr.ctx.fillStyle = gPatch;
    gr.ctx.beginPath(); gr.ctx.arc(px, py, rad, 0, Math.PI * 2); gr.ctx.fill();
  }
  // Fine crisp grass blades
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    gr.ctx.fillStyle = Math.random() > 0.48 ? 'rgba(104,142,58,0.38)' : 'rgba(36,58,22,0.36)';
    gr.ctx.fillRect(x, y, 2, 4 + Math.random() * 3);
  }
  // Subtle fallen Tabebuia petals
  for (let i = 0; i < 90; i++) {
    gr.ctx.fillStyle = 'rgba(218,150,174,0.32)';
    gr.ctx.fillRect(Math.random() * 512, Math.random() * 512, 2.5, 2.5);
  }
  const grass = finalizeTex(gr.c, 16, 16, true);

  // Soft radial alpha mask so Cubbon Park melts organically into surrounding ground!
  const pm = makeCanvas(256, 256);
  const pmg = pm.ctx.createRadialGradient(128, 128, 72, 128, 128, 126);
  pmg.addColorStop(0.0, 'rgba(255,255,255,1)');
  pmg.addColorStop(0.76, 'rgba(255,255,255,0.96)');
  pmg.addColorStop(1.0, 'rgba(255,255,255,0)');
  pm.ctx.fillStyle = pmg;
  pm.ctx.fillRect(0, 0, 256, 256);
  const parkMask = new THREE.CanvasTexture(pm.c);

  // Crisp Urban Courtyard Ground (replaces blurry satellite pixels at eye level!)
  const ug = makeCanvas(512, 512);
  ug.ctx.fillStyle = '#8b877d';
  ug.ctx.fillRect(0, 0, 512, 512);
  addNoise(ug.ctx, 512, 512, 0.22, true);
  addNoise(ug.ctx, 512, 512, 0.12, false);
  // Subtle dry soil & pavement blocks
  for (let i = 0; i < 28; i++) {
    const px = Math.random() * 512;
    const py = Math.random() * 512;
    const rad = 32 + Math.random() * 75;
    const ugP = ug.ctx.createRadialGradient(px, py, 4, px, py, rad);
    ugP.addColorStop(0, Math.random() > 0.4 ? 'rgba(98,108,82,0.22)' : 'rgba(116,108,96,0.24)');
    ugP.addColorStop(1, 'rgba(139,135,125,0)');
    ug.ctx.fillStyle = ugP;
    ug.ctx.beginPath(); ug.ctx.arc(px, py, rad, 0, Math.PI * 2); ug.ctx.fill();
  }
  ug.ctx.strokeStyle = 'rgba(62,59,54,0.24)';
  ug.ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ug.ctx.beginPath(); ug.ctx.moveTo(i, 0); ug.ctx.lineTo(i, 512); ug.ctx.stroke();
    ug.ctx.beginPath(); ug.ctx.moveTo(0, i); ug.ctx.lineTo(512, i); ug.ctx.stroke();
  }
  const urbanGround = finalizeTex(ug.c, 42, 42, true);

  // 4. Vidhana Soudha Neo-Dravidian Granite Facade
  const vs = makeCanvas(256, 256);
  vs.ctx.fillStyle = '#d8cbb8';
  vs.ctx.fillRect(0, 0, 256, 256);
  addNoise(vs.ctx, 256, 256, 0.1, true);
  // Granite stone courses
  vs.ctx.strokeStyle = 'rgba(120,104,84,0.28)';
  vs.ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 16) {
    vs.ctx.beginPath(); vs.ctx.moveTo(0, y); vs.ctx.lineTo(256, y); vs.ctx.stroke();
  }
  // Arched recessed windows
  for (let row = 0; row < 2; row++) {
    const by = row === 0 ? 48 : 162;
    for (let col = 0; col < 4; col++) {
      const bx = 18 + col * 60;
      vs.ctx.fillStyle = '#383028';
      vs.ctx.fillRect(bx, by, 30, 56);
      vs.ctx.beginPath();
      vs.ctx.arc(bx + 15, by, 15, Math.PI, 0);
      vs.ctx.fill();
      vs.ctx.strokeStyle = '#9e8d75';
      vs.ctx.lineWidth = 3;
      vs.ctx.strokeRect(bx - 1, by, 32, 57);
      // subtle warm interior glint
      vs.ctx.fillStyle = 'rgba(255,220,150,0.22)';
      vs.ctx.fillRect(bx + 4, by + 6, 22, 42);
    }
  }
  // Cornice bands
  vs.ctx.fillStyle = '#b9a890';
  vs.ctx.fillRect(0, 118, 256, 12);
  vs.ctx.fillRect(0, 236, 256, 18);
  const vidhanaFacade = finalizeTex(vs.c, 2, 1, true);

  // 5. Realistic Glass IT Tower Curtain Wall (UB City / Electronic City)
  const gl = makeCanvas(256, 256);
  const grad = gl.ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#1f4964');
  grad.addColorStop(0.5, '#3b7a9e');
  grad.addColorStop(1, '#18374d');
  gl.ctx.fillStyle = grad;
  gl.ctx.fillRect(0, 0, 256, 256);
  // Subtle sky reflection bands
  gl.ctx.fillStyle = 'rgba(210,240,255,0.16)';
  gl.ctx.beginPath();
  gl.ctx.moveTo(0, 40); gl.ctx.lineTo(140, 0); gl.ctx.lineTo(200, 0); gl.ctx.lineTo(0, 95);
  gl.ctx.fill();
  // Window grid & interior lights
  for (let y = 0; y < 256; y += 32) {
    gl.ctx.fillStyle = '#0e1d28';
    gl.ctx.fillRect(0, y, 256, 5);
    for (let x = 0; x < 256; x += 32) {
      if (Math.random() > 0.62) {
        gl.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,235,190,0.22)' : 'rgba(130,210,250,0.18)';
        gl.ctx.fillRect(x + 3, y + 7, 26, 21);
      }
      gl.ctx.fillStyle = '#142634';
      gl.ctx.fillRect(x, y, 3, 32);
    }
  }
  const glassTower = finalizeTex(gl.c, 2, 3, true);

  // 6. Bengaluru Commercial / Residential Stucco Facade
  const buildFacade = (baseColor, shutterColor) => {
    const f = makeCanvas(256, 256);
    f.ctx.fillStyle = baseColor;
    f.ctx.fillRect(0, 0, 256, 256);
    addNoise(f.ctx, 256, 256, 0.1, true);
    // Upper floor windows + balconies
    for (let r = 0; r < 2; r++) {
      const y = 26 + r * 72;
      for (let c = 0; c < 4; c++) {
        const x = 16 + c * 60;
        f.ctx.fillStyle = '#24303c';
        f.ctx.fillRect(x, y, 34, 42);
        f.ctx.fillStyle = 'rgba(180,215,240,0.28)';
        f.ctx.fillRect(x + 3, y + 3, 13, 36);
        f.ctx.strokeStyle = '#ece6dc';
        f.ctx.lineWidth = 2;
        f.ctx.strokeRect(x, y, 34, 42);
      }
      // Balcony slab shadow
      f.ctx.fillStyle = 'rgba(0,0,0,0.18)';
      f.ctx.fillRect(0, y + 48, 256, 8);
    }
    // Ground floor shuttered shops
    for (let c = 0; c < 3; c++) {
      const x = 14 + c * 82;
      f.ctx.fillStyle = shutterColor;
      f.ctx.fillRect(x, 180, 62, 74);
      f.ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      f.ctx.lineWidth = 2;
      for (let sy = 188; sy < 252; sy += 8) {
        f.ctx.beginPath(); f.ctx.moveTo(x, sy); f.ctx.lineTo(x + 62, sy); f.ctx.stroke();
      }
    }
    return finalizeTex(f.c, 1, 1, true);
  };

  const facadeCream = buildFacade('#dfd5c3', '#52606d');
  const facadeTerracotta = buildFacade('#c47458', '#42474e');
  const facadeMustard = buildFacade('#d4b168', '#3e4c59');
  const facadeLibraryRed = buildFacade('#9e342f', '#5a2220');

  // 7. Realistic Lake Water Ripples (Ulsoor Lake)
  const wt = makeCanvas(256, 256);
  wt.ctx.fillStyle = '#155c78';
  wt.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 14 + Math.random() * 28;
    wt.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(90,190,220,0.16)' : 'rgba(10,48,68,0.22)';
    wt.ctx.fillRect(x, y, w, 2);
  }
  const water = finalizeTex(wt.c, 6, 6, true);

  // 8. Tactical Hex Gloo Wall Texture
  const hex = makeCanvas(256, 256);
  hex.ctx.fillStyle = '#176b8c';
  hex.ctx.fillRect(0, 0, 256, 256);
  hex.ctx.strokeStyle = 'rgba(130, 240, 255, 0.72)';
  hex.ctx.lineWidth = 3;
  const r = 22;
  const hStep = r * 1.5;
  const vStep = r * Math.sqrt(3);
  for (let row = -1; row < 10; row++) {
    for (let col = -1; col < 10; col++) {
      const cx = col * hStep * 1.15;
      const cy = row * vStep + (col % 2 ? vStep / 2 : 0);
      hex.ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const px = cx + r * Math.cos(a);
        const py = cy + r * Math.sin(a);
        if (i === 0) hex.ctx.moveTo(px, py);
        else hex.ctx.lineTo(px, py);
      }
      hex.ctx.closePath();
      hex.ctx.stroke();
    }
  }
  const glooHex = finalizeTex(hex.c, 2, 1, true);

  // 9. Realistic Golden-Afternoon Sky Dome
  const sky = makeCanvas(32, 512);
  const sg = sky.ctx.createLinearGradient(0, 0, 0, 512);
  sg.addColorStop(0.0, '#2a629a');
  sg.addColorStop(0.32, '#5a99c9');
  sg.addColorStop(0.52, '#bcd6e6');
  sg.addColorStop(0.62, '#f0d8b8');
  sg.addColorStop(1.0, '#d9c5ab');
  sky.ctx.fillStyle = sg;
  sky.ctx.fillRect(0, 0, 32, 512);
  const skyTex = new THREE.CanvasTexture(sky.c);
  skyTex.colorSpace = THREE.SRGBColorSpace;

  // 10. Realistic Tree Bark Texture
  const bk = makeCanvas(128, 256);
  bk.ctx.fillStyle = '#4a3626';
  bk.ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 60; i++) {
    bk.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(30,20,12,0.45)' : 'rgba(110,85,62,0.35)';
    bk.ctx.fillRect(Math.random() * 124, Math.random() * 256, 2 + Math.random() * 5, 18 + Math.random() * 44);
  }
  const bark = finalizeTex(bk.c, 1, 2, true);

  // 11. Realistic Alpha-Cutout Leaf Cluster Cards (rain tree & pink Tabebuia blossom!)
  const makeLeafCard = (palette) => {
    const lf = makeCanvas(256, 256);
    lf.ctx.clearRect(0, 0, 256, 256);
    // Tiny dark twigs
    lf.ctx.strokeStyle = 'rgba(58,40,26,0.8)';
    lf.ctx.lineWidth = 4;
    lf.ctx.beginPath(); lf.ctx.moveTo(128, 240); lf.ctx.lineTo(128, 60); lf.ctx.stroke();
    lf.ctx.beginPath(); lf.ctx.moveTo(128, 170); lf.ctx.lineTo(64, 96); lf.ctx.stroke();
    lf.ctx.beginPath(); lf.ctx.moveTo(128, 150); lf.ctx.lineTo(192, 92); lf.ctx.stroke();
    // Layered organic leaves
    for (let i = 0; i < 165; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * 98;
      const lx = 128 + Math.cos(a) * rad;
      const ly = 124 + Math.sin(a) * rad * 0.9;
      lf.ctx.save();
      lf.ctx.translate(lx, ly);
      lf.ctx.rotate(Math.random() * Math.PI);
      lf.ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
      lf.ctx.beginPath();
      lf.ctx.ellipse(0, 0, 12 + Math.random() * 10, 6 + Math.random() * 6, 0, 0, Math.PI * 2);
      lf.ctx.fill();
      lf.ctx.restore();
    }
    const tex = new THREE.CanvasTexture(lf.c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  const leafGreen = makeLeafCard(['#1e4722', '#295b2a', '#356d30', '#427c36', '#193b1c']);
  const leafPink = makeLeafCard(['#c26d8b', '#d188a1', '#dfb0c0', '#2d582e', '#3a6a35', '#b85c7b']);

  // 12. High-Detail Building Bump Map (recessed windows & stone lines)
  const bmp = makeCanvas(256, 256);
  bmp.ctx.fillStyle = '#d0d0d0';
  bmp.ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 2; r++) {
    const y = 26 + r * 72;
    for (let c = 0; c < 4; c++) {
      bmp.ctx.fillStyle = '#383838';
      bmp.ctx.fillRect(16 + c * 60, y, 34, 42);
    }
    bmp.ctx.fillStyle = '#f8f8f8';
    bmp.ctx.fillRect(0, y + 48, 256, 8);
  }
  const facadeBump = finalizeTex(bmp.c, 1, 1, false);

  // 13. Soft Realistic Cumulus Cloud Sprite Texture
  const cl = makeCanvas(256, 128);
  cl.ctx.clearRect(0, 0, 256, 128);
  const puffs = [
    [68, 78, 42], [110, 56, 52], [156, 62, 46], [192, 80, 36], [126, 82, 48],
  ];
  for (const [px, py, pr] of puffs) {
    const cg = cl.ctx.createRadialGradient(px, py - pr * 0.18, pr * 0.1, px, py, pr);
    cg.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    cg.addColorStop(0.55, 'rgba(242, 246, 252, 0.58)');
    cg.addColorStop(1.0, 'rgba(225, 236, 248, 0.0)');
    cl.ctx.fillStyle = cg;
    cl.ctx.beginPath();
    cl.ctx.arc(px, py, pr, 0, Math.PI * 2);
    cl.ctx.fill();
  }
  const cloudTex = new THREE.CanvasTexture(cl.c);
  cloudTex.colorSpace = THREE.SRGBColorSpace;

  // 14. Modern Warm Corporate Glass / Concrete Bengaluru Office Facade (subtle natural tones!)
  const mod = makeCanvas(256, 256);
  mod.ctx.fillStyle = '#c8cbd0';
  mod.ctx.fillRect(0, 0, 256, 256);
  addNoise(mod.ctx, 256, 256, 0.08, true);
  for (let y = 14; y < 248; y += 46) {
    mod.ctx.fillStyle = '#25394a';
    mod.ctx.fillRect(10, y, 236, 26);
    mod.ctx.fillStyle = 'rgba(182, 212, 232, 0.18)';
    mod.ctx.fillRect(12, y + 2, 95, 22);
    mod.ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    mod.ctx.fillRect(0, y + 26, 256, 4);
    mod.ctx.fillStyle = '#adb3bc';
    mod.ctx.fillRect(0, y + 30, 256, 16);
    for (let x = 10; x < 246; x += 48) {
      mod.ctx.fillStyle = '#7e8691';
      mod.ctx.fillRect(x, y, 4, 26);
    }
  }
  const facadeModern = finalizeTex(mod.c, 1, 1, true);

  return {
    asphalt,
    asphaltBump,
    concrete,
    grass,
    parkMask,
    urbanGround,
    vidhanaFacade,
    glassTower,
    facadeCream,
    facadeTerracotta,
    facadeMustard,
    facadeLibraryRed,
    facadeModern,
    facadeBump,
    bark,
    leafGreen,
    leafPink,
    water,
    glooHex,
    skyTex,
    cloudTex,
  };
}

export function createSignTexture(title, subtitle = '', bg = '#132a4a', fg = '#ffffff', accent = '#ffbf3f') {
  const { c, ctx } = makeCanvas(512, 128);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 118, 512, 10);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText(title, 256, subtitle ? 64 : 78);
  if (subtitle) {
    ctx.fillStyle = accent;
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(subtitle, 256, 100);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}