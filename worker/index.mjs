/**
 * Cloudflare Worker de entrega privada de medios desde R2 bajo `sellfolder.com/_media/*`.
 *
 * - Evita el dominio `*.r2.cloudflarestorage.com` (bloqueado por operadoras en España).
 * - Cero tráfico/coste de salida en Railway (`0 €` egress desde Cloudflare R2).
 * - 100 % privado: verifica firma asimétrica ECDSA P-256 (`ES256`) y expiración corta
 *   en cada petición antes de leer de caché de borde o del bucket privado `PHOTOS_BUCKET`.
 * - Las rutas normales de la SPA Angular (`/`, `/products`, `/sales`, assets JS/CSS)
 *   se sirven directamente desde Static Assets sin invocar este Worker (`run_worker_first: ["/_media/*"]`).
 */

const DEFAULT_API_BASE_URL = 'https://back-sellfolder-production.up.railway.app/api';
const MEDIA_PREFIX = '/_media/';
const KEY_REFRESH_COOLDOWN_MS = 30_000;

/** @type {Map<string, CryptoKey>} */
const verifyKeysByKid = new Map();
/** @type {Promise<void> | null} */
let inflightKeyRefresh = null;
let lastKeyRefreshAtMs = 0;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers':
    'Content-Length, Content-Type, Content-Disposition, ETag, x-sf-media-edge',
  'Access-Control-Max-Age': '86400',
};

function baseHeaders(extra = {}) {
  return {
    ...CORS_HEADERS,
    'X-Content-Type-Options': 'nosniff',
    'x-sf-media-edge': '1',
    ...extra,
  };
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: baseHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    }),
  });
}

