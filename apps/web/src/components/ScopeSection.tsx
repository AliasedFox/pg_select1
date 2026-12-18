import type { QueryScope } from "@pg_select1/shared";
import type { ReactNode } from "react";

const headings: Record<QueryScope, { title: string; description: string }> = {
  private: { title: "Private", description: "Yours alone." },
  public: { title: "Public", description: "Everyone signed in sees these." },
};

/**
 * One scope's part of a list of saved queries, dashboards or alerts, under a heading saying who sees
 * them, with `empty` in place of its table when it has nothing in it. While the list is searched
 * for `keyword`, that says nothing here has it instead.
 */
export function ScopeSection({
  scope,
  count,
  empty,
  keyword = "",
  children,
}: {
  scope: QueryScope;
  count: number;
  empty: string;
  keyword?: string;
  children: ReactNode;
}) {
  const { title, description } = headings[scope];
  const id = `scope-${scope}`;
  return (
    <section aria-labelledby={id} className="grid gap-2">
      <div className="flex items-baseline gap-2">
        <h2 id={id} className="flex items-center gap-2 font-medium">
          <span
            className={`size-1.5 rounded-full ${scope === "public" ? "bg-highlight" : "bg-muted-foreground"}`}
            aria-hidden
          />
          {title}
        </h2>
        <span className="text-sm text-muted-foreground">{description}</span>
      </div>
      {count === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {keyword ? `Nothing here has “${keyword}” in it.` : empty}
        </div>
      ) : (
        <div className="rounded-lg border">{children}</div>
      )}
    </section>
  );
}
