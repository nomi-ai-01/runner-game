/** v77: Lucky Spin (one free spin a day) and the day / night / rain button on the home screen. */
import * as THREE from 'three';
import { writeSave } from './save';
import { claimFx } from './claim';

type G = { scene: THREE.Scene; camera: THREE.PerspectiveCamera; heroSpinRoot: THREE.Object3D; save: { coins: number; tokens: number }; state: string; menuTab: string; refreshMenu(): void };

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export function installExtras(game: unknown) {
  const g = game as G;
  const style = document.createElement('style');
  style.textContent = `#xbar{position:fixed;left:10px;top:74px;z-index:6;display:flex;flex-direction:column;gap:10px}
#xbar button,#spin button{border:2px solid #7fd0ff;background:linear-gradient(#2f7bea,#0a2c85);color:#fff;font:800 13px system-ui;border-radius:14px;box-shadow:0 4px 0 #061a52}
#xbar button{width:46px;height:46px;border:2px solid #ffd76a;border-radius:15px;box-shadow:inset 0 2px 0 #ffffffb0,inset 0 -4px 8px #00123f80,0 4px 0 #8a5a06,0 8px 12px #0008}
#spin{position:fixed;inset:0;z-index:60;overflow:hidden;background:radial-gradient(ellipse at 50% 35%,#2459c9 0%,#102d79 42%,#06163f 78%,#030b22 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:18px 12px;color:#fff;font:800 20px system-ui;isolation:isolate}
#spin:before{content:'';position:absolute;inset:0;z-index:-1;pointer-events:none;background:repeating-radial-gradient(circle at 50% 48%,transparent 0 42px,#8bdcff0a 43px 45px);box-shadow:inset 0 0 70px #0009}
#spin:after{content:'';position:absolute;z-index:-1;width:min(94vw,430px);aspect-ratio:1;border:1px solid #9ceaff33;border-radius:50%;box-shadow:0 0 35px #28a9ff20,inset 0 0 35px #28a9ff18;pointer-events:none}
#spin .t{font:1000 clamp(27px,7vw,36px)/1 system-ui;letter-spacing:2.5px;color:#ffd83d;text-shadow:0 2px 0 #9a5c00,0 5px 0 #643900,0 9px 18px #000b}
#spin .c{width:min(88vw,400px);aspect-ratio:1;display:block}
#spin .r{min-height:34px;min-width:min(82vw,330px);padding:7px 16px;border:1px solid #8fdcff66;border-radius:14px;background:linear-gradient(180deg,#153b86dd,#071b4ddd);box-shadow:inset 0 1px 0 #ffffff33,0 5px 14px #0006;text-align:center;font:900 19px/1.2 system-ui;color:#fff;text-shadow:0 2px 6px #000}
#spin button{padding:13px 34px;font-size:17px;min-width:210px;border-radius:16px;border:2px solid #a8e5ff;background:linear-gradient(180deg,#54c8ff 0%,#237be8 48%,#123eaa 100%);box-shadow:inset 0 2px 0 #ffffffaa,0 5px 0 #09266f,0 10px 18px #0008;text-shadow:0 2px 0 #07306e;letter-spacing:1px}
#spin button.cl{background:linear-gradient(180deg,#244a86,#102653);border-color:#7db8e8;box-shadow:inset 0 2px 0 #ffffff55,0 5px 0 #06152f,0 9px 16px #0008}
#spin button:disabled{opacity:.78;filter:saturate(.78)}`;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.id = 'xbar';
  bar.innerHTML = '<button aria-label="Lucky spin"></button><button aria-label="Weather"></button>';
  document.body.appendChild(bar);
  const [spinBtn, skyBtn] = Array.from(bar.querySelectorAll('button'));

  // ---- lucky spin (v84: a real 3D wheel: thick coloured slices, gold rim, studs, a pointer that flicks on every stud, clear icons + numbers)
  type Prize = { kind: 'coins' | 'gold'; amount: number };
  const prizes: Prize[] = [
    { kind: 'coins', amount: 50 }, { kind: 'gold', amount: 1 }, { kind: 'coins', amount: 100 }, { kind: 'gold', amount: 2 },
    { kind: 'coins', amount: 200 }, { kind: 'coins', amount: 75 }, { kind: 'coins', amount: 500 }, { kind: 'gold', amount: 5 },
  ];
  const weights = [22, 16, 20, 10, 12, 14, 3, 3];
  const prizeText = (p: Prize) => `${p.amount} ${p.kind === 'gold' ? 'GOLD' : 'COINS'}`;
  const today = () => new Date().toDateString();
  const loadImg = (src: string) => new Promise<HTMLImageElement | null>((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });

  spinBtn.onclick = () => {
    if (document.getElementById('spin')) return;
    const box = document.createElement('div');
    box.id = 'spin';
    box.innerHTML = '<div class="t">LUCKY SPIN</div><canvas class="c"></canvas><div class="r">&nbsp;</div><button class="go"></button><button class="cl">CLOSE</button>';
    document.body.appendChild(box);
    const canvas = box.querySelector<HTMLCanvasElement>('canvas')!;
    const res = box.querySelector<HTMLElement>('.r')!;
    const go = box.querySelector<HTMLButtonElement>('.go')!;
    const close = box.querySelector<HTMLButtonElement>('.cl')!;
    const used = () => get('trackoo_spin') === today();
    go.textContent = used() ? 'COME BACK TOMORROW' : 'SPIN';
    go.disabled = used();

    // ---------- 3D scene
    const N = prizes.length;
    const step = (Math.PI * 2) / N;
    const colors = [0xe83e8c, 0x2563eb, 0x8b3dff, 0x0ea5a4];
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      res.textContent = 'Your phone cannot show the 3D wheel';
      close.onclick = () => box.remove();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const size = Math.max(200, canvas.clientWidth || 300);
    renderer.setSize(size, size, false);
    const sc = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    cam.position.set(0, 0, 6.3);
    sc.add(new THREE.AmbientLight(0xffffff, 1.05));
    const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(2.5, 3.5, 5); sc.add(key);
    const fill = new THREE.DirectionalLight(0x9ec8ff, 0.7); fill.position.set(-3, -2, 3); sc.add(fill);

    const rig = new THREE.Group();
    rig.rotation.x = -0.3; // looked at a little from above
    rig.position.y = -0.12;
    sc.add(rig);
    const wheel = new THREE.Group();
    rig.add(wheel);
    const disposables: { dispose(): void }[] = [];
    const geoms = (g: THREE.BufferGeometry) => { disposables.push(g); return g; };
    const phong = (c: number, shin = 70, emissive = 0x000000) => { const m = new THREE.MeshPhongMaterial({ color: c, shininess: shin, specular: 0x666666, emissive }); disposables.push(m); return m; };

    const DEPTH = 0.16;
    const base = new THREE.Mesh(geoms(new THREE.CylinderGeometry(1.06, 1.06, 0.2, 64)), phong(0x0f1a5c, 40));
    base.rotation.x = Math.PI / 2; base.position.z = 0.02;
    wheel.add(base);
    const sectorMats: THREE.MeshPhongMaterial[] = [];
    prizes.forEach((_, i) => {
      const gap = 0.012;
      const a0 = i * step + gap, a1 = (i + 1) * step - gap;
      const sh = new THREE.Shape();
      sh.moveTo(0, 0);
      for (let k = 0; k <= 14; k++) { const a = a0 + ((a1 - a0) * k) / 14; sh.lineTo(Math.sin(a) * 0.98, Math.cos(a) * 0.98); }
      sh.lineTo(0, 0);
      const geo = geoms(new THREE.ExtrudeGeometry(sh, { depth: DEPTH, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.018, bevelSegments: 3, curveSegments: 1 }));
      const mat = phong(colors[i % 4], 90);
      sectorMats.push(mat);
      const m = new THREE.Mesh(geo, mat);
      m.position.z = 0.1;
      wheel.add(m);
    });
    const gold = phong(0xffc61a, 110, 0x2a1800);
    const rim = new THREE.Mesh(geoms(new THREE.TorusGeometry(1.04, 0.09, 20, 80)), gold);
    rim.position.z = 0.18;
    wheel.add(rim);
    const studGeo = geoms(new THREE.SphereGeometry(0.075, 16, 12));
    const studMat = phong(0xfff6d6, 120, 0x333333);
    for (let i = 0; i < N; i++) {
      const a = i * step;
      const s = new THREE.Mesh(studGeo, studMat);
      s.position.set(Math.sin(a) * 1.04, Math.cos(a) * 1.04, 0.28);
      wheel.add(s);
    }
    const hub = new THREE.Mesh(geoms(new THREE.CylinderGeometry(0.2, 0.22, 0.2, 32)), gold);
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.36;
    wheel.add(hub);
    const cap = new THREE.Mesh(geoms(new THREE.SphereGeometry(0.12, 20, 14)), phong(0xe83e8c, 100));
    cap.position.z = 0.48;
    wheel.add(cap);
    // stand (so it looks like a real object, not a flat picture)
    const stand = new THREE.Mesh(geoms(new THREE.CylinderGeometry(0.5, 0.75, 0.2, 40)), phong(0x1d3fa8, 60));
    stand.position.set(0, -1.12, -0.1);
    rig.add(stand);

    // pointer
    const pointer = new THREE.Group();
    pointer.position.set(0, 1.28, 0.42);
    const cone = new THREE.Mesh(geoms(new THREE.ConeGeometry(0.15, 0.4, 24)), phong(0xff3b30, 100, 0x330000));
    cone.rotation.z = Math.PI; cone.position.y = -0.2;
    const ball = new THREE.Mesh(geoms(new THREE.SphereGeometry(0.15, 20, 14)), phong(0xffffff, 120));
    pointer.add(cone, ball);
    rig.add(pointer);

    // labels: coin / gold picture + big number on every slice (loaded pictures, drawn on a canvas)
    Promise.all([loadImg('ui/op/T_OPI_Coin.webp'), loadImg('tex/goldbar.webp')]).then(([coinImg, goldImg]) => {
      prizes.forEach((p, i) => {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const x = c.getContext('2d')!;
        const img = p.kind === 'gold' ? goldImg : coinImg;
        if (img) { const w = 128, h = (128 * img.height) / img.width; x.drawImage(img, 64, 10 + (128 - h) / 2, w, h); }
        x.font = '900 88px system-ui, Arial, sans-serif';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.lineJoin = 'round'; x.lineWidth = 14; x.strokeStyle = '#0a1450';
        x.strokeText(String(p.amount), 128, 200);
        x.fillStyle = '#ffffff';
        x.fillText(String(p.amount), 128, 200);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        disposables.push(tex);
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });
        disposables.push(mat);
        const plane = new THREE.Mesh(geoms(new THREE.PlaneGeometry(0.46, 0.46)), mat);
        const ca = (i + 0.5) * step;
        plane.position.set(Math.sin(ca) * 0.68, Math.cos(ca) * 0.68, 0.1 + DEPTH + 0.03);
        plane.rotation.z = -ca; // the number's top points to the rim; the slice at the top reads upright
        wheel.add(plane);
      });
    });

    // ---------- spin
    let R = 0; // wheel angle, clockwise, radians
    let spinning = false;
    let winner = -1;
    let flick = 0;
    let t0 = 0, from = 0, to = 0;
    let prizePending: Prize | null = null;
    const heroStartY = g.heroSpinRoot.rotation.y;
    const DUR = 5200;
    const ease = (u: number) => 1 - Math.pow(1 - u, 4);
    close.disabled = false;
    close.onclick = () => { if (spinning) return; stop(); box.remove(); };
    go.onclick = () => {
      if (used() || spinning) return;
      let r = Math.random() * weights.reduce((a, b) => a + b);
      const i = weights.findIndex((w) => (r -= w) < 0);
      const p = prizes[i];
      // Reward is pending until the wheel reaches its final position.
      prizePending = p;
      go.disabled = true;
      close.disabled = true;
      spinning = true;
      winner = i;
      from = R;
      to = R + Math.PI * 2 * 7 + (Math.PI * 2 - (i + 0.5) * step) + (Math.random() - 0.5) * step * 0.6;
      t0 = performance.now();
      res.innerHTML = '&nbsp;';

    };

    let raf = 0;
    let alive = true;
    function stop() {
      alive = false;
      cancelAnimationFrame(raf);
      g.heroSpinRoot.rotation.y = heroStartY;
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    }
    const frame = (now: number) => {
      if (!alive) return;
      if (!box.isConnected) { stop(); return; }
      raf = requestAnimationFrame(frame);
      if (spinning) {
        const u = Math.min(1, (now - t0) / DUR);
        const prev = R;
        R = from + (to - from) * ease(u);
        if (u >= 1) {
          spinning = false;
          if (prizePending) {
            // Claim exactly once, after the animation completes. Persist the daily marker with the reward.
            const won = prizePending; prizePending = null;
            if (get('trackoo_spin') !== today()) {
              const before = { coins: g.save.coins, gold: g.save.tokens, dia: 0 };
              const gain = { coins: won.kind === 'coins' ? won.amount : 0, gold: won.kind === 'gold' ? won.amount : 0, dia: 0 };
              g.save.coins += gain.coins;
              g.save.tokens += gain.gold;
              writeSave(g.save as never);
              put('trackoo_spin', today());
              res.textContent = `YOU WON ${prizeText(won)}!`;
              go.textContent = 'COME BACK TOMORROW';
              // v143: after a moment the wheel closes and the prize flies into the coin / gold counter of the account
              const rect = res.getBoundingClientRect();
              window.setTimeout(() => {
                if (!box.isConnected) return;
                stop(); box.remove();
                claimFx(rect, gain, before, () => g.refreshMenu());
              }, 1400);
            } else { res.textContent = 'ALREADY CLAIMED TODAY'; }
          }
          close.disabled = false;
        }
        // the pointer is kicked by every stud that passes it
        if (Math.floor(R / step) !== Math.floor(prev / step)) flick = 1;
      }
      flick *= 0.86;
      pointer.rotation.z = flick * 0.5;
      wheel.rotation.z = -R;
      rig.rotation.y = Math.sin(now / 1400) * 0.1; // a slow sway so the 3D can be seen
      if (spinning) {
        const turns = (R - from) / (Math.PI * 2);
        g.heroSpinRoot.rotation.y = heroStartY + turns * Math.PI * 2 * 0.18; // v143: the hero on the chakra turns slowly
      } else if (winner >= 0) {
        g.heroSpinRoot.rotation.y = heroStartY;
      }
      if (!spinning && winner >= 0) {
        // Keep the winning slice clearly highlighted without blinking the reward number.
        sectorMats[winner].emissive.setRGB(0.22, 0.16, 0.035);
      }
      renderer.render(sc, cam);
    };
    raf = requestAnimationFrame(frame);
  };

  // ---- day / night / rain
  const modes = ['day', 'night', 'rain'] as const;
  const op = (n: string) => `ui/op/T_OPI_${n}.webp`; // v84: the game's 3D icons
  const icons = { day: op('Sun'), night: op('Moon'), rain: op('Water') };
  const setIcon = (b: HTMLElement, url: string) => { b.style.background = `url("${url}") center/78% no-repeat, linear-gradient(#5cb8ff,#1f6fe0 46%,#0b3a9e 54%,#1552c4)`; b.textContent = ''; };
  const saved = get('trackoo_sky') as (typeof modes)[number] | null;
  let mode: (typeof modes)[number] = saved && modes.includes(saved) ? saved : 'day';
  setIcon(skyBtn, icons[mode]);
  setIcon(spinBtn, op('Chest'));
  skyBtn.onclick = () => {
    mode = modes[(modes.indexOf(mode) + 1) % modes.length];
    put('trackoo_sky', mode);
    setIcon(skyBtn, icons[mode]);
  };

  const N = 450;
  const drops = new Float32Array(N * 6);
  const seed = Array.from({ length: N }, () => [Math.random() * 24 - 12, Math.random() * 12, -Math.random() * 30 - 1]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(drops, 3));
  const rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.55, fog: false }));
  rain.frustumCulled = false;

  const tint = { day: null, night: { sky: 0x0b1438, light: 0.28 }, rain: { sky: 0x5a6b80, light: 0.6 } };
  const base = new Map<THREE.Light, number>();
  let daySky: THREE.Color | undefined;
  let dayFog: THREE.Color | undefined;
  let applied: string = 'day';
  const tick = () => {
    requestAnimationFrame(tick);
    bar.style.display = g.state === 'menu' && g.menuTab === 'play' && document.body.classList.contains('ready') ? '' : 'none';
    const scene = g.scene;
    const fog = scene.fog as THREE.Fog | null;
    if (!fog || !(scene.background instanceof THREE.Color)) return;
    daySky ??= scene.background.clone();
    dayFog ??= fog.color.clone();
    // the Heroes stage keeps its own look
    const want = document.body.classList.contains('stage-on') && g.state === 'menu' && g.menuTab === 'characters' ? 'day' : mode;
    if (want !== applied) {
      applied = want;
      const t = tint[want];
      scene.background = t ? new THREE.Color(t.sky) : daySky.clone();
      fog.color.set(t ? t.sky : dayFog);
      scene.traverse((o) => {
        const l = o as THREE.Light;
        if (!l.isLight || (l as THREE.PointLight).isPointLight) return;
        if (!base.has(l)) base.set(l, l.intensity);
        l.intensity = base.get(l)! * (t ? t.light : 1);
      });
      if (want === 'rain') scene.add(rain); else scene.remove(rain);
    }
    // the painted sky dome would cover the night / rain colour
    const dome = (game as { skyDome?: THREE.Object3D }).skyDome;
    if (dome) dome.visible = applied === 'day';
    if (applied === 'rain') {
      const t = performance.now() / 1000;
      const c = g.camera.position;
      seed.forEach(([x, y, z], i) => {
        const yy = ((((y - t * 14) % 12) + 12) % 12) - 3;
        drops.set([c.x + x, yy + c.y - 3, c.z + z, c.x + x + 0.05, yy + c.y - 2.45, c.z + z], i * 6);
      });
      geo.attributes.position.needsUpdate = true;
    }
  };
  tick();
}
