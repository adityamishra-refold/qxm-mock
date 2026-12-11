// Storage for the mock. Two backends behind one interface:
//   file  - local dev: in-memory, flushed to data/db.json (npm start)
//   redis - hosted (Vercel): Upstash Redis over its REST API, no SDK needed
// Each request runs inside withDb(); writes are serialised (in-process queue locally,
// a Redis lock when hosted) so concurrent sync calls cannot overwrite each other.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';
import { buildSeed } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const scopeStore = new AsyncLocalStorage();
export const scope = () => scopeStore.getStore();
export const db = () => scopeStore.getStore().db;

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PREFIX = process.env.QXM_KEY_PREFIX || 'qxm:';
const K = (k) => `${PREFIX}${k}`;
export const backend = REDIS_URL && REDIS_TOKEN ? 'redis' : 'file';
export const misconfigured = backend === 'file' && !!process.env.VERCEL;

const MAX_EVENTS = 500;
const MAX_LOGS = 300;

export class StoreBusy extends Error {}

// ------------------------------------------------------------------ redis

async function redis(cmds) {
  const r = await fetch(`${REDIS_URL.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${REDIS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(`Redis HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const out = await r.json();
  for (const o of out) if (o.error) throw new Error(`Redis: ${o.error}`);
  return out.map((o) => o.result);
}

const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

async function acquireLock() {
  const token = crypto.randomUUID();
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const [ok] = await redis([['SET', K('lock'), token, 'NX', 'PX', '20000']]);
    if (ok === 'OK') return token;
    await new Promise((res) => setTimeout(res, 40 + Math.random() * 60));
  }
  throw new StoreBusy('Timed out waiting for the write lock');
}

// ------------------------------------------------------------------ file

const DATA_DIR = process.env.QXM_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
let memDb = null;
let memEvents = [];
let memLogs = [];
let memSeq = 0;
let queue = Promise.resolve();

function fileLoad() {
  if (memDb) return memDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try { memDb = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); return memDb; } catch (e) { console.warn(`[store] unreadable ${DB_FILE} (${e.message}), reseeding`); }
  }
  memDb = buildSeed('seed');
  fileSave(memDb);
  return memDb;
}

function fileSave(d) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

// ------------------------------------------------------------------ public interface

// Run fn(db). Mutating calls are serialised and saved only if fn resolves (a throw rolls back).
export async function withDb(mutating, fn) {
  if (backend === 'file') {
    const exec = async () => {
      const d = mutating ? structuredClone(fileLoad()) : fileLoad();
      const result = await fn(d);
      if (mutating) { memDb = d; fileSave(d); }
      return result;
    };
    if (!mutating) return exec();
    const p = queue.then(exec, exec);
    queue = p.catch(() => {});
    return p;
  }
  const lock = mutating ? await acquireLock() : null;
  try {
    const [raw] = await redis([['GET', K('db')]]);
    let d = raw ? JSON.parse(raw) : null;
    if (!d) {
      d = buildSeed('seed');
      if (!mutating) await redis([['SET', K('db'), JSON.stringify(d), 'NX']]);
    }
    const result = await fn(d);
    if (mutating) await redis([['SET', K('db'), JSON.stringify(d)]]);
    return result;
  } finally {
    if (lock) await redis([['EVAL', RELEASE, '1', K('lock'), lock]]).catch(() => {});
  }
}

export function replaceDb(d, fresh) {
  for (const k of Object.keys(d)) delete d[k];
  Object.assign(d, fresh);
}

export function nextId(prefix) {
  const d = db();
  d.counters[prefix] = (d.counters[prefix] ?? 1000) + 1;
  return `${prefix}_${d.counters[prefix]}`;
}

export function nextNumber(key, prefix) {
  const d = db();
  d.counters[key] = (d.counters[key] ?? 1000) + 1;
  return `${prefix}${d.counters[key]}`;
}

// Events feed the console (it polls /mock/events?since=<seq>).
export async function appendEvents(events) {
  if (!events.length) return;
  if (backend === 'file') {
    for (const e of events) memEvents.push({ ...e, seq: ++memSeq });
    if (memEvents.length > MAX_EVENTS) memEvents = memEvents.slice(-MAX_EVENTS);
    return;
  }
  const [last] = await redis([['INCRBY', K('event_seq'), String(events.length)]]);
  const first = Number(last) - events.length + 1;
  const vals = events.map((e, i) => JSON.stringify({ ...e, seq: first + i }));
  await redis([['LPUSH', K('events'), ...vals], ['LTRIM', K('events'), '0', String(MAX_EVENTS - 1)]]);
}

export async function readEvents(since) {
  if (backend === 'file') return { seq: memSeq, events: memEvents.filter((e) => e.seq > since) };
  const [seq, list] = await redis([['GET', K('event_seq')], ['LRANGE', K('events'), '0', String(MAX_EVENTS - 1)]]);
  const events = (list || []).map((s) => JSON.parse(s)).filter((e) => e.seq > since).sort((a, b) => a.seq - b.seq);
  return { seq: Number(seq || 0), events };
}

export async function appendLogs(logs) {
  if (!logs.length) return;
  if (backend === 'file') {
    memLogs.push(...logs);
    if (memLogs.length > MAX_LOGS) memLogs = memLogs.slice(-MAX_LOGS);
    return;
  }
  await redis([['LPUSH', K('logs'), ...logs.map((l) => JSON.stringify(l))], ['LTRIM', K('logs'), '0', String(MAX_LOGS - 1)]]);
}

// newest first
export async function readLogs(limit = 100) {
  if (backend === 'file') return memLogs.slice(-limit).reverse();
  const [list] = await redis([['LRANGE', K('logs'), '0', String(Math.min(limit, MAX_LOGS) - 1)]]);
  return (list || []).map((s) => JSON.parse(s));
}

export async function clearLogs() {
  if (backend === 'file') { memLogs = []; return; }
  await redis([['DEL', K('logs')]]);
}
