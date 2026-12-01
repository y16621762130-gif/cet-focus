import { cn } from "@/lib/utils";

export function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={cn("animate-pulse rounded-lg bg-zinc-800/60", className)} style={style} />;
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="surface-card space-y-3 p-6">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-3/5" />
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className="h-3 w-full" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}
