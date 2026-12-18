import { notFound, redirect } from "next/navigation";

type PageProps = { params: Promise<{ legacy?: string[] }> };

const preservedGuides = new Set([
  "provider-register", "provider-list", "order-fulfillment", "partner-onboarding", "incentives",
  "pricing", "costs", "cost-estimator", "optional-services", "quote-checklist", "brand-profile",
  "catalog", "brand-growth", "trust", "brand-protection", "network", "self-fulfill", "providers",
  "b2b", "global", "marketing", "academy", "guides", "stories", "blog", "online-selling", "export-readiness",
]);

export default async function LegacyFulfillmentRoute({ params }: PageProps) {
  const { legacy = [] } = await params;
  if (legacy.length === 0 || legacy[0] === "start") redirect("/#/fulfillmentbymsmes");
  if (legacy.length === 1 && preservedGuides.has(legacy[0])) redirect(`/#/fulfillment/${legacy[0]}`);
  notFound();
}
