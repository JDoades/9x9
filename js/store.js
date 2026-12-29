// Persistence and puzzle supply. Everything lives in localStorage on the device.
const PRE = '9x9:';
const memory = {};
export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PRE + key);
    return raw == null ? memory[key] ?? fallback : JSON.parse(raw);
  } catch { return memory[key] ?? fallback; }
}
export function save(key, value) {
  try { localStorage.setItem(PRE + key, JSON.stringify(value)); return true; }
  catch { memory[key] = value; return false; }
}
const KEYS = ['settings', 'games', 'records', 'daily', 'badges', 'prefs', 'replays', 'coach', 'bosses', 'ghosts'];
export const exportAll = () => ({ app: '9x9', v: 1, data: Object.fromEntries(KEYS.map((k) => [k, load(k, null)])) });
export function importAll(obj) {
  if (obj?.app !== '9x9' || !obj.data || typeof obj.data !== 'object') return false;
  for (const k of KEYS) if (obj.data[k] != null) save(k, obj.data[k]);
  return true;
}
export function wipe() {
  for (const k of [...KEYS, 'pool', 'installAsked']) { delete memory[k]; try { localStorage.removeItem(PRE + k); } catch {} }
}

export const DEFAULTS = {
  errors: 'answers', limit: 0, tidy: true, possDefault: false, possAll: false, autoFinish: true,
  numberFirst: false, keys: 'two', counts: true,
  hlPeers: true, hlSame: true, hlNotes: true,
  timer: true, ghost: true, confetti: 'paper', haptics: true, awake: true,
  sounds: true, // was `sound`, and off. The new name lets everyone start with it on
  pack: 'animals', theme: 'auto', accent: 'blue', digits: 'normal', motion: true,
};

// ---- generation, off the main thread when the browser allows it
function makeRunner() {
  let worker = null, seq = 0;
  const waiting = new Map();
  const local = async (job, args) => {
    await new Promise((r) => setTimeout(r, 30));
    if (job === 'scan') return (await import('./scan.js')).scan(args);
    return job === 'practice' ? (await import('./engine.js')).generatePractice(args) : (await import('./boss.js')).make(args);
  };
  const fail = () => {
    worker = null;
    for (const [id, w] of waiting) { waiting.delete(id); local(w.job, w.args).then(w.resolve); }
  };
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.resolve(data.result); waiting.delete(data.id); };
    worker.onerror = fail;
  } catch { worker = null; }
  return (job, args) => {
    if (!worker) return local(job, args);
    return new Promise((resolve) => {
      const id = ++seq;
      waiting.set(id, { job, args, resolve });
      worker.postMessage({ id, job, args });
    });
  };
}
export const run = makeRunner();
let background = null;

// Puzzles wait ready in a pool, so starting a game is instant: one of each kind,
// and today's dailies. Each job is { key, args }.
let queue = [], filling = false;
export async function fillPool(jobs, stale) {
  queue = jobs;
  if (filling) return;
  filling = true;
  background ||= makeRunner();
  const old = load('pool', {}), keep = Object.fromEntries(Object.entries(old).filter(([k]) => !stale(k)));
  if (Object.keys(keep).length !== Object.keys(old).length) save('pool', keep);
  while (queue.length) {
    const { key, args } = queue.shift();
    if (load('pool', {})[key]) continue;
    const p = await background('generate', args);
    if (p) save('pool', { ...load('pool', {}), [key]: p });
  }
  filling = false;
}
export async function takePuzzle(key, args) {
  const pool = load('pool', {}), p = pool[key];
  if (p) { delete pool[key]; save('pool', pool); return p; }
  return run('generate', args);
}
