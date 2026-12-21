// v171: live 3D viewer (boards, dogs), live map preview, claim all
import * as THREE from 'three';
import { dogView } from './dogView';

export const DOG_POWER: Record<string, string> = {
  terrier: '2x Star lasts 15% longer', dalmatian: 'Magnet lasts 25% longer',
  beagle: 'Score +10%', husky: 'Shield lasts 30% longer',
};

function spin(box: HTMLElement, model: THREE.Object3D): () => void {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2.5));
  r.setSize(box.clientWidth, box.clientHeight); box.append(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, box.clientWidth / box.clientHeight, 0.1, 50);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 4, 3);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334488, 2.4), sun);
  const m = model.clone(true); m.position.set(0, 0, 0); m.visible = true;
  const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
  m.scale.multiplyScalar(2 / Math.max(size.x, size.y, size.z));
  m.position.sub(new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()));
  const g = new THREE.Group(); g.add(m); scene.add(g);
  cam.position.set(0, 1.4, 4); cam.lookAt(0, 0, 0);
  let raf = 0;
  const tick = (t: number) => { raf = requestAnimationFrame(tick); g.rotation.y = t / 900; r.render(scene, cam); };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); r.dispose(); r.forceContextLoss(); };
}

export function initShowroom(o: { boards: () => Record<string, THREE.Object3D | undefined>; peek: (id: 'karachi' | 'city') => Promise<void>; unpeek: () => void }) {
  const open = (title: string, note: string, fill: (box: HTMLElement) => () => void) => {
    const v = document.createElement('div'); v.id = 'show3d';
    v.innerHTML = '<div><h3></h3><div class="stage"></div><p></p><button>CLOSE</button></div>';
    v.querySelector('h3')!.textContent = title; v.querySelector('p')!.textContent = note;
    document.body.append(v);
    const free = fill(v.querySelector<HTMLElement>('.stage')!);
    v.querySelector('button')!.onclick = () => { free(); v.remove(); };
  };
  document.addEventListener('click', (e) => {
    const p = (e.target as HTMLElement).closest<HTMLElement>('.shop-item .preview');
    if (!p) return;
    const name = p.closest('.shop-item')!.querySelector('strong')?.textContent ?? '';
    const { dog, board } = p.dataset;
    const model = board ? o.boards()[board] : undefined;
    if (dog) open(name, DOG_POWER[dog] ?? '', (box) => dogView(box, dog));
    else if (model) open(name, '360° live 3D preview', (box) => spin(box, model));
  });
  for (const [cls, id] of [['rail', 'karachi'], ['city', 'city']] as const) {
    const card = document.querySelector(`.mcard.${cls}`);
    if (!card) continue;
    const b = document.createElement('button'); b.textContent = 'LIVE 3D PREVIEW';
    b.onclick = () => {
      document.body.classList.add('peek'); void o.peek(id);
      const back = document.createElement('button'); back.id = 'peekBack'; back.textContent = 'BACK TO MAPS';
      back.onclick = () => { document.body.classList.remove('peek'); o.unpeek(); back.remove(); };
      document.body.append(back);
    };
    card.append(b);
  }
  const list = document.getElementById('questList');
  if (list) {
    const all = document.createElement('button'); all.id = 'claimAll'; all.textContent = 'CLAIM ALL';
    all.onclick = () => {
      for (let i = 0; i < 30; i++) {
        const b = list.querySelector<HTMLButtonElement>('button.claim:not(:disabled)');
        if (!b) break;
        b.click();
      }
    };
    const sync = () => { all.disabled = !list.querySelector('button.claim:not(:disabled)'); };
    new MutationObserver(sync).observe(list, { childList: true, subtree: true }); sync();
    list.before(all);
  }
}
