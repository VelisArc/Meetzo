import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";
import enMessages from "../../messages/en.json";

// English is the canonical fallback: a key that a translation file has not
// caught up with yet renders the English copy instead of the raw
// "namespace.someKey" path in the UI.
type Messages = { [key: string]: unknown };

function lookupEnglish(namespace: string | undefined, key: string): string | null {
  const path = [namespace, key].filter(Boolean).join(".").split(".");
  let node: unknown = enMessages as unknown;
  for (const part of path) {
    if (!node || typeof node !== "object") return null;
    node = (node as Messages)[part];
  }
  return typeof node === "string" ? node : null;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;
  const messages = (await import(`../../messages/${locale}.json`)).default;

  return {
    locale,
    messages: {
      ...messages,
      accountSecurity: "accountSecurity" in messages ? messages.accountSecurity : enMessages.accountSecurity,
    },
    getMessageFallback({ namespace, key }) {
      return lookupEnglish(namespace, key) ?? [namespace, key].filter(Boolean).join(".");
    },
  };
});
