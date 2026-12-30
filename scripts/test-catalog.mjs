import test from "node:test";
import assert from "node:assert/strict";
import { loadItem, validateItem, searchable } from "../lib/catalog.mjs";
import { indexItemSets, publishedPiece, withSavedItemSet } from "../lib/saved-item-sets.mjs";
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

async function tooltip(equipment, extra = {}) {
  const result = await loadItem("1", async () => ({
    ...record, metadata: { item_kind: "装备", equipment, ...extra },
  }));
  validateItem(result);
  return result.attributes.filter(a => a.label !== "物品类型");
}

test("set bonuses keep distinct effects at one threshold and never become equipped stats", async () => {
  const set = {
    id: 9, name: "测试套装", pieces_total: 3,
    pieces: [
      { item_id: 1, name: "测试成品" }, { item_id: 2, name: "测试护手" },
      { item_id: 2, name: "测试护手" }, { item_id: 3, name: "未知", hidden: true },
    ],
    bonuses: [
      { pieces: 3, text: "+3 力量。" }, { pieces: 2, text: "+1 耐力。" },
      { pieces: 2, text: "+2 敏捷。" }, { pieces: 2, text: "+1 耐力。" },
      { pieces: 4, text: "超出件数" }, { pieces: 1, text: " " },
    ],
  };
  const item = await loadItem("1", async () => ({
    ...record, metadata: { item_kind: "装备", equipment: { set, stat_lines: ["装备：单件效果。"] } },
  }));
  validateItem(item);
  assert.equal(item.itemSet.total, 3);
  assert.deepEqual(item.itemSet.pieces.map(p => p.id), ["1", "2"]);
  assert.deepEqual(item.itemSet.bonuses, [
    { count: 2, text: "+1 耐力。" }, { count: 2, text: "+2 敏捷。" }, { count: 3, text: "+3 力量。" },
  ]);
  assert.ok(item.sources.some(s => s.url === "https://wuxianwow.com/set/9"));
  assert.equal(item.attributes.filter(a => a.label === "装备").length, 1);
  assert.ok(!JSON.stringify(item.attributes).includes("耐力"));
  assert.throws(() => validateItem({ ...item, itemSet: { ...item.itemSet, bonuses: [{ count: 0, text: "错误" }] } }), /套装/);
});

test("set data augments stored pieces by ID without mutating records or replacing live bonuses", () => {
  const set = { id: "9", name: "测试套装", pieces: [{ id: "2", name: "测试护手" }], total: 2, bonuses: [] };
  const index = indexItemSets([{ set, variants: ["3"], checkedAt: "2026-12-30T00:00:00Z" }]);
  const item = { id: "3", name: "测试护手", sources: [], sections: [{ type: "craft" }] };
  const result = withSavedItemSet(item, index);
  assert.equal(result.itemSet, set);
  assert.equal(result.sections, item.sections);
  assert.equal(item.sources.length, 0);
  const live = { ...item, itemSet: { ...set, name: "新套装" } };
  assert.equal(withSavedItemSet(live, index), live);
  assert.equal(withSavedItemSet({ ...item, id: "4" }, index).itemSet, undefined);
  assert.equal(publishedPiece({ id: "2", name: "未公开物品 #2" }, index).name, "测试护手");
  assert.equal(publishedPiece({ id: "2", name: "保留名称" }, index).name, "保留名称");
});

test("tooltip preserves original decimals and independent stats without inferring rates", async () => {
  const attrs = await tooltip({
    stats: [{ stat: "爆击等级", value: 20 }, { stat: "耐力", value: 3 }, { stat: "力量", value: 5 }],
    stat_lines: ["+3 耐力", "装备：使你造成爆击的几率提高1.0%。"],
    stats_source: "测试来源",
  });
  assert.deepEqual(attrs, [
    { label: "属性原文", value: "+3 耐力" },
    { label: "装备", value: "使你造成爆击的几率提高1.0%。" },
    { label: "力量", value: "+5" },
    { label: "属性依据", value: "测试来源" },
  ]);
  assert.deepEqual(await tooltip({ stats: [{ stat: "爆击等级", value: 20 }], stat_lines: ["", null] }),
    [{ label: "爆击等级", value: "+20" }]);
});

