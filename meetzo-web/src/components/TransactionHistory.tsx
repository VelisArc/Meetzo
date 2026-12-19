"use client";

import { type PointTransaction } from "@/hooks/useLoyalty";
import { History, MessageCircle, Star, Gift, Calendar, Award } from "lucide-react";

interface TransactionHistoryProps {
  transactions?: PointTransaction[];
}

const TYPE_ICONS: Record<string, React.ElementType> = {
  daily_login: Calendar,
  match: Award,
  message_sent: MessageCircle,
  referral: Gift,
  gift_sent: Gift,
  gift_received: Gift,
  achievement: Award,
  anniversary: Calendar,
  purchase: Star,
};

const TYPE_LABELS: Record<string, string> = {
  daily_login: "Daily Login",
  match: "Match",
  message_sent: "Message",
  referral: "Referral",
  gift_sent: "Gift Sent",
  gift_received: "Gift Received",
  achievement: "Achievement",
  anniversary: "Anniversary",
  purchase: "Purchase",
};

export function TransactionHistory({ transactions = [] }: TransactionHistoryProps) {
  if (transactions.length === 0) {
    return (
      <div className="text-center py-8">
        <History className="h-12 w-12 text-gray-400 mx-auto mb-3" />
        <p className="text-gray-500 dark:text-gray-400">
          No transactions yet. Complete actions to earn points!
        </p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-gray-200 dark:divide-gray-700">
      {transactions.map((tx) => (
        <div key={tx.id} className="flex items-center justify-between py-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
              {(() => {
                const Icon = TYPE_ICONS[tx.type || "daily_login"];
                return Icon ? <Icon className="h-4 w-4 text-gray-600 dark:text-gray-300" /> : null;
              })()}
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {TYPE_LABELS[tx.type || "daily_login"] || tx.type}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {tx.description}
              </p>
              <p className="text-xs text-gray-400 dark:text-gray-500">
                {tx.createdAt ? new Date(tx.createdAt).toLocaleDateString() : "Recently"}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${tx.amount && tx.amount > 0 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"}`}>
              {tx.amount && tx.amount > 0 ? `+${tx.amount}` : tx.amount || 0} pts
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}