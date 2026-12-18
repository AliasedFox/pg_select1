import { SearchIcon, XIcon } from "lucide-react";
import { useRef } from "react";

import { Input } from "@/components/ui/input";

/**
 * A box to type what to search a list for, with a magnifier in it, named by `label` for screen
 * readers. Escape or its clear button, there while it has something in it, empties it.
 */
export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative w-48 sm:w-56">
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={input}
        type="search"
        aria-label={label}
        placeholder="Search"
        value={value}
        // Its own clear button, not the browser's, which is blue in Chrome.
        className="pr-8 pl-8 [&::-webkit-search-cancel-button]:appearance-none"
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onChange("");
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 animate-fade-in cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground [&_svg]:size-4"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <XIcon aria-hidden />
        </button>
      )}
    </div>
  );
}
