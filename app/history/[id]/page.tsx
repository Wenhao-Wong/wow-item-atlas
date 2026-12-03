import Atlas from "@/app/ui";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Atlas mode="history" id={(await params).id} />;
}
