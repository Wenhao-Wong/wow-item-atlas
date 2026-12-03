import { Store } from "./store.mjs";
import { authRoute, requestUser, requireImporter, verifySession } from "./auth.mjs";

export async function readJson(request, maxBytes = 2000000) {
  if (Number(request.headers.get("Content-Length")) > maxBytes) throw Object.assign(Error("请求过大，请拆分批次"), { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) throw Error("请求内容不能为空");
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length;
    if (size > maxBytes) { await reader.cancel(); throw Object.assign(Error("请求过大，请拆分批次"), { status: 413 }); }
    chunks.push(value);
  }
  const buffer = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(buffer)); } catch { throw Error("JSON 格式不正确"); }
}
export function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = [new URL(env.FRONTEND_URL).origin, ...(env.EXTRA_ALLOWED_ORIGINS || "").split(",").filter(Boolean)];
  return !origin || allowed.includes(origin);
}
export async function handleRequest(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", Vary: "Origin" };
  try {
    if (!allowedOrigin(request, env)) return Response.json({ error: "此网站来源不被允许" }, { status: 403, headers });
    if (origin) headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization,Content-Type";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    let response;
    if (url.pathname === "/health" && request.method === "GET") {
      await env.DB.prepare("SELECT version FROM catalog_lock WHERE id=1").first();
      response = Response.json({ ok: true, service: "wow-item-atlas-api" });
    } else if (url.pathname.startsWith("/auth/")) {
      if (request.method === "POST" && !origin) throw Object.assign(Error("登录须从网站发起"), { status: 403 });
      response = await authRoute(request, env, readJson);
    } else if (url.pathname.startsWith("/api/catalog/")) {
      const bearer = request.headers.get("Authorization")?.replace(/^Bearer /, "") || "";
      const user = await verifySession(bearer, env.SESSION_SECRET);
      const actor = await requireImporter(request, env, user);
      const store = new Store(env, null);
      if (url.pathname === "/api/catalog/import" && request.method === "POST") {
        const data = await readJson(request);
        response = Response.json(await store.importCatalog(data.bundle, data.mode, data.expectedDigest, actor));
      } else if (url.pathname === "/api/catalog/export" && request.method === "POST") {
        const { ids } = await readJson(request, 10000);
        if (!Array.isArray(ids) || ids.length > 50 || ids.some((id) => !/^\d+$/.test(id))) throw Error("请提供最多 50 个物品 ID");
        response = Response.json(await store.exportCatalog(ids));
      } else response = Response.json({ error: "接口不存在" }, { status: 404 });
    } else {
      const user = await requestUser(request, env);
      const store = new Store(env, user);
      const match = /^\/api\/(items|history|usage)\/(\d+)$/.exec(url.pathname);
      if (url.pathname === "/api/items/search" && request.method === "GET") {
        const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
        const page = Math.max(1, Math.min(100, Number(url.searchParams.get("page")) || 1));
        response = Response.json(await store.search(q, page));
      } else if (match && Number(match[2]) > 0 && Number(match[2]) <= 2147483647) {
        const [, kind, id] = match;
        if (kind === "items" && request.method === "GET") response = Response.json(await store.getItem(id, url.searchParams.has("refresh")));
        else if (kind === "items" && request.method === "PUT") { const data = await readJson(request, 250000); if (data.item?.id !== id) throw Error("物品 ID 不匹配"); response = Response.json(await store.save(data.item, data.note, data.expected)); }
        else if (kind === "history" && request.method === "GET") response = Response.json(await store.history(id));
        else if (kind === "usage" && request.method === "GET") response = Response.json(await store.usage(id, Math.max(0, Math.min(10000, Number(url.searchParams.get("offset")) || 0))));
        else response = Response.json({ error: "不支持此操作" }, { status: 405 });
      } else if (url.pathname === "/api/export" && request.method === "GET") response = Response.json(await store.export());
      else if (url.pathname === "/api/import" && request.method === "POST") response = Response.json(await store.restore(await readJson(request, 4000000)));
      else response = Response.json({ error: "接口不存在" }, { status: 404 });
    }
    const output = new Response(response.body, response);
    for (const [key,value] of Object.entries(headers)) output.headers.set(key,value);
    return output;
  } catch (error) {
    // Database/internal details must not be returned to public clients.
    const databaseError = /D1_|SQLITE|no such table|binding/i.test(error.message);
    return Response.json({ error: databaseError ? "数据库暂不可用，请稍后重试" : error.message || "操作失败" }, { status: databaseError ? 503 : error.status || 400, headers });
  }
}
export default { fetch: handleRequest };
