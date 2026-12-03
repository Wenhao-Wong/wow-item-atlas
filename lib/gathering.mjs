// Gathering is an acquisition route. A second crafting route does not make
// naturally gathered leather, herbs or gems stop being a base resource.
const list = (value) => Array.isArray(value) ? value : [];
export function gatheringSections(facts) {
  const groups = new Map();
  for (const node of list(facts.gathered_from)) {
    const key = [node.profession?.id, node.name, node.gather_skill].join(":");
    const group = groups.get(key) || { ...node, maps: [], recorded: false };
    group.maps.push(...list(node.maps));
    group.recorded ||= !!node.recorded || !!node.voters;
    groups.set(key, group);
  }
  const sections = [...groups.values()].map((node) => {
    const job = node.profession?.name || "采集";
    const maps = [...new Map(node.maps.map(m => [m.map, m])).values()]
      .sort((a,b) => (b.points || 0) - (a.points || 0));
    const rank = node.gather_skill;
    const fishing = node.profession?.id === 356;
    return {
      type: "gather", title: job + " · " + node.name,
      text: [
        fishing ? "鱼群或漂浮物打捞；所需钓鱼熟练度取决于所在水域，不能把鱼群的 0 点字段当成无需学习钓鱼。"
          : Number.isFinite(rank) && rank > 0 ? "职业熟练度：" + job + " " + rank + "（来源客户端锁表门槛）" : "职业熟练度：来源未提供，待核验。",
        maps.length ? "参考采集地图：" + maps.slice(0,6).map(m=>m.name).join("、") + "。" : "采集地图：来源暂未提供。",
        Number.isFinite(node.chance_pct) && node.chance_pct > 0 && node.chance_pct < 100 ? "属于采集时可能获得的副产物，并非每次必出。" : null,
        node.recorded ? "该产物有玩家采集记录。" : "产出关系采用经典旧世参考表。",
      ].filter(Boolean).join("\n"),
      sourceUrl: node.url || facts.url,
      note: "点位采用 Polestar 第三方参考；列出的地图按来源点位数量选取，不代表实测收益排名。国服以游戏内为准。",
    };
  });
  // One section per named water, deduplicating inherited child-area entries.
  const waters = new Map();
  for (const water of list(facts.fished_in)) {
    if (!water.map_name || !water.name || /^区域 #/.test(water.name)) continue;
    const key = [water.map,water.start_skill,water.safe_skill].join(":");
    if (!waters.has(key) || water.name === water.map_name) waters.set(key,water);
  }
  if (waters.size) sections.push({
    type:"gather", title:"钓鱼 · 开放水域",
    text:["参考垂钓水域与熟练度（含装备和鱼饵加成）：", ...[...waters.values()]
      .sort((a,b)=>(a.start_skill??999)-(b.start_skill??999)||a.map_name.localeCompare(b.map_name,"zh-CN"))
      .map(w => w.map_name + (w.name!==w.map_name ? " · "+w.name : "") + "：" +
        (Number.isFinite(w.start_skill) && w.start_skill >= 1 ? "起钓 "+w.start_skill : "起钓待核验") + "；" +
        (Number.isFinite(w.safe_skill) && w.safe_skill >= 1 ? "稳钓参考 "+w.safe_skill : "稳钓待核验"))].join("\n"),
    sourceUrl:facts.url,
    note:"起钓与稳钓采用 cMaNGOS 经典旧世规则估计，并非国服逐水域实测。稳钓不保证钓到指定物品；季节、时间和任务条件仍需游戏内核验。",
  });
  return sections;
}
export function enrichGathering(input, facts, extraSections = []) {
  const item = structuredClone(input);
  const collected = gatheringSections(facts || {});
  const additions = [...collected, ...extraSections];
  if (!additions.length) return item;
  item.sections = [...additions, ...item.sections.filter(s => s.type !== "unknown" && s.type !== "gather")];
  const material = item.category === "材料";
  item.attributes = item.attributes.filter(a=>a.label!=="资源分类");
  item.attributes.unshift({label:"资源分类",value:material ? "原子物品 · 可直接采集的基础资源" : "采集可获物品 · 保留其他获取途径"});
  if(material && item.sections.some(s=>s.type==="craft")) item.attributes.splice(1,0,{label:"多种获取方式",value:"可直接采集，也可通过专业加工获得；制作并非唯一来源。"});
  for(const source of [
    {name:"无限图鉴 · 采集产物核查",url:facts?.url,note:"采矿、草药、钓鱼专题；熟练度、经典参考及第三方点位在各来源段落分别标明。"},
    {name:"cMaNGOS classic-db · 采集参考事实",url:"https://github.com/cmangos/classic-db",note:"GPL-3.0 数据库；仅取必要规则与产出事实，非国服实测。"},
    {name:"Polestar · 采集点与玩家记录",url:"https://github.com/fitzforge/polestar",note:"forever-db 点位为 GPL-3.0；玩家采集记录为 CC BY 4.0，数据经无限图鉴汇总。"},
  ]) if(collected.length && source.url && !item.sources.some(s=>s.url===source.url && s.name===source.name)) item.sources.push(source);
  return item;
}
