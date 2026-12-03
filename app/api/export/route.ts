import { owned, user, history } from "@/lib/store";
export async function GET() {
  if (!(await user()))
    return Response.json({ error: "请先登录" }, { status: 401 });
  const items = await owned();
  const histories = await Promise.all(
    items.map(async (x) => ({ id: x.id, revisions: await history(x.id) })),
  );
  return Response.json(
    {
      format: "wow-item-atlas/v1",
      exportedAt: new Date().toISOString(),
      items,
      histories,
    },
    {
      headers: {
        "Content-Disposition": 'attachment; filename="item-atlas-backup.json"',
      },
    },
  );
}
