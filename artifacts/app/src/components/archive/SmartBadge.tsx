import { smartBadgeText, type SmartNote } from "@/lib/smart-note";

/** A smart note's mark on its card and in the peek: its purpose, cut short (the whole of it on hover). */
export default function SmartBadge({ smart, max = 32, className = "" }: { smart: SmartNote | null | undefined; max?: number; className?: string }) {
  if (!smart) return null;
  const purpose = smart.purpose.trim();
  return (
    <span
      className={`inline-flex max-w-[14rem] items-center gap-1 rounded-md border border-violet-400/30 bg-violet-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200 ${className}`}
      title={purpose ? `Smart note: ${purpose}` : "Smart note"}
    >
      <span aria-hidden>✦</span>
      <span className="truncate">{smartBadgeText(smart, max)}</span>
    </span>
  );
}
