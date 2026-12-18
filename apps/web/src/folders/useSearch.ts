import type { Folder } from "@pg_select1/shared";
import { useEffect, useState } from "react";

import { type Entry, entriesOf, type Filed, foundEntriesOf } from "./tree";
import type { useFolders } from "./useFolders";

/** How long a search waits after the last key typed before it changes the list. */
export const SEARCH_DELAY_MS = 250;

/**
 * Keeps what a list of saved queries, dashboards or alerts is searched for, and lays the list out
 * by it. While nothing is, `entriesOf` lays out everything in `filing`'s folders, as they're open.
 * While something is, it lays out only the things with it in one of their texts, as `textsOf`
 * answers them, case aside, under the folders they're in, opened. A plain match, not a fuzzy one.
 * `search` is what's typed, and `keyword` what the list is searched for: it follows `search`
 * {@link SEARCH_DELAY_MS} after the last key, so the list changes once a word is typed, not at
 * every letter, but at once when the search is emptied. `searched` says whether it's changed since
 * the list loaded, so the list fades in each time it does, but not twice as the page loads.
 * Folders opened or closed with `toggle` during a search are only so until it changes, so the
 * folders open in the list stay as they were.
 */
export function useSearch(filing: ReturnType<typeof useFolders>): {
  search: string;
  setSearch: (search: string) => void;
  keyword: string;
  searched: boolean;
  entriesOf: <T extends Filed>(
    folders: readonly Folder[],
    items: readonly T[],
    textsOf: (item: T) => (string | null | undefined)[],
  ) => Entry<T>[];
  toggle: (id: string) => void;
} {
  const [search, setSearch] = useState("");
  const [keyword, setKeyword] = useState("");
  const [searched, setSearched] = useState(false);
  // The folders closed during this search.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const lower = keyword.toLowerCase();

  const apply = (next: string) => {
    setKeyword(next);
    setSearched(true);
    setClosed(new Set());
  };
  useEffect(() => {
    const next = search.trim();
    const timer =
      next === keyword
        ? undefined
        : setTimeout(() => {
            setKeyword(next);
            setSearched(true);
            setClosed(new Set());
          }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [search, keyword]);

  return {
    search,
    setSearch: (next) => {
      setSearch(next);
      if (!next.trim() && keyword) apply("");
    },
    keyword,
    searched,
    entriesOf: (folders, items, textsOf) =>
      lower
        ? foundEntriesOf(
            folders,
            items.filter((item) =>
              textsOf(item).some((text) => text?.toLowerCase().includes(lower)),
            ),
            closed,
          )
        : entriesOf(folders, items, filing.open, filing.opened),
    toggle: (id) => {
      if (!lower) {
        filing.toggle(id);
        return;
      }
      const next = new Set(closed);
      if (!next.delete(id)) next.add(id);
      setClosed(next);
    },
  };
}
