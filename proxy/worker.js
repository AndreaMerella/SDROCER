// SDROCER API proxy — Cloudflare Worker
//
// Keeps the RapidAPI key and Discogs token server-side. The browser only ever talks to this
// worker, which forwards exactly these three endpoints and nothing else (not an open proxy).
//
//   POST /detect          body: base64 WAV (text/plain)  →  shazam songs/v2/detect
//   GET  /search?term=…                                  →  shazam v2/search
//   GET  /discogs?q=…                                    →  discogs database/search (releases)
//
// Secrets / vars (see wrangler.toml):
//   RAPIDAPI_KEY     (secret)  your RapidAPI key — set with `wrangler secret put RAPIDAPI_KEY`
//   DISCOGS_TOKEN    (secret)  Discogs personal access token (discogs.com → Settings → Developers)
//   ALLOWED_ORIGINS  (var)     comma-separated origins allowed to call the proxy,
//                              e.g. "https://andreamerella.github.io,http://localhost:8080"

const UPSTREAM_HOST = 'shazam.p.rapidapi.com';
const MAX_BODY = 2_500_000;          // ~12s of 44.1kHz mono 16-bit WAV as base64 is ~1.4 MB
const MAX_TERM = 120;

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
        const originOk = allowed.includes(origin);
        const cors = originOk ? {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'content-type',
            'Access-Control-Max-Age': '86400',
            'Vary': 'Origin'
        } : { 'Vary': 'Origin' };
        const reply = (status, body, type = 'application/json') =>
            new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...cors, 'content-type': type } });

        // Browsers send Origin on cross-origin fetches; reject anything not on the allowlist.
        if (!originOk) return reply(403, { message: 'Origin not allowed' });
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        const url = new URL(request.url);

        if (url.pathname === '/discogs' && request.method === 'GET') {
            if (!env.DISCOGS_TOKEN) return reply(500, { message: 'Proxy misconfigured: DISCOGS_TOKEN secret not set' });
            const q = (url.searchParams.get('q') || '').trim().slice(0, MAX_TERM);
            if (!q) return reply(400, { message: 'Missing q' });
            const params = new URLSearchParams({ q, type: 'release', per_page: '12' });
            const dg = await fetch(`https://api.discogs.com/database/search?${params}`, {
                headers: { 'Authorization': `Discogs token=${env.DISCOGS_TOKEN}`, 'User-Agent': 'SDROCER/1.0 +https://github.com/AndreaMerella/SDROCER' }
            });
            return reply(dg.status, await dg.text(), dg.headers.get('content-type') || 'application/json');
        }

        if (!env.RAPIDAPI_KEY) return reply(500, { message: 'Proxy misconfigured: RAPIDAPI_KEY secret not set' });
        const upstreamHeaders = { 'X-RapidAPI-Key': env.RAPIDAPI_KEY, 'X-RapidAPI-Host': UPSTREAM_HOST };
        let upstream;

        if (url.pathname === '/detect' && request.method === 'POST') {
            const len = Number(request.headers.get('content-length') || 0);
            if (len > MAX_BODY) return reply(413, { message: 'Audio too large' });
            const body = await request.text();
            if (!body || body.length > MAX_BODY || !/^[A-Za-z0-9+/=]+$/.test(body)) return reply(400, { message: 'Expected base64 audio body' });
            upstream = await fetch(`https://${UPSTREAM_HOST}/songs/v2/detect`, {
                method: 'POST', headers: { ...upstreamHeaders, 'content-type': 'text/plain' }, body
            });
        } else if (url.pathname === '/search' && request.method === 'GET') {
            const term = (url.searchParams.get('term') || '').trim().slice(0, MAX_TERM);
            if (!term) return reply(400, { message: 'Missing term' });
            const q = new URLSearchParams({ term, locale: 'en-US', offset: '0', limit: '10' });
            upstream = await fetch(`https://${UPSTREAM_HOST}/v2/search?${q}`, { headers: upstreamHeaders });
        } else {
            return reply(404, { message: 'Not found' });
        }

        // Pass status + body through so the app can show accurate errors (429, 403, …).
        return reply(upstream.status, await upstream.text(), upstream.headers.get('content-type') || 'application/json');
    }
};
