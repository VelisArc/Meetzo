"use client";

import { useEffect } from "react";
import { saveLocale } from "@/lib/localePref";

// Static export renders a single <html lang="en"> in the root layout, which
// cannot read the [locale] segment. Keep the document language and direction
// in sync with the active locale so Arabic/Urdu get RTL and screen readers
// announce the right language. This also records the last locale so the next
// cold start (which always begins at "/") restores it.
const RTL_LOCALES = new Set(["ar", "ur"]);

export default function LocaleHtmlAttributes({ locale }: { locale: string }) {
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = RTL_LOCALES.has(locale) ? "rtl" : "ltr";
    saveLocale(locale);
  }, [locale]);

  return null;
}
