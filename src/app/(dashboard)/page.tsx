import { DashboardPage } from "@/components/dashboard/dashboard-page";
import { getUserId } from "@/lib/auth";
import { defaultLayout } from "@/lib/dashboard/registry";
import { getDashboard } from "@/lib/dashboard/store";

export default async function AnalyticsPage() {
  const userId = await getUserId();
  return <DashboardPage initial={userId ? getDashboard(userId) : { layout: defaultLayout(), customized: false, charts: [] }} />;
}
