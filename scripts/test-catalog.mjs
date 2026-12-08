import test from "node:test";
import assert from "node:assert/strict";
import { loadItem, validateItem, searchable } from "../lib/catalog.mjs";
const record = {
  id: "item:1",
  title: "测试成品",
  url: "https://example.com/item/1",
  metadata: {
    item_kind: "装备",
    equipment: { stats: [{ stat: "耐力", value: 2 }] },
    made_by: [{ recipe_id: 7 }],
    temporary_sources: { drops: [{ name: "测试怪", zone: "测试区域" }] },
  },
};
const recipe = {
  title: "测试配方",
  url: "https://example.com/recipe/7",
  metadata: {
    profession: "锻造",
    min_rank: 10,
    reagents: [{ item_id: 2, name: "测试材料", count: 3 }],
    products: [{ item_id: 1, name: "测试成品", count: 1 }],
    taught_by: [{ item_id: 3, name: "测试图纸" }],
  },
};
test("craft links preserve item IDs, counts, product and plans", async () => {
  const item = await loadItem("1", async (_, a) =>
    a.id === "item:1" ? record : recipe,
  );
  assert.equal(item.sections[0].items[0].id, "2");
  assert.equal(item.sections[0].items[0].count, 3);
  assert.equal(item.sections[0].plans[0].id, "3");
  assert.ok(item.references.some((x) => x.id === "2"));
  assert.equal(
    item.sections.find((x) => x.type === "drop").text,
    "所在区域：测试区域",
  );
  assert.ok(!JSON.stringify(item).includes("auction"));
  validateItem(item);
});
test("plan item also exposes taught recipe and product", async () => {
  const plan = {
    ...record,
    title: "测试图纸",
    metadata: { teaches: { recipe_id: 7 }, description: "教你制作测试成品" },
  };
  const item = await loadItem("3", async (_, a) =>
    a.id === "item:3" ? plan : recipe,
  );
  assert.equal(item.description, "教你制作测试成品");
  assert.equal(item.sections[0].products[0].id, "1");
});
test("source outages do not fabricate acquisition details", async () => {
  const item = await loadItem("1", async (_, a) => {
    if (a.id === "item:1")
      return { ...record, metadata: { made_by: [{ recipe_id: 7 }] } };
    throw Error("offline");
  });
  assert.ok(item.warnings.length);
  assert.equal(item.sections[0].type, "unknown");
});
test("source URLs cannot contain executable schemes", async () => {
  const item = await loadItem("1", async (_, a) =>
    a.id === "item:1" ? record : recipe,
  );
  item.sections[0].sourceUrl = "javascript:alert(1)";
  assert.throws(() => validateItem(item), /来源链接/);
});
test("name, alias and ID search remain distinct", () => {
  const items = [
    { id: "1", name: "测试成品", aliases: ["别名"] },
    { id: "2", name: "测试成品乙", aliases: [] },
  ];
  assert.equal(searchable(items, "别名")[0].id, "1");
  assert.equal(searchable(items, "测试成品")[0].id, "1");
  assert.equal(searchable(items, "2")[0].id, "2");
});
test("known item names are linked on manual edits without guessing same-name IDs", async () => {
  const { linkKnownItems } = await import("../lib/catalog.mjs");
  const item = await loadItem("1", async (_, a) =>
    a.id === "item:1" ? record : recipe,
  );
  item.description = "使用新增材料和同名材料";
  const linked = linkKnownItems(item, [
    { id: "4", name: "新增材料" },
    { id: "5", name: "同名材料" },
    { id: "6", name: "同名材料" },
  ]);
  assert.ok(linked.references.some((x) => x.id === "4"));
  assert.ok(!linked.references.some((x) => ["5", "6"].includes(x.id)));
});

test("vendor locations use explicit NPC IDs, retain upstream coordinates, and label gaps", async () => {
  const vendorRecord = {
    title: "测试图纸",
    url: "https://example.com/item/3",
    metadata: {
      temporary_vendors: {
        vendors: [{ npc_id: 9, name: "测试商人", source: "货单" }],
      },
    },
  };
  const missing = await loadItem("3", async () => vendorRecord);
  assert.match(
    missing.sections.find((s) => s.type === "vendor").text,
    /坐标：待补充/,
  );
  const extra = {
    9: {
      zone: "测试区域",
      place: "测试营地",
      coords: "约 1, 2（社区参考）",
      sourceName: "位置参考",
      sourceUrl: "https://example.com/npc/9",
      note: "待实测",
      checkedAt: "2026-12-03",
    },
  };
  const supplemented = await loadItem("3", async () => vendorRecord, extra);
  assert.match(
    supplemented.sections.find((s) => s.type === "vendor").text,
    /约 1, 2/,
  );
  assert.ok(supplemented.sources.some((s) => s.url === extra["9"].sourceUrl));
  const upstream = structuredClone(vendorRecord);
  upstream.metadata.temporary_vendors.vendors[0].coords = "3, 4";
  const original = await loadItem("3", async () => upstream, extra);
  assert.match(
    original.sections.find((s) => s.type === "vendor").text,
    /坐标：3, 4/,
  );
  assert.doesNotMatch(
    original.sections.find((s) => s.type === "vendor").text,
    /约 1, 2/,
  );
});

test("both upstream hammer names link the canonical tool in recipe text", async () => {
  for (const name of ["铁匠锤", "铁匠之锤"]) {
    const item = await loadItem("1", async (_, a) => a.id === "item:1" ? record : {
      ...recipe, metadata: { ...recipe.metadata, tools: [name] },
    });
    assert.equal(item.references.find((r) => r.id === "5956")?.name, "铁匠之锤");
    assert.match(item.sections.find((s) => s.type === "craft").text, /工具：铁匠之锤/);
  }
});
