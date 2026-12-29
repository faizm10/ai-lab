"use client";
import { useEffect, useId, useState } from "react";
import { Glyph } from "./icons";
import { api, type Hit } from "./api";

export function PlaceInput({
  label,
  value,
  onPick,
  placeholder,
  mapSearch = false,
  onSearchFocus,
}: {
  label: string;
  value: Hit | null;
  onPick(h: Hit | null): void;
  placeholder: string;
  mapSearch?: boolean;
  onSearchFocus?(): void;
}) {
  const id = useId();
  useEffect(() => {
    if (!mapSearch) return;
    const focus = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest("input,textarea,[contenteditable]")) return;
      event.preventDefault();
      document.getElementById(id)?.focus();
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, [mapSearch,id]);
  const [text, setText] = useState(value?.label ?? "");
  const [res, setRes] = useState<{ q: string; hits: Hit[] }>({ q: "", hits: [] });
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const q = text.trim();
  useEffect(() => {
    if (q.length < 2 || value) return;
    let current = true;
    const t = setTimeout(() => {
      api<Hit[]>(`search?q=${encodeURIComponent(q)}`)
        .then((hits) => {
          if (current) {
            setRes({ q, hits });
            setFailed("");
          }
        })
        .catch(() => {
          if (current) setFailed(q);
        });
    }, 140);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [q, value]);
  const hits = open && !value && q.length >= 2 && res.q === q ? res.hits : [];
  const pick = (h: Hit) => {
    onPick(h);
    setText(h.label);
    setOpen(false);
  };
  return (
    <div
      className={
        mapSearch
          ? "map-search glass"
          : "relative rounded-2xl py-2.5 pr-3 pl-11 focus-within:bg-wash focus-within:shadow-[inset_0_0_0_2px_var(--you)]"
      }
    >
      {mapSearch && <Glyph i="search" size={20} />}
      <label htmlFor={id} className={mapSearch ? "sr-only" : "block text-xs text-soft"}>
        {label}
      </label>
      <input
        id={id}
        className="w-full bg-transparent text-base font-semibold text-ink outline-none! placeholder:font-normal placeholder:text-faint"
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={`${id}-l`}
        aria-activedescendant={hits.length ? `${id}-${at}` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          onPick(null);
          setOpen(true);
          setAt(0);
        }}
        onFocus={() => {
          setOpen(true);
          onSearchFocus?.();
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (!hits.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((at + 1) % hits.length);
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((at + hits.length - 1) % hits.length);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            pick(hits[at]);
          }
        }}
      />
      {mapSearch && !text && <kbd aria-hidden>/</kbd>}
      {mapSearch && text && (
        <button
          aria-label="Clear search"
          onClick={() => {
            setText("");
            onPick(null);
            setOpen(false);
            document.getElementById(id)?.focus();
          }}
        >
          <Glyph i="close" size={15} />
        </button>
      )}
      {hits.length > 0 && (
        <ul
          id={`${id}-l`}
          role="listbox"
          className="absolute left-0 z-30 mt-2 max-h-72 w-full overflow-auto rounded-xl border border-line bg-solid py-1 shadow-lg"
        >
          {hits.map((h, i) => (
            <li
              key={h.label + i}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(h);
              }}
              onMouseEnter={() => setAt(i)}
              className={`flex cursor-pointer justify-between gap-3 px-3 py-2 text-[15px] ${i === at ? "bg-wash" : ""}`}
            >
              <span>{h.label}</span>
              <span className="shrink-0 text-xs text-soft">{h.kind === "major" ? "intersection" : h.kind}</span>
            </li>
          ))}
        </ul>
      )}
      {open && failed && failed === q && (
        <p role="alert" className="mt-1 text-sm text-soft">
          Search is unavailable. Try again in a moment.
        </p>
      )}
      {open && failed !== q && q.length >= 3 && !value && res.q === q && !res.hits.length && (
        <p className="mt-1 text-sm text-soft">
          No match in Toronto. Try an intersection such as King and Bathurst.
        </p>
      )}
    </div>
  );
}
