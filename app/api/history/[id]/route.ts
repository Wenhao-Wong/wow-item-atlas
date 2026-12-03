import { history } from "@/lib/store";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return Response.json(await history((await params).id));
}
