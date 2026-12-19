import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { makeChakraPlatform } from './chakraPlatform';
import { beatPhase } from './heroMusic';

const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
/** open the game with ?stage=old to get the previous blue Chakra podium back */
export const OLD_STAGE = qs.get('stage') === 'old';
/** Tune on a phone: ?ss=5 (stage width), ?hero=0.55 (hero size on screen), ?rig=4.2 (height of the lights) */
const WIDTH = Number(qs.get('ss')) || 4.7; // stage width in podium units (about 5 fill a phone screen)
export const HERO_SIZE = Number(qs.get('hero')) || 0.4; // hero height as a fraction of the screen width
const RIG_Y = Number(qs.get('rig')) || 3.45;
const RIG_WIDTH = 4;

/** v72: moving stage lights: soft additive beams hanging from the rig, plus two coloured lamps that tint the hero and floor. */
function makeBeams(): THREE.Group {
  const lights = new THREE.Group();
  const top = RIG_Y + 0.15;
  const len = top - 0.4; // from the rig down to the platform
  const colors = [0xb04dff, 0x2fd8ff, 0xff3fc0, 0x4d7bff];
  colors.forEach((c, i) => {
    const geo = new THREE.ConeGeometry(0.55, len, 24, 12, true);
    geo.translate(0, -len / 2, 0); // the pivot is at the lamp
    const pos = geo.attributes.position;
    const base = new THREE.Color(c);
    const rgb: number[] = [];
    for (let v = 0; v < pos.count; v++) {
      const k = Math.pow(1 + pos.getY(v) / len, 1.3); // bright at the lamp, gone at the floor
      rgb.push(base.r * k, base.g * k, base.b * k);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    const beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const x = -1.5 + i;
    beam.position.set(x, top, -1.2);
    beam.frustumCulled = false;
    beam.onBeforeRender = () => {
      const t = performance.now() / 1000;
      beam.rotation.z = Math.sin(t * 1.1 + i * 1.7) * 0.35;
      beam.rotation.x = -0.15 + Math.sin(t * 0.8 + i) * 0.2;
      (beam.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.08 * Math.sin(t * 2.4 + i * 2) + 0.16 * beat();
    };
    lights.add(beam);
  });
  [[0xb04dff, -1.6], [0x2fd8ff, 1.6]].forEach(([c, x]) => {
    const lamp = new THREE.PointLight(c, 7, 7, 2);
    lamp.position.set(x, 2.6, 0.6);
    lights.add(lamp);
  });
  return lights;
}

/** 0..1, jumps on every beat (120 per minute) and fades until the next one */
const beat = () => Math.pow(1 - beatPhase(), 3);

/** v75: confetti that bursts when another hero is picked, and low stage smoke. Purely visual. */
function makeParty(): THREE.Group {
  const g = new THREE.Group();
  const N = 140;
  const colors = ['#ff2fa8', '#19e3ff', '#ffd21f', '#8b4dff', '#38ff9c'].map((c) => new THREE.Color(c));
  const bits = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.14), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), N);
  bits.frustumCulled = false;
  const seeds = Array.from({ length: N }, (_, i) => {
    bits.setColorAt(i, colors[i % colors.length]);
    return { a: Math.random() * Math.PI * 2, v: 0.3 + Math.random() * 1.4, up: 1.5 + Math.random() * 2.2, spin: 3 + Math.random() * 8 };
  });
  const d = new THREE.Object3D();
  let start = -10;
  let last = '';
  const fall = () => {
    requestAnimationFrame(fall);
    const now = performance.now() / 1000;
    const name = document.getElementById('heroTitle')?.textContent || '';
    if (name !== last) {
      last = name;
      start = now;
    }
    const t = now - start;
    seeds.forEach((p, i) => {
      const r = p.v * (1 - Math.exp(-t * 1.6));
      const y = 0.9 + p.up * (1 - Math.exp(-t * 2.2)) - 0.55 * t;
      d.position.set(Math.cos(p.a) * r, y, Math.sin(p.a) * r * 0.5 - 0.3);
      d.rotation.set(t * p.spin, t * p.spin * 0.6, p.a);
      d.scale.setScalar(t < 4 && y > 0.4 ? 1 : 0);
      d.updateMatrix();
      bits.setMatrixAt(i, d.matrix);
    });
    bits.instanceMatrix.needsUpdate = true;
  };
  fall();
  g.add(bits);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const soft = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  soft.addColorStop(0, 'rgba(190,180,255,0.55)');
  soft.addColorStop(1, 'rgba(190,180,255,0)');
  x.fillStyle = soft;
  x.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(c);
  for (let i = 0; i < 9; i++) {
    const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0.35 }));
    puff.scale.set(1.6, 0.6, 1);
    puff.frustumCulled = false;
    const base = -2 + i * 0.5;
    puff.position.set(base, 0.45, i % 2 ? 0.5 : -0.6);
    puff.onBeforeRender = () => {
      puff.position.x = base + Math.sin(performance.now() / 2600 + i * 2) * 0.45;
    };
    g.add(puff);
  }
  return g;
}

