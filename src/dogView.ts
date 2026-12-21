// v156: small live 3D dog (Dog House page and game-over card): head turns, tail wags
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { dogSkin } from './dogSkins';

/** Draws into `box`; returns a function that frees everything. */
export function dogView(box: HTMLElement, id: string): () => void {
  let r: THREE.WebGLRenderer;
  try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return () => {}; }
  const w = box.clientWidth || 300, h = box.clientHeight || 260;
  r.setPixelRatio(Math.min(devicePixelRatio, 2.5));
  r.setSize(w, h);
  box.append(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 50), clock = new THREE.Clock();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x664466, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(2, 3, 4); scene.add(sun);
  let dead = false, raf = 0, mixer: THREE.AnimationMixer | null = null;
  const bones: { b: THREE.Object3D; q: THREE.Quaternion; tail: boolean }[] = [];
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(dogSkin(id).file, (g) => {
    if (dead) return;
    const m = g.scene, size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    m.scale.setScalar(1.6 / Math.max(size.x, size.y, size.z));
    const c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
    m.position.sub(c);
    const turn = new THREE.Group(); turn.add(m); turn.rotation.y = 0.7; scene.add(turn);
    m.traverse((o) => {
      o.frustumCulled = false;
      if ((o as THREE.Bone).isBone && /tail|head/i.test(o.name)) bones.push({ b: o, q: o.quaternion.clone(), tail: /tail/i.test(o.name) });
    });
    mixer = new THREE.AnimationMixer(m);
    const idle = THREE.AnimationClip.findByName(g.animations, 'Idle') ?? g.animations[0];
    if (idle) mixer.clipAction(idle).play();
  });
  cam.position.set(0, 0.5, 4.2); cam.lookAt(0, 0, 0);
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    for (const x of bones) x.b.quaternion.copy(x.q);
    mixer?.update(dt);
    if (!box.getClientRects().length) return; // hidden: do not draw
    for (const x of bones) { if (x.tail) x.b.rotateZ(Math.sin(t * 11) * 0.28); else x.b.rotateY(Math.sin(t * 1.6) * 0.3); }
    r.render(scene, cam);
  };
  tick();
  return () => { dead = true; cancelAnimationFrame(raf); r.dispose(); r.forceContextLoss(); r.domElement.remove(); };
}
