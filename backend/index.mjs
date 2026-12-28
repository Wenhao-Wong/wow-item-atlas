import { Store } from "./store.mjs";
import { requireImporter } from "./auth.mjs";
import { claudeAgent, robotsText } from "../lib/claude-agents.mjs";

const SUGGEST_TO = "598449724@qq.com";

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
// 修改建议与资料补充：公开站点不登录、不在线改资料，提交内容转发到维护邮箱。
// 后台配置 RESEND_API_KEY 与 SUGGEST_FROM 时直接发信；否则返回邮件草稿，由浏览器邮件客户端发出。
export async function submitSuggestion(request, env) {
  const data = await readJson(request, 20000);
  if (data.website) throw Object.assign(Error("提交失败"), { status: 400 });
  const kind = data.kind === "资料补充" ? "资料补充" : "修改建议";
  const content = String(data.content || "").trim();
  if (content.length < 5 || content.length > 2000) throw Object.assign(Error("请填写 5–2000 字的内容"), { status: 400 });
  const itemId = String(data.itemId || "").trim();
  if (itemId && !/^\d{1,10}$/.test(itemId)) throw Object.assign(Error("物品 ID 应为数字"), { status: 400 });
  const itemName = String(data.itemName || "").trim().slice(0, 100);
  const contact = String(data.contact || "").trim().slice(0, 120);
  const pageUrl = String(data.pageUrl || "").trim().slice(0, 300);
  const to = env.SUGGEST_TO || SUGGEST_TO;
  const subject = "【物品志】" + kind + "：" + (itemName || itemId || "未指定物品");
  const body = [
    "类型：" + kind,
    itemId ? "物品 ID：" + itemId : null,
    itemName ? "物品名称：" + itemName : null,
    pageUrl ? "页面：" + pageUrl : null,
    contact ? "联系方式：" + contact : null,
    "",
    content,
    "",
    "提交时间：" + new Date().toISOString(),
  ].filter((line) => line !== null).join("\n");
  if (env.RESEND_API_KEY && env.SUGGEST_FROM) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.SUGGEST_FROM, to: [to], subject, text: body }),
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) return { sent: true, to };
  }
  return { sent: false, fallback: { to, subject, body } };
}
async function countBlock(env, agent) {
  try {
    await env.DB.prepare(`
      INSERT INTO claude_blocks_daily(day, agent, blocks)
      VALUES (date('now', '+8 hours'), ?, 1)
      ON CONFLICT(day, agent) DO UPDATE SET blocks = blocks + 1
    `).bind(agent).run();
  } catch {
    // Missing table or exhausted D1 quota must never disable the block.
    console.warn("Claude block counter unavailable");
  }
}

export async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  // Crawlers must be able to read their own exclusions on the API host.
  if (url.pathname === "/robots.txt" && ["GET", "HEAD"].includes(request.method)) {
    return new Response(request.method === "HEAD" ? null : robotsText, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const origin = request.headers.get("Origin");
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", Vary: "Origin, User-Agent" };
  try {
    if (!allowedOrigin(request, env)) return Response.json({ error: "此网站来源不被允许" }, { status: 403, headers });
    if (origin) headers["Access-Control-Allow-Origin"] = origin;
    const agent = claudeAgent(request.headers.get("User-Agent"));
    if (agent) {
      const write = countBlock(env, agent);
      if (ctx) ctx.waitUntil(write);
      else await write;
      return Response.json({ error: "本站不允许 Claude 自动访问。" }, { status: 403, headers });
    }
    headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization,Content-Type";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    let response;
    if (url.pathname === "/health" && request.method === "GET") {
      await env.DB.prepare("SELECT version FROM catalog_lock WHERE id=1").first();
      response = Response.json({ ok: true, service: "wow-item-atlas-api" });
    } else if (url.pathname === "/api/suggest" && request.method === "POST") {
      response = Response.json(await submitSuggestion(request, env));
    } else if (url.pathname.startsWith("/api/catalog/")) {
      const actor = await requireImporter(request, env);
      const store = new Store(env);
      if (url.pathname === "/api/catalog/import" && request.method === "POST") {
        const data = await readJson(request);
        response = Response.json(await store.importCatalog(data.bundle, data.mode, data.expectedDigest, actor));
      } else if (url.pathname === "/api/catalog/export" && request.method === "POST") {
        const { ids } = await readJson(request, 10000);
        if (!Array.isArray(ids) || ids.length > 50 || ids.some((id) => !/^\d+$/.test(id))) throw Error("请提供最多 50 个物品 ID");
        response = Response.json(await store.exportCatalog(ids));
      } else response = Response.json({ error: "接口不存在" }, { status: 404 });
    } else {
      const store = new Store(env);
      const match = /^\/api\/(items|usage)\/(\d+)$/.exec(url.pathname);
      if (url.pathname === "/api/items/search" && request.method === "GET") {
        const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
        const page = Math.max(1, Math.min(100, Number(url.searchParams.get("page")) || 1));
        response = Response.json(await store.search(q, page));
      } else if (match && Number(match[2]) > 0 && Number(match[2]) <= 2147483647) {
        const [, kind, id] = match;
        if (kind === "items" && request.method === "GET") response = Response.json(await store.getItem(id, url.searchParams.has("refresh")));
        else if (kind === "usage" && request.method === "GET") response = Response.json(await store.usage(id, Math.max(0, Math.min(10000, Number(url.searchParams.get("offset")) || 0))));
        else response = Response.json({ error: "不支持此操作" }, { status: 405 });
      } else response = Response.json({ error: "接口不存在" }, { status: 404 });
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
