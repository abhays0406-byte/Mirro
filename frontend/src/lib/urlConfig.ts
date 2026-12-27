const PLACEHOLDER_MARKERS = ['YOUR-RENDER-BACKEND-URL', '<', '>'];

function isPlaceholder(value: string): boolean {
  const upper = value.toUpperCase();
  return PLACEHOLDER_MARKERS.some((marker) => upper.includes(marker));
}

/**
 * Resolves the HTTP API base URL from VITE_API_BASE_URL.
 * - Never falls back to VITE_WS_BASE_URL.
 * - Rejects ws://, wss://, non-HTTP(S) schemes, and placeholder strings.
 * - Returns '' when unset/empty/invalid so requests use same-origin `/api/*` paths.
 */
export function resolveApiBase(rawApiBase: string | undefined): string {
  const trimmed = (rawApiBase ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }

  if (isPlaceholder(trimmed) || !/^https?:\/\//i.test(trimmed)) {
    console.warn(
      '[MIRRO Config] Ignoring invalid VITE_API_BASE_URL; falling back to same-origin /api paths.'
    );
    return '';
  }

  return trimmed;
}

/**
 * Resolves the WebSocket origin exclusively from VITE_WS_BASE_URL (or current window origin).
 * - Rejects placeholder strings and non-WS(S) schemes.
 */
export function resolveWsOrigin(
  rawWsBase: string | undefined,
  windowLocation?: { protocol: string; host: string }
): string {
  const trimmed = (rawWsBase ?? '').trim().replace(/\/+$/, '');
  if (trimmed && !isPlaceholder(trimmed) && /^wss?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed && (isPlaceholder(trimmed) || !/^wss?:\/\//i.test(trimmed))) {
    console.warn(
      '[MIRRO Config] Ignoring invalid VITE_WS_BASE_URL; falling back to current window origin.'
    );
  }

  if (windowLocation) {
    const protocol = windowLocation.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${windowLocation.host}`;
  }

  return '';
}
