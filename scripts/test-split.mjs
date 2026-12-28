import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Store } from "../backend/store.mjs";
import { hash } from "../backend/auth.mjs";
import { handleRequest, readJson } from "../backend/index.mjs";
import { validateBundle, semanticItem } from "../lib/recipe-import.mjs";

export function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../backend/migrations/0001_split.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../backend/migrations/0003_claude_blocks.sql", import.meta.url), "utf8"));
  const prepare = (sql) => ({
    values: [],
    bind(...values) { this.values = values; return this; },
    async first() { return sqlite.prepare(sql).get(...this.values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...this.values) }; },
    async run() { return { meta: sqlite.prepare(sql).run(...this.values) }; },
  });
  return { prepare, async batch(statements) { sqlite.exec("BEGIN"); try { const results=[]; for(const statement of statements) results.push(await statement.run()); sqlite.exec("COMMIT");return results; } catch(e) { sqlite.exec("ROLLBACK");throw e; } } };
}
const importer = { id: "import-token", login: "资料导入工具" };
export const fixture = (id = "2147483001") => ({
  id, name: "合成测试成品", aliases: [], quality: "普通", qualityId: 1, category: "物品", level: null,
  description: "使用[[2147483002|合成测试材料]]", attributes: [],
  sections: [{ type: "craft", title: "合成测试专业制作", text: "测试数据", items: [{ id: "2147483002", name: "合成测试材料", count: 2 }], products: [{ id, name: "合成测试成品", count: 1 }] }],
  references: [{ id: "2147483002", name: "合成测试材料" }], sources: [{ name: "合成测试来源", url: "https://example.com/item/" + id }],
  version: "synthetic", region: "中国国服 · 合成测试", status: "待核验", checkedAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z", warnings: [], revision: 0,
});
const bundle = (items = [fixture()]) => ({ format: "wow-item-atlas/catalog-v1", preparedAt: "2026-12-03T00:00:00Z", note: "测试导入", items });
const offline = async () => { throw Error("synthetic offline"); };
test("public merge baselines reject stale updates even when a new preview is requested",async()=>{
  const store=new Store({DB:database()},offline);const original=bundle();
  const start=await store.importCatalog(original,"preview",null,importer);await store.importCatalog(original,"apply",start.digest,importer);
  const current=await store.getItem(original.items[0].id);
  const prepared={...bundle([{...current,description:"已合并的来源"}]),baseHashes:{[current.id]:await hash(semanticItem(current))}};
  assert.equal((await store.importCatalog(prepared,"preview",null,importer)).updated,1);
  const edit=bundle([{...current,name:"其他维护者的新修改"}]);const preview=await store.importCatalog(edit,"preview",null,importer);await store.importCatalog(edit,"apply",preview.digest,importer);
  await assert.rejects(()=>store.importCatalog(prepared,"preview",null,importer),/合并基线已变化/);
  const absent=bundle([fixture("2147483009")]);absent.baseHashes={"2147483009":null};assert.equal((await store.importCatalog(absent,"preview",null,importer)).added,1);
  const seed=JSON.parse(readFileSync(new URL("../data/seed.json",import.meta.url),"utf8"))[0];
  if(seed){const pkg=bundle([{...seed,description:seed.description+"测试补充"}]);pkg.baseHashes={[seed.id]:await hash(semanticItem(seed))};assert.equal((await store.importCatalog(pkg,"preview",null,importer)).added,1);}
});
test("catalog import requires a matching preview, is idempotent and keeps saved sources", async () => {
  const store = new Store({ DB: database() }, offline);
  const pkg = bundle(); const preview = await store.importCatalog(pkg, "preview", null, importer);
  assert.equal(preview.added, 1);
  assert.equal((await store.importCatalog(pkg, "apply", preview.digest, importer)).added, 1);
  assert.equal((await store.getItem(pkg.items[0].id)).name, pkg.items[0].name);
  const repeat = await store.importCatalog(pkg, "preview", null, importer); assert.equal(repeat.skipped, 1);
  pkg.items[0].checkedAt = "2026-12-04T00:00:00Z";
  assert.equal((await store.importCatalog(pkg, "preview", null, importer)).skipped, 1);
  pkg.items[0].name = "更新的来源名称";
  await assert.rejects(() => store.importCatalog(pkg, "apply", preview.digest, importer), /预览已过期/);
  const updated = await store.importCatalog(pkg, "preview", null, importer);
  await store.importCatalog(pkg, "apply", updated.digest, importer);
  assert.equal((await store.getItem(pkg.items[0].id)).name, "更新的来源名称");
  assert.equal((await store.usage("2147483002")).items[0].id, pkg.items[0].id);
});
test("import rejects duplicate IDs, missing provenance, invalid counts and oversized rows",()=>{
  assert.throws(()=>validateBundle(bundle([fixture(),fixture()])),/重复/);
  const bad=fixture(); bad.sources=[];assert.throws(()=>validateBundle(bundle([bad])),/来源/);
  const count=fixture();count.sections[0].items[0].count=0;assert.throws(()=>validateBundle(bundle([count])),/数量/);
  const huge=fixture();huge.description="大".repeat(200000);assert.throws(()=>validateBundle(bundle([huge])),/200 KB/);
});
test("Claude blocks count once by canonical agent without catalog reads or submissions", async () => {
  const origin = "https://example.github.io";
  const db = database();
  const statements = [], pending = [];
  const env = { FRONTEND_URL: origin, DB: { prepare(sql) { statements.push(sql); return db.prepare(sql); } } };
  const ctx = { waitUntil(promise) { pending.push(promise); } };
  const agents = [
    "ClaudeBot/1.0",
    "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://anthropic.com)",
    "claude-USER",
    "Mozilla/5.0 (X11; Linux) AppleWebKit/537.36 (compatible; Claude-Agent/1.0) Chrome/154.0",
  ];
  for (const agent of agents) {
    const headers = { Origin: origin, "User-Agent": agent };
    for (const path of ["/health", "/api/items/search?q=test", "/api/items/123?refresh", "/api/usage/123", "/api/suggest", "/api/blocked-page"]) {
      const method = path === "/api/suggest" ? "POST" : path === "/api/blocked-page" ? "HEAD" : "GET";
      const response = await handleRequest(new Request("https://api.example" + path, { headers, method }), env, ctx);
      assert.equal(response.status, 403, agent + " " + path);
      assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      assert.match(response.headers.get("Vary"), /User-Agent/);
    }
  }
  assert.equal(pending.length, 24);
  await Promise.all(pending);
  assert.equal(statements.length, 24);
  assert.ok(statements.every(sql => /INSERT INTO claude_blocks_daily/.test(sql)));
  const { results } = await db.prepare("SELECT * FROM claude_blocks_daily").all();
  assert.deepEqual(Object.fromEntries(results.map(row => [row.agent, row.blocks])), {
    ClaudeBot: 6, "Claude-User": 6, "Claude-SearchBot": 6, "Claude-Agent": 6,
  });
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  assert.ok(results.every(row => row.day === today));
});
test("counter failure still blocks Claude and a page ping alone cannot increment counts", async () => {
  const env = { FRONTEND_URL: "https://example.github.io", DB: database() };
  const ping = ua => new Request("https://api.example/api/blocked-page?agent=ClaudeBot", {
    method: "HEAD", headers: { "User-Agent": ua },
  });
  assert.equal((await handleRequest(ping("Mozilla/5.0"), env)).status, 404);
  assert.equal((await handleRequest(new Request("https://api.example/robots.txt", { headers: { "User-Agent": "ClaudeBot" } }), env)).status, 200);
  assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM claude_blocks_daily").first()).n, 0);
  const unavailable = { ...env, DB: { prepare() { throw Error("D1 unavailable"); } } };
  assert.equal((await handleRequest(ping("ClaudeBot"), unavailable)).status, 403);
});
test("unrelated agents, lookalike tokens and missing headers retain access", async () => {
  const env = { FRONTEND_URL: "https://example.github.io", DB: database() };
  for (const ua of [null, "Mozilla/5.0 Chrome/131", "Googlebot/2.1", "Baiduspider", "GPTBot/1.2",
    "ChatGPT-User", "Claude", "AnotherClaudeBot", "Claude-User-Guide", "ClaudeBotHelper", "Client (+https://example.com/ClaudeBot)"]) {
    const headers = ua ? { "User-Agent": ua } : {};
    const r = await handleRequest(new Request("https://api.example/health", { headers }), env);
    assert.equal(r.status, 200, String(ua));
  }
});
test("robots.txt is readable by Claude and excludes only Claude agents", async () => {
  const headers = { "User-Agent": "ClaudeBot" };
  const get = method => handleRequest(new Request("https://api.example/robots.txt", { method, headers }), {});
  const response = await get("GET");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^text\/plain/);
  assert.deepEqual((await response.text()).trim().split("\n\n").sort(),
    ["ClaudeBot", "Claude-User", "Claude-SearchBot", "Claude-Agent"].map(name => `User-agent: ${name}\nDisallow: /`).sort());
  const head = await get("HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
});
test("API rejects foreign origins, removes account writes and protects catalogue imports",async()=>{
  const env={ DB:database(), FRONTEND_URL:"https://example.github.io/atlas/", IMPORT_TOKEN:"synthetic-import-secret" };
  const origin={Origin:"https://example.github.io","Content-Type":"application/json"};
  let r=await handleRequest(new Request("https://api.example/api/items/2147483001",{method:"PUT",headers:{Origin:"https://evil.example","Content-Type":"application/json"},body:JSON.stringify({item:fixture(),note:"测试",expected:0})}),env); assert.equal(r.status,403);
  // 登录、个人修正、历史与备份接口已移除：不再存在写入路径。
  for (const [path, method] of [["/auth/start","POST"],["/api/items/2147483001","PUT"],["/api/history/2147483001","GET"],["/api/export","GET"],["/api/import","POST"]]) {
    r=await handleRequest(new Request("https://api.example"+path,{method,headers:origin,body:method==="GET"?undefined:"{}"}),env);
    assert.ok(r.status===404||r.status===405,path+" -> "+r.status);
  }
  r=await handleRequest(new Request("https://api.example/api/catalog/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"preview",bundle:bundle()})}),env);assert.equal(r.status,403);
  r=await handleRequest(new Request("https://api.example/api/catalog/import",{method:"POST",headers:{Authorization:"Bearer synthetic-import-secret","Content-Type":"application/json"},body:JSON.stringify({mode:"preview",bundle:bundle()})}),env);assert.equal(r.status,200);assert.equal((await r.json()).added,1);
  r=await handleRequest(new Request("https://api.example/api/catalog/import",{method:"POST",headers:{Authorization:"Bearer wrong-token","Content-Type":"application/json"},body:JSON.stringify({mode:"preview",bundle:bundle()})}),env);assert.equal(r.status,403);
});
test("suggestions validate input, fall back to a mail draft and send when a provider is configured",async()=>{
  const env={ DB:database(), FRONTEND_URL:"https://example.github.io/atlas/" };
  const post=(body)=>handleRequest(new Request("https://api.example/api/suggest",{method:"POST",headers:{Origin:"https://example.github.io","Content-Type":"application/json"},body:JSON.stringify(body)}),env);
  let r=await post({kind:"资料补充",content:"太短"});assert.equal(r.status,400);
  r=await post({kind:"资料补充",itemId:"abc",content:"这件物品的来源应补上"});assert.equal(r.status,400);
  r=await post({kind:"资料补充",itemId:"2840",itemName:"铜锭",content:"铜锭可由采矿熔炼获得",contact:"tester"});assert.equal(r.status,200);
  const draft=await r.json();assert.equal(draft.sent,false);
  assert.equal(draft.fallback.to,"598449724@qq.com");
  assert.match(draft.fallback.subject,/资料补充/);assert.match(draft.fallback.body,/铜锭/);
  const original=globalThis.fetch;let called=0;
  globalThis.fetch=async()=>{called++;return new Response("{}",{status:200});};
  try{
    const sent=await (await handleRequest(new Request("https://api.example/api/suggest",{method:"POST",headers:{Origin:"https://example.github.io","Content-Type":"application/json"},body:JSON.stringify({kind:"修改建议",content:"属性数值有误，请核对"})}),{...env,RESEND_API_KEY:"synthetic",SUGGEST_FROM:"atlas@example.com"})).json();
    assert.equal(sent.sent,true);assert.equal(called,1);
  } finally { globalThis.fetch=original; }
});
test("streaming request size limit counts UTF-8 bytes",async()=>{
  await assert.rejects(()=>readJson(new Request("https://example.com",{method:"POST",body:JSON.stringify({text:"字".repeat(100)})}),100),/请求过大/);
});

test("catalog search handles long UTF-8 names and literal wildcard characters offline", async () => {
  const db = database();
  const store = new Store({ DB: db }, offline);
  const item = { ...fixture(), name: "结构图：" + "测试物品".repeat(5), aliases: ["Example_100%"] };
  const pkg = bundle([item]);
  const preview = await store.importCatalog(pkg, "preview", null, importer);
  await store.importCatalog(pkg, "apply", preview.digest, importer);
  const prepare = db.prepare;
  db.prepare = sql => {
    assert.doesNotMatch(sql, /\bLIKE\b/i);
    return prepare(sql);
  };
  for (const q of [item.name, "测试物品", "EXAMPLE_100%", item.id]) {
    assert.ok((await store.search(q)).items.some(x => x.id === item.id));
  }
  for (const q of ["exampleX100%", "example_1%"]) {
    assert.ok(!(await store.search(q)).items.some(x => x.id === item.id));
  }
});
test("D1 outages preserve public snapshot reads and never enable writes", async () => {
  const item = fixture();
  const store = new Store({DB:{prepare(){throw Error("D1 unavailable")}}},offline,{
    items:{[item.id]:0}, chunks:[(await import("node:zlib")).gzipSync(JSON.stringify({[item.id]:item})).toString("base64")], names:[item], usage:{"2":[{id:item.id,name:item.name}]},
  });
  assert.equal((await store.search(item.name)).items[0].id,item.id);
  assert.ok((await store.getItem(item.id)).warnings.length);
  assert.equal((await store.usage("2")).items[0].id,item.id);
  await assert.rejects(store.importCatalog(bundle(),"preview"), /D1 unavailable/);
});
test("search index is reused across reads and refreshed on import", async () => {
  const db = database();
  const prepare = db.prepare;
  let scans = 0;
  db.prepare = sql => {
    if (sql.includes("SELECT id,search_text")) scans++;
    return prepare(sql);
  };
  const store = new Store({DB:db},offline);
  const item = fixture();
  await store.search(item.name);
  await new Store({DB:db},offline).search(item.name);
  assert.equal(scans,1);
  const pkg = bundle([item]);
  const preview = await store.importCatalog(pkg,"preview");
  await store.importCatalog(pkg,"apply",preview.digest,importer);
  assert.equal((await store.search(item.name)).items[0].id,item.id);
  assert.equal(scans,2);
});