test("combined lines replace only the covered stats and keep independent effects", async () => {
  const text = "使所有法术和魔法效果造成的治疗效果提高最多9点，伤害提高最多3点。";
  const attrs = await tooltip({
    stats: [{stat:"治疗强度",value:9},{stat:"法术伤害",value:3},{stat:"火焰抗性",value:2}],
    stat_lines: ["+2 所有抗性", "装备：" + text, "装备：" + text],
  }, {
    effects: [{kind:"装备",text}, {kind:"装备",text:"独立效果"}, {kind:"击中时可能",text:"触发效果"}],
    use_kind: "使用", use: "使用：测试效果",
  });
  assert.deepEqual(attrs, [
    {label:"属性原文",value:"+2 所有抗性"}, {label:"装备",value:text},
    {label:"装备",value:"独立效果"}, {label:"击中时可能",value:"触发效果"},
    {label:"使用",value:"测试效果"},
  ]);
});

test("a conditional bonus never hides a permanent rating or changes a penalty", async () => {
  const attrs = await tooltip({
    stats: [{stat:"爆击等级",value:4},{stat:"招架等级",value:-3}],
    stat_lines: ["使用：爆击等级提高10。", "装备：使你招架攻击的几率降低1.0%。"],
  }, { effects: [{kind:"使用",text:"爆击等级提高10"}] });
  assert.deepEqual(attrs, [
    {label:"使用",value:"爆击等级提高10。"},
    {label:"装备",value:"使你招架攻击的几率降低1.0%。"},
    {label:"爆击等级",value:"+4"},
  ]);
});

test("raid bonuses suppress only matching fallback stats", async () => {
  const stat_lines = [
    "装备：使法术和魔法效果对恶魔造成的伤害提高最多12点。",
    "装备：每5秒恢复7生命值。",
    "装备：使你的攻击速度和施法速度提高2.0%。",
  ];
  const attrs = await tooltip({ stat_lines, stats: [
    {stat:"对恶魔法术伤害",value:12}, {stat:"对亡灵法术伤害",value:9},
    {stat:"急速等级",value:20}, {stat:"每5秒生命回复",value:7},
    {stat:"每5秒法力回复",value:3},
  ] });
  assert.deepEqual(attrs, [
    ...stat_lines.map(s => ({label:"装备",value:s.slice(3)})),
    {label:"对亡灵法术伤害",value:"+9"}, {label:"每5秒法力回复",value:"+3"},
  ]);
});

test("summoned hammer links use the spell wording and point back to the signet", async () => {
  const summon = await loadItem("8703", async () => ({
    title: "测试饰品", metadata: { use_kind: "使用", use: "召唤锻造锤。" },
  }));
  assert.ok(summon.references.some(r => r.name === "锻造锤" && r.id === "8708"));
  const hammer = await loadItem("8708", async () => ({ title: "测试锤", metadata: {} }));
  assert.ok(hammer.references.some(r => r.name === "技艺徽记" && r.id === "8703"));
  assert.ok(hammer.sections.some(s => s.text.includes("技艺徽记")));
  assert.ok(!hammer.sections.some(s => s.type === "unknown"));
});

test("Soulsplatter fills the missing bonus without duplicating later source updates", async () => {
  for (const supplied of [false, true]) {
    const item = await loadItem("271804", async () => ({
      title: "灵魂飞溅者",
      metadata: { equipment: { stat_lines: ["+3 耐力", ...(supplied ? ["装备：法术强度提高50点。"] : [])] } },
    }));
    validateItem(item);
    const values = label => item.attributes.filter(a => a.label === label).map(a => a.value);
    assert.deepEqual(values("绑定"), ["拾取后绑定"]);
    assert.deepEqual(values("属性原文"), ["+3 耐力"]);
    assert.deepEqual(values("装备"), [supplied ? "法术强度提高50点。" : "提高法术和魔法效果所造成的伤害和治疗效果，最多48点。"]);
  }
});
