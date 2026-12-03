import assert from "node:assert/strict";
const base = "http://127.0.0.1:5173";
const login = await fetch(base + "/signin-with-chatgpt?return_to=/", {
  redirect: "manual",
});
const cookie = login.headers.get("set-cookie")?.split(";")[0];
assert.ok(cookie, "Development sign-in cookie");
const fixture = {
  id: "2147483001",
  name: "本地验证物品",
  aliases: ["测试别名"],
  quality: "普通",
  qualityId: 1,
  category: "物品",
  level: null,
  description: "测试记录，未发送到生产站点",
  attributes: [],
  sections: [],
  references: [],
  sources: [{ name: "本地自动验证", note: "合成数据" }],
  version: "test",
  region: "test",
  status: "待核验",
  checkedAt: "",
  updatedAt: "",
  warnings: [],
  revision: 0,
};
async function put(item, expected, auth = true, origin = base) {
  return fetch(base + "/api/items/" + item.id, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      ...(auth ? { cookie } : {}),
    },
    body: JSON.stringify({ item, note: "本地接口验证", expected }),
  });
}
let r = await put(fixture, 0, false);
assert.equal(r.status, 400);
assert.match((await r.json()).error, /登录/);
r = await put(fixture, 0, true, "https://untrusted.example");
assert.ok([400, 403].includes(r.status));
r = await put(fixture, 0);
let d = await r.json();
assert.equal(r.status, 200, JSON.stringify(d));
assert.equal(d.revision, 1);
r = await fetch(base + "/api/items/" + fixture.id, { headers: { cookie } });
d = await r.json();
assert.equal(d.name, fixture.name);
assert.equal(d.revision, 1);
const race = await Promise.all([
  put({ ...fixture, name: "并发甲" }, 1),
  put({ ...fixture, name: "并发乙" }, 1),
]);
assert.deepEqual(race.map((x) => x.status).sort(), [200, 400]);
r = await fetch(base + "/api/history/" + fixture.id, { headers: { cookie } });
d = await r.json();
assert.equal(d.length, 2);
assert.deepEqual(
  d.map((x) => x.revision),
  [2, 1],
);
r = await put({ ...fixture, name: "恢复后的测试物品" }, 2);
assert.equal(r.status, 200);
assert.equal((await r.json()).revision, 3);
r = await fetch(
  base + "/api/items/search?q=" + encodeURIComponent("测试别名"),
  { headers: { cookie } },
);
assert.ok((await r.json()).items.some((x) => x.id === fixture.id));
r = await fetch(base + "/api/export", { headers: { cookie } });
d = await r.json();
assert.equal(d.format, "wow-item-atlas/v1");
assert.ok(d.items.some((x) => x.id === fixture.id));
assert.equal(d.histories.find((x) => x.id === fixture.id).revisions.length, 3);
console.log(
  "PASS: sign-in, write authorization, origin guard, durable reads, concurrent revision conflict, history, restore, alias search, backup export.",
);
