import { ChevronDown } from 'lucide-react';

export function EditorSection({
  number,
  title,
  children,
  summary,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
  summary?: string;
}) {
  return (
    <details
      open={number <= 2}
      className="group/section bg-card rounded-xl border"
    >
      <summary className="hover:bg-muted/50 flex cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-3 sm:px-4 [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden
          className="bg-primary/10 text-primary grid size-7 shrink-0 place-items-center rounded-lg text-xs font-semibold"
        >
          {number}
        </span>
        <span className="flex-1 font-semibold">{title}</span>
        {summary && (
          <span className="text-muted-foreground text-xs">{summary}</span>
        )}
        <ChevronDown className="text-muted-foreground size-4 shrink-0 transition-transform group-open/section:rotate-180" />
      </summary>
      <div className="space-y-4 border-t p-3 sm:p-4">{children}</div>
    </details>
  );
}
