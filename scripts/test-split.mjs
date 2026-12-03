import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Store } from "../backend/store.mjs";
import { issueSession, verifySession, authRoute, hash } from "../backend/auth.mjs";
import { handleRequest, readJson } from "../backend/index.mjs";
import { validateBundle, semanticItem } from "../lib/recipe-import.mjs";

export function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../backend/migrations/0001_split.sql", import.meta.url), "utf8"));
  const prepare = (sql) => ({
    values: [],
    bind(...values) { this.values = values; return this; },
    async first() { return sqlite.prepare(sql).get(...this.values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...this.values) }; },
    async run() { return { meta: sqlite.prepare(sql).run(...this.values) }; },
  });
  return { prepare, async batch(statements) { sqlite.exec("BEGIN"); try { const results=[]; for(const statement of statements) results.push(await statement.run()); sqlite.exec("COMMIT");return results; } catch(e) { sqlite.exec("ROLLBACK");throw e; } } };
}
const secret = "synthetic-test-secret-at-least-32-characters";
const alice = { id: "github:1", login: "alice" }, bob = { id: "github:2", login: "bob" };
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
 const store=new Store({DB:database()},null,offline);const original=bundle();
 const start=await store.importCatalog(original,"preview",null,alice);await store.importCatalog(original,"apply",start.digest,alice);
 const current=await store.getItem(original.items[0].id);
 const prepared={...bundle([{...current,description:"已合并的来源"}]),baseHashes:{[current.id]:await hash(semanticItem(current))}};
 assert.equal((await store.importCatalog(prepared,"preview",null,alice)).updated,1);
 const edit=bundle([{...current,name:"其他维护者的新修改"}]);const preview=await store.importCatalog(edit,"preview",null,alice);await store.importCatalog(edit,"apply",preview.digest,alice);
 await assert.rejects(()=>store.importCatalog(prepared,"preview",null,alice),/合并基线已变化/);
 const absent=bundle([fixture("2147483009")]);absent.baseHashes={"2147483009":null};assert.equal((await store.importCatalog(absent,"preview",null,alice)).added,1);
 const seed=JSON.parse(readFileSync(new URL("../data/seed.json",import.meta.url),"utf8"))[0];
 if(seed){const pkg=bundle([{...seed,description:seed.description+"测试补充"}]);pkg.baseHashes={[seed.id]:await hash(semanticItem(seed))};assert.equal((await store.importCatalog(pkg,"preview",null,alice)).added,1);}
});
test("sessions reject tampering, expiry and cross-account confusion", async () => {
  const token = await issueSession(alice, secret, 1000000);
  assert.equal((await verifySession(token, secret, 1000001)).id, alice.id);
  assert.equal(await verifySession(token + "x", secret, 1000001), null);
  assert.equal(await verifySession(token, "different-32-character-signing-key", 1000001), null);
  assert.equal(await verifySession(token, secret, 1000000 + 86401000), null);
});
test("personal edits, history, optimistic concurrency and backup are isolated", async () => {
  const env = { DB: database() }, a = new Store(env, alice, offline), b = new Store(env, bob, offline), anon = new Store(env, null, offline);
  const item = fixture();
  await assert.rejects(() => anon.save(item, "测试", 0), /登录/);
  const saved = await a.save(item, "创建测试记录", 0); assert.equal(saved.revision, 1);
  await assert.rejects(() => b.getItem(item.id), /尚未收录/);
  assert.equal((await a.getItem(item.id)).name, item.name);
  assert.equal((await b.history(item.id)).length, 0);
  const race = await Promise.allSettled([a.save({...item,name:"版本甲"},"甲",1),a.save({...item,name:"版本乙"},"乙",1)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.deepEqual((await a.history(item.id)).map((x) => x.revision), [2,1]);
  const backup=await a.export(); assert.equal(backup.items.length,1);
  assert.equal((await b.restore(backup)).imported,1);
  assert.equal((await b.restore(backup)).skipped,1);
  assert.equal((await b.getItem(item.id)).revision,1);
});
test("catalog import requires matching preview, is idempotent, and preserves manual edits", async () => {
  const env={ DB: database() }, store=new Store(env,null,offline), personal=new Store(env,alice,offline);
  const pkg=bundle(); const preview=await store.importCatalog(pkg,"preview",null,alice);
  assert.equal(preview.added,1);
  assert.equal((await store.importCatalog(pkg,"apply",preview.digest,alice)).added,1);
  assert.equal((await store.getItem(pkg.items[0].id)).name,pkg.items[0].name);
  const repeat=await store.importCatalog(pkg,"preview",null,alice);assert.equal(repeat.skipped,1);
  pkg.items[0].checkedAt="2026-12-04T00:00:00Z";
  assert.equal((await store.importCatalog(pkg,"preview",null,alice)).skipped,1);
  await personal.save({...pkg.items[0],name:"个人修正"},"人工核验",0);
  pkg.items[0].name="更新的来源名称";
  await assert.rejects(()=>store.importCatalog(pkg,"apply",preview.digest,alice),/预览已过期/);
  const updated=await store.importCatalog(pkg,"preview",null,alice);
  await store.importCatalog(pkg,"apply",updated.digest,alice);
  assert.equal((await personal.getItem(pkg.items[0].id)).name,"个人修正");
  assert.equal((await store.getItem(pkg.items[0].id)).name,"更新的来源名称");
  assert.equal((await store.usage("2147483002")).items[0].id,pkg.items[0].id);
});
test("import rejects duplicate IDs, missing provenance, invalid counts and oversized rows",()=>{
  assert.throws(()=>validateBundle(bundle([fixture(),fixture()])),/重复/);
  const bad=fixture(); bad.sources=[];assert.throws(()=>validateBundle(bundle([bad])),/来源/);
  const count=fixture();count.sections[0].items[0].count=0;assert.throws(()=>validateBundle(bundle([count])),/数量/);
  const huge=fixture();huge.description="大".repeat(200000);assert.throws(()=>validateBundle(bundle([huge])),/200 KB/);
});
test("API rejects foreign origins, anonymous writes and unauthorised imports",async()=>{
  const env={ DB:database(), FRONTEND_URL:"https://example.github.io/atlas/", SESSION_SECRET:secret, IMPORT_TOKEN:"synthetic-import-secret" };
  let r=await handleRequest(new Request("https://api.example/api/items/2147483001",{method:"PUT",headers:{Origin:"https://evil.example","Content-Type":"application/json"},body:JSON.stringify({item:fixture(),note:"测试",expected:0})}),env); assert.equal(r.status,403);
  r=await handleRequest(new Request("https://api.example/api/items/2147483001",{method:"PUT",headers:{Origin:"https://example.github.io","Content-Type":"application/json"},body:JSON.stringify({item:fixture(),note:"测试",expected:0})}),env);assert.equal(r.status,401);
  r=await handleRequest(new Request("https://api.example/api/catalog/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"preview",bundle:bundle()})}),env);assert.equal(r.status,403);
  r=await handleRequest(new Request("https://api.example/api/catalog/import",{method:"POST",headers:{Authorization:"Bearer synthetic-import-secret","Content-Type":"application/json"},body:JSON.stringify({mode:"preview",bundle:bundle()})}),env);assert.equal(r.status,200);assert.equal((await r.json()).added,1);
});
test("streaming request size limit counts UTF-8 bytes",async()=>{
  await assert.rejects(()=>readJson(new Request("https://example.com",{method:"POST",body:JSON.stringify({text:"字".repeat(100)})}),100),/请求过大/);
});
test("OAuth uses PKCE and one-time browser-bound exchange codes", async()=>{
  const env={DB:database(),SESSION_SECRET:secret,GITHUB_CLIENT_ID:"synthetic-id",GITHUB_CLIENT_SECRET:"synthetic-secret",FRONTEND_URL:"https://example.github.io/atlas/"};
  const verifier="v".repeat(43), state="s".repeat(43);
  const start=await authRoute(new Request("https://api.example/auth/start",{method:"POST",body:JSON.stringify({challenge:await hash(verifier),state})}),env,readJson);
  const target=new URL((await start.json()).url);assert.equal(target.searchParams.get("code_challenge_method"),"S256");
  const network=async(url)=>Response.json(url.includes("access_token")?{access_token:"test"}:{id:1,login:"alice"});
  const callback=await authRoute(new Request("https://api.example/auth/callback?"+new URLSearchParams({state:target.searchParams.get("state"),code:"synthetic-code"})),env,readJson,network);
  const redirect=new URL(callback.headers.get("Location"));const params=new URLSearchParams(redirect.hash.split("?")[1]);
  assert.equal(params.get("state"),state);
  const request=()=>new Request("https://api.example/auth/exchange",{method:"POST",body:JSON.stringify({code:params.get("code"),verifier})});
  const exchange=await authRoute(request(),env,readJson);const token=(await exchange.json()).token;
  assert.equal((await verifySession(token,secret)).id,"github:1");
  await assert.rejects(()=>authRoute(request(),env,readJson),/过期/);
});
