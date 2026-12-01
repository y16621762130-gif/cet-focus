"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MOBILE_NAV } from "./nav-config";
import { cn } from "@/lib/utils";

export function MobileNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800/90 bg-surface/95 backdrop-blur-xl lg:hidden">
      <div className="safe-bottom">
        <div className="grid grid-cols-5">
          {MOBILE_NAV.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative flex h-16 flex-col items-center justify-center gap-1 text-[10px] transition-colors",
                  active ? "text-brand-soft" : "text-zinc-500",
                )}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-brand" />
                )}
                <Icon className={cn("h-5 w-5", active ? "text-brand-soft" : "text-zinc-500")} />
                <span>{item.short}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
