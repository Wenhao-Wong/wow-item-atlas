const encoder = new TextEncoder();
export const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0));
export const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export async function hash(value) { return b64(await crypto.subtle.digest("SHA-256", encoder.encode(value))); }
async function signingKey(secret) {
  if (!secret || secret.length < 32) throw Object.assign(Error("登录服务尚未配置"), { status: 503 });
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function issueSession(user, secret, now = Date.now()) {
  const payload = b64(encoder.encode(JSON.stringify({ sub: user.id, login: user.login, aud: "wow-item-atlas", exp: Math.floor(now / 1000) + 86400 })));
  return payload + "." + b64(await crypto.subtle.sign("HMAC", await signingKey(secret), encoder.encode(payload)));
}
export async function verifySession(token, secret, now = Date.now()) {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    if (!await crypto.subtle.verify("HMAC", await signingKey(secret), unb64(signature), encoder.encode(payload))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64(payload)));
    if (data.aud !== "wow-item-atlas" || !/^github:\d+$/.test(data.sub) || !Number.isFinite(data.exp) || data.exp <= now / 1000) return null;
    return { id: data.sub, login: data.login };
  } catch { return null; }
}
export async function requestUser(request, env) {
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  const user = await verifySession(token, env.SESSION_SECRET);
  if (!user) throw Object.assign(Error("登录已过期，请重新登录"), { status: 401 });
  return user;
}
export function requireUser(user) {
  if (!user) throw Object.assign(Error("请先登录后操作"), { status: 401 });
  return user;
}
export async function requireImporter(request, env, user) {
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (env.IMPORT_TOKEN && token && await hash(token) === await hash(env.IMPORT_TOKEN)) return { id: "import-token", login: "资料导入工具" };
  const ids = (env.IMPORTER_GITHUB_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (user && ids.includes(user.id.replace("github:", ""))) return user;
  throw Object.assign(Error("需要资料导入权限"), { status: 403 });
}
export async function authRoute(request, env, readJson, network = fetch) {
  const url = new URL(request.url);
  const now = Math.floor(Date.now() / 1000);
  const db = env.DB;
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SESSION_SECRET) throw Object.assign(Error("GitHub 登录尚未配置"), { status: 503 });
  if (url.pathname === "/auth/start" && request.method === "POST") {
    const data = await readJson(request, 4096);
    if (!/^[\w-]{43}$/.test(data.challenge) || !/^[\w-]{43}$/.test(data.state)) throw Error("登录参数无效");
    const state = random(), verifier = random();
    await db.batch([
      db.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now),
      db.prepare("DELETE FROM oauth_handoffs WHERE expires_at < ?").bind(now),
      db.prepare("INSERT INTO oauth_states VALUES(?,?,?,?,?)").bind(await hash(state), verifier, data.challenge, data.state, now + 600),
    ]);
    const target = new URL("https://github.com/login/oauth/authorize");
    target.search = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: url.origin + "/auth/callback", scope: "read:user", state, code_challenge: await hash(verifier), code_challenge_method: "S256" }).toString();
    return Response.json({ url: target.href });
  }
  if (url.pathname === "/auth/callback" && request.method === "GET") {
    const state = url.searchParams.get("state") || "";
    const row = await db.prepare("DELETE FROM oauth_states WHERE state=? AND expires_at>? RETURNING *").bind(await hash(state), now).first();
    if (!row || !url.searchParams.get("code")) throw Error("登录验证失败或已过期，请重新登录");
    const response = await network("https://github.com/login/oauth/access_token", {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: url.searchParams.get("code"), redirect_uri: url.origin + "/auth/callback", code_verifier: row.verifier }),
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) throw Error("GitHub 登录失败，请重试");
    const identity = await network("https://api.github.com/user", { headers: { Authorization: "Bearer " + data.access_token, Accept: "application/vnd.github+json", "User-Agent": "wow-item-atlas", "X-GitHub-Api-Version": "2022-11-28" } });
    const profile = await identity.json();
    if (!identity.ok || !Number.isSafeInteger(profile.id) || !profile.login) throw Error("GitHub 身份验证失败");
    const code = random();
    await db.prepare("INSERT INTO oauth_handoffs VALUES(?,?,?,?,?)").bind(await hash(code), "github:" + profile.id, profile.login, row.client_challenge, now + 120).run();
    // Only a short-lived, one-use code reaches the frontend; GitHub tokens stay on the server.
    return Response.redirect(env.FRONTEND_URL + "#/auth?" + new URLSearchParams({ code, state: row.client_state }), 302);
  }
  if (url.pathname === "/auth/exchange" && request.method === "POST") {
    const data = await readJson(request, 4096);
    if (!/^[\w-]{43}$/.test(data.code) || !/^[\w-]{43}$/.test(data.verifier)) throw Error("登录参数无效");
    const row = await db.prepare("DELETE FROM oauth_handoffs WHERE code_hash=? AND challenge=? AND expires_at>? RETURNING *").bind(await hash(data.code), await hash(data.verifier), now).first();
    if (!row) throw Object.assign(Error("登录验证失败或已过期"), { status: 401 });
    return Response.json({ token: await issueSession({ id: row.user_id, login: row.login }, env.SESSION_SECRET), login: row.login });
  }
  return Response.json({ error: "接口不存在" }, { status: 404 });
}
