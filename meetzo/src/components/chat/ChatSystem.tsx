"use client";

import { motion } from "framer-motion";
import { ArrowRight, Clock3, MessageSquare, ShieldCheck, SlidersHorizontal, TimerReset, Video } from "lucide-react";
import Link from "next/link";

const modes = [
  {
    href: "/chat/text",
    title: "Text chat",
    body: "Enter the account-backed text lane with live duration, wait time, message counts, next-match control, and reporting.",
    icon: MessageSquare,
  },
  {
    href: "/chat/video",
    title: "Video chat",
    body: "Open the camera-first lane with call duration, queue wait, mic, camera, quality, skip, end, and report controls.",
    icon: Video,
  },
] as const;

const controls = [
  { label: "Signed-in access", icon: ShieldCheck },
  { label: "Verified or pending lanes", icon: SlidersHorizontal },
  { label: "Session duration visible", icon: Clock3 },
] as const;

const ecosystem = [
  {
    title: "Match routing",
    body: "Text and video stay in separate queues, with verified users matched to verified users and pending users matched to pending users.",
    icon: SlidersHorizontal,
  },
  {
    title: "Session telemetry",
    body: "Each live chat now shows queue wait, active chat time, message count, and a last-session summary after the match ends.",
    icon: TimerReset,
  },
  {
    title: "Safety handoff",
    body: "Reports carry mode, lane, room, duration, wait time, and recent text context where available.",
    icon: ShieldCheck,
  },
] as const;

export default function ChatSystem() {
  return (
    <section className="w-full">
      <div className="space-y-5">
        <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-primary">Chat hub</p>
            <h1 className="mt-2 font-heading text-2xl font-semibold text-foreground">Choose how you want to connect.</h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-muted">
              Meetzo routes text and video through separate product surfaces so each mode can keep the right controls visible.
            </p>
          </div>
          <Link
            href="/account"
            className="focus-ring inline-flex items-center justify-center gap-2 rounded-md border border-border bg-background px-4 py-3 text-sm font-semibold text-foreground transition hover:border-primary/35"
          >
            Account
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {modes.map((mode, index) => {
            const Icon = mode.icon;
            return (
              <motion.div
                key={mode.href}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.06 }}
              >
                <Link
                  href={mode.href}
                  className="group flex h-full flex-col rounded-lg border border-border bg-background p-5 transition hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-[0_16px_36px_rgba(20,32,38,0.08)]"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-md bg-surface-2 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-5 text-xl font-semibold text-foreground">{mode.title}</h2>
                  <p className="mt-3 flex-1 text-sm leading-7 text-muted">{mode.body}</p>
                  <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary">
                    Launch
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </motion.div>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {controls.map((control) => {
            const Icon = control.icon;
            return (
              <div key={control.label} className="flex items-center gap-3 rounded-md border border-border bg-surface-2 px-3 py-3 text-sm font-medium text-muted">
                <Icon className="h-4 w-4 text-primary" />
                {control.label}
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {ecosystem.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="rounded-lg border border-border bg-background p-5 shadow-sm">
                <div className="flex h-10 w-10 items-center justify-center rounded-md bg-surface-2 text-primary">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-foreground">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{item.body}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
