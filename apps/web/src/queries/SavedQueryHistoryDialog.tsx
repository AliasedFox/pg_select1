import type { Me, SavedQuery, SavedQueryField, SavedQueryRevision } from "@pg_select1/shared";
import { RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { Loading } from "@/components/Loading";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SqlCode } from "@/editor/SqlCode";
import { describeError } from "@/lib/api";
import { avatarGradient } from "@/lib/avatar";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";

import { fetchSavedQueryRevisions, restoreSavedQueryRevision } from "./api";
import { ScopeBadge } from "./SavedQueryDialogs";

const FIELD_LABELS: Record<SavedQueryField, string> = {
  sql: "SQL",
  name: "Name",
  description: "Description",
  scope: "Sharing",
};

// The value a query has now for a field its history keeps.
function currentValue(query: SavedQuery, field: SavedQueryField): string | null {
  return query[field];
}

// Whether `user` can set `query`'s field back to `revision`'s value, as the API lets them: those
// who can change it, but only its owner changes who sees it, and a viewer can't share it.
function canRestore(query: SavedQuery, revision: SavedQueryRevision, user: Me): boolean {
  if (!query.canEdit || revision.value === currentValue(query, revision.field)) return false;
  if (revision.field !== "scope") return true;
  return query.owner?.id === user.id && (revision.value !== "public" || user.role !== "viewer");
}

// The value a revision kept, as the query shows it.
function RevisionValue({ revision }: { revision: SavedQueryRevision }) {
  const { field, value } = revision;
  if (field === "scope") return <ScopeBadge scope={value === "public" ? "public" : "private"} />;
  if (value === null) return <p className="text-sm text-muted-foreground italic">Removed</p>;
  if (field === "sql") {
    return <SqlCode sql={value} className="max-h-48 overflow-auto rounded-md bg-muted p-2" />;
  }
  return <p className="text-sm break-words whitespace-pre-wrap">{value}</p>;
}

/**
 * Shows a saved query's history, newest first: each value its SQL, name, description and who
 * sees it took, who saved it and when, the values it has now marked current. Those who can
 * change the query can restore an older value, which saves it again as a new revision on top and
 * hands the changed query to `onRestored`. Who sees it is restored only by its owner.
 */
export function SavedQueryHistoryDialog({
  user,
  query: initial,
  onOpenChange,
  onRestored,
}: {
  user: Me;
  query: SavedQuery;
  onOpenChange: (open: boolean) => void;
  onRestored: (query: SavedQuery) => void;
}) {
  const [query, setQuery] = useState(initial);
  // A new function after each restore, so the history is read again.
  const [load, setLoad] = useState(() => () => fetchSavedQueryRevisions(initial.id));
  const history = useLoaded(load);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The history read last, kept on screen while it's read again after a restore.
  const [shown, setShown] = useState<SavedQueryRevision[] | null>(null);
  // The revisions there as it opened, so only those a restore adds fade in.
  const [first, setFirst] = useState<Set<string> | null>(null);
  if (history.kind === "loaded" && shown !== history.value) {
    setShown(history.value);
    if (first === null) setFirst(new Set(history.value.map((r) => r.id)));
  }
  const revisions = history.kind === "loaded" ? history.value : shown;

  async function restore(revision: SavedQueryRevision) {
    setRestoring(revision.id);
    setError(null);
    try {
      const saved = await restoreSavedQueryRevision(query.id, revision.id);
      setQuery(saved);
      setLoad(() => () => fetchSavedQueryRevisions(saved.id));
      onRestored(saved);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setRestoring(null);
    }
  }

  // Each field's newest revision, which holds the value it has now.
  const latest = new Set<string>();
  if (revisions) {
    const seen = new Set<SavedQueryField>();
    for (const revision of revisions) {
      if (seen.has(revision.field)) continue;
      seen.add(revision.field);
      if (revision.value === currentValue(query, revision.field)) latest.add(revision.id);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>History of {query.name}</DialogTitle>
          <DialogDescription>
            Each change to its SQL, name, description and sharing, newest first. Restoring a value
            saves it again, on top.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="animate-fade-in text-sm text-destructive">
            Couldn't restore it: {error}
          </p>
        )}
        {!revisions && history.kind === "loading" && <Loading />}
        {history.kind === "failed" && (
          <p role="alert" className="animate-fade-in text-sm text-destructive">
            Couldn't load its history: {history.message}
          </p>
        )}
        {revisions?.length === 0 && (
          <p className="text-sm text-muted-foreground">No changes kept yet.</p>
        )}
        {revisions && revisions.length > 0 && (
          <ol aria-label="Revisions" className="-mx-1 grid max-h-[60vh] gap-1 overflow-y-auto px-1">
            {revisions.map((revision) => (
              <li
                key={revision.id}
                className={cn(
                  "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-b py-3 last:border-b-0",
                  first !== null && !first.has(revision.id) && "animate-fade-in",
                )}
              >
                <Avatar className="size-7">
                  <AvatarFallback
                    // A deleted user's has no colors, so its "?" is in the theme's.
                    style={
                      revision.user ? { backgroundImage: avatarGradient(revision.user.id) } : {}
                    }
                    className={cn("text-xs font-semibold", revision.user && "text-black")}
                  >
                    {revision.user?.name.trim().charAt(0).toUpperCase() ?? "?"}
                  </AvatarFallback>
                </Avatar>
                <div className="grid min-w-0 gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium">{FIELD_LABELS[revision.field]}</span>
                    {latest.has(revision.id) && <Badge variant="outline">current</Badge>}
                    <span className="text-muted-foreground">
                      {revision.user?.name ?? "A deleted user"} ·{" "}
                      <time dateTime={revision.createdAt}>
                        {new Date(revision.createdAt).toLocaleString(undefined, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </time>
                    </span>
                    {canRestore(query, revision, user) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="ml-auto"
                        disabled={restoring !== null}
                        onClick={() => void restore(revision)}
                      >
                        <RotateCcwIcon aria-hidden />
                        {restoring === revision.id ? "Restoring…" : "Restore"}
                      </Button>
                    )}
                  </div>
                  <RevisionValue revision={revision} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
