"use client";

import Link from "next/link";
import { Cloud, CloudOff, Loader2, RefreshCw, UserRound } from "lucide-react";
import { useAppStore } from "@/store/app";
import { cn, formatRelative } from "@/lib/utils";

export function SyncBadge({ compact = false }: { compact?: boolean }) {
  const { user, syncStatus, syncNow, lastSyncAt } = useAppStore();

  if (!user) {
    return (
      <Link
        href="/login"
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-card px-3 py-1.5 text-[11px] text-muted transition-colors hover:border-zinc-700 hover:text-ink",
        )}
      >
        <UserRound className="h-3.5 w-3.5" />
        {compact ? "登录" : "游客模式 · 登录同步"}
      </Link>
    );
  }

  const map = {
    idle: { icon: Cloud, label: "待同步", tone: "text-zinc-400" },
    syncing: { icon: Loader2, label: "同步中", tone: "text-sky-300" },
    synced: { icon: Cloud, label: "已同步", tone: "text-emerald-400" },
    offline: { icon: CloudOff, label: "离线", tone: "text-amber-300" },
    error: { icon: CloudOff, label: "同步失败", tone: "text-rose-300" },
    guest: { icon: UserRound, label: "未登录", tone: "text-zinc-400" },
  } as const;

  const item = map[syncStatus] ?? map.idle;
  const Icon = item.icon;

  return (
    <button
      onClick={() => void syncNow()}
      title={lastSyncAt ? `上次同步：${formatRelative(lastSyncAt)}` : "点击立即同步"}
      className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-card px-3 py-1.5 text-[11px] text-muted transition-colors hover:border-zinc-700 hover:text-ink"
    >
      <Icon className={cn("h-3.5 w-3.5", item.tone, syncStatus === "syncing" && "animate-spin")} />
      <span className={cn(item.tone)}>{item.label}</span>
      {!compact && (
        <RefreshCw className="h-3 w-3 text-zinc-500 transition-transform hover:rotate-90" />
      )}
    </button>
  );
}
