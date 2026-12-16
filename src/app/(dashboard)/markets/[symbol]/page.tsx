import { AssetDetailPage } from "@/features/markets/asset-detail-page";

export default async function Page({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol } = await params;
  return <AssetDetailPage symbol={symbol.toUpperCase()} />;
}
