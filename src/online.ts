// v157: online leaderboard over Firebase REST (no SDK, so the game stays light)
const KEY = 'AIzaSyAhN9QvLO0olWW7QipCjrPWcmkNF63Gajs'; // public web key; the Firestore rules protect the data
export const DOCS = 'https://firestore.googleapis.com/v1/projects/trackoo-ad85f/databases/(default)/documents';
type Me = { uid: string; refresh: string };
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } };
export const playerName = () => get('trackoo_name') || '';

export async function post(url: string, body: unknown, token?: string, method = 'POST') {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
/** anonymous sign-in, done once; the same player id is kept on this phone */
export async function signIn(): Promise<{ uid: string; token: string }> {
  const me: Me | null = JSON.parse(get('trackoo_id') || 'null');
  if (me) {
    const t = await post(`https://securetoken.googleapis.com/v1/token?key=${KEY}`, { grant_type: 'refresh_token', refresh_token: me.refresh });
    return { uid: me.uid, token: t.id_token };
  }
  const n = await post(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`, { returnSecureToken: true });
  set('trackoo_id', JSON.stringify({ uid: n.localId, refresh: n.refreshToken }));
  return { uid: n.localId, token: n.idToken };
}
/** sends this player's best; nothing is sent until a name has been chosen */
export async function sendScore(score: number, name = playerName()) {
  name = name.trim().slice(0, 16);
  if (!name || score <= 0) return;
  set('trackoo_name', name);
  const me = await signIn();
  await post(`${DOCS}/scores/${me.uid}`, { fields: { name: { stringValue: name }, score: { integerValue: String(Math.floor(score)) } } }, me.token, 'PATCH');
}
export async function topScores(): Promise<{ name: string; score: number }[]> {
  const rows = await post(`${DOCS}:runQuery`, { structuredQuery: { from: [{ collectionId: 'scores' }], orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }], limit: 20 } });
  return rows.filter((r: { document?: unknown }) => r.document).map((r: { document: { fields: { name: { stringValue: string }; score: { integerValue: string } } } }) => ({ name: r.document.fields.name.stringValue, score: Number(r.document.fields.score.integerValue) }));
}
