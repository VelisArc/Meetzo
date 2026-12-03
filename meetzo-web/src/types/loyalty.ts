// Loyalty program types

export interface LoyaltyBalance {
  uid: string;
  points: number;
  tier: "bronze" | "silver" | "gold" | "platinum" | "diamond";
  tierProgress: number; // 0-100
  nextTierPoints: number;
  totalLifetimePoints: number;
  anniversaryStreak: number;
  monthlyEarnings: number;
  features: string[];
  nextTierName: string;
}

export interface PointTransaction {
  id: string;
  uid: string;
  amount: number;
  type: "daily_login" | "match" | "like_sent" | "like_received" | "super_like_sent" | "message_sent" | "referral" | "purchase" | "achievement" | "anniversary" | "bonus";
  description: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}