/** v74: an LCD wall behind the stage with TRACKOO painted on it (font: Rubik Wet Paint, SIL Open Font License). */
function makeLcd(z: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 640;
  const x = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  let hero = '';
  const paint = () => {
    const bg = x.createLinearGradient(0, 0, 1024, 640);
    bg.addColorStop(0, '#24075c');
    bg.addColorStop(0.5, '#0b1c6e');
    bg.addColorStop(1, '#4a0752');
    x.fillStyle = bg;
    x.fillRect(0, 0, 1024, 640);
    let seed = 7; // fixed seed: the same splashes every time
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const colors = ['#ff2fa8', '#19e3ff', '#ffd21f', '#8b4dff', '#38ff9c'];
    for (let i = 0; i < 260; i++) {
      x.globalAlpha = 0.25 + rnd() * 0.5;
      x.fillStyle = colors[i % colors.length];
      x.beginPath();
      x.arc(rnd() * 1024, rnd() * 640, i < 10 ? 25 + rnd() * 40 : 2 + rnd() * 9, 0, Math.PI * 2);
      x.fill();
    }
    x.globalAlpha = 1;
    x.save();
    x.translate(512, 160);
    x.rotate(-0.04);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.font = '190px TrackooPaint, Impact, sans-serif';
    const word = (dx: number, dy: number) => x.fillText('TRACKOO', dx, dy, 930);
    x.fillStyle = '#19e3ff';
    word(-9, -5);
    x.fillStyle = '#ff2fa8';
    word(10, 9);
    x.strokeStyle = '#07041c';
    x.lineWidth = 22;
    x.strokeText('TRACKOO', 0, 0, 930);
    const fill = x.createLinearGradient(0, -90, 0, 90);
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.45, '#ffe34a');
    fill.addColorStop(1, '#ff7a18');
    x.fillStyle = fill;
    word(0, 0);
    x.restore();
    x.textAlign = 'center';
    x.font = '82px TrackooPaint, Impact, sans-serif';
    x.strokeStyle = '#07041c';
    x.lineWidth = 12;
    x.strokeText(hero, 512, 320, 800);
    x.fillStyle = '#19e3ff';
    x.fillText(hero, 512, 320, 800);
    x.fillStyle = 'rgba(0,0,0,0.16)'; // LCD scan lines
    for (let y = 0; y < 640; y += 6) x.fillRect(0, y, 1024, 2);
    x.strokeStyle = '#6cc6ff';
    x.lineWidth = 12;
    x.strokeRect(6, 6, 1012, 628);
    tex.needsUpdate = true;
  };
  paint();
  new FontFace('TrackooPaint', 'url(fonts/wetpaint.woff2)').load().then((f) => { document.fonts.add(f); paint(); }).catch(() => {});
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 2.44), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }));
  lcd.position.set(0, 2.2, z);
  lcd.onBeforeRender = () => {
    const name = document.getElementById('heroTitle')?.textContent?.trim() || '';
    if (name !== hero) {
      hero = name;
      paint();
    }
    (lcd.material as THREE.MeshBasicMaterial).color.setScalar(0.85 + 0.15 * beat());
  };
  return lcd;
}

/** v76: two small LCD screens with a live camera on the chosen hero: it slowly circles him or her and zooms on the music. */
function makeLiveScreens(stage: THREE.Group): THREE.Group {
  const g = new THREE.Group();
  const rt = new THREE.WebGLRenderTarget(256, 272);
  const cam = new THREE.PerspectiveCamera(30, 256 / 272, 0.1, 500);
  const screen = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: false, fog: false });
  const frame = new THREE.MeshBasicMaterial({ color: 0x6cc6ff, toneMapped: false, fog: false });
  const views: THREE.Object3D[] = [];
  let tick = 0;
  [-1.52, 1.52].forEach((x) => {
    const v = new THREE.Group();
    const border = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.91), frame);
    const view = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.85), screen);
    view.position.z = 0.01;
    v.add(border, view);
    v.position.set(x, 1.0, 0.05);
    views.push(v);
    g.add(v);
  });
  const film = views[0].children[1] as THREE.Mesh;
  film.onBeforeRender = (renderer, scene, main) => {
    if (tick++ % (document.body.dataset.q === 'low' ? 30 : 3)) return; // every third frame is enough for a screen, and easy on the phone
    const t = performance.now() / 1000;
    const angle = Math.sin(t * 0.35) * 0.9;
    const dist = (Math.floor(t / 6) % 2 ? 2.6 : 4.6); // close-up and full body take turns
    const lookY = dist < 3 ? 1.95 : 1.4;
    stage.updateWorldMatrix(true, false);
    const target = stage.localToWorld(new THREE.Vector3(0, lookY, 0));
    cam.position.copy(stage.localToWorld(new THREE.Vector3(Math.sin(angle) * dist, lookY + 0.3, Math.cos(angle) * dist)));
    cam.lookAt(target);
    cam.layers.mask = main.layers.mask;
    cam.updateMatrixWorld();
    const before = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    g.visible = false; // the screens do not film themselves
    renderer.autoClear = true;
    renderer.setRenderTarget(rt);
    renderer.state.buffers.depth.setMask(true);
    renderer.render(scene, cam);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    g.visible = true;
  };
  return g;
}

