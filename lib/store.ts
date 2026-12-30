import seedData from "@/data/seed.json";
import vendorLocations from "@/data/vendor-locations.json";
import { loadItem, searchable } from "./catalog.mjs";
import { withSavedItemSet } from "./saved-item-sets.mjs";
import type { Item } from "./types";

// 公开资料库（Next 侧同构实现）：不登录、不保存账号资料与人工修正。
export const seed = seedData as Item[];
export async function getItem(id: string, refresh = false): Promise<Item> {
  const cached = withSavedItemSet(seed.find((x) => x.id === id));
  if (cached && !refresh) return cached;
  try {
    return withSavedItemSet(await loadItem(id, undefined, vendorLocations));
  } catch (e) {
    if (cached)
      return {
        ...cached,
        warnings: [
          ...cached.warnings,
          "外部来源暂不可用，当前展示首批核验资料。",
        ],
      };
    throw e;
  }
}
export async function list(query: string) {
  return searchable(seed, query);
}
