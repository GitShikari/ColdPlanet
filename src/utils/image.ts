import { isDomainConfigured, normalizeDomainInput } from '../api/cookieJarCore';

export function resolveImageUrl(src?: string | null, domain = ''): string | null {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;

  const domInfo = isDomainConfigured(domain) ? normalizeDomainInput(domain) : null;

  if (/^https?:\/\//i.test(trimmed)) {
    if (domInfo && trimmed.includes('ENV_API.com')) {
      return trimmed.replace(/ENV_API\.com/gi, domInfo.rootDomain);
    }
    return trimmed;
  }

  const clean = trimmed.replace(/^\/+/, '');
  if (domInfo?.imageHost) {
    const proto = domInfo.webOrigin.startsWith('http://') ? 'http' : 'https';
    return `${proto}://${domInfo.imageHost}/image/upload/f_auto/${clean}`;
  }
  return `https://img1.hotstarext.com/image/upload/f_auto/${clean}`;
}

export function resolveFallbackImageUrl(src?: string | null): string | null {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return null;
  const clean = trimmed.replace(/^\/+/, '');
  return `https://img1.hotstarext.com/image/upload/f_auto/${clean}`;
}
