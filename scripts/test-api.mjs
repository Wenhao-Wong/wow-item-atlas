import assert from "node:assert/strict";
import { parseArgs } from "node:util";
const { values } = parseArgs({ options: {
  api: { type: "string", default: "http://127.0.0.1:8787" },
  "submit-suggestion": { type: "boolean", default: false },
} });
const base = new URL(values.api);
assert.ok(base.protocol === "https:" || base.protocol === "http:" && ["127.0.0.1", "localhost"].includes(base.hostname));
assert.ok(!base.username && !base.password && !base.search && !base.hash && base.pathname === "/", "Provide an API root without credentials");
const request = (path, init) => fetch(new URL(path, base), { ...init, redirect: "error", signal: AbortSignal.timeout(30000) });
let r = await request("/api/items/5956");
assert.equal(r.status, 200);
const item = await r.json();
assert.equal(item.id, "5956");
assert.equal(item.name, "铁匠之锤");
r = await request("/api/items/search?q=5956");
assert.equal(r.status, 200);
assert.ok((await r.json()).items.some((x) => x.id === "5956"));
// No item writes, login cookies, personal history, export or import requests.
r = await request("/api/suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: "短" }) });
assert.equal(r.status, 400);
assert.match((await r.json()).error, /5.*2000/);
if (values["submit-suggestion"]) {
  // Explicit opt-in: may send a real email when a provider is configured.
  r = await request("/api/suggest", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "修改建议", itemId: "5956", itemName: item.name,
      content: "维护验证：公开建议入口测试，无需修改物品资料。", pageUrl: "https://wenhao-wong.github.io/wow-item-atlas/#/item/5956" }),
  });
  assert.equal(r.status, 200);
  const result = await r.json();
  assert.equal(typeof result.sent, "boolean");
  if (!result.sent) {
    assert.equal(result.fallback?.to, "598449724@qq.com");
    assert.ok(result.fallback.subject && result.fallback.body);
  }
  console.log(result.sent ? "Suggestion accepted by mail provider (inbox delivery not confirmed)." : "Mail draft returned; no email sent.");
}
console.log("PASS: anonymous lookup, search and suggestion validation; no item data written.");
