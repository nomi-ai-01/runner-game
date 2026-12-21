import { sendScore, topScores, playerName } from './online';
import { cloudBox, cloudWrite } from './cloud';
import { dogView } from './dogView';
// v155: Gen-Z glossy theme, logo icon, local leaderboard and achievements
type Run = { id: number; s: number; c: number };
const KEY = 'trackoo_board';
const load = (): { top: Run[]; runs: Record<string, number> } => {
  try { const d = JSON.parse(localStorage.getItem(KEY) || ''); if (d.top) return d; } catch { /* first visit */ }
  return { top: [], runs: {} };
};
export function recordRun(id: number, s: number, c: number) {
  const d = load();
  d.top = [...d.top.filter((r) => r.id !== id), { id, s, c }].sort((a, b) => b.s - a.s).slice(0, 10);
  d.runs[id] = c;
  setTimeout(() => { cloudWrite().catch(() => { /* offline: saved after the next run */ }); }, 1500);
  sendScore(d.top[0]?.s ?? s).catch(() => { /* offline: sent with the next run */ });
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage full or blocked */ }
}
export function initPremium() {
  const css = document.createElement('style');
  css.textContent = `
html body .topbar.topbar.topbar .chip.chip,html body #menu button:not(#playBtn):not(#heroL):not(#heroR){background:linear-gradient(160deg,#5b8af2,#17367a 45%,#050a14)!important;border:2px solid #ffd76a!important;color:#fff!important;box-shadow:inset 0 3px 0 #ffffff70,inset 0 -5px 10px #0008,0 4px 0 #8a5a06,0 8px 14px #0007!important}
#tkLogo{position:fixed;right:10px;top:calc(env(safe-area-inset-top,0px) + 72px);width:60px;height:60px;border-radius:18px;border:3px solid #ffd76a;box-shadow:0 5px 0 #8a5a06,0 0 18px #4d80f1;z-index:5;pointer-events:none}
html body .card.card.card{background:linear-gradient(160deg,#1b397b,#070c17 70%)!important;border-color:#ffd76a!important}
html body #menu#menu#menu .chip.chip.chip,html body #dailyGrid>*{background:linear-gradient(#1b397b,#09101e)!important;border-color:#ffd76a!important}
html body #daily button{background:linear-gradient(#779ef4,#1e469f 55%,#112960)!important;border-color:#ffd76a!important;box-shadow:inset 0 3px 0 #fff6,0 5px 0 #8a5a06!important}
#tkDog{height:260px;border-radius:22px;border:3px solid #ffd76a;background:radial-gradient(circle at 50% 40%,#739bf488,#070c17 75%);margin-bottom:16px}
#overDog{height:120px;width:100%}
.shop-item.tkHouse{grid-column:1/-1}
#tkPage{position:fixed;inset:0;z-index:70;overflow:auto;padding:20px 16px 40px;background:radial-gradient(circle at 50% 0,#1b397b,#070c17 65%,#020305);color:#fff;font-family:TrackooUI,system-ui}
#tkPage h2{color:#ffd76a;text-align:center;text-shadow:0 3px 0 #7a4d00;margin:14px 0 10px}
#tkPage .row{display:flex;justify-content:space-between;gap:8px;margin:8px 0;padding:12px 14px;border-radius:16px;border:2px solid #ffd76a;background:linear-gradient(#ffffff26,#4d80f122 50%,#0006);box-shadow:0 4px 0 #0009}
#tkPage .lock{opacity:.5;border-color:#777}
#tkPage button{display:block;margin:0 auto;padding:10px 28px;border-radius:16px;border:2px solid #ffd76a;background:linear-gradient(#6994f3,#17367a);color:#fff;font-weight:900}`;
  document.head.append(css);
  const bar = document.getElementById('xbar');
  if (!bar) { css.remove(); setTimeout(initPremium, 500); return; } // side buttons not built yet
  const btn = document.createElement('button');
  btn.textContent = '🏆'; btn.style.cssText = 'font-size:24px;background:linear-gradient(160deg,#5b8af2,#17367a 45%,#050a14)'; btn.setAttribute('aria-label', 'Leaderboard and achievements');
  bar.append(btn);
  btn.onclick = () => {
    const d = load(), runs = Object.values(d.runs), best = d.top[0]?.s ?? 0, coins = runs.reduce((a, b) => a + b, 0);
    const goals: [string, number, number][] = [['First run', runs.length, 1], ['10 runs', runs.length, 10], ['Score 10,000', best, 10000], ['Score 100,000', best, 100000], ['Collect 1,000 coins', coins, 1000], ['Collect 10,000 coins', coins, 10000]];
    const page = document.createElement('div');
    page.id = 'tkPage';
    page.innerHTML = `<button>BACK</button><h2>MY BEST RUNS</h2>${d.top.map((r, i) => `<div class="row"><b>${['🥇', '🥈', '🥉'][i] ?? '#' + (i + 1)}</b><b>${r.s.toLocaleString()}</b><span>${r.c} coins</span></div>`).join('') || '<div class="row">Play a run first</div>'}<h2>ACHIEVEMENTS</h2>${goals.map(([n, v, t]) => `<div class="row${v >= t ? '' : ' lock'}"><b>${v >= t ? '⭐' : '🔒'} ${n}</b><span>${Math.min(v, t).toLocaleString()}/${t.toLocaleString()}</span></div>`).join('')}`;
    page.querySelector('button')!.onclick = () => page.remove();
    document.body.append(page);
    addOnline(page, best);
    cloudBox(page);
  };
}

