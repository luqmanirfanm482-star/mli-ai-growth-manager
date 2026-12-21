# MLI AI Growth Manager — Cloudflare Worker API

Private single-operator backend for connecting up to four TikTok accounts. OAuth tokens and session records are stored server-side in Workers KV; they must never be placed in the GitHub Pages frontend.

## Current implementation

- TikTok OAuth start/callback with one-time state values (10-minute expiry).
- Four account slots, each storing its own TikTok token record.
- One browser session can own all four slots.
- Server-side access-token refresh when an account access token is near expiry.
- Account listing and profile lookup.
- Disconnect one account slot or clear all slots for the current session.
- CORS restricted to the GitHub Pages origin.

## Required Cloudflare configuration

- KV namespace binding: `TOKENS`
- Secret: `TIKTOK_CLIENT_KEY`
- Secret: `TIKTOK_CLIENT_SECRET`
- Plain-text variable: `TIKTOK_REDIRECT_URI`

The redirect URI must exactly match the TikTok Developer Portal Web Redirect URI:
`https://square-forest-3bbbmli-ai-growth-manager-api.luqmanirfanm482.workers.dev/auth/callback`

Never commit credentials or paste them into chat. The previously exposed client key should be rotated before use.

## Routes

- `GET /health` — deployment health only; does not verify TikTok credentials.
- `GET /auth/start?slot=1` — starts OAuth for slot 1 (valid slots: 1–4).
- `GET /auth/callback` — TikTok OAuth callback.
- `GET /api/accounts` — lists connected slots and retrieves available profile details.
- `GET /api/me?slot=1` — retrieves the profile for one slot.
- `POST /api/disconnect` — JSON body: `{"slot":1}`; disconnects one slot.
- `POST /api/logout` — clears all four token slots for the current session.

## Important limitations / next work

This is an OAuth and profile foundation, not a completed growth manager. Video list retrieval, video analytics, AI analysis, content scheduling, TikTok Direct Post creator-info/consent flow, publishing, publish-status polling, and app-review demo are not implemented yet. Do not display simulated metrics as real data or claim publishing works.

The current frontend is hosted on GitHub Pages while the API is on workers.dev. The browser session uses a cross-site cookie. Some browsers block third-party cookies, so this deployment arrangement must be tested; if blocked, move the frontend behind a same-site Cloudflare Pages/custom-domain setup before relying on authenticated API calls.

TikTok app review/approval and granted scopes are separate requirements. Verify exact scopes and API behavior against the approved app configuration before enabling production publishing.
