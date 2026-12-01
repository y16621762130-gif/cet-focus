"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 active:scale-[0.985]",
  {
    variants: {
      variant: {
        default: "bg-brand text-white shadow-[0_8px_24px_-12px_rgba(99,102,241,0.9)] hover:bg-brand-soft",
        secondary: "border border-zinc-800 bg-card text-ink hover:border-zinc-700 hover:bg-zinc-900",
        ghost: "text-muted hover:bg-zinc-900 hover:text-ink",
        outline: "border border-zinc-800 bg-transparent text-ink hover:bg-zinc-900",
        danger: "bg-rose-500/90 text-white hover:bg-rose-500",
        success: "bg-emerald-500/90 text-white hover:bg-emerald-500",
        amber: "bg-amber-400/90 text-zinc-950 hover:bg-amber-400",
        link: "text-brand-soft underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 rounded-lg px-3 text-xs",
        lg: "h-12 px-6 text-base",
        xl: "h-14 px-8 text-base",
        icon: "h-10 w-10",
        "icon-sm": "h-8 w-8 rounded-lg",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  ),
);
Button.displayName = "Button";

export { buttonVariants };
