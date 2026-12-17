import type { Database, TestConnectionResult } from "@pg_select1/shared";
import { MoreHorizontalIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Loading } from "@/components/Loading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { describeError } from "@/lib/api";

import { fetchDatabases, testDatabase, updateDatabase } from "./api";
import { DeleteDatabaseDialog, EditDatabaseDialog } from "./DatabaseDialogs";
import { DatabaseForm, TestResult } from "./DatabaseForm";

type State =
  | { kind: "loading" }
  | { kind: "loaded"; databases: Database[] }
  | { kind: "failed"; message: string };

// The one dialog open at a time. Adding isn't one: its form is under the list.
type Open =
  | { kind: "none" }
  | { kind: "edit"; database: Database }
  | { kind: "delete"; database: Database };

// The last test run from a row's menu, shown above the table.
type Tested =
  | { kind: "testing"; name: string }
  | { kind: "done"; name: string; result: TestConnectionResult };

/**
 * Lists every database for an admin, to change them, test them, make them visible to
 * everyone or hide them again, and delete them, with the form to add one under the list.
 */
export function DatabasesPage() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [open, setOpen] = useState<Open>({ kind: "none" });
  const [tested, setTested] = useState<Tested | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDatabases().then(
      (databases) => {
        if (!cancelled) setState({ kind: "loaded", databases });
      },
      (error: unknown) => {
        if (!cancelled) setState({ kind: "failed", message: describeError(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  function changeDatabases(change: (databases: Database[]) => Database[]) {
    setState((current) =>
      current.kind === "loaded"
        ? { kind: "loaded", databases: change(current.databases) }
        : current,
    );
  }

  function saved(database: Database) {
    changeDatabases((databases) =>
      [...databases.filter((d) => d.id !== database.id), database].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    );
  }

  async function test(database: Database) {
    setActionError(null);
    setTested({ kind: "testing", name: database.name });
    try {
      const result = await testDatabase(database.id);
      setTested({ kind: "done", name: database.name, result });
    } catch (error) {
      setTested(null);
      setActionError(describeError(error));
    }
  }

  async function toggleVisible(database: Database) {
    setActionError(null);
    try {
      saved(await updateDatabase(database.id, { visible: !database.visible }));
    } catch (error) {
      setActionError(describeError(error));
    }
  }

  const closeDialog = (nextOpen: boolean) => {
    if (!nextOpen) setOpen({ kind: "none" });
  };

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-lg font-semibold">Databases</h1>
        <p className="text-sm text-muted-foreground">
          The Postgres databases pg_select1 explores. A new one is hidden, for admins only, until
          you make it visible to everyone.
        </p>
      </div>

      {actionError && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          {actionError}
        </p>
      )}
      {tested?.kind === "testing" && (
        <p className="text-sm text-muted-foreground">Testing {tested.name}…</p>
      )}
      {tested?.kind === "done" && (
        <div className="flex animate-fade-in items-baseline gap-2">
          <span className="font-mono text-sm">{tested.name}</span>
          <TestResult result={tested.result} />
        </div>
      )}
      {state.kind === "loading" && <Loading />}
      {state.kind === "failed" && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load databases: {state.message}
        </p>
      )}
      {state.kind === "loaded" && state.databases.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No databases yet. Add the first one to explore below.
        </div>
      )}
      {state.kind === "loaded" && state.databases.length > 0 && (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>SSL</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.databases.map((database) => (
                <TableRow key={database.id}>
                  <TableCell className="font-mono font-medium">{database.name}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {database.username}@{database.host}:{database.port}/{database.dbname}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{database.sslMode}</TableCell>
                  <TableCell>
                    {database.visible ? (
                      <Badge variant="outline">
                        <span className="size-1.5 rounded-full bg-success" aria-hidden />
                        visible
                      </Badge>
                    ) : (
                      <Badge variant="secondary">hidden</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Actions for ${database.name}`}
                        >
                          <MoreHorizontalIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => {
                            setOpen({ kind: "edit", database });
                          }}
                        >
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void test(database)}>
                          Test connection
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void toggleVisible(database)}>
                          {database.visible ? "Hide" : "Make visible"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => {
                            setOpen({ kind: "delete", database });
                          }}
                        >
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <section aria-labelledby="add-database" className="mt-4 grid gap-4 rounded-lg border p-6">
        <div>
          <h2 id="add-database" className="font-semibold">
            Add a database
          </h2>
          <p className="text-sm text-muted-foreground">
            A Postgres database for pg_select1 to explore. Its password is encrypted, and nobody can
            see it again once it's saved.
          </p>
        </div>
        <DatabaseForm label="Add a database" onSaved={saved} />
      </section>

      {open.kind === "edit" && (
        <EditDatabaseDialog database={open.database} onOpenChange={closeDialog} onSaved={saved} />
      )}
      {open.kind === "delete" && (
        <DeleteDatabaseDialog
          database={open.database}
          onOpenChange={closeDialog}
          onDeleted={(id) => {
            changeDatabases((databases) => databases.filter((d) => d.id !== id));
          }}
        />
      )}
    </div>
  );
}
