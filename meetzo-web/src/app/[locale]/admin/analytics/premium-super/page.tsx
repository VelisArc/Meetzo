"use client";

import { useCallback, useEffect, useState } from "react";
import {
  
  AlertCircle,
  BarChart3,
  Brain,
  CheckCircle,
  Filter,
  Heart,
  Percent,
  TrendingUp,
  UserPlus,
  Users,
  Zap,
  Crown,
  Star,
  Shield,
  Rocket as RocketIcon,
  Headphones,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { Btn, Chip, Panel, SkeletonPage, StatTile } from "@/components/admin/ui";

// Premium Super Features - NEW MODULE
// Advanced premium tier enhancements

interface PremiumFeature {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  usageCount: number;
  limit: number;
  unit: string;
  icon: React.ElementType;
}

interface PremiumUser {
  uid: string;
  email: string;
  plan: string;
  startDate: string;
  renewalDate: string;
  features: string[];
  status: "active" | "pending" | "expired" | "canceled";
}

interface PremiumAnalytics {
  activeSubscribers: number;
  conversionRate: number;
  arpu: number;
  churnRate: number;
  avgLifetimeValue: number;
}

function PremiumFeatureCard({ 
  feature, 
  onToggle 
}: { 
  feature: PremiumFeature; 
  onToggle: (enabled: boolean) => void;
}) {
  return (
    <Panel className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <h3 className="font-medium text-gray-900 mb-1 flex items-center">
            {feature.icon && <feature.icon className="h-5 w-5 mr-2 text-purple-500" />}
            {feature.name}
          </h3>
          <p className="text-sm text-gray-500 mb-2">{feature.description}</p>
          <div className="flex items-center gap-4 text-xs text-gray-400">
            <span>Usage: {feature.usageCount} / {feature.limit} {feature.unit}</span>
            <Chip label={feature.enabled ? "Enabled" : "Disabled"} variant={feature.enabled ? "success" : "outline"} />
          </div>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={feature.enabled}
            onChange={() => onToggle(!feature.enabled)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:.content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:h-5 after:w-5 after:rounded-full after:transition-all peer-checked:bg-blue-600"></div>
        </label>
      </div>
    </Panel>
  );
}

function PremiumUserCard({ user }: { user: PremiumUser }) {
  return (
    <Panel className="p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="bg-gradient-to-r from-purple-500 to-pink-500 rounded-full w-10 h-10 flex items-center justify-center">
            <Crown className="h-5 w-5 text-white" />
          </div>
          <div>
            <h3 className="font-medium">{user.email}</h3>
            <p className="text-xs text-gray-500">Plan: {user.plan} • Started: {new Date(user.startDate).toLocaleDateString()}</p>
          </div>
        </div>
        <Chip 
          label={user.status} 
          variant={user.status === "active" ? "success" : "outline"}
        />
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 mb-1">Features Access:</p>
        <div className="flex flex-wrap gap-1">
          {user.features.slice(0, 5).map((f, i) => (
            <Chip key={i} label={f} size="sm" />
          ))}
          {user.features.length > 5 && (
            <Chip label={`+${user.features.length - 5} more`} size="sm" />
          )}
        </div>
      </div>
    </Panel>
  );
}

export default function PremiumSuperFeaturesPage() {
  const [data, setData] = useState<PremiumAnalytics | null>(null);
  const [users, setUsers] = useState<PremiumUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "features" | "users">("overview");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockAnalytics: PremiumAnalytics = {
        activeSubscribers: 3421,
        conversionRate: 8.7,
        arpu: 9.99,
        churnRate: 4.2,
        avgLifetimeValue: 89.50,
      };

      const mockUsers: PremiumUser[] = [
        {
          uid: "uid_1",
          email: "user1@example.com",
          plan: "Premium Plus",
          startDate: "2024-01-15",
          renewalDate: "2024-02-15",
          features: ["Unlimited Likes", "Advanced Filters", "AI Suggestions", "No Ads", "Priority Support"],
          status: "active",
        },
        {
          uid: "uid_2",
          email: "user2@example.com",
          plan: "Premium Basic",
          startDate: "2024-01-20",
          renewalDate: "2024-02-20",
          features: ["More Likes", "See Who Liked Me", "Ad-Free Experience"],
          status: "active",
        },
      ];

      setData(mockAnalytics);
      setUsers(mockUsers);
    } catch (error) {
      console.error("Failed to fetch premium data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);
  useAdminRefreshSignal(fetchData);

  const premiumFeatures: PremiumFeature[] = [
    {
      id: "unlimited_likes",
      name: "Unlimited Likes",
      description: "Send unlimited likes without daily restrictions",
      enabled: true,
      usageCount: 12456,
      limit: 0,
      unit: "likes",
      icon: Heart,
    },
    {
      id: "advanced_filters",
      name: "Advanced Filters",
      description: "Filter by detailed preferences, habits, and interests",
      enabled: true,
      usageCount: 8923,
      limit: 0,
      unit: "filters",
      icon: Filter,
    },
    {
      id: "ai_suggestions",
      name: "AI Conversation Starter",
      description: "Get intelligent conversation suggestions during chats",
      enabled: true,
      usageCount: 5678,
      limit: 0,
      unit: "suggestions",
      icon: Brain,
    },
    {
      id: "read_receipts",
      name: "Read Receipts",
      description: "See when your messages are read",
      enabled: true,
      usageCount: 3456,
      limit: 0,
      unit: "receipts",
      icon: CheckCircle,
    },
    {
      id: "profile_boost",
      name: "Profile Boost",
      description: "Get 3x more visibility in search results for 24 hours",
      enabled: true,
      usageCount: 234,
      limit: 10,
      unit: "boosts",
      icon: RocketIcon,
    },
    {
      id: "incognito_mode",
      name: "Incognito Mode",
      description: "Browse profiles anonymously",
      enabled: false,
      usageCount: 0,
      limit: 0,
      unit: "mode",
      icon: Shield,
    },
    {
      id: "super_swipe",
      name: "Super Swipe",
      description: "Make your profile stand out with a premium swipe",
      enabled: true,
      usageCount: 567,
      limit: 5,
      unit: "swipes",
      icon: Zap,
    },
    {
      id: "priority_support",
      name: "Priority Support",
      description: "Get 24/7 dedicated customer support",
      enabled: true,
      usageCount: 1234,
      limit: 0,
      unit: "requests",
      icon: Headphones,
    },
  ];

  const handleToggleFeature = (id: string, enabled: boolean) => {
    console.log(`Toggling feature ${id} to ${enabled}`);
    // In a real implementation, this would call the API
  };

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center">
            <Crown className="h-6 w-6 mr-2 text-purple-500" />
            Premium Super Features
          </h1>
          <p className="text-gray-500">Advanced premium tier enhancements and user management</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-4">
          <button
            onClick={() => setActiveTab("overview")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "overview"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <BarChart3 className="h-4 w-4 mr-2 inline" />
            Overview
          </button>
          <button
            onClick={() => setActiveTab("features")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "features"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Star className="h-4 w-4 mr-2 inline" />
            Features
          </button>
          <button
            onClick={() => setActiveTab("users")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "users"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Users className="h-4 w-4 mr-2 inline" />
            Users
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "overview" && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <StatTile
              title="Active Subscribers"
              value={data.activeSubscribers.toString()}
              icon={Users}
            />
            <StatTile
              title="Conversion Rate"
              value={`${data.conversionRate}%`}
              icon={Percent}
            />
            <StatTile
              title="Avg Revenue/User"
              value={`$${data.arpu.toFixed(2)}`}
              icon={TrendingUp}
            />
            <StatTile
              title="Churn Rate"
              value={`${data.churnRate}%`}
              icon={AlertCircle}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Premium Tier Strategy</h3>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="font-medium mb-2">New Features Pipeline</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Incognito Mode - Anonymous browsing</li>
                  <li>• Profile Video - Add profile videos</li>
                  <li>• Advanced Analytics - Personal insights</li>
                  <li>• Super Likes - Make stands out matches</li>
                  <li>• Community Groups - Join interest-based groups</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium mb-2">Performance Stats</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• LTV: ${data.avgLifetimeValue.toFixed(2)}</li>
                  <li>• 6-month retention: 78%</li>
                  <li>• Free to Premium: 8.7% conversion</li>
                  <li>• Average subscription: 8.2 months</li>
                </ul>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {activeTab === "features" && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Manage Premium Features</h3>
          <p className="text-gray-500 mb-4">Toggle premium features and monitor usage</p>
          
          <div className="grid gap-4">
            {premiumFeatures.map((feature) => (
              <PremiumFeatureCard
                key={feature.id}
                feature={feature}
                onToggle={(enabled) => handleToggleFeature(feature.id, enabled)}
              />
            ))}
          </div>
        </div>
      )}

      {activeTab === "users" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Premium Users</h3>
            <Btn>
              <UserPlus className="h-4 w-4 mr-2" />
              Invite User
            </Btn>
          </div>
          
          <div className="grid gap-4">
            {users.map((user) => (
              <PremiumUserCard key={user.uid} user={user} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
