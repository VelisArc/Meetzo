import { createElement, type ComponentProps } from "react";
import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

const navigation = createNavigation(routing);

const BaseLink = navigation.Link;

/**
 * Static export has no server to answer RSC payload requests, and Next 16
 * still prefetches the dynamic-segment fallback (`__next.$d$locale.__PAGE__.txt`)
 * for every link in view, which the Capacitor asset handler logs as a 404 on
 * every screen. Prefetch buys nothing for locally bundled pages, so the whole
 * app navigates without it.
 */
export function Link(props: ComponentProps<typeof BaseLink>) {
  return createElement(BaseLink, { prefetch: false, ...props });
}

export const { redirect, usePathname, useRouter, getPathname } = navigation;
