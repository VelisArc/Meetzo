"use client";

import { useCallback, useEffect, useState } from "react";
import {
  
  AlertCircle,
  BarChart3,
  Send,
  Tag,
  Bell,
  Settings,
  Check as CheckIcon,
  Clock as ClockIcon,
  TrendingUp as TrendingUpIcon,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  Panel,
  SkeletonPage,
  StatTile,
} from "@/components/admin/ui";

// Smart Notification Router - NEW MODULE
// Advanced notification preferences and delivery optimization

interface NotificationChannel {
  type: "push" | "email" | "telegram" | "sms";
  enabled: boolean;
  preferredTime?: string; // HH:MM format
  quietHours?: { start: string; end: string };
}

interface NotificationRule {
  id: string;
  name: string;
  eventType: string;
  channels: NotificationChannel[];
  priority: "high" | "medium" | "low";
  enabled: boolean;
  lastTriggered: string;
  deliveryCount: number;
  successCount: number;
}

interface NotificationAnalytics {
  totalSent: number;
  deliveryRate: number;
  openRate: number;
  conversionRate: number;
  bounceRate: number;
  spamRate: number;
  queueLength: number;
}

function NotificationRuleCard({ rule, onToggle }: { rule: NotificationRule; onToggle: (enabled: boolean) => void }) {
  return (
    <Panel className="p-4">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <h3 className="font-medium text-gray-900 mb-1">{rule.name}</h3>
          <p className="text-sm text-gray-500 mb-2">{rule.eventType}</p>
          <div className="flex items-center gap-2 mb-2">
            {rule.channels.map((channel) => (
              <Chip 
                key={channel.type}
                label={channel.type} 
                size="sm"
                variant={channel.enabled ? "success" : "outline"}
              />
            ))}
            <Chip 
              label={rule.priority} 
              size="sm"
              variant={rule.priority === "high" ? "danger" : rule.priority === "medium" ? "warning" : "outline"}
            />
          </div>
          <div className="text-xs text-gray-400">
            Delivered: {rule.deliveryCount} • Success: {rule.successCount}
          </div>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={rule.enabled}
            onChange={() => onToggle(!rule.enabled)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:.content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:h-5 after:w-5 after:rounded-full after:transition-all peer-checked:bg-blue-600"></div>
        </label>
      </div>
    </Panel>
  );
}

export default function NotificationCenterPage() {
  const [data, setData] = useState<NotificationAnalytics | null>(null);
  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"overview" | "rules" | "templates">("overview");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockAnalytics: NotificationAnalytics = {
        totalSent: 567890,
        deliveryRate: 98.5,
        openRate: 45.2,
        conversionRate: 12.8,
        bounceRate: 1.3,
        spamRate: 0.2,
        queueLength: 234,
      };

      const mockRules: NotificationRule[] = [
        {
          id: "match_made",
          name: "Match Made",
          eventType: "match.created",
          channels: [{ type: "push", enabled: true }, { type: "email", enabled: false }],
          priority: "high",
          enabled: true,
          lastTriggered: new Date(Date.now() - 3600000).toISOString(),
          deliveryCount: 12345,
          successCount: 12123,
        },
        {
          id: "new_message",
          name: "New Message",
          eventType: "chat.message.created",
          channels: [{ type: "push", enabled: true }],
          priority: "high",
          enabled: true,
          lastTriggered: new Date(Date.now() - 1800000).toISOString(),
          deliveryCount: 45678,
          successCount: 44987,
        },
        {
          id: "daily_summary",
          name: "Daily Summary",
          eventType: "daily.summary",
          channels: [{ type: "email", enabled: true }],
          priority: "medium",
          enabled: true,
          lastTriggered: new Date(Date.now() - 86400000).toISOString(),
          deliveryCount: 8912,
          successCount: 8756,
        },
        {
          id: "profile_view",
          name: "Profile View",
          eventType: "profile.viewed",
          channels: [{ type: "push", enabled: false }, { type: "telegram", enabled: true }],
          priority: "low",
          enabled: false,
          lastTriggered: new Date(Date.now() - 172800000).toISOString(),
          deliveryCount: 5678,
          successCount: 5432,
        },
      ];

      setData(mockAnalytics);
      setRules(mockRules);
    } catch (error) {
      console.error("Failed to fetch notification data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center">
            <Bell className="h-6 w-6 mr-2 text-blue-500" />
            Smart Notification Router
          </h1>
          <p className="text-gray-500">Advanced notification preferences and delivery optimization</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-4">
          <button
            onClick={() => setActiveTab("overview")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "overview"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <BarChart3 className="h-4 w-4 mr-2 inline" />
            Overview
          </button>
          <button
            onClick={() => setActiveTab("rules")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "rules"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Settings className="h-4 w-4 mr-2 inline" />
            Rules
          </button>
          <button
            onClick={() => setActiveTab("templates")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "templates"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Tag className="h-4 w-4 mr-2 inline" />
            Templates
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "overview" && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
            <StatTile
              title="Total Sent"
              value={data.totalSent.toString()}
              icon={Send}
            />
            <StatTile
              title="Delivery Rate"
              value={`${data.deliveryRate}%`}
              icon={CheckIcon}
            />
            <StatTile
              title="Open Rate"
              value={`${data.openRate}%`}
              icon={Bell}
            />
            <StatTile
              title="Conversion Rate"
              value={`${data.conversionRate}%`}
              icon={TrendingUpIcon}
            />
            <StatTile
              title="Bounce Rate"
              value={`${data.bounceRate}%`}
              icon={AlertCircle}
            />
            <StatTile
              title="Queue Length"
              value={data.queueLength.toString()}
              icon={ClockIcon}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Smart Routing Features</h3>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="font-medium mb-2">Delivery Optimization</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• AI-powered optimal send time prediction</li>
                  <li>• Channel selection based on user preference</li>
                  <li>• Quiet hours to avoid notification fatigue</li>
                  <li>• A/B testing for notification content</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium mb-2">User Preference Management</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Granular channel-level preferences</li>
                  <li>• Event-type specific settings</li>
                  <li>• Timezone-aware delivery scheduling</li>
                  <li>• Do-not-disturb modes</li>
                </ul>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {activeTab === "rules" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Notification Rules</h3>
            <Btn>Add Rule</Btn>
          </div>
          
          <div className="space-y-3">
            {rules.map((rule) => (
              <NotificationRuleCard 
                key={rule.id} 
                rule={rule} 
                onToggle={function(enabled: boolean): void {
                  setRules(prev => prev.map(r => r.id === rule.id ? { ...r, enabled } : r));
                }}
              />
            ))}
          </div>
        </div>
      )}

      {activeTab === "templates" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Notification Templates</h3>
            <Btn>Add Template</Btn>
          </div>
          
          <Panel className="p-6 text-center">
            <Tag className="h-12 w-12 text-gray-400 mx-auto mb-3" />
            <h4 className="font-medium mb-2">No Templates Configured</h4>
            <p className="text-gray-500 mb-4">
              Templates are managed by the notification service. 
              Use the admin API to create and manage notification templates.
            </p>
            <Btn variant="outline">
              View API Documentation
            </Btn>
          </Panel>
        </div>
      )}
    </div>
  );
}
