import test from "node:test";
import assert from "node:assert/strict";
import { enrichGathering, gatheringSections } from "../lib/gathering.mjs";
import { loadItem } from "../lib/catalog.mjs";

test("directly gathered materials retain their alternative crafting route", () => {
  const base={category:"材料",attributes:[],sections:[{type:"craft",title:"加工",text:""},{type:"unknown"}],sources:[]};
  const result=enrichGathering(base,{},[{type:"gather",title:"剥皮",text:""}]);
  assert.equal(result.attributes[0].value,"原子物品 · 可直接采集的基础资源");
  assert(result.sections.some(s=>s.type==="craft"));
  assert(!result.sections.some(s=>s.type==="unknown"));
  assert.equal(base.sections.length,2);
});
test("water-specific fishing thresholds stay distinct and zero is not a skill requirement", () => {
  const sections=gatheringSections({gathered_from:[{name:"鱼群",profession:{id:356,name:"钓鱼"},gather_skill:0}],fished_in:[
    {map:1,map_name:"甲地",name:"甲地",start_skill:1,safe_skill:75},
    {map:1,map_name:"甲地",name:"子区域",start_skill:1,safe_skill:75},
    {map:2,map_name:"乙地",name:"乙地",start_skill:100,safe_skill:200},
  ]});
  assert(!sections[0].text.includes("职业熟练度：钓鱼 0"));
  assert(sections[1].text.includes("甲地：起钓 1；稳钓参考 75"));
  assert(sections[1].text.includes("乙地：起钓 100；稳钓参考 200"));
  assert(!sections[1].text.includes("子区域"));
});
test("a fished crafted consumable is not labelled a raw resource", () => {
  const result=enrichGathering({category:"消耗品",attributes:[],sections:[{type:"craft"}],sources:[]}, {fished_in:[{map:1,map_name:"湖",name:"湖",start_skill:1,safe_skill:75}]});
  assert(!result.attributes[0].value.includes("原子物品"));
  assert(result.sections.some(s=>s.type==="craft"));
});
test("current source metadata exposes gathering and player recorded drops without another API call", async()=>{
  let calls=0;
  const item=await loadItem("1210",async()=>{calls++;return{title:"暗影石",url:"https://example.com/1210",metadata:{item_kind:"材料",gathered_from:[{name:"铜矿脉",profession:"采矿",gather_skill:1,maps:[{map:1,name:"艾尔文森林",points:5}]}],temporary_dropped_by:{note:"玩家记录",npcs:[{name:"怪物",zone:"区域"}],objects:[{name:"箱子",zone:"区域"}]}}}});
  assert.equal(calls,1);
  assert(item.sections.some(s=>s.type==="gather"&&s.text.includes("采矿 1")));
  assert(item.sections.some(s=>s.type==="drop"));
  assert(item.sections.some(s=>s.type==="world"));
  assert(!item.sections.some(s=>s.type==="unknown"));
});
