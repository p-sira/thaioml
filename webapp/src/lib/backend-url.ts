export const backendConfigurationError = 'The library backend is unavailable because it has not been configured.';

export function getBackendUrl() {
  const value = process.env.BACKEND_URL?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!value) return null;

  const url = URL.parse(value);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    return null;
  }
  return url.href.replace(/\/+$/, '');
}
