/**
 * MLI AI Growth Manager — Cloudflare Worker API
 * Secrets (set with wrangler secret put): TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET
 * Bind a Cloudflare KV namespace as TOKENS.
 */
const FRONTEND_ORIGIN = "https://luqmanirfanm482-star.github.io";
const APP_PATH = "/mli-ai-growth-manager/";
const API_PREFIX = "/api";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}
function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, b => b.toString(16).padStart(2, "0")).join("");
}
function cookie(name, value, maxAge) {
  return `${name}=${value}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${maxAge}`;
}
function corsHeaders(origin) {
  if (origin !== FRONTEND_ORIGIN) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "vary": "Origin" };
}
async function tiktokToken(body, env) {
  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "cache-control": "no-cache" },
    body: new URLSearchParams(body)
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error_description || data.error || "TikTok token request failed");
  return data;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: { ...cors, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" } });
    }
    if (url.pathname === "/health") return json({ ok: true, service: "MLI AI Growth Manager API" });
    if (!env.TOKENS || !env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET || !env.TIKTOK_REDIRECT_URI) {
      return json({ error: "Backend configuration is incomplete. Add KV binding and TikTok secrets/redirect URI." }, 503, cors);
    }

    if (url.pathname === "/auth/start" && request.method === "GET") {
      const state = randomToken();
      await env.TOKENS.put(`oauth_state:${state}`, "1", { expirationTtl: 600 });
      const params = new URLSearchParams({
        client_key: env.TIKTOK_CLIENT_KEY,
        response_type: "code",
        scope: "user.info.basic,user.info.profile,video.list,video.publish",
        redirect_uri: env.TIKTOK_REDIRECT_URI,
        state
      });
      return Response.redirect(`https://www.tiktok.com/v2/auth/authorize/?${params}`, 302);
    }

    if (url.pathname === "/auth/callback" && request.method === "GET") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const error = url.searchParams.get("error_description") || url.searchParams.get("error");
      if (error) return Response.redirect(FRONTEND_ORIGIN + APP_PATH + "?tiktok=error", 302);
      if (!code || !state || !(await env.TOKENS.get(`oauth_state:${state}`))) {
        return json({ error: "Invalid or expired OAuth state." }, 400);
      }
      await env.TOKENS.delete(`oauth_state:${state}`);
      try {
        const token = await tiktokToken({
          client_key: env.TIKTOK_CLIENT_KEY,
          client_secret: env.TIKTOK_CLIENT_SECRET,
          code,
          grant_type: "authorization_code",
          redirect_uri: env.TIKTOK_REDIRECT_URI
        }, env);
        const session = randomToken();
        const record = {
          access_token: token.access_token,
          refresh_token: token.refresh_token,
          open_id: token.open_id,
          expires_at: Date.now() + (token.expires_in || 86400) * 1000,
          refresh_expires_at: Date.now() + (token.refresh_expires_in || 31536000) * 1000,
          scope: token.scope || ""
        };
        await env.TOKENS.put(`session:${session}`, JSON.stringify(record), { expirationTtl: token.refresh_expires_in || 31536000 });
        return new Response(null, {
          status: 302,
          headers: { location: FRONTEND_ORIGIN + APP_PATH + "?tiktok=connected", "set-cookie": cookie("mli_session", session, token.refresh_expires_in || 31536000), "cache-control": "no-store" }
        });
      } catch (e) {
        return json({ error: "TikTok authorization could not be completed.", detail: e.message }, 502);
      }
    }

    if (url.pathname === API_PREFIX + "/me" && request.method === "GET") {
      const session = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)mli_session=([a-f0-9]+)/)?.[1];
      if (!session) return json({ connected: false }, 401, cors);
      const raw = await env.TOKENS.get(`session:${session}`);
      if (!raw) return json({ connected: false }, 401, { ...cors, "set-cookie": cookie("mli_session", "", 0) });
      const account = JSON.parse(raw);
      try {
        const response = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", {
          headers: { authorization: `Bearer ${account.access_token}` }
        });
        const result = await response.json();
        if (!response.ok || result.error?.code !== "ok") return json({ connected: true, profile_error: result.error?.message || "Unable to load profile" }, 502, cors);
        return json({ connected: true, user: result.data.user }, 200, cors);
      } catch {
        return json({ connected: true, profile_error: "TikTok profile request failed." }, 502, cors);
      }
    }

    if (url.pathname === API_PREFIX + "/logout" && request.method === "POST") {
      const session = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)mli_session=([a-f0-9]+)/)?.[1];
      if (session) await env.TOKENS.delete(`session:${session}`);
      return json({ ok: true }, 200, { ...cors, "set-cookie": cookie("mli_session", "", 0) });
    }

    return json({ error: "Not found" }, 404, cors);
  }
};
