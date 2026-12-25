import Link from 'next/link';

export const queryText = (q?: string) =>
  typeof q === 'string' ? q.trim().slice(0, 120) : '';

export function paginate<T>(
  rows: T[],
  requested: string | undefined,
  size: number
) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(requested) || 1)));
  return { page, pages, items: rows.slice((page - 1) * size, page * size) };
}

type ListingProps = { base: string; q: string };
export function Search({
  base,
  q,
  placeholder,
}: ListingProps & { placeholder: string }) {
  return (
    <form
      key={q}
      action={base}
      role="search"
      className="flex max-w-full flex-wrap gap-2"
    >
      <input
        aria-label={placeholder}
        name="q"
        defaultValue={q}
        maxLength={120}
        className="bg-background w-64 max-w-full min-w-0 rounded-lg border px-3 py-2 text-sm"
        placeholder={placeholder}
      />
      <button className="bg-card hover:bg-muted rounded-lg border px-3 py-2 text-sm">
        Search
      </button>
      {q && (
        <Link className="self-center text-sm underline" href={base}>
          Clear
        </Link>
      )}
    </form>
  );
}

export function Pagination({
  base,
  q,
  page,
  pages,
  filters,
}: ListingProps & {
  page: number;
  pages: number;
  filters?: Record<string, string>;
}) {
  if (pages <= 1) return null;
  const href = (n: number) =>
    base + '?' + new URLSearchParams({ page: String(n), q, ...filters });
  return (
    <nav aria-label="Pagination" className="flex gap-3">
      {page > 1 && <Link href={href(page - 1)}>Previous</Link>}
      {page} / {pages}
      {page < pages && <Link href={href(page + 1)}>Next</Link>}
    </nav>
  );
}
