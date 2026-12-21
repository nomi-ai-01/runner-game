import * as THREE from 'three';

/**
 * v149: the PLAY text is a real 3D decal lying flat on top of the chakra platform (not an HTML overlay),
 * so it sits ON the surface, in front of the hero's feet, in perspective, and the feet / legs hide it where they stand over it.
 * Look: heavy italic letters, rough chipped edges, gold face, hard bevel, stacked dark-bronze extrusion, soft glow.
 * The #playBtn stays in the page only as the invisible tap area.
 */
const W = 1024, H = 512;

function rng(seed: number) { // deterministic, so the rough edges are the same on every draw (no flicker)
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0; const o = y * w;
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / k;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function canvas(): HTMLCanvasElement { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }

function tinted(mask: HTMLCanvasElement, fill: string | CanvasGradient): HTMLCanvasElement {
  const c = canvas(), x = c.getContext('2d')!;
  x.drawImage(mask, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = fill; x.fillRect(0, 0, W, H);
  return c;
}

/** the rough, chipped letter mask: white where there is paint */
function roughMask(lines: string[]): { mask: HTMLCanvasElement; top: number; bot: number } {
  const c = canvas(), x = c.getContext('2d')!;
  const fam = '"TrackooUI","Trebuchet MS",Impact,system-ui,sans-serif';
  const n = lines.length;
  let fs = Math.floor((H * (n > 1 ? 0.47 : 0.56)) / n);
  x.font = `italic 1000 ${fs}px ${fam}`;
  const widest = Math.max(...lines.map((l) => x.measureText(l).width + l.length * fs * 0.06));
  if (widest > W * 0.86) fs = Math.floor(fs * (W * 0.86) / widest);
  x.font = `italic 1000 ${fs}px ${fam}`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineJoin = 'round';
  const lh = fs * (n > 1 ? 1.16 : 1.02), y0 = H * 0.46 - ((n - 1) * lh) / 2;
  const r = rng(7);
  const draw = (dx: number, dy: number, lw: number) => {
    x.lineWidth = lw;
    lines.forEach((t, i) => {
      const sp = fs * 0.06; // letter spacing, letter by letter so it also works where ctx.letterSpacing does not exist
      const widths = [...t].map((ch) => x.measureText(ch).width + sp);
      let px = W / 2 - widths.reduce((a, b) => a + b, 0) / 2;
      [...t].forEach((ch, k) => { x.textAlign = 'left'; x.strokeText(ch, px + dx, y0 + i * lh + dy); x.fillText(ch, px + dx, y0 + i * lh + dy); px += widths[k]; });
    });
  };
  draw(0, 0, fs * 0.05);
  for (let k = 0; k < 10; k++) draw((r() - 0.5) * fs * 0.045, (r() - 0.5) * fs * 0.045, fs * 0.04); // bumpy outline
  const img = x.getImageData(0, 0, W, H);
  const a = new Float32Array(W * H);
  for (let i = 0; i < a.length; i++) a[i] = img.data[i * 4 + 3] / 255;
  const b = boxBlur(boxBlur(a, W, H, 3), W, H, 3);
  // two scales of random noise: small chips and larger bites along the edge
  const nS = new Float32Array(W * H), nL = new Float32Array(W * H);
  for (let i = 0; i < nS.length; i++) { nS[i] = r(); nL[i] = r(); }
  const bigNoise = boxBlur(boxBlur(nL, W, H, 5), W, H, 5);
  let minY = H, maxY = 0;
  for (let i = 0; i < a.length; i++) {
    const nn = (nS[i] - 0.5) * 0.7 + (bigNoise[i] - 0.5) * 6.4;
    let on = b[i] + nn * 0.55 > 0.5;
    if (on && b[i] > 0.97 && nS[i] > 0.9985) on = false; // a few worn pin-holes inside the letters
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = on ? 255 : 0;
    if (on) { const yy = (i / W) | 0; if (yy < minY) minY = yy; if (yy > maxY) maxY = yy; }
  }
  x.clearRect(0, 0, W, H); x.putImageData(img, 0, 0);
  return { mask: c, top: minY, bot: maxY };
}

function paint(lines: string[], dim: boolean): HTMLCanvasElement {
  const { mask, top, bot } = roughMask(lines);
  const out = canvas(), o = out.getContext('2d')!;
  const hFace = Math.max(8, bot - top);

  // soft golden glow + contact shadow under everything
  o.save(); o.shadowColor = 'rgba(255,190,40,0.85)'; o.shadowBlur = 38; o.globalAlpha = 0.55; o.drawImage(tinted(mask, '#ffb400'), 0, 20); o.restore();
  o.save(); o.shadowColor = 'rgba(0,0,0,0.7)'; o.shadowBlur = 14; o.drawImage(tinted(mask, '#1a0b00'), 6, 26); o.restore();

  // stacked extrusion: bronze going dark towards the bottom (the "thickness" of the carved letters)
  const DEPTH = 18;
  for (let k = DEPTH; k >= 1; k--) {
    const t = k / DEPTH;
    const col = `rgb(${Math.round(210 - 150 * t)},${Math.round(125 - 95 * t)},${Math.round(14 - 12 * t)})`;
    o.drawImage(tinted(mask, col), 0, k * 1.4);
  }

  // face: vertical gold gradient
  const g = o.createLinearGradient(0, top, 0, bot);
  g.addColorStop(0, '#fffbd0'); g.addColorStop(0.32, '#ffe066'); g.addColorStop(0.55, '#f5b61e'); g.addColorStop(0.78, '#d98a0a'); g.addColorStop(1, '#a85f00');
  const face = tinted(mask, g);
  const fx = face.getContext('2d')!;
  fx.globalCompositeOperation = 'source-atop';
  // scratches and grain, so it looks worn and rough instead of clean plastic
  const r = rng(21);
  fx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const px = W * 0.08 + r() * W * 0.84, py = top + r() * hFace, len = 12 + r() * 46, ang = -0.9 + r() * 0.5;
    fx.strokeStyle = r() > 0.45 ? `rgba(90,40,0,${0.18 + r() * 0.25})` : `rgba(255,248,200,${0.12 + r() * 0.2})`;
    fx.lineWidth = 1 + r() * 2.2;
    fx.beginPath(); fx.moveTo(px, py); fx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); fx.stroke();
  }
  for (let i = 0; i < 900; i++) { fx.fillStyle = `rgba(70,30,0,${r() * 0.22})`; fx.fillRect(W * 0.05 + r() * W * 0.9, top + r() * hFace, 1 + r() * 3, 1 + r() * 3); }
  o.drawImage(face, 0, 0);

  // bevel: light on the upper-left edges, dark on the lower-right edges (hard 3D edge)
  const edge = (dx: number, dy: number, col: string, alpha: number) => {
    const e = canvas(), ex = e.getContext('2d')!;
    ex.drawImage(mask, 0, 0);
    ex.globalCompositeOperation = 'destination-out';
    ex.drawImage(mask, dx, dy);
    o.save(); o.globalAlpha = alpha; o.drawImage(tinted(e, col), 0, 0); o.restore();
  };
  edge(5, 5, '#fffdf0', 0.95);
  edge(2, 2, '#ffffff', 0.7);
  edge(-5, -5, '#7a3f00', 0.85);

  if (dim) { // while the game is still loading: same letters, calmer
    o.globalCompositeOperation = 'source-atop'; o.fillStyle = 'rgba(20,30,60,0.35)'; o.fillRect(0, 0, W, H);
  }
  return out;
}

