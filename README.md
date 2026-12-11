# Private Shortlink Studio

## Files
- `src/index.js` — Cloudflare Worker application
- `schema.sql` — D1 database table
- `wrangler.toml` — example Wrangler configuration

## Required Cloudflare setup
1. Create a D1 database and run `schema.sql` in its SQL console.
2. Add a D1 binding named `DB` to the Worker.
3. Add Worker secrets/variables:
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD` (use a new, strong password; do not reuse a password shared in chat)
   - `SESSION_SECRET` (long random secret, at least 32 random characters)
4. Deploy `src/index.js` as the Worker entry point.

The app provides password-protected login, link creation, redirects, and total click counts. It does not include unique-visitor analytics, link editing/deletion, or advanced analytics.
