// Cloudflare Worker: /api/auth and /api/sync are email sign-in and sync (sync.js, the same file as in the
// Floor planner); /api/listing looks a flat up on Boligsiden (listing.js); everything else is the static app (dist/).
// Once a day (the cron trigger in wrangler.jsonc) watch.js emails each account whose flats left the market.
import { handleSync } from './sync.js';
import { handleListing } from './listing.js';
import { handleWatch, runWatch } from './watch.js';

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
    try {
      // a script with the import token may ask too (the app's own pages need no token)
      const token = (r) => Promise.resolve(!!env.IMPORT_TOKEN && env.IMPORT_TOKEN.length >= 32 && (r.headers.get('authorization') || '') === `Bearer ${env.IMPORT_TOKEN}`);
      const r = (await handleListing(request, env, { signedIn: token })) || (await handleWatch(request, env, token));
      if (r) return r;
    } catch (e) {
      console.error('listing error', e);
      return new Response(JSON.stringify({ error: 'Server error' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    return env.ASSETS.fetch(request);
  },
  /** @param {any} _event @param {any} env @param {any} ctx */
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runWatch(env).then((r) => console.log('watch', JSON.stringify(r)), (e) => console.error('watch error', e)));
  },
};
