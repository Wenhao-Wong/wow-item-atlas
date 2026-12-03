import { owned, save, user, writeGuard } from "@/lib/store";
import { validateItem } from "@/lib/catalog.mjs";
export async function POST(request: Request) {
  try {
    writeGuard(request);
    if (!(await user())) throw Error("请先登录");
    const text = await request.text();
    if (text.length > 4000000) throw Error("备份文件不能超过 4 MB");
    const b = JSON.parse(text);
    if (
      b.format !== "wow-item-atlas/v1" ||
      !Array.isArray(b.items) ||
      b.items.length > 100
    )
      throw Error("备份格式无效或超过 100 条");
    b.items.forEach(validateItem);
    const existing = await owned();
    const changes = b.items.filter(
      (x: any) => !existing.some((y) => y.id === x.id),
    );
    for (const x of changes)
      await save(x, "从备份恢复（保留现有同 ID 条目）", 0);
    return Response.json({
      imported: changes.length,
      skipped: b.items.length - changes.length,
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
