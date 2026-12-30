import { enrichGathering } from "./gathering.mjs";
import { normalizeItemSet, withItemSet } from "./item-sets.mjs";
export const SOURCE = "https://wuxianwow.com";
export async function remoteCall(name, args) {
  const response = await fetch(SOURCE + "/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(14000),
  });
  if (!response.ok) throw new Error("资料来源暂时无法访问");
  const envelope = await response.json();
  if (envelope.error || envelope.result?.isError)
    throw new Error("来源查询失败");
  return JSON.parse(
    envelope.result.content.find((x) => x.type === "text").text,
  );
}
const rows = (x) => (Array.isArray(x) ? x : []);
// Match only the stats described by an original tooltip line. A partial
// tooltip must not hide unrelated numeric attributes or independent procs.
function coversStat(lines, stat) {
  const rules = {
    爆击等级: /爆击|暴击/, 暴击等级: /爆击|暴击/, 命中等级: /击中目标|命中/,
    精准等级: /被躲闪或招架|精准/, 躲闪等级: /使你躲闪|躲闪等级/,
    招架等级: /使你招架|招架等级/, 防御等级: /防御提高|防御等级/,
    格挡等级: /格挡攻击|格挡等级/, 格挡值: /格挡值/,
    急速等级: /攻击速度和施法速度提高|急速等级/,
    每5秒生命回复: /每5秒恢复\d+生命值/,
    法术穿透: /穿透/, 每5秒法力回复: /每5秒.*法力/,
    法术强度: /伤害和治疗效果|法术强度/,
    治疗强度: /治疗效果|治疗强度/,
    法术伤害: /伤害和治疗效果|治疗效果.*伤害提高|使法术和魔法效果.*伤害|法术伤害/,
    物理伤害: /武器伤害|物理伤害/, 额外护甲: /护甲/,
    攻击强度: /(?:^|[ +\d])攻击强度/,
  };
  return lines.some(line => {
    if (/^(使用|击中时可能)[：:]/.test(line)) return false;
    if (line === stat || line.startsWith("装备：" + stat)) return true;
    const target = /^对(.+)法术伤害$/.exec(stat);
    if (target && line.includes("法术和魔法效果对" + target[1] + "造成的伤害")) return true;
    if (stat.endsWith("抗性")) return /所有抗性/.test(line) || line.includes(stat);
    if (/^(火焰|暗影|自然|奥术|冰霜|神圣)伤害$/.test(stat))
      return line.includes(stat.slice(0, -2) + "法术") || line.includes(stat);
    if (/^(爆击|暴击|命中)等级$/.test(stat) && /法术/.test(line)) return false;
    return Object.hasOwn(rules, stat) ? rules[stat].test(line) : line.includes(stat);
  });
}

function addTooltipAttributes(add, eq, m) {
  const lines = rows(eq.stat_lines).filter(x => typeof x === "string" && x.trim()).map(x => x.trim());
  const seen = new Set();
  function effect(kind, text) {
    if (typeof text !== "string" || !text.trim()) return;
    const prefix = /^(装备|使用|击中时可能)[：:]\s*/.exec(text.trim());
    const label = prefix?.[1] || kind || "效果";
    const body = text.trim().slice(prefix?.[0].length ?? 0);
    const key = label.replace(/^(使用|装备)效果$/, "$1") + "：" + body.replace(/\s|[。.]$/g, "");
    if (!body || seen.has(key)) return;
    seen.add(key);
    add(label, body);
  }
  for (const line of new Set(lines)) {
    if (/^(装备|使用|击中时可能)[：:]/.test(line)) effect(null, line);
    else add("属性原文", line);
  }
  for (const s of rows(eq.stats)) {
    if (!s?.stat || s.value == null) continue;
    if (!coversStat(lines, s.stat)) add(s.stat, (s.value > 0 ? "+" : "") + s.value);
  }
  for (const e of rows(m.effects)) effect(e.kind, e.text);
  if (!m.effects?.length || m.use_kind) effect(m.use_kind, m.use);
}

