/**
 * MLI AI Growth Manager — private, single-operator TikTok API.
 * Required: KV binding TOKENS; secrets TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET;
 * variable TIKTOK_REDIRECT_URI.
 *
 * Four account slots share one random browser session. OAuth tokens remain in KV.
 * This is an integration foundation; it does not imply TikTok app approval.
 */
const FRONTEND_ORIGIN = "https://luqmanirfanm482-star.github.io";
const APP_PATH = "/mli-ai-growth-manager/";
const COOKIE_NAME = "mli_session";
const SESSION_TTL = 60 * 60 * 24 * 30;
const SLOTS = new Set(["1", "2", "3", "4"]);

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
function cookie(value, maxAge = SESSION_TTL) {
  return `${COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${maxAge}`;
}
function clearCookie() { return cookie("", 0); }
function corsHeaders(origin) {
  if (origin !== FRONTEND_ORIGIN) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "vary": "Origin" };
}
function sessionFrom(request) {
  return (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([a-f0-9]{64})`))?.[1] || null;
}
function validOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === FRONTEND_ORIGIN;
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
async function getSession(request, env) {
  const id = sessionFrom(request);
  if (!id) return null;
  const exists = await env.TOKENS.get(`session:${id}`);
  return exists ? id : null;
}
async function loadAccount(env, session, slot) {
  const raw = await env.TOKENS.get(`account:${session}:${slot}`);
  return raw ? JSON.parse(raw) : null;
}
async function saveAccount(env, session, slot, token) {
  const record = {
    access_token: token.access_token,
    refresh_token: token.refresh_token,
    open_id: token.open_id,
    expires_at: Date.now() + Number(token.expires_in || 86400) * 1000,
    refresh_expires_at: Date.now() + Number(token.refresh_expires_in || 31536000) * 1000,
    scope: token.scope || ""
  };
  await env.TOKENS.put(`account:${session}:${slot}`, JSON.stringify(record), {
    expirationTtl: Math.max(60, Number(token.refresh_expires_in || 31536000))
  });
}
async function usableAccount(env, session, slot) {
  let account = await loadAccount(env, session, slot);
  if (!account) return null;
  if (account.expires_at < Date.now() + 60000) {
    if (!account.refresh_token || account.refresh_expires_at < Date.now()) {
      await env.TOKENS.delete(`account:${session}:${slot}`);
      return null;
    }
    const refreshed = await tiktokToken({
      client_key: env.TIKTOK_CLIENT_KEY,
      client_secret: env.TIKTOK_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: account.refresh_token
    }, env);
    await saveAccount(env, session, slot, { ...account, ...refreshed });
    account = await loadAccount(env, session, slot);
  }
  return account;
}
async function profileFor(account) {
  const response = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", {
    headers: { authorization: `Bearer ${account.access_token}` }
  });
  const result = await response.json();
  if (!response.ok || result.error?.code !== "ok") {
    throw new Error(result.error?.message || "TikTok profile request failed");
  }
  return result.data.user;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: {
        ...cors,
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "content-type"
      }});
    }
    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "MLI AI Growth Manager API",
        version: "multi-account-foundation",
        configuration: {
          kv_binding: Boolean(env.TOKENS),
          client_key: Boolean(env.TIKTOK_CLIENT_KEY),
          client_secret: Boolean(env.TIKTOK_CLIENT_SECRET),
          redirect_uri: Boolean(env.TIKTOK_REDIRECT_URI)
        }
      });
    }
    if (!env.TOKENS || !env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET || !env.TIKTOK_REDIRECT_URI) {
      return json({ error: "Backend configuration is incomplete. Check TOKENS KV binding and TikTok credentials/redirect URI." }, 503, cors);
    }

    if (url.pathname === "/auth/start" && request.method === "GET") {
      const slot = url.searchParams.get("slot") || "1";
      if (!SLOTS.has(slot)) return json({ error: "Account slot must be 1, 2, 3, or 4." }, 400, cors);
      // Reuse the private browser session when reconnecting/adding another account.
      const session = sessionFrom(request) || randomToken();
      await env.TOKENS.put(`session:${session}`, "1", { expirationTtl: SESSION_TTL });
      const state = randomToken();
      await env.TOKENS.put(`oauth_state:${state}`, JSON.stringify({ session, slot }), { expirationTtl: 600 });
      const params = new URLSearchParams({
        client_key: env.TIKTOK_CLIENT_KEY,
        response_type: "code",
        scope: "user.info.basic,user.info.profile,video.list,video.publish",
        redirect_uri: env.TIKTOK_REDIRECT_URI,
        state
      });
      return new Response(null, {
        status: 302,
        headers: {
          location: `https://www.tiktok.com/v2/auth/authorize/?${params}`,
          "set-cookie": cookie(session),
          "cache-control": "no-store"
        }
      });
    }

    if (url.pathname === "/auth/callback" && request.method === "GET") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const error = url.searchParams.get("error_description") || url.searchParams.get("error");
      if (error) return Response.redirect(FRONTEND_ORIGIN + APP_PATH + "?tiktok=error", 302);
      if (!code || !state) return json({ error: "Missing OAuth code or state." }, 400);
      const stateRaw = await env.TOKENS.get(`oauth_state:${state}`);
      if (!stateRaw) return json({ error: "Invalid or expired OAuth state." }, 400);
      await env.TOKENS.delete(`oauth_state:${state}`);
      const { session, slot } = JSON.parse(stateRaw);
      if (!SLOTS.has(String(slot))) return json({ error: "Invalid account slot." }, 400);
      try {
        const token = await tiktokToken({
          client_key: env.TIKTOK_CLIENT_KEY,
          client_secret: env.TIKTOK_CLIENT_SECRET,
          code,
          grant_type: "authorization_code",
          redirect_uri: env.TIKTOK_REDIRECT_URI
        }, env);
        await saveAccount(env, session, String(slot), token);
        return new Response(null, {
          status: 302,
          headers: {
            location: FRONTEND_ORIGIN + APP_PATH + `?tiktok=connected&slot=${slot}`,
            "set-cookie": cookie(session),
            "cache-control": "no-store"
          }
        });
      } catch (e) {
        return Response.redirect(FRONTEND_ORIGIN + APP_PATH + "?tiktok=error&reason=authorization", 302);
      }
    }

    if (url.pathname === "/api/accounts" && request.method === "GET") {
      const session = await getSession(request, env);
      if (!session) return json({ connected: false, accounts: [] }, 401, cors);
      const accounts = [];
      for (const slot of SLOTS) {
        const account = await usableAccount(env, session, slot);
        if (!account) { accounts.push({ slot: Number(slot), connected: false }); continue; }
        try {
          const user = await profileFor(account);
          accounts.push({ slot: Number(slot), connected: true, user });
        } catch (e) {
          accounts.push({ slot: Number(slot), connected: true, profile_error: e.message });
        }
      }
      return json({ connected: true, accounts }, 200, cors);
    }

    if (url.pathname === "/api/me" && request.method === "GET") {
      const session = await getSession(request, env);
      const slot = url.searchParams.get("slot") || "1";
      if (!SLOTS.has(slot)) return json({ error: "Invalid account slot." }, 400, cors);
      if (!session) return json({ connected: false }, 401, cors);
      const account = await usableAccount(env, session, slot);
      if (!account) return json({ connected: false, slot: Number(slot) }, 404, cors);
      try {
        return json({ connected: true, slot: Number(slot), user: await profileFor(account) }, 200, cors);
      } catch (e) {
        return json({ connected: true, profile_error: e.message }, 502, cors);
      }
    }

    if (url.pathname === "/api/disconnect" && request.method === "POST") {
      if (!validOrigin(request)) return json({ error: "Origin not allowed." }, 403, cors);
      const session = await getSession(request, env);
      if (!session) return json({ error: "Not connected." }, 401, cors);
      let body = {};
      try { body = await request.json(); } catch {}
      const slot = String(body.slot || "");
      if (!SLOTS.has(slot)) return json({ error: "Account slot must be 1, 2, 3, or 4." }, 400, cors);
      await env.TOKENS.delete(`account:${session}:${slot}`);
      return json({ ok: true, slot: Number(slot) }, 200, cors);
    }

    if (url.pathname === "/api/logout" && request.method === "POST") {
      if (!validOrigin(request)) return json({ error: "Origin not allowed." }, 403, cors);
      const session = await getSession(request, env);
      if (session) {
        for (const slot of SLOTS) await env.TOKENS.delete(`account:${session}:${slot}`);
        await env.TOKENS.delete(`session:${session}`);
      }
      return json({ ok: true }, 200, { ...cors, "set-cookie": clearCookie() });
    }

    return json({ error: "Not found" }, 404, cors);
  }
};
