import type { Folder, FolderKind, Me, QueryScope } from "@pg_select1/shared";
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
import { FormError } from "@/databases/DatabaseForm";
import { describeError } from "@/lib/api";
import { cn } from "@/lib/utils";

import { createFolder, deleteFolder, updateFolder } from "./api";
import type { Destination } from "./tree";

// How each kind of folder names what it holds.
const holds: Record<FolderKind, string> = {
  query: "queries",
  dashboard: "dashboards",
  alert: "alerts",
};

// What each scope means for a folder, to pick one by.
const scopeChoices: { scope: QueryScope; title: string; description: string }[] = [
  { scope: "private", title: "Private", description: "Only you see it and what's in it." },
  {
    scope: "public",
    title: "Public",
    description: "Everyone signed in sees it, and editors and admins can change it.",
  },
];

// A form's busy state and error, and a submit that shows why `run` failed. `run` closes its dialog
// itself once it's done.
function useSubmit(run: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: SubmitEvent | MouseEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (failure) {
      setError(describeError(failure));
      setBusy(false);
    }
  };
  return { error, busy, submit };
}

function NameField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Name</Label>
      <Input
        id={id}
        required
        autoComplete="off"
        maxLength={200}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </div>
  );
}

/**
 * Makes a folder of saved queries, dashboards or alerts, as `kind` says, then hands it to `onCreated`
 * and closes. In `parent` it takes the parent's scope; at the top, who sees it has to be picked,
 * since it can't be changed afterwards, and a viewer can pick only private.
 */
export function NewFolderDialog({
  user,
  kind,
  parent,
  onOpenChange,
  onCreated,
}: {
  user: Me;
  kind: FolderKind;
  parent?: Folder;
  onOpenChange: (open: boolean) => void;
  onCreated: (folder: Folder) => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [scope, setScope] = useState<QueryScope | null>(parent?.scope ?? null);
  const canShare = user.role !== "viewer";
  const { error, busy, submit } = useSubmit(async () => {
    if (!scope) return;
    onCreated(await createFolder({ name, kind, scope, parentId: parent?.id ?? null }));
    onOpenChange(false);
  });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{parent ? `New folder in ${parent.name}` : "New folder"}</DialogTitle>
          <DialogDescription>
            {parent
              ? `For ${holds[kind]}, ${parent.scope === "public" ? "shared with everyone" : "yours alone"} like ${parent.name}.`
              : `For ${holds[kind]}. Who sees it can't be changed once it's made.`}
          </DialogDescription>
        </DialogHeader>
        <form
          aria-label="New folder"
          className="grid gap-4"
          onSubmit={(event) => void submit(event)}
        >
          <NameField id={`${id}-name`} value={name} onChange={setName} />
          {!parent && (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm leading-none font-medium">Who sees it</legend>
              {scopeChoices.map((choice) => {
                const disabled = choice.scope === "public" && !canShare;
                const inputId = `${id}-scope-${choice.scope}`;
                return (
                  // The label stretches over the whole card, so a click anywhere on it picks it.
                  <div
                    key={choice.scope}
                    className={cn(
                      "relative flex items-start gap-3 rounded-lg border p-3 transition-colors has-checked:border-foreground",
                      disabled ? "opacity-50" : "hover:bg-muted/50",
                    )}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={`${id}-scope`}
                      aria-describedby={`${inputId}-description`}
                      className="mt-0.5 accent-foreground"
                      checked={scope === choice.scope}
                      disabled={disabled}
                      onChange={() => {
                        setScope(choice.scope);
                      }}
                    />
                    <div className="grid gap-1">
                      <label
                        htmlFor={inputId}
                        className={cn(
                          "text-sm font-medium after:absolute after:inset-0",
                          !disabled && "cursor-pointer",
                        )}
                      >
                        {choice.title}
                      </label>
                      <p id={`${inputId}-description`} className="text-xs text-muted-foreground">
                        {disabled
                          ? "Only editors and admins can make folders for everyone."
                          : choice.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </fieldset>
          )}
          <FormError message={error} />
          <div className="flex justify-end">
            <Button type="submit" disabled={busy || !scope}>
              {busy ? "Making…" : "Make folder"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Renames a folder, then hands it to `onSaved` and closes. */
export function RenameFolderDialog({
  folder,
  onOpenChange,
  onSaved,
}: {
  folder: Folder;
  onOpenChange: (open: boolean) => void;
  onSaved: (folder: Folder) => void;
}) {
  const id = useId();
  const [name, setName] = useState(folder.name);
  const { error, busy, submit } = useSubmit(async () => {
    onSaved(await updateFolder(folder.id, { name }));
    onOpenChange(false);
  });
  const title = `Rename ${folder.name}`;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>What's in it stays in it.</DialogDescription>
        </DialogHeader>
        <form aria-label={title} className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <NameField id={`${id}-name`} value={name} onChange={setName} />
          <FormError message={error} />
          <div className="flex justify-end">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// The value the top level is picked by, since a select's value can't be empty.
const TOP = "top";

/**
 * Moves a folder, a saved query, a dashboard or an alert, called `name`, into one of
 * `destinations`, all of its kind and scope, or to the top. It starts at where it is, `current`, and hands where it's
 * moved to `onMove`, which saves it, then closes.
 */
export function MoveDialog({
  name,
  current,
  destinations,
  onOpenChange,
  onMove,
}: {
  name: string;
  current: string | null;
  destinations: readonly Destination[];
  onOpenChange: (open: boolean) => void;
  onMove: (folderId: string | null) => Promise<void>;
}) {
  const id = useId();
  const [to, setTo] = useState(current ?? TOP);
  const { error, busy, submit } = useSubmit(async () => {
    await onMove(to === TOP ? null : to);
    onOpenChange(false);
  });
  const title = `Move ${name}`;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Into a folder of the same kind that sees the same people, or to the top.
          </DialogDescription>
        </DialogHeader>
        <form aria-label={title} className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-to`}>Folder</Label>
            <Select value={to} onValueChange={setTo}>
              <SelectTrigger id={`${id}-to`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {destinations.map((destination) => (
                  <SelectItem key={destination.id ?? TOP} value={destination.id ?? TOP}>
                    {destination.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <FormError message={error} />
          <div className="flex justify-end">
            <Button type="submit" disabled={busy || to === (current ?? TOP)}>
              {busy ? "Moving…" : "Move"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before deleting an empty folder, then hands its id to `onDeleted`. */
export function DeleteFolderDialog({
  folder,
  onOpenChange,
  onDeleted,
}: {
  folder: Folder;
  onOpenChange: (open: boolean) => void;
  onDeleted: (id: string) => void;
}) {
  // Keep the dialog open until the API answers, to show an error if it refuses.
  const { error, busy, submit } = useSubmit(async () => {
    await deleteFolder(folder.id);
    onDeleted(folder.id);
    onOpenChange(false);
  });

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {folder.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It's empty, so nothing else goes with it
            {folder.scope === "public" ? ", but it's gone for everyone" : ""}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FormError message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            disabled={busy}
            onClick={(event) => void submit(event)}
          >
            {busy ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
