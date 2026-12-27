import { describe, expect, it } from 'vitest';
import { resolveApiBase, resolveWsOrigin } from '../../frontend/src/lib/urlConfig';

describe('Frontend API & WebSocket URL resolution', () => {
  it('uses same-origin relative paths when VITE_API_BASE_URL is unset or empty', () => {
    expect(resolveApiBase(undefined)).toBe('');
    expect(resolveApiBase('')).toBe('');
    expect(resolveApiBase('   ')).toBe('');
  });

  it('never accepts WebSocket URLs or placeholder URLs for HTTP API requests', () => {
    expect(resolveApiBase('wss://mirro-backend.onrender.com')).toBe('');
    expect(resolveApiBase('ws://localhost:4000')).toBe('');
    expect(resolveApiBase('wss://YOUR-RENDER-BACKEND-URL')).toBe('');
    expect(resolveApiBase('https://<your-render-service>.onrender.com')).toBe('');
  });

  it('accepts valid http/https API base URLs and strips trailing slashes', () => {
    expect(resolveApiBase('https://mirro-backend.onrender.com/')).toBe(
      'https://mirro-backend.onrender.com'
    );
    expect(resolveApiBase('http://localhost:4000')).toBe('http://localhost:4000');
  });

  it('uses VITE_WS_BASE_URL exclusively for WebSocket connections and ignores placeholders', () => {
    const win = { protocol: 'https:', host: 'mirro-pied.vercel.app' };
    expect(resolveWsOrigin('wss://mirro-backend.onrender.com/', win)).toBe(
      'wss://mirro-backend.onrender.com'
    );
    expect(resolveWsOrigin(undefined, win)).toBe('wss://mirro-pied.vercel.app');
    expect(resolveWsOrigin('wss://YOUR-RENDER-BACKEND-URL', win)).toBe(
      'wss://mirro-pied.vercel.app'
    );
  });
});
