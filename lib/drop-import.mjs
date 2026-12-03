import { canonical } from "./recipe-import.mjs";

// This is an additive acquisition update. Never rebuild an existing item from
// a partial upstream response: recipes, gathering and corrections live there.
export function mergeAcquisitions(base, patch) {
  if (!base || base.id !== patch.id) throw Error("缺少同 ID 的合并基线");
  const result = structuredClone(base);
  const allowed = new Set(["drop", "world", "open", "contains"]);
  for (const section of patch.sections || []) {
    if (!allowed.has(section.type) || !section.sourceKey) throw Error("掉落补充须有稳定来源键及允许的来源类型");
    const index = result.sections.findIndex(s => s.sourceKey === section.sourceKey);
    if (index >= 0) result.sections[index] = structuredClone(section);
    else if (!result.sections.some(s => s.type === section.type && s.title === section.title && s.text === section.text)) result.sections.push(structuredClone(section));
  }
  // Contains is a use of a container, not proof of where that container drops.
  if (result.sections.some(s => ["drop", "world", "open"].includes(s.type))) result.sections = result.sections.filter(s => s.type !== "unknown");
  for (const ref of patch.references || []) if (!result.references.some(r=>r.id===ref.id && r.name===ref.name)) result.references.push(structuredClone(ref));
  for (const source of patch.sources || []) if (!result.sources.some(s=>canonical(s)===canonical(source))) result.sources.push(structuredClone(source));
  return result;
}

export function containerSections(edges, current, names, sourceUrl) {
  const sections = [], references = [];
  for (const edge of edges.filter(e=>e.itemId===current)) {
    const ref={id:edge.containerId,name:names[edge.containerId]};
    if (!ref.name) throw Error("容器缺少核验名称："+ref.id);
    references.push(ref);
    sections.push({type:"open",sourceKey:"container:"+ref.id+":item:"+current,title:"开启容器 · "+ref.name,
      text:"开启该容器有机会获得此物品。",items:[ref],sourceUrl,
      note:"容器产出采用 ForeverDB 混合来源参考，含经典旧世基线；未逐条实测国服无限。未提供可靠数量，不保证每次开出。"});
  }
  const contents=edges.filter(e=>e.containerId===current).map(edge=>({id:edge.itemId,name:names[edge.itemId]}));
  if(contents.length){
    if(contents.some(r=>!r.name))throw Error("容器内容缺少物品名称");
    references.push(...contents);
    sections.push({type:"contains",sourceKey:"container:"+current+":contents",title:"开启后可能获得",text:"以下是本次来源记录中的容器内容；数量未知，不代表每次全部获得。",products:contents,sourceUrl,
      note:"ForeverDB 混合来源参考，含经典旧世基线；国服当前可获得性以游戏内为准。"});
  }
  return {sections,references};
}
