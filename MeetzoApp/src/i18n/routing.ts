import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: [
    "en",
    "hi",
    "es",
    "fr",
    "de",
    "pt",
    "it",
    "ru",
    "ar",
    "zh",
    "ja",
    "ko",
    "tr",
    "id",
    "vi",
    "th",
    "bn",
    "ta",
    "te",
    "ur",
  ],
  defaultLocale: "en",
  localePrefix: "always",
});
