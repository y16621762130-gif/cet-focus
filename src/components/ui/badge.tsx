import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "default" | "emerald" | "amber" | "rose" | "brand" | "sky";

const tones: Record<Tone, string> = {
  default: "border-zinc-800 bg-zinc-900 text-zinc-400",
  emerald: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400",
  amber: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  rose: "border-rose-500/25 bg-rose-500/10 text-rose-300",
  brand: "border-brand/30 bg-brand/10 text-brand-soft",
  sky: "border-sky-500/25 bg-sky-500/10 text-sky-300",
};

export function Badge({
  className,
  tone = "default",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
