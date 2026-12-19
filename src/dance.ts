import * as THREE from 'three';

/** Mixamo clips saved as small JSON (public/models/dance/), retargeted by bone name onto any of our heroes. */
export async function loadClip(file: string, root: THREE.Object3D, hipRestY: number, move = false): Promise<THREE.AnimationClip> {
  const r = await fetch(`models/dance/${file}.json`);
  if (!r.ok) throw new Error(`dance ${file}: ${r.status}`);
  const json = await r.json();
  const bare = (n: string) => n.replace(/^mixamorig\d*:?/, '');
  const bones = new Map<string, string>();
  root.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(bare(o.name), o.name); });
  const tracks: THREE.KeyframeTrack[] = [];
  const k = hipRestY / json.hipY;
  for (const t of json.tracks) {
    const [node, prop] = t.name.split('.');
    const to = bones.get(bare(node));
    if (!to) continue;
    if (prop === 'position') {
      // stay on the spot: x / z are held at the start, only the up / down movement is kept
      const v = t.values.map((n: number, i: number) => (i % 3 === 1 ? n * k : move ? (n - t.values[i % 3]) * k : 0));
      tracks.push(new THREE.VectorKeyframeTrack(`${to}.position`, t.times, v));
    } else tracks.push(new THREE.QuaternionKeyframeTrack(`${to}.quaternion`, t.times, t.values));
  }
  return new THREE.AnimationClip(file, json.duration, tracks);
}

export function findHips(root: THREE.Object3D): THREE.Object3D | undefined {
  let h: THREE.Object3D | undefined;
  root.traverse((o) => { if (!h && /Hips$/i.test(o.name)) h = o; });
  return h;
}

/** Heroes page: one dance after another, in shuffled order, with a soft cross-fade. */
export class Dancer {
  private bag: number[] = [];
  private current?: THREE.AnimationAction;
  private left = 0;
  private busy = false;
  private stopped = false;

  constructor(private mixer: THREE.AnimationMixer, private root: THREE.Object3D, private hipRestY: number, private idle?: THREE.AnimationAction) {}

  update(dt: number) {
    this.left -= dt;
    if (this.busy || this.left > 0) return;
    if (!this.bag.length) this.bag = Array.from({ length: 13 }, (_, i) => i).sort(() => Math.random() - 0.5);
    this.busy = true;
    loadClip(`d${this.bag.pop()}`, this.root, this.hipRestY)
      .then((clip) => {
        if (this.stopped) return;
        const next = this.mixer.clipAction(clip);
        next.reset().play();
        const from = this.current ?? this.idle;
        if (from) next.crossFadeFrom(from, 0.4, false);
        this.current = next;
        this.left = Math.max(3, Math.min(10, clip.duration) - 0.4);
      })
      .catch((e) => { console.warn('[Dancer]', e); this.left = 3; })
      .finally(() => { this.busy = false; });
  }

  stop() {
    this.stopped = true;
    this.current?.stop();
  }
}
