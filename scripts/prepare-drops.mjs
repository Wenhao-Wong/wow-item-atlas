import {parseArgs} from "node:util";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {mergeAcquisitions} from "../lib/drop-import.mjs";
import {IMPORT_FORMAT,validateBundle,semanticItem} from "../lib/recipe-import.mjs";
const {values}=parseArgs({options:{baseline:{type:"string"},patches:{type:"string"},out:{type:"string"},note:{type:"string"}}});
if(!values.baseline||!values.patches||!values.out||!values.note)throw Error("用法：--baseline 基线.json --patches 补充.json --out work/批次目录 --note 修改说明；仅离线准备，不抓取或上传");
const baseline=JSON.parse(await readFile(values.baseline,"utf8"));
const input=JSON.parse(await readFile(values.patches,"utf8"));
const old=new Map(baseline.items.map(i=>[i.id,i]));
const additions=new Map((input.newItems||[]).map(i=>[i.id,i]));
if(!input.patches.length||input.patches.length>80||new Set(input.patches.map(p=>p.id)).size!==input.patches.length)throw Error("专题限1–80件不同物品");
const hash=value=>createHash("sha256").update(semanticItem(value)).digest("base64url");
const changed=[],skipped=[];
for(const patch of input.patches){
 const base=old.get(patch.id)||additions.get(patch.id);
 if(!base)throw Error("缺少已核查的物品基线："+patch.id);
 const merged=mergeAcquisitions(base,patch);
 if(old.has(patch.id)&&semanticItem(base)===semanticItem(merged)){skipped.push(patch.id);continue;}
 merged.checkedAt=new Date().toISOString();
 changed.push({item:merged,baseHash:old.has(patch.id)?hash(old.get(patch.id)):null});
}
await mkdir(values.out,{recursive:true});
const report={changed:changed.map(({item,baseHash})=>({id:item.id,name:item.name,action:baseHash?"update":"add",addedSourceKeys:item.sections.filter(s=>s.sourceKey).map(s=>s.sourceKey)})),skipped};
for(let n=0;n<changed.length;n+=40){
 const group=changed.slice(n,n+40);
 const bundle={format:IMPORT_FORMAT,preparedAt:new Date().toISOString(),note:values.note,baseHashes:Object.fromEntries(group.map(x=>[x.item.id,x.baseHash])),items:group.map(x=>x.item)};
 // Validate/normalise once and persist exactly the package that was reviewed.
 bundle.items=validateBundle(bundle);
 await writeFile(values.out+"/offset-"+n+".json",JSON.stringify(bundle,null,2),{flag:"wx",mode:0o600});
}
await writeFile(values.out+"/report.json",JSON.stringify(report,null,2),{flag:"wx",mode:0o600});
console.log(JSON.stringify({changed:changed.length,skipped:skipped.length,batches:Math.ceil(changed.length/40)}));
