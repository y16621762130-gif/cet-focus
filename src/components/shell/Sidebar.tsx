"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Flame, LogOut, Settings2 } from "lucide-react";
import { NAV_ITEMS } from "./nav-config";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { todayKey } from "@/lib/utils";
import { SyncBadge } from "./SyncBadge";

export function Sidebar() {
  const pathname = usePathname();
  const { user, logout, logs, settings, progress } = useAppStore();

  const todayLog = logs.find((l) => l.date === todayKey());
  const studiedToday = (todayLog?.newCount ?? 0) + (todayLog?.reviewCount ?? 0);
  const mastered = Object.values(progress).filter((p) => p.status === "mastered").length;

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-zinc-800/80 bg-surface/70 backdrop-blur-xl lg:flex">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand/15 ring-1 ring-brand/30">
          <span className="font-mono text-sm font-bold text-brand-soft">C</span>
        </div>
        <div className="leading-tight">
          <p className="text-sm font-semibold tracking-tight text-ink">CET Focus</p>
          <p className="text-[11px] text-zinc-400">四六级专注背词</p>
        </div>
      </div>

      <nav className="mt-2 flex-1 space-y-1 px-3">
        {NAV_ITEMS.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                active
                  ? "bg-brand/10 text-ink ring-1 ring-inset ring-brand/25"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-ink",
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-brand-soft" : "text-zinc-500 group-hover:text-zinc-300")} />
              <span className="flex-1">{item.label}</span>
              {item.href === "/notebook" && <NotebookCount />}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-zinc-800/80 p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-zinc-800 bg-card/60 px-3 py-2">
            <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-zinc-400">
              <Flame className="h-3 w-3 text-amber-400" /> 今日
            </p>
            <p className="mt-0.5 font-mono text-base text-ink">{studiedToday}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-card/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wide text-zinc-400">已掌握</p>
            <p className="mt-0.5 font-mono text-base text-emerald-400">{mastered}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <SyncBadge compact />
          <Link
            href="/decks"
            aria-label="设置"
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-ink"
          >
            <Settings2 className="h-4 w-4" />
          </Link>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-card/60 px-3 py-2">
          <div className="grid h-7 w-7 place-items-center rounded-full bg-zinc-800 text-[11px] font-semibold text-zinc-300">
            {(user?.name ?? user?.email ?? "游")[0]?.toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-xs text-ink">{user?.name ?? "游客学习者"}</p>
            <p className="truncate text-[10px] text-zinc-400">
              {user?.email ?? `当前词书 ${settings.book}`}
            </p>
          </div>
          {user && (
            <button
              onClick={() => void logout()}
              title="退出登录"
              className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

function NotebookCount() {
  const progress = useAppStore((s) => s.progress);
  const count = Object.values(progress).filter((p) => p.inNotebook || p.favorite).length;
  if (count === 0) return null;
  return (
    <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
      {count}
    </span>
  );
}
