// The Web JS key is public to the SDK. The paired security code stays here.
export function amapConfig(env, active) {
  const key = env.AMAP_KEY?.trim();
  const code = env.AMAP_SECURITY_CODE?.trim();
  const ready = Boolean(key && code && key !== code);
  return {
    amapKeyPresent: Boolean(key),
    amapSecurityConfigured: Boolean(code),
    amapKeyConfigured: ready,
    amapKey: ready && active ? key : '',
  };
}

const prefix = '/_AMapService/';
const fail = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

// The caller must verify the dashboard session before invoking this route.
export async function proxyAmap(request, env, url) {
  if (request.method !== 'GET') return fail(405);
  const site = request.headers.get('Sec-Fetch-Site');
  const origin = request.headers.get('Origin');
  if ((site && site !== 'same-origin') || (origin && origin !== url.origin)) return fail(403);
  const path = url.pathname.slice(prefix.length);
  if (!/^v[345]\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(path)) return fail(404);
  const { amapKey } = amapConfig(env, true);
  if (!amapKey) return fail(503);
  const code = env.AMAP_SECURITY_CODE.trim();

  // Allow only fixed AMap hosts. Never forward the original cookies, headers or credentials.
  const host = /^v4\/map\/styles(?:\/|$)/.test(path) ? 'webapi.amap.com'
    : /^v3\/vectormap(?:\/|$)/.test(path) ? 'fmap01.amap.com' : 'restapi.amap.com';
  const target = new URL('https://' + host + '/' + path);
  for (const [name, value] of url.searchParams) {
    if (!/^(key|jscode|securityJsCode)$/i.test(name)) target.searchParams.append(name, value);
  }
  target.searchParams.set('key', amapKey);
  target.searchParams.set('jscode', code);
  try {
    const res = await fetch(target, {
      redirect: 'manual',
      headers: { Referer: url.origin + '/' },
      signal: AbortSignal.timeout(12000),
    });
    if (res.status !== 200) return fail(502);
    const mime = res.headers.get('Content-Type') || 'application/octet-stream';
    if (/html|svg|xml/i.test(mime)) return fail(502);
    const data = await res.arrayBuffer();
    // Do not relay a diagnostic response that echoes the security code.
    if (new TextDecoder().decode(data).includes(code)) return fail(502);
    return new Response(data, { headers: {
      'Content-Type': mime,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    } });
  } catch {
    // Upstream errors can contain the full outbound URL, including jscode.
    return fail(502);
  }
}
