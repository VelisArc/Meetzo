"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { COUNTRY_DIALS, countryFlag, type CountryDial } from "@/lib/countryDialCodes";

interface CountryPhoneInputProps {
  id: string;
  country: CountryDial;
  nationalNumber: string;
  onCountryChange: (country: CountryDial) => void;
  onNationalNumberChange: (digits: string) => void;
  error?: string | null;
}

/**
 * Country-code + local mobile number, in the shape every hosted checkout
 * expects (dial code + national digits). The list is searchable because a
 * plain 250-entry <select> is unusable on a phone.
 */
export default function CountryPhoneInput({
  id,
  country,
  nationalNumber,
  onCountryChange,
  onNationalNumberChange,
  error,
}: CountryPhoneInputProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const frame = requestAnimationFrame(() => {
      searchRef.current?.focus();
      const list = listRef.current;
      const selected = selectedRef.current;
      if (list && selected) {
        list.scrollTop = Math.max(0, selected.offsetTop - list.clientHeight / 2 + selected.clientHeight / 2);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/^\+/, "");
    if (!needle) return COUNTRY_DIALS;
    return COUNTRY_DIALS.filter((entry) =>
      entry.name.toLowerCase().includes(needle) ||
      entry.iso2.includes(needle) ||
      entry.dialCode.startsWith(needle),
    );
  }, [query]);

  const describedBy = error ? `${id}-error` : `${id}-help`;

  return (
    <div ref={rootRef} className="relative">
      <div
        className={`flex overflow-hidden rounded-xl border bg-white transition-colors ${
          error ? "border-rose-400" : "border-slate-200 focus-within:border-primary"
        }`}
      >
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Country code: ${country.name} plus ${country.dialCode}`}
          onClick={() => setOpen((value) => !value)}
          className="flex shrink-0 items-center gap-1.5 border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-slate-100"
        >
          <span aria-hidden="true" className="text-base leading-none">
            {countryFlag(country.iso2)}
          </span>
          <span>+{country.dialCode}</span>
          <ChevronDown
            size={14}
            className={`text-primary/50 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={nationalNumber}
          onChange={(event) => onNationalNumberChange(event.target.value.replace(/\D/g, "").slice(0, 14))}
          placeholder={country.iso2 === "in" ? "98765 43210" : "Mobile number"}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          className="min-w-0 flex-1 px-3 py-2.5 text-sm text-primary outline-none"
        />
      </div>

      {open && (
        <>
          {/* Phones get a bottom sheet: the checkout dialog sits mid-screen and
              an anchored dropdown would fall off the bottom of the viewport. */}
          <div
            className="fixed inset-0 z-40 bg-slate-950/40 sm:hidden"
            onMouseDown={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="fixed inset-x-0 bottom-0 z-50 overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-0 sm:bottom-full sm:top-auto sm:z-30 sm:mb-1 sm:rounded-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:hidden">
              <span className="text-sm font-semibold text-primary">Select country</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close country picker"
                className="rounded-lg p-1 text-primary-muted hover:bg-primary/5"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
              <Search size={14} className="shrink-0 text-primary/40" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search country or code"
                aria-label="Search country code"
                className="min-w-0 flex-1 bg-transparent text-sm text-primary outline-none placeholder:text-primary/40"
              />
            </div>
            <ul
              ref={listRef}
              role="listbox"
              aria-label="Country code"
              className="max-h-[50dvh] overflow-y-auto py-1 sm:max-h-60"
            >
              {filtered.length === 0 && (
                <li className="px-3 py-3 text-xs text-primary-muted">No country found.</li>
              )}
              {filtered.map((entry) => {
                const selected = entry.iso2 === country.iso2;
                return (
                  <li key={entry.iso2} role="presentation">
                    <button
                      ref={selected ? selectedRef : undefined}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onCountryChange(entry);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors ${
                        selected ? "bg-primary/5 text-primary" : "text-primary hover:bg-slate-50"
                      }`}
                    >
                      <span aria-hidden="true" className="w-6 shrink-0 text-base leading-none">
                        {countryFlag(entry.iso2)}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                      <span className="shrink-0 text-xs text-primary-muted">+{entry.dialCode}</span>
                      {selected && <Check size={14} className="shrink-0 text-primary" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
