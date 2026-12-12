let desktopFetch;

export function setTtsFetch(fetcher) {
  desktopFetch = fetcher;
}

function transportError(error, host) {
  const originalCode = error.cause?.code || error.code || error.message?.match(/net::(ERR_[A-Z_]+)/)?.[1];
  if (error.name === 'TimeoutError' || error.name === 'AbortError') {
    return Object.assign(Error(`连接 ${host} 超时。请检查网络后再继续朗读。`), { status:504 });
  }
  const code = typeof originalCode === 'string' && /^[A-Z][A-Z0-9_]+$/.test(originalCode) ? originalCode : '';
  const beforeTls = code === 'ECONNRESET' &&
    /before secure TLS connection was established/i.test(error.cause?.message || '');
  const beforeConnect = ['EAI_AGAIN','ECONNREFUSED','UND_ERR_CONNECT_TIMEOUT','ERR_CONNECTION_REFUSED',
    'ERR_NAME_NOT_RESOLVED','ERR_ADDRESS_UNREACHABLE','ERR_PROXY_CONNECTION_FAILED','ERR_TUNNEL_CONNECTION_FAILED'].includes(code);
  const tls = beforeTls || /^(?:ERR_CERT_|ERR_SSL_|CERT_|DEPTH_ZERO_|UNABLE_TO_VERIFY_)/.test(code);
  const detail = tls ? 'TLS 连接未能建立' : '网络连接中断';
  const suffix = code ? `（${code}）` : '';
  return Object.assign(Error(`连接 ${host} 时${detail}${suffix}。请检查网络或系统代理后继续朗读。`), {
    status:502, retryBeforeSend: beforeTls || beforeConnect
  });
}

export async function ttsFetch(input, options) {
  const url = new URL(input);
  try {
    const request = desktopFetch || globalThis.fetch;
    return await request(url.href, { redirect:'error', ...options });
  } catch (error) {
    throw transportError(error, url.hostname);
  }
}