/** v73: the owner's corporate event stage (original materials and screens) with his lighting rig and moving lights. */
/** v108: audience of real textured people ("Lowpoly People 2" by Loïc Norgeot), seen from behind, hero stage only */
function makeCrowd(frontZ: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'stageCrowd'; // v130: heroStage.ts leaves the crowd out of the camera fit so the stage itself can be bigger
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('models/extra/crowd.glb', (gltf) => {
    gltf.scene.updateMatrixWorld(true);
    const people: THREE.Object3D[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = new THREE.MeshBasicMaterial({ map: (m.material as THREE.MeshStandardMaterial).map, color: 0xd4d4ee, toneMapped: false, fog: false });
      const inner = new THREE.Mesh(m.geometry, mat);
      m.matrixWorld.decompose(inner.position, inner.quaternion, inner.scale);
      const holder = new THREE.Group();
      holder.add(inner);
      const box = new THREE.Box3().setFromObject(holder);
      const c = box.getCenter(new THREE.Vector3());
      inner.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
      holder.scale.setScalar(0.72 / Math.max(box.max.y - box.min.y, 1e-6));
      people.push(holder);
    });
    if (!people.length) return;
    for (let i = 0; i < 18; i++) {
      const row = i < 9 ? 0 : 1, k = i % 9;
      const p = people[(i * 5 + row) % people.length].clone(true);
      const y = -0.78 - row * 0.14;
      p.position.set((k - 4) * 0.32 + row * 0.16, y, frontZ + 0.2 + row * 0.24);
      p.rotation.y = Math.PI + Math.sin(i * 2.3) * 0.25; // facing the stage
      const mesh = p.children[0] as THREE.Mesh;
      mesh.frustumCulled = false;
      g.add(p);
    }
    const base = g.children.map((p) => p.position.y);
    (g.children[0].children[0] as THREE.Mesh).onBeforeRender = () => {
      const t = performance.now() / 1000;
      g.children.forEach((p, i) => { p.position.y = base[i] + Math.abs(Math.sin(t * 3 + i * 1.7)) * 0.03; });
    };
  }, undefined, (e) => console.warn('[Stage] crowd missing:', e));
  return g;
}

export function makeOwnerStage(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ownerStage';
  g.add(makeChakraPlatform());
  const file = 'models/owner_originals/corporate_event_stage.glb';
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
    file,
    (gltf) => {
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      // drop the giant ground sheet and the carpet in front, so that only the stage is measured and drawn
      const drop: THREE.Object3D[] = [];
      model.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const b = new THREE.Box3().setFromObject(o);
        if (b.max.y < 2) drop.push(o);
      });
      drop.forEach((o) => o.removeFromParent());
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      // the hero stands near the front edge, on whatever is under that point
      const ray = new THREE.Raycaster(new THREE.Vector3(mid.x, box.max.y + 10, box.max.z - size.z * 0.3), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(model, true)[0];
      const stand = hit ? hit.point.clone() : new THREE.Vector3(mid.x, box.min.y, box.max.z);
      const s = WIDTH / size.x;
      model.scale.setScalar(s);
      model.position.set(-s * stand.x, 0.4 - s * stand.y, -s * stand.z);
      g.clear();
      g.add(model, makeCrowd(s * (box.max.z - stand.z)), makeLcd(s * (box.min.z - stand.z) - 0.05), makeBeams(), makeParty(), makeLiveScreens(g));
      g.userData.ready = true;
      if (document.body.dataset.q === 'low') g.children.slice(-2, -1).forEach((party) => (party.visible = false)); // weak phone: no confetti / smoke
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
        'models/owner_originals/lighting_rig_lite.glb',
        (rg) => {
          const rig = rg.scene;
          const rb = new THREE.Box3().setFromObject(rig);
          const rs = RIG_WIDTH / (rb.max.x - rb.min.x);
          rig.scale.setScalar(rs);
          rig.position.set(-rs * (rb.min.x + rb.max.x) / 2, RIG_Y - rs * rb.min.y, -1.2 - rs * (rb.min.z + rb.max.z) / 2);
          rig.traverse((o) => o.layers.set(1));
          g.add(rig);
        },
        undefined,
        (e) => console.warn('[OwnerStage] lighting rig could not load:', e),
      );
    },
    undefined,
    (e) => {
      console.warn('[OwnerStage] could not load, the Chakra podium stays:', e);
      // shown on the phone too, so a file that was not uploaded is easy to spot
      const n = document.createElement('div');
      n.textContent = `Stage file missing: public/${file}`;
      n.style.cssText = 'position:fixed;left:8px;bottom:18px;z-index:99999;font:700 11px system-ui;color:#fff;background:#c00;padding:4px 6px;border-radius:6px;pointer-events:none';
      document.body.appendChild(n);
    },
  );
  return g;
}
