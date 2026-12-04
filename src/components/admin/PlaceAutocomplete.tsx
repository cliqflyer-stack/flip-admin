import React, { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, MapPin, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  fetchPlaceDetails,
  searchPlaces,
  type PlaceDetails,
  type PlaceSuggestion,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";

const MIN_QUERY_LENGTH = 3;
const DEBOUNCE_MS = 300;

interface PlaceAutocompleteProps {
  /** Results are biased toward this point (usually the current pin). */
  near?: { lat: number; lng: number } | null | undefined;
  onSelect: (place: PlaceDetails) => void;
  className?: string | undefined;
}

function newSessionToken(): string {
  return crypto.randomUUID();
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/**
 * Store-location search backed by Google Places (through our API). Typing shows suggestions;
 * picking one loads the place and hands its coordinates and address parts to `onSelect`.
 */
export function PlaceAutocomplete({ near, onSelect, className }: PlaceAutocompleteProps) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selecting, setSelecting] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  // One token per search session (typing → selection) so Google bills it as one session.
  const sessionToken = useRef(newSessionToken());
  const containerRef = useRef<HTMLDivElement>(null);

  const term = useDebounced(query.trim(), DEBOUNCE_MS);
  const enabled = open && term.length >= MIN_QUERY_LENGTH;
  // Bias is read when a search runs; it is not part of the key so moving the pin
  // does not refire the last search.
  const nearRef = useRef(near);
  nearRef.current = near;

  const { data, isFetching, error } = useQuery({
    queryKey: ["places", "autocomplete", term],
    queryFn: ({ signal }) => searchPlaces(term, sessionToken.current, nearRef.current, signal),
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const suggestions = enabled ? (data ?? []) : [];

  useEffect(() => setActiveIndex(-1), [term]);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  async function choose(s: PlaceSuggestion) {
    setSelecting(true);
    setSelectError(null);
    try {
      const place = await fetchPlaceDetails(s.placeId, sessionToken.current);
      onSelect(place);
      setQuery(s.description);
      setOpen(false);
    } catch (err) {
      setSelectError(err instanceof Error ? err.message : "Could not load that place");
    } finally {
      sessionToken.current = newSessionToken();
      setSelecting(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      // Never submit the surrounding store form from the search box.
      e.preventDefault();
      const pick = suggestions[activeIndex >= 0 ? activeIndex : 0];
      if (open && pick) void choose(pick);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const showPanel = open && term.length >= MIN_QUERY_LENGTH;
  const message = selectError
    ? selectError
    : error
      ? error instanceof Error
        ? error.message
        : "Place search failed"
      : !isFetching && data && suggestions.length === 0
        ? "No matching places"
        : null;

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="text"
        role="combobox"
        aria-label="Search store location"
        aria-autocomplete="list"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off"
        placeholder="Search a store or address, e.g. Walmart Markham"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelectError(null);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        disabled={selecting}
        className="h-10 pl-9 pr-9"
      />
      {(isFetching || selecting) && (
        <Loader2
          aria-label="Searching"
          className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
        />
      )}

      {showPanel && (suggestions.length > 0 || message) && (
        <div className="absolute z-[500] mt-1 w-full overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md">
          {suggestions.length > 0 && (
            <ul
              id={listId}
              role="listbox"
              aria-label="Place suggestions"
              className="max-h-72 overflow-y-auto py-1"
            >
              {suggestions.map((s, i) => (
                <li
                  key={s.placeId}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => void choose(s)}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-start gap-2 px-3 py-2 text-sm",
                    i === activeIndex && "bg-accent text-accent-foreground",
                  )}
                >
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.primaryText}</span>
                    {s.secondaryText && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {s.secondaryText}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {message && (
            <p
              role="status"
              className={cn(
                "px-3 py-2 text-sm",
                error || selectError ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {message}
            </p>
          )}
          <p className="border-t px-3 py-1 text-right text-[10px] text-muted-foreground">
            Powered by Google
          </p>
        </div>
      )}
    </div>
  );
}