export class PlayDecal {
  readonly mesh: THREE.Mesh;
  private tex: THREE.CanvasTexture;
  private key = '';
  private pulse = 0;
  private lastFont = false;

  constructor() {
    const c = canvas();
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    this.tex.generateMipmaps = true;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, H / W), mat);
    this.mesh.rotation.x = -Math.PI / 2; // lying flat
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  /** text as shown on the button, e.g. "PLAY", "LOADING..." or "UNLOCK\n60 GOLD" */
  setText(text: string, dim: boolean) {
    const fontReady = !('fonts' in document) || document.fonts.check('italic 1000 40px "TrackooUI"');
    const key = `${text}|${dim ? 1 : 0}`;
    if (key === this.key && fontReady === this.lastFont) return;
    if (!fontReady && 'fonts' in document) void document.fonts.load('italic 1000 40px "TrackooUI"').then(() => { this.key = ''; }).catch(() => {});
    this.key = key; this.lastFont = fontReady;
    const c = paint(text.split('\n').filter(Boolean), dim);
    (this.tex.image as HTMLCanvasElement).getContext('2d')!.clearRect(0, 0, W, H);
    (this.tex.image as HTMLCanvasElement).getContext('2d')!.drawImage(c, 0, 0);
    this.tex.needsUpdate = true;
  }

  /** world placement: centre on the top face of the chakra, width in metres */
  place(x: number, y: number, z: number, width: number, dt: number, yaw = 0) {
    this.mesh.rotation.z = yaw;
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set(width, width, 1);
    this.pulse += dt;
    const k = 0.93 + 0.07 * Math.sin(this.pulse * 3.2);
    (this.mesh.material as THREE.MeshBasicMaterial).color.setScalar(k);
    this.mesh.visible = true;
  }
  hide() { this.mesh.visible = false; }
}
