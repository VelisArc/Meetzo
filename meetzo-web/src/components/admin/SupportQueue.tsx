"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/database";
import { TicketActions } from "./TicketActions";

type Ticket = { id: string; uid: string; subject: string; category: string; status: string; priority: string; updated_at: string };

export function SupportQueue({ busy, onSubmit }: {
  busy: boolean;
  onSubmit: (id: string, message: string, status: string) => Promise<void>;
}) {
  const queue = useInfiniteQuery({
    queryKey: ["admin-support-queue"],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const response = await apiFetch(`/api/admin/ecosystem/trust?ticketQueue=1&offset=${pageParam}`, { cache: "no-store" });
      const data = await response.json() as { tickets: Ticket[]; nextOffset: number | null; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not load support queue.");
      return data;
    },
    getNextPageParam: (page) => page.nextOffset ?? undefined,
  });
  const tickets = Array.from(new Map((queue.data?.pages.flatMap((page) => page.tickets) || []).map((ticket) => [ticket.id, ticket])).values());
  return <div className="space-y-2">
    {queue.isLoading && <p className="text-xs text-primary-muted">Loading support queue…</p>}
    {queue.error && <p role="alert" className="text-xs text-red-700">{queue.error.message}</p>}
    {!queue.isLoading && !queue.error && tickets.length === 0 && <p className="text-xs text-primary-muted">No open tickets.</p>}
    {tickets.map((ticket) => <div key={ticket.id} className="rounded-xl border border-border bg-surface-muted/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{ticket.subject}</span>
        <span className="text-[11px] text-primary-muted">{ticket.priority}</span>
      </div>
      <p className="mt-1 text-[11px] text-primary-muted">{ticket.category} · {ticket.status}</p>
      <TicketActions id={ticket.id} busy={busy} onSubmit={(message, status) => onSubmit(ticket.id, message, status)} />
    </div>)}
    {queue.hasNextPage && <button disabled={queue.isFetchingNextPage} onClick={() => void queue.fetchNextPage()}
      className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">Load more tickets</button>}
    {queue.error && <button onClick={() => void queue.refetch()} className="text-xs underline">Retry</button>}
  </div>;
}
