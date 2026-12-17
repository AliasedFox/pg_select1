import { useMemo } from "react";

import { cn } from "@/lib/utils";

import { highlightSql, SQL_HIGHLIGHT_CSS } from "./sql";

/**
 * SQL to read, not edit, colored as the SQL editor colors it: keywords bold, values green, types,
 * punctuation and comments grey. It's parsed as it's shown, without an editor, so a list of many
 * stays light. Long lines wrap.
 */
export function SqlCode({ sql, className }: { sql: string; className?: string }) {
  const runs = useMemo(() => highlightSql(sql), [sql]);
  return (
    <pre className={cn("font-mono text-xs whitespace-pre-wrap", className)}>
      {/* Once on the page however many there are: React hoists it by `href` and drops repeats. */}
      <style href="pg-select1-sql-highlight" precedence="default">
        {SQL_HIGHLIGHT_CSS}
      </style>
      <code>
        {/* Runs have no ids, and are only ever replaced whole. */}
        {runs.map(({ text, className: runClass }, i) => (
          <span key={i} className={runClass || undefined}>
            {text}
          </span>
        ))}
      </code>
    </pre>
  );
}
