import {
  type CatalogTable,
  type ChartKind,
  MAX_QUERY_ROWS,
  type Me,
  type QueryDisplay,
  type QueryDisplayType,
  type QueryResult,
  type SavedQuery,
  type TargetTable,
} from "@pg_select1/shared";
import {
  BellIcon,
  ChartColumnIcon,
  CopyPlusIcon,
  EraserIcon,
  HashIcon,
  HistoryIcon,
  PlayIcon,
  SaveIcon,
  TableIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SavedQueryAlertsDialog } from "@/alerts/SavedQueryAlertsDialog";
import { IconButton } from "@/components/IconButton";
import { InlineEdit } from "@/components/InlineEdit";
import { Loading } from "@/components/Loading";
import { ResultChart } from "@/components/ResultChart";
import { ResultNumber } from "@/components/ResultNumber";
import { RowsGrid } from "@/components/RowsGrid";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Paste } from "@/editor/paste";
import { SqlEditor, type SqlEditorHandle } from "@/editor/SqlEditor";
import { describeError } from "@/lib/api";
import { DEFAULT_CHART_KIND } from "@/lib/chart";
import { useLoaded } from "@/lib/loaded";
import { modifierKey } from "@/lib/platform";
import { sqlTableName } from "@/lib/sql";
import { cn } from "@/lib/utils";
import { explorePath, fetchSavedQuery, placeFor, placeOf, updateSavedQuery } from "@/queries/api";
import { DeleteSavedQueryDialog, SaveQueryDialog, ScopeBadge } from "@/queries/SavedQueryDialogs";
import { SavedQueryHistoryDialog } from "@/queries/SavedQueryHistoryDialog";
import { navigate, useSearchParams } from "@/router";

import {
  fetchExplorableDatabases,
  fetchFdwOverview,
  fetchFunctionDefinition,
  fetchCatalog,
  fetchTables,
  runOn,
} from "./api";
import { DatabaseSelect, MULTI_DATABASE, NoDatabases } from "./DatabaseSelect";
import { MultiDatabaseList } from "./MultiDatabaseList";
import { TableList } from "./TableList";
import { TableStructureDialog } from "./TableStructureDialog";

type Answer = { kind: "done"; result: QueryResult } | { kind: "failed"; message: string };

// What the last run to end answered, kept on screen while the next one runs, rather than
// swapped for a spinner and back. `n` counts runs, so each answer fades in anew. `sql` is what
// was run, which the pages after the first run again, whatever the editor holds by then, and
// `on` where: a database's id, or {@link MULTI_DATABASE} for every database at once.
interface Outcome {
  answer: Answer;
  on: string;
  sql: string;
  n: number;
}

// Below the rows: nothing, the next page loading, or why it didn't.
type Paging = { kind: "idle" } | { kind: "loading" } | { kind: "failed"; message: string };

// Beside the Run button: nothing running, or a run that's been going a while.
type Status = "idle" | "running";

// Beside the Save button: nothing, saving the open query's changes, saved, or why not. `n`
// counts saves, so each "Saved" fades in anew.
type Saving =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; n: number }
  | { kind: "failed"; message: string };

// How a result is shown: its rows in a grid, as a chart, or as the one number in its first row's
// first column.
type View = QueryDisplayType;

// How a saved query keeps the view, with the chart's kind when it's a chart.
function displayOf(view: View, chartKind: ChartKind): QueryDisplay {
  return view === "chart" ? { type: "chart", kind: chartKind } : { type: view };
}

function sameDisplay(a: QueryDisplay, b: QueryDisplay): boolean {
  if (a.type !== "chart" || b.type !== "chart") return a.type === b.type;
  return a.kind === b.kind;
}

