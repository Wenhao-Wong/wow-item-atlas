import records from "../data/item-sets.json" with { type: "json" };
import { withItemSet } from "./item-sets.mjs";

// Join on confirmed item IDs only. Variant IDs do not count as extra set slots.
export function indexItemSets(data) {
  const index = new Map();
  for (const record of Object.values(data)) {
    for (const { id } of record.set.pieces) index.set(id, record);
    for (const id of record.variants) index.set(id, record);
  }
  return index;
}
const saved = indexItemSets(records);

export function publishedPiece(item, index = saved) {
  if (!item || item.name !== "未公开物品 #" + item.id) return item;
  const part = index.get(item.id)?.set.pieces.find(p => p.id === item.id);
  return part ? { ...item, name: part.name, category: "装备" } : item;
}

export function withSavedItemSet(item, index = saved) {
  const record = index.get(item?.id);
  return record ? withItemSet(item, record.set, record.checkedAt) : item;
}
