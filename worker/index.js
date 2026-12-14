// Cloudflare Worker: /api/auth and /api/sync are email sign-in and sync (sync.js, the same file as in the
// Floor planner); everything else is the static app (dist/).
import { handleSync } from './sync.js';

export default {
  /** @param {Request} request @param {any} env */
  async fetch(request, env) {
    try {
      const r = await handleSync(request, env);
      if (r) return r;
    } catch (e) {
      console.error('sync error', e);
      return new Response(JSON.stringify({ error: 'Server error' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    return env.ASSETS.fetch(request);
  },
};
