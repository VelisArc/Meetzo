"use client";

import { motion } from "framer-motion";
import { ArrowRight, MessageSquare, Video } from "lucide-react";
import Link from "next/link";

const modes = [
  {
    href: "/chat/text",
    title: "Text Chat",
    body: "Connect instantly through text with verified or pending users.",
    icon: MessageSquare,
  },
  {
    href: "/chat/video",
    title: "Video Chat",
    body: "Face-to-face conversations with HD quality and low latency.",
    icon: Video,
  },
] as const;

export default function ChatSystem() {
  return (
    <section className="w-full">
      <div className="space-y-6">
        <div className="flex flex-col gap-4 border-b border-slate-200/60 pb-6 dark:border-slate-800/60 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">Choose your chat mode</p>
            <h1 className="mt-2 font-heading text-2xl font-semibold text-slate-900 dark:text-white">Connect your way.</h1>
            <p className="mt-3 max-w-xl text-sm leading-7 text-slate-600 dark:text-slate-400">
              Meetzo offers two seamless ways to connect - text for quick conversations, video for face-to-face interactions.
            </p>
          </div>
          <Link
            href="/account"
            className="focus-ring inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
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
                  className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 transition-all hover:-translate-y-1 hover:border-emerald-300 hover:shadow-[0_20px_40px_rgba(16,185,129,0.12)] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-700"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h2 className="mt-5 text-xl font-semibold text-slate-900 dark:text-white">{mode.title}</h2>
                  <p className="mt-3 flex-1 text-sm leading-7 text-slate-600 dark:text-slate-400">{mode.body}</p>
                  <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                    Start chatting
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                  </span>
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
