"use client";

import { CalendarDays, Inbox, Settings, Sparkles, Stethoscope, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard/inbox", label: "Inbox", Icon: Inbox },
  { href: "/dashboard/leads", label: "Leads", Icon: Users },
  { href: "/dashboard/calendar", label: "Calendar", Icon: CalendarDays },
  { href: "/dashboard/services", label: "Services", Icon: Stethoscope },
  { href: "/dashboard/settings", label: "Settings", Icon: Settings },
];

export function Sidebar({ alerts }: { alerts: number }) {
  const path = usePathname();
  return (
    <aside className="flex w-60 shrink-0 flex-col px-4 py-6">
      <Link href="/dashboard/inbox" className="mb-8 flex items-center gap-3 px-2">
        <span className="from-indigo font-heading grid size-10 place-items-center rounded-xl bg-gradient-to-br to-[#3b3fd1] text-xl text-white">
          S
        </span>
        <span>
          <span className="font-heading text-bone block text-lg leading-tight">SmileCare</span>
          <span className="text-dim block font-mono text-[10px] tracking-widest uppercase">
            LeadDesk AI
          </span>
        </span>
      </Link>
      <nav className="flex flex-col gap-1">
        {NAV.map(({ href, label, Icon }) => {
          const active = path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                active
                  ? "text-bone bg-white/[0.08]"
                  : "text-dim hover:bg-elevated/60 hover:text-bone",
              )}
            >
              <Icon className="size-4" />
              <span className="flex-1">{label}</span>
              {label === "Inbox" && alerts > 0 && (
                <span
                  data-testid="alert-count"
                  className="bg-danger rounded-full px-1.5 py-0.5 font-mono text-[10px] text-white"
                >
                  {alerts}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <Link
        href="/demo"
        className="text-dim hover:text-bone mt-auto flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
      >
        <Sparkles className="size-4" /> Open live demo
      </Link>
    </aside>
  );
}
