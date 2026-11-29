import type { FdwOverview, TargetTable } from "@pg_select1/shared";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { TableList } from "./TableList";

type Available = Extract<FdwOverview, { available: true }>;

/**
 * The tables a multi-database query can read, under each database's name, collapsed until it's
 * clicked, and below them the databases left out, each with why. Each database's tables are
 * listed as {@link TableList} lists them, by their own schema names, and copied as the query
 * writes them, `<database>__<schema>.<table>`. Clicking one calls `onOpen`, and its structure
 * button `onDescribe`, with the database it's in.
 */
export function MultiDatabaseList({
  overview,
  onOpen,
  onDescribe,
}: {
  overview: Available;
  onOpen: (database: Available["databases"][number], table: TargetTable) => void;
  onDescribe: (database: Available["databases"][number], table: TargetTable) => void;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  return (
    <div className="grid grid-cols-1 content-start gap-3">
      {overview.databases.length === 0 && (
        <p className="text-sm text-muted-foreground">No databases can be queried together yet.</p>
      )}
      {overview.databases.map((database) => {
        const open = expanded.has(database.name);
        return (
          <section key={database.id} className="grid grid-cols-1 gap-1">
            <button
              type="button"
              aria-expanded={open}
              className="flex cursor-pointer items-center gap-1 rounded-md px-1 py-1 text-left font-mono text-sm font-medium transition-colors hover:bg-muted"
              onClick={() => {
                setExpanded((last) => {
                  const next = new Set(last);
                  if (next.has(database.name)) next.delete(database.name);
                  else next.add(database.name);
                  return next;
                });
              }}
            >
              <ChevronRightIcon
                aria-hidden="true"
                className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-90")}
              />
              {database.name}
            </button>
            {open && (
              <div className="pl-3">
                <TableList
                  connection={database.name}
                  tables={database.tables}
                  functions={[]}
                  prefix={database.name}
                  label={`Tables of ${database.name}`}
                  onOpen={(table) => {
                    onOpen(database, table);
                  }}
                  onOpenFunction={() => undefined}
                  onDescribe={(table) => {
                    onDescribe(database, table);
                  }}
                />
              </div>
            )}
          </section>
        );
      })}
      {overview.leftOut.length > 0 && (
        <section aria-label="Not included" className="grid gap-2 border-t pt-3">
          <h3 className="px-1 text-xs font-medium text-muted-foreground">Not included</h3>
          <ul className="grid gap-2">
            {overview.leftOut.map((c) => (
              <li key={c.id} className="px-1 text-xs text-muted-foreground">
                <span className="font-mono text-foreground">{c.name}</span>: {c.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
