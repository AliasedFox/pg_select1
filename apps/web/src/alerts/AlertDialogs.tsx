import {
  ALERT_INTERVAL_MINUTES,
  type Alert,
  type AlertCondition,
  type AlertIntervalMinutes,
  type Me,
  type QueryScope,
  type SavedQuery,
} from "@pg_select1/shared";
import { type MouseEvent, type SubmitEvent, useId, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { FormError } from "@/databases/DatabaseForm";
import { describeError } from "@/lib/api";
import type { Loaded } from "@/lib/loaded";

import { createAlert, deleteAlert, updateAlert } from "./api";
import { CONDITION_LABELS, INTERVAL_LABELS } from "./labels";

/** What {@link AlertForm} asks for: an alert's name, who sees it, its query and when it runs. */
export interface AlertFields {
  name: string;
  scope: QueryScope;
  savedQueryId: string;
  intervalMinutes: AlertIntervalMinutes;
  triggerWhen: AlertCondition;
}

/**
 * Asks for an alert's name, its query, how often it runs, when it triggers and who sees it, and
 * hands them to `onSubmit`, showing why when that throws. `canShare` is false for a viewer, and
 * without `showScope`, as for someone else's alert, who sees it isn't shown. A public alert runs
 * only a public query, so only those of `queries` are listed for one. With `query` instead, the
 * alert runs that one, so no other is asked for, and it's shared only when that query is
 * public. One `inFolder` leaves it when who sees it changes, which it says. With `onCancel`, a
 * Cancel button beside the submit one calls it.
 */
export function AlertForm({
  initial,
  queries,
  query,
  canShare,
  showScope,
  inFolder = false,
  label,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: AlertFields;
  queries?: Loaded<SavedQuery[]>;
  query?: SavedQuery;
  canShare: boolean;
  showScope: boolean;
  inFolder?: boolean;
  label: string;
  submitLabel: string;
  onSubmit: (fields: AlertFields) => Promise<void>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [fields, setFields] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const shared = fields.scope === "public";
  const all = query ? [query] : queries?.kind === "loaded" ? queries.value : [];
  const list = shared ? all.filter((q) => q.scope === "public") : all;
  // Its one query is private, so it can't be shared.
  const privateQuery = query?.scope === "private";

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!fields.savedQueryId) {
      setError("Pick a query");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(fields);
    } catch (failure) {
      setError(describeError(failure));
      setBusy(false);
    }
  }

  return (
    <form aria-label={label} className="grid gap-4" onSubmit={(event) => void submit(event)}>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input
          id={`${id}-name`}
          required
          autoComplete="off"
          maxLength={200}
          value={fields.name}
          onChange={(e) => {
            setFields({ ...fields, name: e.target.value });
          }}
        />
      </div>
      {queries && !query && (
        <div className="grid gap-2">
          <Label htmlFor={`${id}-query`}>Saved query</Label>
          <Select
            value={fields.savedQueryId}
            onValueChange={(savedQueryId) => {
              setFields({ ...fields, savedQueryId });
            }}
          >
            <SelectTrigger id={`${id}-query`} className="w-full">
              <SelectValue
                placeholder={queries.kind === "loading" ? "Loading…" : "Choose a query"}
              />
            </SelectTrigger>
            <SelectContent position="popper">
              {list.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {queries.kind === "loaded" && list.length === 0 && (
            <p className="animate-fade-in text-xs text-muted-foreground">
              {shared
                ? "No public saved queries yet. A public alert runs only a public query."
                : "No saved queries yet. Save one from the explorer first."}
            </p>
          )}
          {queries.kind === "failed" && <FormError message={queries.message} />}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-interval`}>Run</Label>
          <Select
            value={String(fields.intervalMinutes)}
            onValueChange={(value) => {
              const minutes = ALERT_INTERVAL_MINUTES.find((m) => String(m) === value);
              if (minutes) setFields({ ...fields, intervalMinutes: minutes });
            }}
          >
            <SelectTrigger id={`${id}-interval`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {ALERT_INTERVAL_MINUTES.map((minutes) => (
                <SelectItem key={minutes} value={String(minutes)}>
                  {INTERVAL_LABELS[minutes]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-condition`}>Trigger when it</Label>
          <Select
            value={fields.triggerWhen}
            onValueChange={(value) => {
              setFields({ ...fields, triggerWhen: value === "empty" ? "empty" : "rows" });
            }}
          >
            <SelectTrigger id={`${id}-condition`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {(["rows", "empty"] as const).map((condition) => (
                <SelectItem key={condition} value={condition}>
                  {CONDITION_LABELS[condition]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {showScope && (
        <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
          <div className="grid gap-1">
            <Label htmlFor={`${id}-scope`}>Share with everyone</Label>
            <p className="text-xs text-muted-foreground">
              {!canShare && !shared
                ? "Only editors and admins can share alerts with everyone."
                : privateQuery && !shared
                  ? "Only you see it. Only a public query's alert can be shared with everyone."
                  : shared
                    ? "Everyone signed in sees it and what it finds, and editors and admins can change it. It runs only a public query."
                    : "Only you see it."}
            </p>
            {inFolder && fields.scope !== initial.scope && (
              <p className="animate-fade-in text-xs text-muted-foreground">
                It moves out of its folder, to the top.
              </p>
            )}
          </div>
          <Switch
            id={`${id}-scope`}
            checked={shared}
            disabled={(!canShare || privateQuery) && !shared}
            onCheckedChange={(checked) => {
              const picked = all.find((q) => q.id === fields.savedQueryId);
              // A private query can't be a public alert's, so it's picked again.
              const keep = !checked || picked?.scope === "public";
              setFields({
                ...fields,
                scope: checked ? "public" : "private",
                savedQueryId: keep ? fields.savedQueryId : "",
              });
            }}
          />
        </div>
      )}
      <FormError message={error} />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Makes an alert, asking for its name, its saved query, how often it runs, when it triggers and
 * who sees it, then hands it to `onCreated` and closes.
 */
export function NewAlertDialog({
  user,
  queries,
  onOpenChange,
  onCreated,
}: {
  user: Me;
  queries: Loaded<SavedQuery[]>;
  onOpenChange: (open: boolean) => void;
  onCreated: (alert: Alert) => void;
}) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New alert</DialogTitle>
          <DialogDescription>
            Runs a saved query, read-only, and shows up in the activity when it triggers and when it
            resolves.
          </DialogDescription>
        </DialogHeader>
        <AlertForm
          initial={{
            name: "",
            scope: "private",
            savedQueryId: "",
            intervalMinutes: 15,
            triggerWhen: "rows",
          }}
          queries={queries}
          canShare={user.role !== "viewer"}
          showScope
          label="New alert"
          submitLabel="Create"
          onSubmit={async (fields) => {
            onCreated(await createAlert(fields));
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Changes an alert's name, query, how often it runs, when it triggers and, for its owner, who
 * sees it, then hands the changed alert to `onSaved` and closes.
 */
export function EditAlertDialog({
  user,
  alert,
  queries,
  onOpenChange,
  onSaved,
}: {
  user: Me;
  alert: Alert;
  queries: Loaded<SavedQuery[]>;
  onOpenChange: (open: boolean) => void;
  onSaved: (alert: Alert) => void;
}) {
  const title = `Edit ${alert.name}`;
  const isOwner = alert.owner?.id === user.id;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Changing its query or when it triggers starts it again, on the next check.
          </DialogDescription>
        </DialogHeader>
        <AlertForm
          initial={{
            name: alert.name,
            scope: alert.scope,
            savedQueryId: alert.savedQueryId,
            intervalMinutes: ALERT_INTERVAL_MINUTES.find((m) => m === alert.intervalMinutes) ?? 15,
            triggerWhen: alert.triggerWhen,
          }}
          queries={queries}
          canShare={user.role !== "viewer"}
          showScope={isOwner}
          inFolder={alert.folderId !== null}
          label={title}
          submitLabel="Save"
          onSubmit={async ({ scope, ...fields }) => {
            onSaved(await updateAlert(alert.id, { ...fields, ...(isOwner && { scope }) }));
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Asks before deleting an alert, then hands its id to `onDeleted`. */
export function DeleteAlertDialog({
  alert,
  onOpenChange,
  onDeleted,
}: {
  alert: Alert;
  onOpenChange: (open: boolean) => void;
  onDeleted: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onConfirm(event: MouseEvent) {
    // Keep the dialog open until the API answers, to show an error if it refuses.
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await deleteAlert(alert.id);
      onDeleted(alert.id);
      onOpenChange(false);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {alert.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {alert.scope === "public"
              ? "It's gone for everyone it's shared with, and so is its activity. Its saved query stays."
              : "Its activity goes with it. Its saved query stays."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FormError message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            disabled={busy}
            onClick={(event) => void onConfirm(event)}
          >
            {busy ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
