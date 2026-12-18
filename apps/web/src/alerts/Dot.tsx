import { cn } from "@/lib/utils";

/** A small round mark in front of an alert's state or an event, colored by `className`. */
export function Dot({ className }: { className: string }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", className)} />;
}
