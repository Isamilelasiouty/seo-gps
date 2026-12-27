import { createClient } from '@supabase/supabase-js';

// Polyfill minimal WebSocket in Node.js environments (e.g. Vite build on Node <= 20)
if (typeof window === 'undefined' && typeof (globalThis as any).WebSocket === 'undefined') {
  (globalThis as any).WebSocket = class MockWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly readyState = 3;
    constructor() {}
    close() {}
    send() {}
    addEventListener() {}
    removeEventListener() {}
  };
}

// Use static `import.meta.env.VITE_*` references so Vite replaces them at build time.
// Guard with `metaEnv` so Node.js (which loads `vite.config.ts` -> `siteCrawler.ts`) does not throw.
const metaEnv = import.meta.env;
const procEnv =
  typeof globalThis !== 'undefined' ? (globalThis as any).process?.env : undefined;

const supabaseUrl =
  (metaEnv ? import.meta.env.VITE_SUPABASE_URL : undefined) ||
  procEnv?.VITE_SUPABASE_URL ||
  'https://jsecwswvpourtqtafznr.supabase.co';

const supabaseAnonKey =
  (metaEnv ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined) ||
  procEnv?.VITE_SUPABASE_ANON_KEY ||
  'demo-anon-key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
    storageKey: 'seo_gps_supabase_auth_token',
  },
});
