import { remoteCall } from "@/lib/catalog.mjs";
import { owned, seed } from "@/lib/store";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^\d+$/.test(id))
    return Response.json({ error: "物品 ID 无效" }, { status: 400 });
  const offset = Math.max(
    0,
    Number(new URL(request.url).searchParams.get("offset")) || 0,
  );
  const merged = new Map(seed.map((x) => [x.id, x]));
  (await owned()).forEach((x) => merged.set(x.id, x));
  const known = [...merged.values()]
    .filter((x) =>
      x.sections.some(
        (s) => s.type === "craft" && s.items?.some((r) => r.id === id),
      ),
    )
    .map((x) => ({ id: x.id, name: x.name }));
  try {
    const raw: any = await remoteCall("fetch", { id: "item:" + id });
    const m = raw.metadata || raw;
    const recipes = (m.used_by || []).slice(offset, offset + 8);
    const r = await Promise.allSettled(
      recipes.map(async (x: any) => {
        const raw: any = await remoteCall("fetch", {
          id: x.fetch_id || "recipe:" + x.recipe_id,
        });
        const p = raw.metadata || raw;
        return (p.products || []).map((r: any) => ({
          id: String(r.item_id),
          name: r.name,
        }));
      }),
    );
    const products = new Map((offset === 0 ? known : []).map((x) => [x.id, x]));
    let failed = 0;
    for (const result of r)
      if (result.status === "fulfilled")
        for (const product of result.value) products.set(product.id, product);
      else failed++;
    return Response.json({
      items: [...products.values()],
      next: offset + 8 < (m.used_by || []).length ? offset + 8 : null,
      total: m.used_by_count || 0,
      warning: failed ? "部分用途读取失败，可稍后重试。" : "",
    });
  } catch {
    return Response.json({
      items: known,
      next: null,
      warning: "在线用途暂不可用，仅显示首批资料与人工修正中的关联。",
    });
  }
}
