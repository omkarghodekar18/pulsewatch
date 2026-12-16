import { AlertDetailPage } from "@/features/alerts/alert-detail-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AlertDetailPage alertId={id} />;
}
