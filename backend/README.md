# MLI AI Growth Manager — Backend

This is the secure OAuth/API service for the GitHub Pages dashboard. It is designed for Cloudflare Workers + Workers KV.

## Included
- TikTok OAuth start and callback routes
- Random one-time OAuth state with 10-minute expiry
- Server-side token exchange (the TikTok client secret is never sent to the browser)
- Server-side session/token storage in KV
- Basic TikTok profile endpoint and logout
- CORS restricted to the project's GitHub Pages origin

## Not live yet
This backend is source code only until deployed and configured. TikTok app review/approval is separate. Do not claim publishing or analytics are live until the required scopes are approved and the remaining API flows are implemented and tested.

## Deploy
1. Create a Cloudflare account and a Workers KV namespace.
2. In this folder, replace the KV namespace ID in `wrangler.toml`.
3. Install Wrangler and deploy this Worker.
4. Set secrets (never commit these values):
   - `wrangler secret put TIKTOK_CLIENT_KEY`
   - `wrangler secret put TIKTOK_CLIENT_SECRET`
5. Set `TIKTOK_REDIRECT_URI` in the Worker environment to the exact deployed callback URL: `https://YOUR-WORKER-DOMAIN/auth/callback`.
6. In TikTok Developer Portal, add that exact HTTPS callback URL as the Web Redirect URI for Login Kit.
7. Set the same exact URL in the Worker environment and redeploy.
8. Set the frontend API base URL in the dashboard to your deployed Worker origin (for example `https://YOUR-WORKER-DOMAIN`).

## Routes
- `GET /health`
- `GET /auth/start`
- `GET /auth/callback` (TikTok redirect)
- `GET /api/me` (session cookie required)
- `POST /api/logout` (session cookie required)

## Important
- Never put TikTok Client Secret, access tokens, or refresh tokens in GitHub Pages or browser JavaScript.
- Use HTTPS only.
- TikTok's Direct Post flow requires creator-info confirmation/consent and publish-status tracking. It is intentionally not exposed here yet.