/** v157: world ranking at the top of the leaderboard page */
function addOnline(page: HTMLElement, best: number) {
  const box = document.createElement('div');
  box.innerHTML = '<h2>ONLINE TOP 20</h2><div class="row"><input maxlength="16" placeholder="Your name" style="flex:1;min-width:0;background:none;border:0;color:#fff;font:700 16px system-ui"><button style="margin:0">SAVE</button></div><div></div>';
  page.querySelector('h2')!.before(box);
  const input = box.querySelector('input')!, save = box.querySelector('button')!, list = box.lastElementChild!;
  input.value = playerName();
  const row = (a: string, b = '') => {
    const d = document.createElement('div'); d.className = 'row';
    for (const t of [a, b]) { const x = document.createElement('b'); x.textContent = t; d.append(x); }
    list.append(d);
  };
  const show = () => {
    list.textContent = 'Loading...';
    topScores().then((all) => {
      list.textContent = '';
      all.forEach((p, i) => row(`${i + 1}. ${p.name}`, p.score.toLocaleString()));
      if (!all.length) row('No scores yet');
    }).catch(() => { list.textContent = ''; row('Online not available. Check internet.'); });
  };
  save.onclick = () => {
    if (!input.value.trim()) return;
    save.textContent = '...';
    sendScore(best, input.value).then(() => { save.textContent = best > 0 ? 'SAVED' : 'PLAY FIRST'; try { localStorage.setItem('trackoo_name', input.value.trim()); } catch { /* blocked */ } show(); })
      .catch(() => { save.textContent = 'RETRY'; });
  };
  show();
}
/** v156: page with a big live dog, opened from the Shop's DOGS tab */
export function addDogHouse(current: () => string, bark: () => void) {
  const grid = document.querySelector('.shop-grid');
  if (!grid) return;
  const b = document.createElement('button');
  b.className = 'shop-item tkHouse'; b.dataset.cat = 'dogs'; b.textContent = '\u{1F3E0} DOG HOUSE';
  grid.prepend(b);
  b.onclick = () => {
    const page = document.createElement('div');
    page.id = 'tkPage';
    page.innerHTML = '<h2>DOG HOUSE</h2><div id="tkDog"></div><button>BARK</button><br><button>BACK</button>';
    document.body.append(page);
    const free = dogView(page.querySelector<HTMLElement>('#tkDog')!, current());
    const [bk, back] = Array.from(page.querySelectorAll('button'));
    bk.onclick = bark;
    back.onclick = () => { free(); page.remove(); };
  };
}
let freeOver: (() => void) | null = null;
/** v156: the chosen dog on the game-over card; freed as soon as the card closes */
export function showOverDog(id: string, bark: () => void) {
  const over = document.getElementById('over'), mid = over?.querySelector('.o-mid');
  if (!over || !mid || freeOver) return;
  const box = document.createElement('div');
  box.id = 'overDog';
  mid.before(box);
  requestAnimationFrame(() => {
    freeOver = dogView(box, id);
    bark();
    const seen = new MutationObserver(() => {
      if (!over.classList.contains('hidden')) return;
      seen.disconnect(); freeOver?.(); freeOver = null; box.remove();
    });
    seen.observe(over, { attributes: true, attributeFilter: ['class'] });
  });
}
