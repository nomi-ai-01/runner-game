// v158: optional Google login and cloud save. The Firebase SDK is downloaded only when the leaderboard page is opened.
import { signIn, DOCS, post } from './online';
const SAVE = 'karachi-dash-3d-save'; // the game's own save (save.ts)
const BOARD = 'trackoo_board';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const isGoogle = () => !!read('trackoo_google');

export async function loadGoogle() {
  const [{ initializeApp, getApps }, auth] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps()[0] ?? initializeApp({ apiKey: 'AIzaSyAhN9QvLO0olWW7QipCjrPWcmkNF63Gajs', authDomain: 'trackoo-ad85f.firebaseapp.com', projectId: 'trackoo-ad85f', appId: '1:850679326579:web:b4017f141f17151d4e4706' });
  const a = auth.getAuth(app);
  /** must be called straight from a tap, or the browser blocks the popup */
  return async () => {
    const { user } = await auth.signInWithPopup(a, new auth.GoogleAuthProvider());
    localStorage.setItem('trackoo_id', JSON.stringify({ uid: user.uid, refresh: user.refreshToken }));
    localStorage.setItem('trackoo_google', user.email || 'Google');
  };
}
export async function cloudRead(): Promise<{ save: string; board: string } | null> {
  const me = await signIn();
  const r = await fetch(`${DOCS}/saves/${me.uid}`, { headers: { Authorization: 'Bearer ' + me.token } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  return JSON.parse((await r.json()).fields.data.stringValue);
}
export async function cloudWrite() {
  const save = read(SAVE);
  if (!isGoogle() || !save) return;
  const me = await signIn();
  await post(`${DOCS}/saves/${me.uid}`, { fields: { data: { stringValue: JSON.stringify({ save, board: read(BOARD) || '' }) } } }, me.token, 'PATCH');
}
export function restore(c: { save: string; board: string }) {
  localStorage.setItem(SAVE, c.save);
  if (c.board) localStorage.setItem(BOARD, c.board);
  location.reload();
}
/** Google login box on the leaderboard page */
export function cloudBox(page: HTMLElement) {
  const box = document.createElement('div');
  box.innerHTML = '<h2>CLOUD SAVE</h2><div class="row"></div><button></button><button style="margin-top:10px"></button>';
  page.querySelector('h2')!.before(box);
  const msg = box.querySelector('.row')!, [a, b] = Array.from(box.querySelectorAll('button'));
  const show = (text: string, first?: [string, () => void], second?: [string, () => void]) => {
    msg.textContent = text;
    [[a, first], [b, second]].forEach(([el, v]) => {
      const btn = el as HTMLButtonElement, act = v as [string, () => void] | undefined;
      btn.style.display = act ? 'block' : 'none';
      if (act) { btn.textContent = act[0]; btn.onclick = act[1]; }
    });
  };
  const backup = () => {
    show('Saving...');
    cloudWrite().then(() => show(`Saved: ${read('trackoo_google')}`, ['SAVE NOW', backup], ['LOAD CLOUD SAVE', check]))
      .catch(() => show('Not saved. Check internet.', ['RETRY', backup]));
  };
  // never overwrite either side without asking
  const check = () => {
    show('Checking...');
    cloudRead().then((c) => {
      if (!c) backup();
      else show('A cloud save was found. Which one do you want?', ['LOAD CLOUD SAVE', () => restore(c)], ['KEEP THIS PHONE', backup]);
    }).catch(() => show('Cloud not available. Check internet.', ['RETRY', check]));
  };
  if (isGoogle()) { show(`Signed in: ${read('trackoo_google')}`, ['SAVE NOW', backup], ['LOAD CLOUD SAVE', check]); return; }
  show('Loading...');
  loadGoogle().then((login) => {
    const go = () => { login().then(check).catch(() => show('Login failed. Try again in Chrome.', ['SIGN IN WITH GOOGLE', go])); };
    show('Keep your coins and heroes safe', ['SIGN IN WITH GOOGLE', go]);
  }).catch(() => show('Login needs internet.'));
}
