"use client";

import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute left-1/2 top-0 h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-brand/12 blur-[120px]" />
      </div>

      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-1.5 text-[11px] text-zinc-400 transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> 返回应用
      </Link>

      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-brand/15 ring-1 ring-brand/30">
            <span className="font-mono text-base font-bold text-brand-soft">C</span>
          </div>
          <h1 className="mt-3 text-lg font-semibold text-ink">{title}</h1>
          <p className="mt-1 text-xs text-zinc-500">{subtitle}</p>
        </div>

        <div className="surface-card p-6">{children}</div>

        <div className="mt-5 text-center text-xs text-zinc-500">{footer}</div>

        <p className="mt-8 flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
          <ShieldCheck className="h-3 w-3" />
          游客模式无需注册，数据仅保存在本机 IndexedDB
        </p>
      </div>
    </div>
  );
}
