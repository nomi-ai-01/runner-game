import * as THREE from 'three';

/**
 * v149: the PLAY text is a real 3D decal lying flat on top of the chakra platform (not an HTML overlay),
 * so it sits ON the surface, in front of the hero's feet, in perspective, and the feet / legs hide it where they stand over it.
 * Look: heavy italic letters, rough chipped edges, gold face, hard bevel, stacked dark-bronze extrusion, soft glow.
 * The #playBtn stays in the page only as the invisible tap area.
 */
const W = 1024, H = 1024;
const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };

/** PLAY teen dafa daire mein: chakra ghoomay to bhi ek hamesha samne parha jata hai */
function paint(lines: string[], dim: boolean): HTMLCanvasElement {
  const out = canvas(), o = out.getContext('2d')!;
  const text = lines.join(' ');
  const size = text.length <= 4 ? 190 : 84, R = 368, track = text.length <= 4 ? 14 : 3;
  o.font = `italic 1000 ${size}px "TrackooUI", system-ui`;
  o.textAlign = 'center'; o.textBaseline = 'middle'; o.lineJoin = 'round';
  const widths = [...text].map((ch) => o.measureText(ch).width + track);
  const total = widths.reduce((a, b) => a + b, 0);
  const g = o.createLinearGradient(0, -size / 2, 0, size / 2);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, '#ffb8ea');
  for (const mid of [90, 210, 330]) {
    let a = (mid * Math.PI) / 180 + total / 2 / R;
    [...text].forEach((ch, i) => {
      a -= widths[i] / 2 / R;
      o.save();
      o.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R);
      o.rotate(a - Math.PI / 2);
      o.shadowColor = '#ff2fb3'; o.shadowBlur = 28;
      o.strokeStyle = '#3b0764'; o.lineWidth = size * 0.2; o.strokeText(ch, 0, 9);
      o.shadowBlur = 0;
      o.strokeStyle = '#ff1f9d'; o.lineWidth = size * 0.11; o.strokeText(ch, 0, 0);
      o.fillStyle = g; o.fillText(ch, 0, 0);
      o.restore();
      a -= widths[i] / 2 / R;
    });
  }
  if (dim) { o.globalCompositeOperation = 'source-atop'; o.fillStyle = 'rgba(20,30,60,0.4)'; o.fillRect(0, 0, W, H); }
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
