"use client";

import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { MobileNav } from "./MobileNav";
import { Topbar } from "./Topbar";
import { Skeleton } from "@/components/ui/skeleton";

const BARE_ROUTES = ["/login", "/register"];

export function AppShell({ children, ready }: { children: React.ReactNode; ready: boolean }) {
  const pathname = usePathname();
  const bare = BARE_ROUTES.some((r) => pathname.startsWith(r));

  if (bare) return <>{children}</>;

  return (
    <div className="min-h-dvh lg:pl-60">
      <Sidebar />
      <div className="flex min-h-dvh flex-col">
        <Topbar />
        <main className="flex-1 pb-24 lg:pb-10">
          {ready ? (
            children
          ) : (
            <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
              <Skeleton className="h-40 w-full rounded-2xl" />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Skeleton className="h-32 rounded-2xl" />
                <Skeleton className="h-32 rounded-2xl" />
                <Skeleton className="h-32 rounded-2xl" />
              </div>
            </div>
          )}
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
