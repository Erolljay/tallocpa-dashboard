import { insightsCard } from "@/lib/site/insights/card";

/** The Insights list's and topic pages' link preview: The Bit and Credit's branded picture. */
export async function GET() {
  return insightsCard({ title: "Tax and compliance updates, in plain English", kicker: "Insights from Tallo CPA" });
}
