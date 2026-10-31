"use client";

import { useEffect } from "react";

// Static export renders a single <html lang="en"> in the root layout, which
// cannot read the [locale] segment. Keep the document language and direction
// in sync with the active locale so Arabic/Urdu get RTL and screen readers
// announce the right language.
const RTL_LOCALES = new Set(["ar", "ur"]);

export default function LocaleHtmlAttributes({ locale }: { locale: string }) {
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = RTL_LOCALES.has(locale) ? "rtl" : "ltr";
  }, [locale]);

  return null;
}
