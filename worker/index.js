// AStS の読み取り専用版。画面と /api/state を同じ場所から返し、全体を Cloudflare Access の内側に置く。
// Notion へは「照会」と「1行の取得」しかしない。秘密と個人の値は Cloudflare の設定に置き、リポジトリに入れない。
import {verifyAccess} from './access.js'; import {toState} from '../js/notion.js';
export const REQUIRED = ['NOTION_TOKEN', 'NOTION_ITEMS_ID', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'ALLOWED_EMAIL'];
const MAX_PAGES = 5, MAX_QUEUE = 30;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const secure = (r, type) => { const h = new Headers(r.headers); for (const [k, v] of Object.entries({'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', ...(type ? {'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store'} : {})})) h.set(k, v); return new Response(r.body, {status: r.status, headers: h}); };
const send = (body, status, type = 'text/plain') => secure(new Response(body, {status}), type), json = (o, status = 200) => send(JSON.stringify(o), status, 'application/json');
const WHY = { // 直す場所が違うので分けて伝える。Notion の応答の本文は出さない
  400: 'Notion の番号の形が正しくない。NOTION_ITEMS_ID を確かめる（400）',
  401: 'Notion のトークンが正しくない。NOTION_TOKEN を入れ直す（401）',
  403: 'Notion の連携に「コンテンツを読み取る」権限がない（403）',
  404: 'Notion の「AStS項目」が見えない。連携の接続か NOTION_ITEMS_ID を確かめる（404）',
};
class NotionError extends Error { constructor(status) { super('notion ' + status); this.status = status; } }

async function notion(path, env, fetchImpl, body) {
  const r = await fetchImpl('https://api.notion.com/v1/' + path, {method: body ? 'POST' : 'GET', headers: {Authorization: `Bearer ${env.NOTION_TOKEN}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json'}, ...(body ? {body: JSON.stringify(body)} : {})});
  if (!r.ok) throw new NotionError(r.status); return r.json();
}
export async function readState(env, fetchImpl) {
  const pages = []; let cursor, more = true;
  for (let i = 0; more; i++) {
    if (i === MAX_PAGES) throw new Error('項目が多すぎて、すべては読めなかった'); // 途中までの流れを全体に見せない
    const r = await notion(`data_sources/${encodeURIComponent(env.NOTION_ITEMS_ID)}/query`, env, fetchImpl, {page_size: 100, ...(cursor ? {start_cursor: cursor} : {})});
    pages.push(...r.results); more = r.has_more; cursor = r.next_cursor; if (more && !cursor) throw new Error('続きを読めなかった');
  }
  const ids = [...new Set(pages.flatMap(p => (p.properties.QueueTask?.relation || []).map(x => x.id)))]; if (ids.length > MAX_QUEUE) throw new Error('キューの行が多すぎて、すべては読めなかった');
  const queue = new Map(); for (const id of ids) { let p; try { p = await notion('pages/' + encodeURIComponent(id), env, fetchImpl); } catch (e) { if (e.status === 404) continue; throw e; } // 見えない行は、それを使う項目だけを外す
    queue.set(id.replaceAll('-', ''), {status: p.properties?.Status?.select?.name, attempts: p.properties?.Attempts?.number || 0}); }
  return toState(pages, queue);
}
export async function handle(request, raw, {fetchImpl = fetch, now = Date.now()} = {}) {
  const env = {...raw, ASSETS: raw.ASSETS}; for (const k of REQUIRED) if (typeof env[k] === 'string') env[k] = env[k].trim();
  if (REQUIRED.some(k => !env[k])) return send('AStS: not configured', 503); // 一つでも欠けたら何も返さない
  env.ACCESS_TEAM_DOMAIN = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  const who = await verifyAccess(request, env, {fetchImpl, now}); if (!who.ok) return send(`Forbidden (${who.reason})`, 403);
  if (!['GET', 'HEAD'].includes(request.method)) return send('Method Not Allowed', 405);
  const path = new URL(request.url).pathname, fetchedAt = new Date(now).toISOString();
  if (path === '/api/state') {
    try { return json({ok: true, fetchedAt, state: await readState(env, fetchImpl)}); }
    catch (e) { return json({ok: false, fetchedAt, error: !(e instanceof NotionError) ? e.message : WHY[e.status] || 'Notion が応答しない。時間をおいて開き直す'}, 502); }
  }
  if (path.startsWith('/api/')) return send('Not Found', 404);
  if (path === '/js/config.js') return send("export const MODE = 'live';\n", 200, 'text/javascript');
  return secure(await env.ASSETS.fetch(request));
}
export default {fetch: (request, env) => handle(request, env)};
