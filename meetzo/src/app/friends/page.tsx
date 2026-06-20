import { ArrowRight, MessageSquare, Users } from "lucide-react";
import Link from "next/link";

import FriendsList from "@/components/friends/FriendsList";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function FriendsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto grid max-w-7xl gap-6 px-4 pb-16 pt-28 sm:px-6 lg:grid-cols-[0.48fr_1fr] lg:pt-32">
        <FriendsList />
        <section className="rounded-lg border border-border bg-surface-1 p-6 shadow-[0_18px_50px_rgba(20,32,38,0.08)]">
          <div className="flex h-12 w-12 items-center justify-center rounded-md bg-surface-2 text-primary">
            <Users className="h-6 w-6" />
          </div>
          <h1 className="mt-6 font-heading text-3xl font-semibold text-foreground">Saved connections are being kept honest.</h1>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-muted">
            The old static list has been removed. Meetzo will show real saved contacts here only when the product has live
            contact storage and user controls connected.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/chat"
              className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:bg-[var(--primary-strong)]"
            >
              Open chat hub
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/chat/text"
              className="focus-ring inline-flex items-center justify-center gap-2 rounded-md border border-border bg-background px-5 py-3 text-sm font-semibold text-foreground transition hover:border-primary/35"
            >
              Text chat
              <MessageSquare className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