const item = (x) => ({
  id: String(x.item_id ?? String(x.fetch_id || "").replace("item:", "")),
  name: x.name || x.title || "未命名物品",
  count: x.count ?? 1,
});
export function collectRefs(obj) {
  const found = new Map();
  function visit(x) {
    if (!x || typeof x !== "object") return;
    if (x.item_id && x.name) found.set(String(x.item_id), item(x));
    for (const [k, v] of Object.entries(x))
      if (!["auction", "disenchant", "note", "layers"].includes(k)) {
        if (Array.isArray(v)) v.forEach(visit);
        else if (v && typeof v === "object") visit(v);
      }
  }
  visit(obj);
  return [...found.values()];
}
export async function loadItem(id, call = remoteCall, vendorLocations = {}) {
  const raw = await call("fetch", { id: "item:" + id });
  if (raw.outcome === "not_found" || !raw.title)
    throw new Error("物品尚未收录");
  const m = raw.metadata || raw;
  const eq = m.equipment || {};
  const refs = collectRefs(m);
  const sections = [];
  const failures = [];
  const sources = [
    {
      name: "无限图鉴 · 物品资料",
      url: raw.url || SOURCE + "/item/" + id,
      note:
        m.server ||
        eq.stats_source ||
        "来源自述为国服客户端数据；未做游戏内实测",
    },
  ];
  const jobs = [
    ...rows(m.made_by),
    ...(m.teaches ? [{ ...m.teaches, isTeaching: true }] : []),
  ].map(async (r) => {
    try {
      const d = await call("fetch", {
        id: r.fetch_id || "recipe:" + r.recipe_id,
      });
      const p = d.metadata || d;
      refs.push(...collectRefs(p));
      const tools = rows(p.tools).map((name) => name === "铁匠锤" ? "铁匠之锤" : name);
      if (tools.includes("铁匠之锤"))
        refs.push({ id: "5956", name: "铁匠之锤", count: 1 });
      sections.push({
        type: r.isTeaching ? "learn" : "craft",
        title: r.isTeaching
          ? "图纸教授 · " + p.profession
          : p.profession + "制作",
        text: [
          p.min_rank != null ? "需要" + p.profession + " " + p.min_rank : null,
          p.craft_at ? "制作地点：" + p.craft_at : null,
          tools.length ? "工具：" + tools.join("、") : null,
        ]
          .filter(Boolean)
          .join("；"),
        items: rows(p.reagents).map(item),
        products: rows(p.products).map(item),
        plans: rows(p.taught_by).map(item),
        sourceUrl: d.url,
        note: p.taught_by?.length
          ? "图纸的具体获取方式请点击图纸查看。"
          : "未提供图纸记录，学习方式需另行核验。",
      });
      sources.push({
        name: "无限图鉴 · 配方",
        url: d.url,
        note: "材料及学习门槛取自配方字段",
      });
    } catch {
      failures.push("部分制作配方读取失败，可稍后重新核验");
    }
  });
  const questList = [
    ...rows(m.quest_rewards),
    ...rows(m.temporary_sources?.quests),
  ];
  for (const q of questList.slice(0, 4))
    jobs.push(
      (async () => {
        try {
          const d = await call("fetch", {
            id: q.fetch_id || "quest:" + q.quest_id,
          });
          const p = d.metadata || d;
          refs.push(...collectRefs(p));
          const chain = rows(p.quest_chain);
          let details = [];
          for (const v of chain.filter((x) => !x.current).slice(-5)) {
            try {
              const c = await call("fetch", {
                id: v.fetch_id || "quest:" + v.quest_id,
              });
              const cm = c.metadata || c;
              if (rows(cm.requirements).some((x) => x.item_id)) {
                refs.push(...collectRefs(cm));
                details.push(
                  ...rows(cm.requirements)
                    .filter((x) => x.item_id)
                    .map(item),
                );
              }
            } catch {}
          }
          const marks = rows(p.map_marks).flatMap((x) =>
            rows(x.marks)
              .filter((z) => ["both", "start", "end"].includes(z.kind))
              .map(
                (z) =>
                  (z.kind === "both"
                    ? "接取与交付"
                    : z.kind === "start"
                      ? "接取"
                      : "交付") +
                  "：" +
                  (z.who || "") +
                  " · " +
                  (z.place || x.map?.name || "") +
                  " " +
                  (z.coords || ""),
              ),
          );
          sections.push({
            type: "quest",
            title: "任务奖励 · " + (q.name || d.title),
            text: [
              p.level ? "任务等级 " + p.level : null,
              p.min_level ? "最低等级 " + p.min_level : null,
              p.side || q.side,
              ...marks,
              rows(p.previous_quests).length
                ? "前置：" + p.previous_quests.map((x) => x.name).join("、")
                : null,
              ...rows(p.requirements)
                .filter((x) => !x.item_id)
                .map((x) => x.description || x.text)
                .filter(Boolean),
            ]
              .filter(Boolean)
              .join("\n"),
            items: [
              ...rows(p.requirements)
                .filter((x) => x.item_id)
                .map(item),
              ...details,
            ],
            products: [
              ...rows(p.reward?.items).map(item),
              ...rows(p.reward?.choose_one).map(item),
            ],
            sourceUrl: d.url,
            note: "包含关联任务链的物品需求；接交位置及前置关系可能来自 QuestieDB 临时层，以游戏内为准。",
          });
          sources.push({
            name: "无限图鉴 · 任务",
            url: d.url,
            note: "任务文本及奖励来自服务器记录；位置与条件可能采用临时参考数据",
          });
        } catch {
          sections.push({
            type: "quest",
            title: "任务奖励 · " + q.name,
            text: "任务详情暂未读取成功。",
            sourceUrl: q.url,
            items: [],
            note: "待补充",
          });
        }
      })(),
    );
  await Promise.all(jobs);
  for (const drop of [...rows(m.temporary_sources?.drops), ...rows(m.temporary_dropped_by?.npcs)])
    sections.push({
      type: "drop",
      title: "怪物掉落 · " + drop.name,
      text: [
        drop.zone ? "所在区域：" + drop.zone : null,
        drop.drop_chance_percent != null
          ? "参考掉率：" +
            drop.drop_chance_percent +
            "%（社区样本，非官方概率）"
          : null,
      ]
        .filter(Boolean)
        .join("\n"),
      items: [],
      sourceUrl: drop.url,
      note: m.temporary_sources?.note || m.temporary_dropped_by?.note || "社区临时掉落资料，国服实际掉落待核验",
    });
  for (const object of rows(m.temporary_dropped_by?.objects))
    sections.push({type:"world",title:"探索 / 开启物件 · "+object.name,
      text:object.zone ? "参考区域："+object.zone : "具体位置待补充。",
      sourceUrl:raw.url || SOURCE+"/item/"+id,
      note:m.temporary_dropped_by.note || "第三方玩家拾取记录；以游戏内为准。"});
  for (const v of rows(m.temporary_vendors?.vendors)) {
    refs.push(...collectRefs(v));
    const location = vendorLocations[String(v.npc_id)] || {};
    const supplemented =
      (!v.coords && location.coords) ||
      (!v.zone && location.zone) ||
      (!v.place && location.place);
    if (
      supplemented &&
      location.sourceUrl &&
      !sources.some((s) => s.url === location.sourceUrl)
    ) {
      sources.push({
        name: location.sourceName || "商人位置参考",
        url: location.sourceUrl,
        note: location.note || "社区位置参考，国服待实测",
      });
    }
    sections.push({
      type: "vendor",
      title: "商人购买 · " + v.name,
      text: [
        v.zone || location.zone ? "区域：" + (v.zone || location.zone) : null,
        v.place || location.place
          ? "位置：" + (v.place || location.place)
          : null,
        "坐标：" + (v.coords || location.coords || "待补充（来源未提供）"),
        v.price?.text ? "参考价格：" + v.price.text : null,
        ...rows(v.cost_items)
          .filter((x) => !x.item_id)
          .map(
            (x) => "兑换要求：" + x.name + " ×" + (x.amount || x.count || 1),
          ),
      ]
        .filter(Boolean)
        .join("\n"),
      items: rows(v.cost_items)
        .filter((x) => x.item_id)
        .map((x) => item({ ...x, count: x.amount || x.count })),
      sourceUrl: raw.url || SOURCE + "/item/" + id,
      note:
        "社区临时商人记录；位置、阵营、货币与库存需游戏内核验。来源：" +
        (v.source || "无限图鉴") +
        (supplemented
          ? "；位置补充：" +
            (location.note || "社区参考，国服待实测") +
            (location.checkedAt ? "；位置核验日期：" + location.checkedAt : "")
          : ""),
    });
  }
  for (const q of rows(m.quest_items))
    sections.push({
      type: "usage",
      title: "任务用途 · " + q.name,
      text: q.role || "任务需要",
      items: [],
      sourceUrl: q.url,
      note: "这是物品用途，并不代表获取来源。",
    });
  if (
    !sections.some((x) => ["craft", "quest", "drop", "vendor", "world"].includes(x.type))
  )
    sections.push({
      type: "unknown",
      title: "获取来源待补充",
      text: m.source_type
        ? "来源类型：" + m.source_type
        : "当前来源未提供具体获取地点。",
      items: [],
      note: "缺少记录不代表游戏内无法获取。",
    });
  // The spell's localized description uses a different name than the created item.
  if (String(id) === "8703" || String(id) === "8708") {
    const url = "https://kovarel.com/cn/wow-forever/items/8703-技艺徽记";
    sources.push({ name: "Kovarel · 技艺徽记", url, note: "核对使用效果与召唤物品的对应关系" });
    if (String(id) === "8703") {
      refs.push({ id: "8708", name: "锻造锤" });
    } else {
      refs.push({ id: "8703", name: "技艺徽记" });
      const unknown = sections.findIndex(s => s.type === "unknown");
      if (unknown !== -1) sections.splice(unknown, 1);
      sections.unshift({
        type: "world", title: "使用饰品召唤", text: "使用技艺徽记即可召唤。", items: [], sourceUrl: url,
      });
    }
  }
  const attrs = [];
  const add = (label, value) => {
    if (value !== undefined && value !== null && value !== "")
      attrs.push({ label, value: String(value) });
  };
  add("物品类型", eq.armor_type || eq.weapon_type || m.item_kind);
  add("装备部位", eq.slot || m.slot);
  if (String(id) === "2848") {
    add("绑定", "装备后绑定");
    sources.push({ name: "国服官方在线修正", url: "https://wow.blizzard.cn/news/24315281/", note: "青铜钉锤绑定方式" });
  }
  add("物品等级", m.ilvl);
  if (m.req_level) add("需要等级", m.req_level);
  add("护甲", eq.armor);
  if (eq.damage)
    add(
      "武器伤害",
      eq.damage.min +
        "–" +
        eq.damage.max +
        " · 速度 " +
        eq.damage.speed +
        " · 每秒伤害 " +
        eq.damage.dps,
    );
  addTooltipAttributes(add, eq, m);
  add("职业限制", eq.classes?.join("、"));
  add("唯一性", m.unique);
  add("容器格数", m.slots);
  add("卖店价格", m.sell_text);
  let basis = eq.stats_source;
  if (String(id) === "271804") {
    add("绑定", "拾取后绑定");
    const hasSpellBonus = attrs.some(({ label, value }) =>
      /法术强度|法术伤害|治疗强度|伤害和治疗效果|治疗效果.*伤害提高/.test(label + value));
    if (!hasSpellBonus) add("装备", "提高法术和魔法效果所造成的伤害和治疗效果，最多48点。");
    const fields = hasSpellBonus ? "绑定" : "绑定及法术加成";
    basis = [basis, fields + "参考 Wowhead 与 ForeverDB（2026-12-18）"].filter(Boolean).join("；");
    sources.push(
      { name: "Wowhead · 无限", url: "https://www.wowhead.com/forever/item=271804/soulsplatter-mace", note: fields },
      { name: "ForeverDB", url: "https://foreverdb.net/item/271804-soulsplatter-mace", note: fields },
    );
  }
  add("属性依据", basis);
  const result = {
    id: String(id),
    name: raw.title,
    aliases: [],
    quality: m.quality_name || "普通",
    qualityId: m.quality ?? 1,
    category: m.item_kind || "物品",
    level: m.ilvl || null,
    description: m.description || "",
    attributes: attrs,
    sections,
    references: [
      ...new Map(
        refs.filter((x) => /^\d+$/.test(x.id)).map((x) => [x.id, x]),
      ).values(),
    ],
    sources,
    version:
      m.build || m.client_build || "来源未随记录提供构建号；核验时查看原页",
    region: "中国国服 · 魔兽世界：无限",
    status: "来源参考",
    checkedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    warnings: failures,
    revision: 0,
  };
  return enrichGathering(withItemSet(result, normalizeItemSet(eq.set)), {
    url:raw.url || SOURCE+"/item/"+id,
    gathered_from:rows(m.gathered_from).map(node=>({...node,profession:typeof node.profession === "string" ? {name:node.profession,id:({采矿:186,草药学:182,钓鱼:356})[node.profession]} : node.profession})),
    fished_in:rows(m.fished_in),
  });
}
export function searchable(items, query) {
  const q = query.trim().toLocaleLowerCase();
  return items
    .filter((x) =>
      [x.name, x.id, ...(x.aliases || [])].some((s) =>
        s.toLowerCase().includes(q),
      ),
    )
    .sort((a, b) => Number(b.name === query) - Number(a.name === query));
}
export function validateItem(x) {
  if (
    !x ||
    typeof x !== "object" ||
    !/^\d+$/.test(x.id) ||
    Number(x.id) > 2147483647 ||
    Number(x.id) < 1
  )
    throw Error("物品 ID 必须是有效正整数");
  if (typeof x.name !== "string" || !x.name.trim() || x.name.length > 150)
    throw Error("请填写物品名称");
  for (const k of [
    "description",
    "quality",
    "category",
    "version",
    "region",
    "status",
    "checkedAt",
    "updatedAt",
  ])
    if (typeof x[k] !== "string") throw Error("字段格式不正确：" + k);
  if (!Number.isInteger(x.qualityId) || x.qualityId < 0 || x.qualityId > 7)
    throw Error("品质值无效");
  if (x.level !== null && (!Number.isFinite(x.level) || x.level < 0))
    throw Error("物品等级无效");
  for (const key of [
    "attributes",
    "sections",
    "references",
    "sources",
    "aliases",
  ])
    if (!Array.isArray(x[key])) throw Error("缺少" + key + "列表");
  if (!x.sources.length) throw Error("至少填写一个来源");
  for (const s of x.sources) {
    if (s.note !== undefined && typeof s.note !== "string")
      throw Error("来源备注格式不正确");
    if (typeof s.name !== "string" || !s.name.trim())
      throw Error("来源名称不能为空");
    if (s.url && !/^https?:\/\//.test(s.url))
      throw Error("来源链接应以 https:// 或 http:// 开头");
  }
  if (x.aliases.some((a) => typeof a !== "string"))
    throw Error("别名格式不正确");
  for (const r of x.references)
    if (!/^\d+$/.test(r.id) || typeof r.name !== "string" || !r.name)
      throw Error("关联物品必须包含 ID 和名称");
  for (const a of x.attributes)
    if (typeof a.label !== "string" || typeof a.value !== "string")
      throw Error("属性格式不正确");
  const set = x.itemSet;
  if (set !== undefined && (
    !set || !/^[1-9]\d*$/.test(set.id) || typeof set.name !== "string" || !set.name.trim() ||
    !Number.isInteger(set.total) || set.total < 1 ||
    !Array.isArray(set.pieces) || set.pieces.some(p => typeof p?.id !== "string" ||
      !/^[1-9]\d*$/.test(p.id) || Number(p.id) > 2147483647 || typeof p.name !== "string" || !p.name.trim()) ||
    !Array.isArray(set.bonuses) || set.bonuses.some(b => !Number.isInteger(b?.count) ||
      b.count < 1 || b.count > set.total || typeof b.text !== "string" || !b.text.trim())
  )) throw Error("套装部件或效果格式不正确");
  for (const s of x.sections) {
    if (s.sourceKey !== undefined && (typeof s.sourceKey !== "string" || !s.sourceKey.trim() || s.sourceKey.length > 200)) throw Error("来源键格式不正确");
    if (
      typeof s.type !== "string" ||
      (s.note !== undefined && typeof s.note !== "string")
    )
      throw Error("来源类型或备注格式不正确");
    if (s.sourceUrl && !/^https?:\/\//.test(s.sourceUrl))
      throw Error("来源链接应使用 http 或 https");
    if (typeof s.title !== "string" || typeof s.text !== "string")
      throw Error("来源描述格式不正确");
    for (const key of ["items", "products", "plans"])
      for (const r of rows(s[key]))
        if (!/^\d+$/.test(r.id) || typeof r.name !== "string" || !r.name)
          throw Error("物品关联格式不正确");
  }
  return x;
}
// Explicit IDs always win. Unique known names can be linked automatically;
// ambiguous names remain an editing decision rather than a guessed identity.
export function linkKnownItems(item, catalog) {
  const texts = [
    item.description,
    ...item.attributes.map((a) => a.value),
    ...item.sections.flatMap((s) => [s.title, s.text, s.note || ""]),
    ...item.sources.map((s) => s.note || ""),
  ].join("\n");
  const refs = new Map(item.references.map((r) => [r.id, r]));
  const names = new Map();
  for (const known of catalog)
    for (const name of [known.name, ...(known.aliases || [])]) {
      if (!name || name.length < 2) continue;
      const existing = names.get(name);
      if (existing && existing.id !== known.id) names.set(name, { id: null });
      else if (!existing) names.set(name, { id: known.id, name: known.name });
    }
  for (const [name, ref] of names)
    if (ref.id && texts.includes(name) && !refs.has(ref.id))
      refs.set(ref.id, { id: ref.id, name });
  return { ...item, references: [...refs.values()] };
}
