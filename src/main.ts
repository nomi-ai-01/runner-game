import './share';
import { installExtras } from './extras';
import { loadAssets, loadRest, loadLater, loadCityAssets } from './assets';
import { Game } from './game';
import { loadSave } from './save';
import { installArt } from './uiart';
installArt();

import * as THREE from 'three';
// v31: anisotropic filtering: ground, rails and walls seen at a slant (everything in a runner) stay sharp instead of smearing
try {
  const gl = document.createElement('canvas').getContext('webgl2') as WebGL2RenderingContext | null;
  const ext = gl?.getExtension('EXT_texture_filter_anisotropic');
  const max = ext && gl ? (gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1;
  THREE.Texture.DEFAULT_ANISOTROPY = Math.max(1, max);
} catch { /* keep the default */ }

// v79: once the game is up, the service worker completes the offline copy and reports back
window.addEventListener('load', () => {
  window.setTimeout(() => {
    navigator.serviceWorker?.ready.then((reg) => reg.active?.postMessage({ type: 'cache-rest' })).catch(() => {});
  }, 8000);
});
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type !== 'offline') return;
  const n = document.createElement('div');
  n.textContent = e.data.missing ? 'Offline copy incomplete: reopen the game while online' : 'Ready to play offline';
  n.style.cssText = `position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:99999;width:max-content;max-width:90vw;font:700 12px system-ui;color:#fff;padding:7px 12px;border-radius:10px;pointer-events:none;background:${e.data.missing ? '#c2410c' : '#15803d'}`;
  document.body.appendChild(n);
  window.setTimeout(() => n.remove(), 4000);
});

const loading = document.getElementById('loading')!;
const bar = document.getElementById('loadbar')!;

// offline support: a service worker caches the game after the first visit
// v142: registered later (see registerSw below): its 31 MB offline download used to compete with the game's own files on slow mobile data
let swDone = false;
function registerSw() {
  if (swDone || !('serviceWorker' in navigator) || location.protocol === 'file:') return;
  swDone = true;
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('[SW] register failed', e));
}

// if loading ever stalls, say so on screen together with the last error (instead of a bar that never moves)
let lastErr = '';
window.addEventListener('error', (e) => { lastErr = String(e.message || e.error || ''); });
window.addEventListener('unhandledrejection', (e) => { lastErr = String((e.reason as Error)?.message ?? e.reason ?? ''); });
window.setTimeout(() => {
  if (document.body.classList.contains('ready')) return;
  const note = document.createElement('p');
  note.style.cssText = 'margin:14px 24px 0;color:#cfe;font:12px sans-serif;text-align:center;opacity:.8';
  note.textContent = `Still loading... check your connection and reload. ${lastErr}`;
  loading.appendChild(note);
}, 20000);

(async () => {
  try {
    const assets = await loadAssets((p) => {
      bar.style.width = Math.round(p * 100) + '%';
    });
    const game = new Game(document.getElementById('app')!, assets);
    await game.init();
    if (/[?&]debug=1/.test(location.search)) (window as unknown as { __game: unknown }).__game = game; // test hook only with ?debug=1
    document.body.classList.add('ready');
    loading.classList.add('fade');
    setTimeout(() => loading.classList.add('hidden'), 520);
    game.run();
    installExtras(game);
    // stage 2 (trains, power-ups) opens PLAY; stage 3 (trees, street props, more buildings) loads while you play
    loadRest(assets)
      .then(() => { game.useStage(); return game.onAssetsReady(); })
      .then(() => {
        const sv = loadSave();
        const city = sv.map === 'city' && sv.ownedMaps.includes('city');
        // v135: with the New City saved, its files download at the same time as the other scenery (not after it), so the city appears sooner
        return Promise.all([loadLater(assets, false), city ? loadCityAssets(assets) : Promise.resolve()]);
      })
      .then(() => { registerSw(); return game.refreshScenery(); }) // v142: offline copy starts only after everything the game needs has loaded. v98: the New City files are fetched only when that map is chosen
      .catch((e) => { console.warn('[Assets] background loading problem', e); registerSw(); });
  } catch (e) {
    console.error(e);
    const stack = String((e as Error)?.stack ?? '').split('\n').slice(0, 6).join('\n');
    loading.innerHTML = `<p style="padding:24px;color:#fff;font:16px sans-serif">Load error: ${String(e)}</p><pre style="padding:0 24px;color:#cfe;font:11px monospace;white-space:pre-wrap">${stack}</pre>`;
  }
})();
