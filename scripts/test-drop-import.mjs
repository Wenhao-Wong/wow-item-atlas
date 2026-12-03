import test from "node:test";
import assert from "node:assert/strict";
import {mergeAcquisitions,containerSections} from "../lib/drop-import.mjs";
import {itemReferences} from "../lib/recipe-import.mjs";
test("acquisition patches preserve existing recipes, gathering, classification and references",()=>{
 const base={id:"1",attributes:[{label:"资源分类",value:"加工材料"}],sections:[{type:"craft",items:[{id:"2",name:"材料",count:4}]},{type:"gather",text:"采集来源"}],references:[{id:"2",name:"材料"}],sources:[{name:"原来源",url:"https://example.com/old"}]};
 const patch={id:"1",sections:[{type:"drop",sourceKey:"npc:9",title:"怪物",text:"参考"}],references:[],sources:[]};
 const merged=mergeAcquisitions(base,patch);
 assert.deepEqual(merged.sections.slice(0,2),base.sections);
 assert.deepEqual(merged.attributes,base.attributes);
 assert.deepEqual(merged.references,base.references);
 assert.deepEqual(mergeAcquisitions(merged,patch),merged);
 assert.equal(base.sections.length,2);
 assert.throws(()=>mergeAcquisitions(base,{...patch,id:"3"}),/基线/);
});
test("a container's contents do not imply an acquisition source for the container",()=>{
 const base={id:"1",sections:[{type:"unknown",title:"来源待补充"}],references:[],sources:[]};
 const {sections,references}=containerSections([{containerId:"1",itemId:"2"}],"1",{"1":"容器","2":"内容物"},"https://example.com");
 const merged=mergeAcquisitions(base,{id:"1",sections,references});
 assert(merged.sections.some(s=>s.type==="unknown"));
 assert.equal(merged.sections.find(s=>s.type==="contains").products[0].count,undefined);
 const source=containerSections([{containerId:"1",itemId:"2"}],"2",{"1":"容器","2":"内容物"},"https://example.com");
 assert.equal(source.sections[0].items[0].id,"1");
 assert.equal(itemReferences({references:source.references,sections:source.sections}).find(r=>r.role==="container").id,"1");
});
