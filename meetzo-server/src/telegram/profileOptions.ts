// Subset of meetzo-web/src/types/profile.ts used by the Telegram engine.
// Keep this list in sync with the web profile form.

export const languageOptions = [
  "english", "hindi", "spanish", "french", "arabic", "bengali", "portuguese",
  "russian", "urdu", "indonesian", "german", "japanese", "swahili", "marathi",
  "telugu", "turkish", "tamil", "chinese", "italian", "korean", "vietnamese",
  "hausa", "thai", "persian", "filipino", "polish", "ukrainian", "punjabi",
  "kannada", "malayalam", "gujarati", "odia", "burmese", "sinhala", "nepali",
  "amharic", "finnish", "dutch", "greek", "czech", "swedish", "hungarian",
  "romanian", "bulgarian", "croatian", "slovak", "serbian", "danish", "norwegian",
  "other"
] as const;

export type LanguageOption = (typeof languageOptions)[number];
