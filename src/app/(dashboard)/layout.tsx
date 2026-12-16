"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SessionProvider, useSession } from "@/hooks/use-session";
import { AppShell } from "@/components/layout/app-shell";
import { api } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";

function Shell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useSession();
  const router = useRouter();
  const [telegramMode, setTelegramMode] = useState<"api" | "simulator" | "disabled">("simulator");

  useEffect(() => {
    api
      .get<{ telegramMode: "api" | "simulator" | "disabled" }>("/api/v1/config")
      .then((config) => setTelegramMode(config.telegramMode))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
        <Skeleton className="h-9 w-52" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
        <Skeleton className="h-40" />
      </div>
    );
  }

  return <AppShell telegramMode={telegramMode}>{children}</AppShell>;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <Shell>{children}</Shell>
    </SessionProvider>
  );
}