// Switches a result between its grid, its chart and its number, with a button of each's icon, named on hover.
function ViewToggle({ value, onChange }: { value: View; onChange: (view: View) => void }) {
  const option = (view: View, label: string, icon: ReactNode) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={value === view}
      onClick={() => {
        onChange(view);
      }}
      className={cn(
        "flex size-7 items-center justify-center rounded-sm transition-colors [&_svg]:size-4",
        value === view ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
    </button>
  );
  return (
    <fieldset aria-label="View" className="flex min-w-0 rounded-md border p-0.5">
      {option("table", "Table", <TableIcon aria-hidden="true" />)}
      {option("chart", "Chart", <ChartColumnIcon aria-hidden="true" />)}
      {option("number", "Number", <HashIcon aria-hidden="true" />)}
    </fieldset>
  );
}

// How long a run goes before it says it's running, so a quick one doesn't flash a spinner.
const SLOW_MS = 300;

// How many rows a result has so far, and how long the database took for the first page.
function describeResult({ columns, rows, truncated, durationMs }: QueryResult): string {
  const took = `in ${durationMs.toLocaleString()} ms`;
  const first = `The first ${rows.length.toLocaleString()} rows ${took}`;
  if (truncated && rows.length >= MAX_QUERY_ROWS) {
    return `${first}; there are more, which the explorer doesn't read. Narrow the query to see them.`;
  }
  if (truncated) return `${first}; scroll for more.`;
  if (columns.length === 0) return `The statement ran ${took} and returns no rows.`;
  return `${rows.length === 1 ? "1 row" : `${rows.length.toLocaleString()} rows`} ${took}`;
}

/**
 * The explorer: pick one of the databases the signed-in user can explore (the first, until
 * another is picked), write a SQL statement
 * in the {@link SqlEditor} and run it there, read-only, to see its rows, a page at a time as the
 * person scrolls down, up to {@link MAX_QUERY_ROWS}.
 * The database's tables, views and functions are listed beside it. Clicking a table or view
 * replaces the SQL with `select * from` it and runs that, shown in the grid, and each has a
 * button to show its structure, its columns, constraints, indexes and triggers, in a
 * {@link TableStructureDialog}, and one to copy its name. Clicking a function replaces the SQL
 * with its definition and clears the result; Run is disabled until the SQL is changed from it.
 * While a query runs, the last result stays on screen until the new one fades in over it. A
 * result can be switched from its grid to a {@link ResultChart}, of bars, a line, an area or a pie, or to a {@link ResultNumber}, the
 * value in its first row's first column, which stays switched, and on the same kind of chart,
 * for the runs after, until a table is clicked. A run can't be stopped: Run waits for it, and
 * picking another database, a table or a function, or clearing, drops its answer while it runs on
 * to its end or the API's statement timeout. The database is kept in the address, so a reload or
 * a link opens the same one.
 *
 * The SQL can be saved as a query, on the database picked, or on every one for Multi-database,
 * and shown as its result is now, which is how it's shown on dashboards too. A saved query is
 * opened from the address (`?query=<id>`), with its SQL in the editor, its database, or
 * Multi-database, picked and its result shown as it was saved, and run at once there. Changes to a saved query `user` can change, how it's shown
 * included, are saved over it where it runs; on another database, or any other query, they're
 * saved as a new one. Its name and description are changed where they stand, by clicking
 * them, and saved at once. Its history, each SQL, name, description and sharing it had, opens from
 * beside it, where an older value is restored, a restored SQL replacing the editor's, and so do the
 * alerts that run it, `user`'s private ones and everyone's public ones. One `user`
 * can change can be deleted too, which closes it but keeps its SQL and result in the editor.
 *
 * Picking **Multi-database** (`?multi`) runs queries on every visible database at once, through
 * postgres_fdw, with each table written as `<database>__<schema>.<table>`. The tables listed
 * beside it are then every such database's, under its name, written that way when clicked or
 * copied, and so are those the editor completes; the databases left out are listed below them,
 * with why. A query that names a table that doesn't exist says how to write one.
 */
export function ExplorePage({ user }: { user: Me }) {
  const isAdmin = user.role === "admin";
  const params = useSearchParams();
  const databases = useLoaded(fetchExplorableDatabases);
  const queryId = params.get("query");
  const [opened, setOpened] = useState<SavedQuery | undefined>(undefined);
  const [openError, setOpenError] = useState<{ id: string; message: string } | null>(null);
  // The saved query in the address, once it's loaded.
  const savedQuery = opened?.id === queryId ? opened : undefined;
  // Whether queries run on every database at once, through postgres_fdw: as the address says,
  // else as the open saved query does.
  const multi = params.has("multi") || (!params.has("database") && savedQuery?.fdw === true);
  // The database in the address, else the open saved query's.
  const chosenName = multi ? null : (params.get("database") ?? savedQuery?.database?.name ?? null);
  const [sql, setSql] = useState("");
  // The table whose structure is shown, if any, and the database it's in.
  const [described, setDescribed] = useState<
    { databaseId: string; table: TargetTable } | undefined
  >(undefined);
  // Why the function clicked last couldn't be loaded, if it couldn't.
  const [functionError, setFunctionError] = useState<string | undefined>(undefined);
  // The definition of the function opened last, which isn't run: a `CREATE FUNCTION` would only
  // fail in a read-only transaction. Once the SQL is changed from it, it runs as any other.
  const [functionSql, setFunctionSql] = useState<string | undefined>(undefined);
  // Counts what's been opened from the list, so a function's definition that comes in after
  // something else has been opened doesn't replace that one's SQL.
  const openings = useRef(0);
  const [outcome, setOutcome] = useState<Outcome | undefined>(undefined);
  const [status, setStatus] = useState<Status>("idle");
  const [paging, setPaging] = useState<Paging>({ kind: "idle" });
  // Kept from one run to the next. `switchedOn` is the run whose result was last switched, so the
  // view switched to fades in, but not again inside a new result as that fades in.
  const [view, setView] = useState<View>("table");
  const [chartKind, setChartKind] = useState<ChartKind>(DEFAULT_CHART_KIND);
  const [switchedOn, setSwitchedOn] = useState<number | undefined>(undefined);
  const runs = useRef(0);
  // Counts runs and pages asked for, to tell them apart.
  const asks = useRef(0);
  // The run whose answer is still wanted, so a dropped or replaced one's isn't shown.
  const current = useRef<number | undefined>(undefined);
  // The same for the next page's run.
  const page = useRef<number | undefined>(undefined);
  const editor = useRef<SqlEditorHandle>(null);
  // A column's clause copied from the result gets the SQL ready to paste it. The same function
  // every render, so the grid's headers don't render again for it.
  const readyForPaste = useCallback((paste: Paste) => {
    editor.current?.readyFor(paste);
  }, []);
  // The saved query asked for last, so it's loaded once, not again after it's saved.
  const asked = useRef<string | undefined>(undefined);
  const [saving, setSaving] = useState<Saving>({ kind: "idle" });
  const [saveDialog, setSaveDialog] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState(false);
  const [historyDialog, setHistoryDialog] = useState(false);
  const [alertsDialog, setAlertsDialog] = useState(false);
  // Why the open saved query's name or description couldn't be saved, if it couldn't.
  const [detailsError, setDetailsError] = useState<{ id: string; message: string } | null>(null);
  const saves = useRef(0);
  // The saved query just opened, to run once its database is picked.
  const runOnOpen = useRef<string | undefined>(undefined);

  const list = databases.kind === "loaded" ? databases.value : [];
  // With none in the address, the first database is picked, once a saved query being opened has
  // said whether it has one of its own, so its tables aren't loaded for nothing.
  const opening = queryId !== null && !savedQuery && openError?.id !== queryId;
  const database = multi
    ? undefined
    : (list.find((d) => d.name === chosenName) ??
      (chosenName === null && !opening ? list[0] : undefined));
  const databaseId = database?.id;
  // Where a run goes: the database picked, or every database at once.
  const on = multi ? MULTI_DATABASE : databaseId;
  // The same in the address and the database picker, by the database's name.
  const picked = multi ? MULTI_DATABASE : database?.name;

  const loadTables = useMemo(
    () => (databaseId ? () => fetchTables(databaseId) : null),
    [databaseId],
  );
  const tables = useLoaded(loadTables);
  // For the editor to complete names, columns included. Not shown when it fails: the table list
  // says why the database can't be read, and the editor still completes keywords.
  const loadCatalog = useMemo(
    () => (databaseId ? () => fetchCatalog(databaseId) : null),
    [databaseId],
  );
  const catalog = useLoaded(loadCatalog);
  // Which databases a multi-database query reads, with their tables, read again each time it's
  // picked.
  const loadOverview = useMemo(() => (multi ? () => fetchFdwOverview() : null), [multi]);
  const overview = useLoaded(loadOverview);
  const multiTables = useMemo<CatalogTable[] | undefined>(
    () =>
      overview.kind === "loaded" && overview.value.available
        ? overview.value.databases.flatMap((d) =>
            d.tables.map((t) => ({ ...t, schema: `${d.name}__${t.schema}` })),
          )
        : undefined,
    [overview],
  );

  // Opens the saved query in the address: its SQL goes in the editor, and its result is shown as
  // it was saved.
  useEffect(() => {
    if (!queryId || asked.current === queryId) return undefined;
    asked.current = queryId;
    let done = false;
    fetchSavedQuery(queryId).then(
      (query) => {
        done = true;
        if (asked.current !== query.id) return;
        setOpened(query);
        setSql(query.sql);
        const { display: shown } = query;
        setView(shown.type);
        setChartKind(shown.type === "chart" ? shown.kind : DEFAULT_CHART_KIND);
        runOnOpen.current = query.id;
      },
      (error: unknown) => {
        done = true;
        if (asked.current === queryId) setOpenError({ id: queryId, message: describeError(error) });
      },
    );
    return () => {
      // Asked again if the page's still there, as when React runs effects twice in development.
      if (!done) asked.current = undefined;
    };
  }, [queryId]);

  // Drops what's running, so its answers aren't shown; the queries run on to their end.
  const drop = () => {
    current.current = undefined;
    page.current = undefined;
    setPaging({ kind: "idle" });
  };

  // Runs `text`, the SQL as written unless given.
  const start = (text = sql) => {
    if (!on || !text.trim() || text === functionSql || current.current) return;
    // The next page of the last result won't be wanted once this one's in.
    page.current = undefined;
    setPaging({ kind: "idle" });
    asks.current += 1;
    const id = asks.current;
    current.current = id;
    setStatus("idle");
    const slow = setTimeout(() => {
      if (current.current === id) setStatus("running");
    }, SLOW_MS);
    const settle = (answer: Answer) => {
      clearTimeout(slow);
      if (current.current !== id) return;
      current.current = undefined;
      runs.current += 1;
      setOutcome({ answer, on, sql: text, n: runs.current });
      setStatus("idle");
    };
    runOn(on, text).then(
      (result) => {
        settle({ kind: "done", result });
      },
      (error: unknown) => {
        settle({ kind: "failed", message: describeError(error) });
      },
    );
  };

  const display = displayOf(view, chartKind);
  // Saves the SQL, where it runs and how the result is shown over the open saved query.
  const saveChanges = () => {
    if (!savedQuery || !on) return;
    setSaving({ kind: "saving" });
    updateSavedQuery(savedQuery.id, { sql, ...placeFor(on), display }).then(
      (saved) => {
        setOpened(saved);
        saves.current += 1;
        setSaving({ kind: "saved", n: saves.current });
      },
      (error: unknown) => {
        setSaving({ kind: "failed", message: describeError(error) });
      },
    );
  };
  // Saves a new name or description for the open saved query, shown at once and put back if it
  // fails. Only that field is sent, so the SQL being changed in the editor isn't saved with it.
  const saveDetails = (changes: { name: string } | { description: string }) => {
    if (!savedQuery) return;
    const before = savedQuery;
    setOpened(
      "name" in changes
        ? { ...savedQuery, name: changes.name }
        : { ...savedQuery, description: changes.description || null },
    );
    setDetailsError(null);
    // Unless another saved query has been opened since.
    const keep = (next: SavedQuery) => {
      setOpened((open) => (open?.id === next.id ? next : open));
    };
    updateSavedQuery(savedQuery.id, changes).then(keep, (error: unknown) => {
      keep(before);
      setDetailsError({
        id: before.id,
        message: `Couldn't save the query: ${describeError(error)}`,
      });
    });
  };
  const unsaved =
    !savedQuery ||
    sql.trim() !== savedQuery.sql ||
    placeOf(savedQuery) !== on ||
    !sameDisplay(display, savedQuery.display);
  // Where the open saved query runs, unless its database was deleted or is hidden: it's saved
  // over only there, so its history's SQL is all for the same database.
  const savedPlace = savedQuery && placeOf(savedQuery);
  const elsewhere = savedPlace !== undefined && savedPlace !== on;

  // The latest `start`, for the effect below, which runs once rather than on every render.
  const startLatest = useRef(start);
  useEffect(() => {
    startLatest.current = start;
  });
  // Runs the saved query just opened, once its database, or Multi-database, is picked; it isn't
  // when it has no database the person can explore.
  useEffect(() => {
    if (!savedQuery || runOnOpen.current !== savedQuery.id) return;
    // Only where it runs, not on the first database, picked when its own is gone.
    if (!on || placeOf(savedQuery) !== on) return;
    runOnOpen.current = undefined;
    startLatest.current(savedQuery.sql);
  }, [savedQuery, on]);

  // What was run on another database than the one picked now, as after going back, isn't shown.
  const shown = outcome && outcome.on === on ? outcome : undefined;
  const answer = shown?.answer;
  // A table as a multi-database query writes it, for the hint when one doesn't exist.
  const multiExample = multiTables?.[0] && sqlTableName(multiTables[0]);

  // Reads the page after the rows shown, if there's one to read and nothing's reading it yet,
  // and adds its rows to theirs. One that failed is read again only when asked to.
  const loadMore = (retry = false) => {
    if (shown?.answer.kind !== "done" || page.current) return;
    if (paging.kind === "failed" && !retry) return;
    const { result } = shown.answer;
    if (!result.truncated || result.rows.length >= MAX_QUERY_ROWS) return;
    asks.current += 1;
    const id = asks.current;
    page.current = id;
    setPaging({ kind: "loading" });
    const { n } = shown;
    runOn(shown.on, shown.sql, result.rows.length).then(
      (next) => {
        if (page.current !== id) return;
        page.current = undefined;
        setPaging({ kind: "idle" });
        setOutcome((last) =>
          last?.n === n && last.answer.kind === "done"
            ? {
                ...last,
                answer: {
                  kind: "done",
                  result: {
                    ...last.answer.result,
                    rows: [...last.answer.result.rows, ...next.rows],
                    truncated: next.truncated,
                  },
                },
              }
            : last,
        );
      },
      (error: unknown) => {
        if (page.current !== id) return;
        page.current = undefined;
        setPaging({ kind: "failed", message: describeError(error) });
      },
    );
  };

  return (
    <div className="grid gap-4">
      {/* No heading in sight: the page is all data, and the header says where it is. */}
      <h1 className="sr-only">Explore</h1>

      {databases.kind === "loading" && <Loading />}
      {databases.kind === "failed" && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load databases: {databases.message}
        </p>
      )}
      {databases.kind === "loaded" && list.length === 0 && <NoDatabases isAdmin={isAdmin} />}

      {list.length > 0 && (
        <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
          {/* One column as wide as the aside, so a long table name is cut short, not widening it. */}
          <aside className="grid grid-cols-1 content-start gap-3">
            <DatabaseSelect
              databases={list}
              value={picked}
              onChange={(name) => {
                drop();
                // A saved query opened without its database isn't run on the one picked instead.
                runOnOpen.current = undefined;
                openings.current += 1;
                setFunctionError(undefined);
                setOutcome(undefined);
                setStatus("idle");
                navigate(explorePath(name, queryId));
              }}
            />

            {overview.kind === "loading" && <Loading />}
            {overview.kind === "failed" && (
              <p role="alert" className="animate-fade-in text-sm text-destructive">
                Couldn't list databases: {overview.message}
              </p>
            )}
            {overview.kind === "loaded" && !overview.value.available && (
              <p className="animate-fade-in text-sm text-muted-foreground">
                Multi-database queries are off: {overview.value.reason}
              </p>
            )}
            {overview.kind === "loaded" && overview.value.available && (
              <MultiDatabaseList
                overview={overview.value}
                onOpen={(listed, t) => {
                  openings.current += 1;
                  setFunctionError(undefined);
                  const text = `select * from ${sqlTableName({
                    ...t,
                    schema: `${listed.name}__${t.schema}`,
                  })}`;
                  setSql(text);
                  setView("table");
                  drop();
                  start(text);
                }}
                onDescribe={(listed, table) => {
                  setDescribed({ databaseId: listed.id, table });
                }}
              />
            )}

            {tables.kind === "loading" && <Loading />}
            {tables.kind === "failed" && (
              <p role="alert" className="animate-fade-in text-sm text-destructive">
                Couldn't list tables: {tables.message}
              </p>
            )}
            {tables.kind === "loaded" && database && (
              <TableList
                database={database.name}
                tables={tables.value.tables}
                functions={tables.value.functions}
                onOpen={(t) => {
                  openings.current += 1;
                  setFunctionError(undefined);
                  const text = `select * from ${sqlTableName(t)}`;
                  setSql(text);
                  // A table's rows are for reading, whatever the last result was switched to.
                  setView("table");
                  // What's still running was for other SQL, which isn't there any more.
                  drop();
                  start(text);
                }}
                onOpenFunction={(fn) => {
                  openings.current += 1;
                  const thisOpening = openings.current;
                  // A function has no rows to show, so neither the last result nor what's
                  // running for it is wanted.
                  drop();
                  setOutcome(undefined);
                  setStatus("idle");
                  setFunctionError(undefined);
                  fetchFunctionDefinition(database.id, fn).then(
                    (definition) => {
                      if (openings.current !== thisOpening) return;
                      setSql(definition);
                      setFunctionSql(definition);
                    },
                    (error: unknown) => {
                      if (openings.current === thisOpening) setFunctionError(describeError(error));
                    },
                  );
                }}
                onDescribe={(table) => {
                  setDescribed({ databaseId: database.id, table });
                }}
              />
            )}
            {described && (
              <TableStructureDialog
                databaseId={described.databaseId}
                table={described.table}
                onOpenChange={(open) => {
                  if (!open) setDescribed(undefined);
                }}
              />
            )}
          </aside>

          <div className="grid min-w-0 content-start gap-4">
            {openError?.id === queryId && (
              <p role="alert" className="animate-fade-in text-sm text-destructive">
                Couldn't open the saved query: {openError.message}
              </p>
            )}
            {savedQuery && (
              <div className="grid animate-fade-in gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="min-w-0 text-sm font-medium break-words">
                    {savedQuery.canEdit ? (
                      <InlineEdit
                        value={savedQuery.name}
                        label="Name"
                        required
                        maxLength={200}
                        onSave={(name) => {
                          saveDetails({ name });
                        }}
                      />
                    ) : (
                      savedQuery.name
                    )}
                  </h2>
                  <ScopeBadge scope={savedQuery.scope} />
                  {!savedQuery.canEdit && (
                    <span className="text-xs text-muted-foreground">
                      Only its owner or an editor can change it; save it as yours instead.
                    </span>
                  )}
                  {savedQuery.canEdit && elsewhere && (
                    <span className="animate-fade-in text-xs text-muted-foreground">
                      It's saved to run on{" "}
                      {savedQuery.fdw ? "every database" : (savedQuery.database?.name ?? "another")}
                      ; save it as a new query to run it here.
                    </span>
                  )}
                </div>
                {savedQuery.canEdit ? (
                  <div className="max-w-prose text-xs whitespace-pre-line text-muted-foreground">
                    <InlineEdit
                      value={savedQuery.description ?? ""}
                      label="Description"
                      placeholder="Add a description"
                      maxLength={2000}
                      onSave={(description) => {
                        saveDetails({ description });
                      }}
                    />
                  </div>
                ) : (
                  savedQuery.description && (
                    <p className="max-w-prose text-xs whitespace-pre-line text-muted-foreground">
                      {savedQuery.description}
                    </p>
                  )
                )}
                {detailsError?.id === savedQuery.id && (
                  <p role="alert" className="animate-fade-in text-xs text-destructive">
                    {detailsError.message}
                  </p>
                )}
              </div>
            )}
            {chosenName !== null && !database && (
              <p className="text-sm text-muted-foreground">
                There's no database called {chosenName} to explore.
              </p>
            )}
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                start();
              }}
            >
              <SqlEditor
                ref={editor}
                label="SQL"
                value={sql}
                onChange={setSql}
                onRun={start}
                tables={
                  multi ? multiTables : catalog.kind === "loaded" ? catalog.value.tables : undefined
                }
                // The databases' own functions aren't there for a multi-database query.
                functions={
                  !multi && catalog.kind === "loaded" ? catalog.value.functions : undefined
                }
                placeholder="select * from …, or choose a table"
              />
              <div className="flex flex-wrap items-center gap-2">
                <IconButton
                  label="Run"
                  icon={<PlayIcon />}
                  type="submit"
                  primary
                  disabled={!on || !sql.trim() || sql === functionSql || status === "running"}
                />
                {/* Starts over: no SQL, no result and no saved query open, with what's running
                    dropped. Not beside a saved query, only one that couldn't be opened. */}
                {(!queryId || openError?.id === queryId) && (
                  <IconButton
                    label="Clear"
                    icon={<EraserIcon />}
                    disabled={!sql && !shown && status === "idle" && !queryId}
                    onClick={() => {
                      drop();
                      setSql("");
                      openings.current += 1;
                      setFunctionError(undefined);
                      setOutcome(undefined);
                      setStatus("idle");
                      setSaving({ kind: "idle" });
                      runOnOpen.current = undefined;
                      if (queryId) navigate(explorePath(picked, null));
                      editor.current?.focus();
                    }}
                  />
                )}
                {/* Over the saved query open, when `user` can change it; else as a new one. */}
                {savedQuery?.canEdit ? (
                  <IconButton
                    label="Save"
                    icon={<SaveIcon />}
                    disabled={
                      !unsaved || !on || elsewhere || !sql.trim() || saving.kind === "saving"
                    }
                    onClick={saveChanges}
                  />
                ) : null}
                <IconButton
                  label={savedQuery ? "Save as…" : "Save…"}
                  icon={savedQuery ? <CopyPlusIcon /> : <SaveIcon />}
                  disabled={!on || !sql.trim()}
                  onClick={() => {
                    setSaveDialog(true);
                  }}
                />
                {savedQuery ? (
                  <IconButton
                    label="History"
                    icon={<HistoryIcon />}
                    onClick={() => {
                      setHistoryDialog(true);
                    }}
                  />
                ) : null}
                {savedQuery ? (
                  <IconButton
                    label="Alerts"
                    icon={<BellIcon />}
                    onClick={() => {
                      setAlertsDialog(true);
                    }}
                  />
                ) : null}
                {savedQuery?.canEdit ? (
                  <IconButton
                    label="Delete the saved query"
                    icon={<Trash2Icon />}
                    destructive
                    onClick={() => {
                      setDeleteDialog(true);
                    }}
                  />
                ) : null}
                {/* Keyed by what it says, so each change fades in; the hint as the page opens
                    fades in with the page. */}
                <span
                  key={status}
                  className={cn(
                    "flex items-center gap-2 text-xs text-muted-foreground",
                    (status !== "idle" || outcome) && "animate-fade-in",
                  )}
                >
                  {status === "running" && (
                    <>
                      <Spinner className="size-3.5" /> Running…
                    </>
                  )}
                  {status === "idle" && `${modifierKey()} Enter to execute`}
                </span>
                {saving.kind === "saving" && (
                  <span className="text-xs text-muted-foreground">Saving…</span>
                )}
                {/* Keyed apart from the result's size beside it, whose key counts runs. */}
                {saving.kind === "saved" && !unsaved && (
                  <span
                    key={`saved-${saving.n}`}
                    className="animate-fade-in text-xs text-muted-foreground"
                  >
                    Saved.
                  </span>
                )}
                {saving.kind === "failed" && (
                  <span role="alert" className="animate-fade-in text-xs text-destructive">
                    Couldn't save: {saving.message}
                  </span>
                )}
                {/* The result's size and how it's shown, at the right of the buttons to save room
                    above it. Keyed by the run, so each one's fades in with its rows. */}
                {answer?.kind === "done" && (
                  <div key={shown?.n} className="ml-auto flex animate-fade-in items-center gap-3">
                    <p className="text-xs text-muted-foreground">{describeResult(answer.result)}</p>
                    {answer.result.columns.length > 0 && (
                      <ViewToggle
                        value={view}
                        onChange={(next) => {
                          setView(next);
                          setSwitchedOn(shown?.n);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            </form>
            {saveDialog && on && (
              <SaveQueryDialog
                user={user}
                sql={sql}
                on={on}
                display={display}
                initialName={savedQuery ? `${savedQuery.name} copy` : ""}
                onOpenChange={setSaveDialog}
                onSaved={(saved) => {
                  // It's open already, so there's nothing to load.
                  asked.current = saved.id;
                  setOpened(saved);
                  saves.current += 1;
                  setSaving({ kind: "saved", n: saves.current });
                  navigate(explorePath(picked, saved.id));
                }}
              />
            )}

            {/* A restored SQL replaces what's in the editor, unsaved changes and all. */}
            {historyDialog && savedQuery && (
              <SavedQueryHistoryDialog
                user={user}
                query={savedQuery}
                onOpenChange={setHistoryDialog}
                onRestored={(saved) => {
                  if (saved.sql !== savedQuery.sql) {
                    setSql(saved.sql);
                    setSaving({ kind: "idle" });
                  }
                  setOpened(saved);
                }}
              />
            )}

            {alertsDialog && savedQuery && (
              <SavedQueryAlertsDialog
                user={user}
                query={savedQuery}
                onOpenChange={setAlertsDialog}
              />
            )}

            {/* Closes it, but keeps its SQL and result, to save again if that was a mistake. */}
            {deleteDialog && savedQuery && (
              <DeleteSavedQueryDialog
                query={savedQuery}
                onOpenChange={setDeleteDialog}
                onDeleted={() => {
                  setOpened(undefined);
                  setSaving({ kind: "idle" });
                  navigate(explorePath(picked, null));
                }}
              />
            )}

            <section aria-label="Result" className="grid min-w-0 content-start gap-3">
              {functionError !== undefined && (
                <p role="alert" className="animate-fade-in text-sm text-destructive">
                  Couldn't load the function: {functionError}
                </p>
              )}
              {answer?.kind === "failed" && (
                <div key={shown?.n} className="grid animate-fade-in gap-1">
                  <p role="alert" className="text-sm text-destructive">
                    Couldn't run the query: {answer.message}
                  </p>
                  {/* The mistake to expect just after switching from one database. */}
                  {multi && /relation ".*" does not exist/.test(answer.message) && (
                    <p className="text-sm text-muted-foreground">
                      In a multi-database query, write each table as{" "}
                      <code className="font-mono">database__schema.table</code>
                      {multiExample && (
                        <>
                          , like <code className="font-mono">{multiExample}</code>
                        </>
                      )}
                      .
                    </p>
                  )}
                </div>
              )}
              {answer?.kind === "done" && (
                <div key={shown?.n} className="grid min-w-0 animate-fade-in gap-3">
                  {answer.result.columns.length > 0 && (
                    <div
                      key={view}
                      className={cn("grid min-w-0", switchedOn === shown?.n && "animate-fade-in")}
                    >
                      {view === "chart" ? (
                        <ResultChart
                          data={answer.result}
                          kind={chartKind}
                          onKindChange={setChartKind}
                          more={
                            answer.result.truncated && answer.result.rows.length < MAX_QUERY_ROWS
                          }
                        />
                      ) : view === "number" ? (
                        <ResultNumber data={answer.result} />
                      ) : (
                        <RowsGrid
                          data={answer.result}
                          label="Result"
                          sql={sql}
                          onNearEnd={() => {
                            loadMore();
                          }}
                          onCopy={readyForPaste}
                        />
                      )}
                    </div>
                  )}
                  {paging.kind === "loading" && (
                    <p className="flex animate-fade-in items-center gap-2 text-xs text-muted-foreground">
                      <Spinner className="size-3.5" /> Loading more rows…
                    </p>
                  )}
                  {paging.kind === "failed" && (
                    <div className="flex animate-fade-in flex-wrap items-center gap-3">
                      <p role="alert" className="text-sm text-destructive">
                        Couldn't load more rows: {paging.message}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          loadMore(true);
                        }}
                      >
                        Try again
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
