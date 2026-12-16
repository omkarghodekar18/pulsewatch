"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useSession } from "@/hooks/use-session";
import { APP_NAME } from "@/shared/constants";
import {
  Activity,
  Bell,
  LayoutDashboard,
  LogOut,
  Settings,
  Star,
  MessageSquareCode,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard, mobile: true },
  { href: "/markets", label: "Markets", icon: Activity, mobile: true },
  { href: "/watchlist", label: "Watchlist", icon: Star, mobile: true },
  { href: "/alerts", label: "Alerts", icon: Bell, mobile: true },
  { href: "/settings", label: "Settings", icon: Settings, mobile: true },
] as const;

export interface AppShellProps {
  children: React.ReactNode;
  telegramMode: "api" | "simulator" | "disabled";
}

export function AppShell({ children, telegramMode }: AppShellProps) {
  const pathname = usePathname();
  const { user, logout } = useSession();

  const items: Array<{ href: string; label: string; icon: typeof Bell; mobile: boolean }> = [
    ...NAV_ITEMS,
    ...(telegramMode === "simulator"
      ? [{ href: "/bot", label: "Bot Simulator", icon: MessageSquareCode, mobile: false }]
      : []),
  ];

  const mobileItems = items.filter((item) => item.mobile);
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-sidebar md:flex">
        <div className="flex h-16 items-center gap-2 border-b border-border px-5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Activity className="size-4" aria-hidden />
          </span>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-tight">{APP_NAME}</div>
            <div className="text-[11px] text-muted-foreground">price alerts</div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 px-3 py-4">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                isActive(item.href)
                  ? "bg-primary/10 text-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <item.icon className={cn("size-4", isActive(item.href) && "text-primary")} aria-hidden />
              {item.label}
              {isActive(item.href) && (
                <span className="ml-auto size-1.5 rounded-full bg-primary" aria-hidden />
              )}
            </Link>
          ))}
        </nav>

        <div className="border-t border-border p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-xs font-semibold uppercase text-secondary-foreground">
              {user?.name?.slice(0, 2) ?? "·"}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[13px] font-medium">{user?.name ?? "…"}</div>
              <div className="truncate text-[11px] text-muted-foreground">{user?.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur md:hidden">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Activity className="size-3.5" aria-hidden />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">{APP_NAME}</span>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-md p-2 text-muted-foreground"
          aria-label="Log out"
        >
          <LogOut className="size-4" aria-hidden />
        </button>
      </header>

      {/* Content */}
      <main className="pb-24 md:pb-12 md:pl-60">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 md:py-10">{children}</div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {mobileItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium transition-colors",
              isActive(item.href) ? "text-primary" : "text-muted-foreground",
            )}
          >
            <item.icon className="size-5" aria-hidden />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
