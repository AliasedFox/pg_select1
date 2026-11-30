import { type ReactNode, useState } from "react";

import { DRAWING_NAMES, DRAWINGS, type DrawingName } from "./drawings";

/**
 * A drawing of data, servers or alerts, picked at random each time it's shown, or the one `name`
 * names. Hidden from screen readers, since it's only decoration.
 */
export function Illustration({ name, className }: { name?: DrawingName; className?: string }) {
  const [picked] = useState(
    () => DRAWING_NAMES[Math.floor(Math.random() * DRAWING_NAMES.length)] ?? "servers",
  );
  const Drawing = DRAWINGS[name ?? picked];
  return <Drawing className={className} />;
}

/**
 * Lays out a page too narrow to fill the screen: its content in the left column, as wide as it
 * was alone, and a random drawing in the right, staying in view while it scrolls. Below the `lg`
 * breakpoint there's no room for the drawing, so only the content shows.
 */
export function IllustratedPage({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,36rem)_1fr]">
      <div className="grid min-w-0 content-start gap-6">{children}</div>
      <div className="hidden lg:block">
        <Illustration className="sticky top-24 mx-auto w-full max-w-md" />
      </div>
    </div>
  );
}