function base64UrlToBytes(input) {
  if (!input || typeof input !== 'string' || input.length > 256) {
    return null;
  }
  try {
    const padding = '='.repeat((4 - (input.length % 4)) % 4);
    const base64 = (input + padding).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function isValidStorageKey(key) {
  if (!key || !key.startsWith('tenants/') || key.includes('\\') || key.startsWith('/')) {
    return false;
  }
  const parts = key.split('/');
  return parts.length >= 3 && parts.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

async function refreshPublicVerifyKey(apiBaseUrl) {
  if (inflightKeyRefresh) {
    return inflightKeyRefresh;
  }
  const task = (async () => {
    const resp = await fetch(`${apiBaseUrl}/photos/edge-public-key`, {
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new Error(`Key fetch failed: ${resp.status}`);
    }
    const jwk = await resp.json();
    if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || !jwk.kid) {
      throw new Error('Invalid EC P-256 JWK');
    }
    const imported = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: jwk.x,
        y: jwk.y,
        ext: true,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    verifyKeysByKid.set(String(jwk.kid), imported);
    lastKeyRefreshAtMs = Date.now();
  })();

  inflightKeyRefresh = task;
  try {
    await task;
  } finally {
    if (inflightKeyRefresh === task) {
      inflightKeyRefresh = null;
    }
  }
}

async function resolveVerifyKey(kid, env) {
  const existing = verifyKeysByKid.get(kid);
  if (existing) {
    return existing;
  }
  const shouldRefresh =
    verifyKeysByKid.size === 0 || Date.now() - lastKeyRefreshAtMs > KEY_REFRESH_COOLDOWN_MS;
  if (!shouldRefresh) {
    return null;
  }
  const apiBase = String(env?.API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
  await refreshPublicVerifyKey(apiBase);
  return verifyKeysByKid.get(kid) || null;
}

function buildBrowserCacheControl(storageKey, disposition) {
  if (disposition && disposition.toLowerCase().startsWith('attachment')) {
    return 'private, no-store';
  }
  if (storageKey.includes('/thumbs/')) {
    return 'private, max-age=31536000, immutable';
  }
  return 'private, max-age=86400';
}

function buildNeutralInlineDisposition(storageKey, contentType) {
  let hash = 2166136261;
  for (let i = 0; i < storageKey.length; i++) {
    hash ^= storageKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = 1000 + ((hash >>> 0) % 8800);
  let ext = 'jpg';
  const dotIdx = storageKey.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < storageKey.length - 1) {
    const rawExt = storageKey.slice(dotIdx + 1).toLowerCase();
    if (/^[a-z0-9]{2,5}$/.test(rawExt)) {
      ext = rawExt;
    }
  } else if (contentType && contentType.includes('webp')) {
    ext = 'webp';
  } else if (contentType && contentType.includes('png')) {
    ext = 'png';
  }
  return `inline; filename="IMG_${num}.${ext}"`;
}

function buildMediaHeaders({ storageKey, contentType, disposition, etag, size }) {
  const resolvedDisposition =
    disposition || buildNeutralInlineDisposition(storageKey, contentType);
  const headers = baseHeaders({
    'Content-Type': contentType || 'application/octet-stream',
    'Cache-Control': buildBrowserCacheControl(storageKey, resolvedDisposition),
    'Content-Disposition': resolvedDisposition,
  });
  if (etag) {
    headers['ETag'] = etag;
  }
  if (typeof size === 'number' && Number.isFinite(size)) {
    headers['Content-Length'] = String(size);
  }
  return headers;
}

async function handleMediaRequest(request, env, ctx) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: baseHeaders() });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ detail: 'Method not allowed' }, 405);
  }

  const url = new URL(request.url);
  const rawSuffix = url.pathname.slice(MEDIA_PREFIX.length);
  if (rawSuffix === '__health') {
    const ok = Boolean(env?.PHOTOS_BUCKET);
    return jsonResponse({ status: ok ? 'ok' : 'missing_r2_binding', r2_bound: ok }, ok ? 200 : 503);
  }

  if (!env?.PHOTOS_BUCKET) {
    return jsonResponse({ detail: 'R2 bucket binding not configured' }, 503);
  }

  let storageKey = '';
  try {
    storageKey = decodeURIComponent(rawSuffix);
  } catch {
    return jsonResponse({ detail: 'Invalid path encoding' }, 400);
  }

  if (!isValidStorageKey(storageKey)) {
    return jsonResponse({ detail: 'Forbidden key' }, 403);
  }

  const expRaw = url.searchParams.get('exp') || '';
  const kid = url.searchParams.get('kid') || '';
  const ct = url.searchParams.get('ct') || '';
  const cd = url.searchParams.get('cd') || '';
  const sigRaw = url.searchParams.get('sig') || '';

  const expUnix = Number(expRaw);
  const nowUnix = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(expUnix) || expUnix < nowUnix || !kid || !sigRaw) {
    return jsonResponse({ detail: 'Expired or incomplete media signature' }, 403);
  }

  const sigBytes = base64UrlToBytes(sigRaw);
  if (!sigBytes || sigBytes.byteLength !== 64) {
    return jsonResponse({ detail: 'Malformed signature' }, 403);
  }

  let cryptoKey = null;
  try {
    cryptoKey = await resolveVerifyKey(kid, env);
  } catch {
    return jsonResponse({ detail: 'Signing key unavailable' }, 503);
  }
  if (!cryptoKey) {
    return jsonResponse({ detail: 'Unknown signing key' }, 403);
  }

  const canonical = `v1\n${storageKey}\n${expUnix}\n${ct}\n${cd}`;
  const payloadBytes = new TextEncoder().encode(canonical);
  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey,
    sigBytes,
    payloadBytes
  );
  if (!verified) {
    return jsonResponse({ detail: 'Invalid signature' }, 403);
  }

  // En peticiones HEAD (ej. sonda instantánea desde el frontend) consultamos solo metadatos sin mover bytes
  if (request.method === 'HEAD') {
    const headObj = await env.PHOTOS_BUCKET.head(storageKey);
    if (!headObj) {
      return jsonResponse({ detail: 'Object not found' }, 404);
    }
    const headers = buildMediaHeaders({
      storageKey,
      contentType: ct || headObj.httpMetadata?.contentType,
      disposition: cd,
      etag: headObj.httpEtag,
      size: headObj.size,
    });
    return new Response(null, { status: 200, headers });
  }

  const ifNoneMatch = request.headers.get('If-None-Match');

  // Tras validar firma y expiración, aprovechamos la caché de borde de Cloudflare por clave inmutable
  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const internalCacheReq = edgeCache
    ? new Request(`https://r2-edge-cache.sellfolder.internal/${encodeURI(storageKey)}`, {
        method: 'GET',
      })
    : null;

  if (edgeCache && internalCacheReq) {
    const cachedResp = await edgeCache.match(internalCacheReq);
    if (cachedResp) {
      const cachedEtag = cachedResp.headers.get('ETag') || undefined;
      const headers = buildMediaHeaders({
        storageKey,
        contentType: ct || cachedResp.headers.get('Content-Type') || undefined,
        disposition: cd,
        etag: cachedEtag,
        size: Number(cachedResp.headers.get('Content-Length')) || undefined,
      });
      if (ifNoneMatch && cachedEtag && ifNoneMatch === cachedEtag) {
        return new Response(null, { status: 304, headers });
      }
      return new Response(cachedResp.body, { status: 200, headers });
    }
  }

  const obj = await env.PHOTOS_BUCKET.get(storageKey);
  if (!obj) {
    return jsonResponse({ detail: 'Object not found' }, 404);
  }

  const resolvedType = ct || obj.httpMetadata?.contentType || 'application/octet-stream';
  const headers = buildMediaHeaders({
    storageKey,
    contentType: resolvedType,
    disposition: cd,
    etag: obj.httpEtag,
    size: obj.size,
  });

  if (ifNoneMatch && obj.httpEtag && ifNoneMatch === obj.httpEtag) {
    return new Response(null, { status: 304, headers });
  }

  if (edgeCache && internalCacheReq && obj.body && typeof obj.body.tee === 'function') {
    const [clientStream, cacheStream] = obj.body.tee();
    const cacheHeaders = {
      'Content-Type': resolvedType,
      'Cache-Control': 'public, max-age=604800, immutable',
    };
    if (obj.httpEtag) {
      cacheHeaders['ETag'] = obj.httpEtag;
    }
    if (typeof obj.size === 'number') {
      cacheHeaders['Content-Length'] = String(obj.size);
    }
    const cachePutPromise = edgeCache.put(
      internalCacheReq,
      new Response(cacheStream, { status: 200, headers: cacheHeaders })
    );
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cachePutPromise);
    }
    return new Response(clientStream, { status: 200, headers });
  }

  return new Response(obj.body, { status: 200, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith(MEDIA_PREFIX)) {
      return handleMediaRequest(request, env, ctx);
    }
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
