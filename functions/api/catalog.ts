/**
 * Cloudflare Pages Function: /api/catalog
 *
 * Caches `config/catalogSnapshot` at Cloudflare Edge PoPs (Vietnam / Singapore)
 * so when 400 concurrent users log in simultaneously after a 1-month gap:
 * - Only the 1st request reads 1 document from Cloud Firestore (`config/catalogSnapshot`).
 * - The remaining 399 requests are served from Cloudflare Edge RAM in ~10-15ms (0 Firestore reads).
 * - Preserves strict authentication: verifies that the caller holds a valid, non-expired
 *   Firebase ID Token issued for this Firebase project before serving cached catalog data.
 */

interface Env {
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg: string;
  use: string;
  n: string;
  e: string;
}

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let memoryJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;

function base64UrlToUint8Array(b64url: string): Uint8Array<ArrayBuffer> {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const bin = atob(padded);
  const buf = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtJson<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function getGoogleJwks(): Promise<GoogleJwk[]> {
  if (memoryJwks && Date.now() < memoryJwks.expiresAt) {
    return memoryJwks.keys;
  }
  const res = await fetch(GOOGLE_JWKS_URL, {
    cf: { cacheTtl: 3600, cacheEverything: true },
  } as RequestInit);
  if (!res.ok) throw new Error(`JWKS HTTP ${res.status}`);
  const data = (await res.json()) as { keys?: GoogleJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  memoryJwks = { keys, expiresAt: Date.now() + 50 * 60 * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(token: string, expectedProjectId: string): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const header = decodeJwtJson<{ alg?: string; kid?: string }>(parts[0]);
  const payload = decodeJwtJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    ctActive?: boolean;
  }>(parts[1]);

  if (!header || !payload || header.alg !== 'RS256' || !header.kid) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec - 30) return false;
  if (!payload.sub || payload.aud !== expectedProjectId) return false;
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return false;
  if (payload.ctActive === false) return false;

  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return false;

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const sigBytes = base64UrlToUint8Array(parts[2]);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, signedBytes);
}

export const onRequestGet = async (context: {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}): Promise<Response> => {
  const { request, env, waitUntil } = context;
  const projectId = (env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const databaseId = (env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)').trim() || '(default)';

  if (!projectId) {
    return new Response(JSON.stringify({ error: 'MISSING_PROJECT_ID' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const idToken = match[1].trim();

  const tokenValid = await verifyFirebaseIdToken(idToken, projectId).catch(() => false);
  if (!tokenValid) {
    return new Response(JSON.stringify({ error: 'INVALID_TOKEN' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const url = new URL(request.url);
  const versionTag = (url.searchParams.get('v') || 'latest').slice(0, 80);
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.pathname = '/__edge_cache/catalogSnapshot';
  cacheKeyUrl.search = `?project=${encodeURIComponent(projectId)}&db=${encodeURIComponent(databaseId)}&v=${encodeURIComponent(versionTag)}`;
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  const edgeCache = (caches as unknown as { default?: Cache }).default;
  if (edgeCache) {
    const hit = await edgeCache.match(cacheKey);
    if (hit) {
      const respHeaders = new Headers(hit.headers);
      respHeaders.set('X-Catalog-Edge-Cache', 'HIT');
      respHeaders.set('Cache-Control', 'private, max-age=300');
      return new Response(hit.body, { status: 200, headers: respHeaders });
    }
  }

  const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/config/catalogSnapshot`;

  const fsRes = await fetch(fsUrl, {
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!fsRes.ok) {
    return new Response(JSON.stringify({ error: `FIRESTORE_${fsRes.status}` }), {
      status: fsRes.status === 404 ? 404 : 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const docJson = (await fsRes.json()) as {
    fields?: {
      value?: { stringValue?: string };
    };
  };
  const rawCatalogValue = docJson?.fields?.value?.stringValue;
  if (!rawCatalogValue) {
    return new Response(JSON.stringify({ error: 'EMPTY_SNAPSHOT' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (edgeCache) {
    const toStore = new Response(rawCatalogValue, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
    waitUntil(edgeCache.put(cacheKey, toStore));
  }

  return new Response(rawCatalogValue, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      'X-Catalog-Edge-Cache': 'MISS',
    },
  });
};
