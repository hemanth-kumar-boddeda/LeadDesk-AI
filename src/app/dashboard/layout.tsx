import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AutoRefresh } from "@/components/dashboard/auto-refresh";
import { Sidebar } from "@/components/dashboard/sidebar";
import { readDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owner Dashboard · LeadDesk AI" };

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const db = await readDb();
  const alerts = db.leads.filter((l) => l.status === "needs_human").length;
  return (
    <div className="text-bone flex h-dvh gap-2 p-3">
      <Sidebar alerts={alerts} />
      <main className="min-w-0 flex-1 overflow-y-auto px-6 py-5">{children}</main>
      <AutoRefresh />
    </div>
  );
}
