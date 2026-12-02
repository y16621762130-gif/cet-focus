"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HelpCircle, Menu } from "lucide-react";
import { findNav } from "./nav-config";
import { SyncBadge } from "./SyncBadge";
import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { NAV_ITEMS } from "./nav-config";
import { cn } from "@/lib/utils";

export function Topbar() {
  const pathname = usePathname();
  const nav = findNav(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // "?" opens the shortcut reference from anywhere (unless the learner is typing).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);
      if (typing || event.metaKey || event.ctrlKey) return;
      if (event.key === "?") {
        event.preventDefault();
        setHelpOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-20 border-b border-zinc-800/70 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4 sm:px-6">
        <button
          onClick={() => setMenuOpen(true)}
          className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-ink lg:hidden"
          aria-label="打开菜单"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold text-ink">{nav?.label ?? "CET Focus"}</h1>
          <p className="hidden truncate text-[11px] text-zinc-400 sm:block">
            {nav?.description ?? "四六级专注背词"}
          </p>
        </div>

        <button
          onClick={() => setHelpOpen(true)}
          className="hidden rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-ink sm:block"
          aria-label="快捷键说明"
          title="快捷键说明"
        >
          <HelpCircle className="h-4 w-4" />
        </button>

        <SyncBadge compact />

      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="导航" side="right">
        <div className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-3 text-sm",
                  active ? "bg-brand/10 text-ink" : "text-zinc-400 hover:bg-zinc-900",
                )}
              >
                <Icon className="h-4 w-4" />
                <div className="flex-1">
                  <p>{item.label}</p>
                  <p className="text-[11px] text-zinc-400">{item.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </Sheet>

      <Sheet open={helpOpen} onClose={() => setHelpOpen(false)} title="键盘快捷键" side="right">
        <ShortcutList />
      </Sheet>
    </header>
  );
}

export function ShortcutList() {
  const rows: [string, string][] = [
    ["1 / 2 / 3", "评分：不认识 / 模糊 / 认识"],
    ["Space", "翻转卡片 · 重听发音"],
    ["Enter", "下一题 / 提交拼写"],
    ["Tab", "重听发音"],
    ["A / B / C / D", "刷题模式选择选项"],
    ["Esc", "关闭弹窗 / 结束会话"],
    ["?", "打开本说明"],
  ];
  return (
    <div className="space-y-2">
      {rows.map(([key, desc]) => (
        <div key={key} className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-card/60 px-3 py-2.5">
          <span className="kbd">{key}</span>
          <span className="text-xs text-zinc-400">{desc}</span>
        </div>
      ))}
      <p className="pt-2 text-[11px] leading-relaxed text-zinc-400">
        移动端：底部为单手拇指操作区，评分按钮与拼写输入均贴近屏幕下缘。
      </p>
    </div>
  );
}
