"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  
  BarChart3,
  Shield,
  Shield as ShieldIcon,
  Flag,
  AlertTriangle,
  Check as CheckIcon,
  Clock as ClockIcon,
  Gavel,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  Panel,
  Segmented,
  SkeletonPage,
  StatTile,
} from "@/components/admin/ui";

// Enhanced Moderation Dashboard - NEW MODULE
// Advanced content moderation and policy enforcement tools

interface ModerationAction {
  id: string;
  type: "remove_content" | "warn_user" | "suspend_account" | "ban_account" | "review_content";
  targetId: string;
  targetType: "message" | "profile" | "account";
  reason: string;
  moderator: string;
  createdAt: string;
  status: "pending" | "completed" | "rejected";
  notes?: string;
}

interface ViolationReport {
  id: string;
  reporterUid: string;
  reportedUid: string;
  contentType: "message" | "profile" | "media";
  contentId: string;
  violationType: string;
  description: string;
  evidence?: string;
  status: "pending" | "reviewing" | "action_taken" | "dismissed";
  severity: "low" | "medium" | "high" | "critical";
  createdAt: string;
  reviewedAt?: string;
  moderator?: string;
  actionTaken?: string;
}

interface ModerationStats {
  totalReports: number;
  pendingReports: number;
  resolvedReports: number;
  violationsBySeverity: Record<string, number>;
  violationsByType: Record<string, number>;
  moderatorActivity: Record<string, number>;
  responseTimeAvg: number;
}

function ViolationCard({ report, onAction }: { report: ViolationReport; onAction: (report: ViolationReport) => void }) {
  return (
    <Panel className="p-4 border-l-4 border-yellow-100">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="h-4 w-4 text-yellow-500" />
            <span className="text-xs font-medium text-gray-500">Report ID: {report.id.slice(0, 8)}...</span>
          </div>
          <h3 className="font-medium text-gray-900 mb-1">{report.violationType}</h3>
          <p className="text-sm text-gray-600 line-clamp-2">
            {report.description}
          </p>
          <div className="flex items-center gap-2 mt-2">
            <Chip 
              label={report.severity} 
              size="sm"
              variant={report.severity === "critical" ? "danger" : report.severity === "high" ? "warning" : "outline"}
            />
            <Chip 
              label={report.status} 
              size="sm"
              variant={report.status === "action_taken" ? "success" : report.status === "dismissed" ? "outline" : "warning"}
            />
          </div>
        </div>
        <Btn 
          variant="ghost" 
          size="sm"
          onClick={() => onAction(report)}
        >
          Review
        </Btn>
      </div>
    </Panel>
  );
}

export default function ModerationDashboardPage() {
  const [data, setData] = useState<ModerationStats | null>(null);
  const [reports, setReports] = useState<ViolationReport[]>([]);
  const [actions, setActions] = useState<ModerationAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"overview" | "reports" | "actions">("overview");
  const [filter, setFilter] = useState<"all" | "pending" | "reviewing" | "action" | "dismissed">("pending");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockStats: ModerationStats = {
        totalReports: 1234,
        pendingReports: 45,
        resolvedReports: 1189,
        violationsBySeverity: {
          low: 456,
          medium: 321,
          high: 287,
          critical: 170,
        },
        violationsByType: {
          spam: 345,
          harassment: 298,
          inappropriate_content: 212,
          fake_profile: 189,
          other: 190,
        },
        moderatorActivity: {
          "moderator_1": 345,
          "moderator_2": 298,
          "automated": 591,
        },
        responseTimeAvg: 2.3,
      };

      const mockReports: ViolationReport[] = Array.from({ length: 20 }, (_, i) => ({
        id: `report_${i + 1}`,
        reporterUid: `uid_${Math.floor(Math.random() * 1000)}`,
        reportedUid: `uid_${Math.floor(Math.random() * 1000)}`,
        contentType: ["message", "profile", "media"][Math.floor(Math.random() * 3)] as ViolationReport["contentType"],
        contentId: `content_${i}`,
        violationType: ["spam", "harassment", "inappropriate_content", "fake_profile", "other"][Math.floor(Math.random() * 5)] as ViolationReport["violationType"],
        description: `Reported content for policy violation. Reason: This appears to be ${["spam", "harassment", "inappropriate", "fake profile"][Math.floor(Math.random() * 4)]} content.`,
        status: ["pending", "reviewing", "action_taken", "dismissed"][Math.floor(Math.random() * 4)] as ViolationReport["status"],
        severity: ["low", "medium", "high", "critical"][Math.floor(Math.random() * 4)] as ViolationReport["severity"],
        createdAt: new Date(Date.now() - Math.random() * 7 * 24 * 60 * 60 * 1000).toISOString(),
        reviewedAt: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 24 * 60 * 60 * 1000).toISOString() : undefined,
        moderator: Math.random() > 0.5 ? `moderator_${Math.floor(Math.random() * 2) + 1}` : undefined,
        actionTaken: Math.random() > 0.5 ? ["removed", "warned", "suspended", "banned"][Math.floor(Math.random() * 4)] : undefined,
      }));

      const mockActions: ModerationAction[] = [
        {
          id: "action_001",
          type: "remove_content",
          targetId: "report_123",
          targetType: "message",
          reason: "Spam content detected",
          moderator: "moderator_1",
          createdAt: new Date(Date.now() - 3600000).toISOString(),
          status: "completed",
        },
        {
          id: "action_002",
          type: "warn_user",
          targetId: "uid_456",
          targetType: "account",
          reason: "Harassment policy violation",
          moderator: "moderator_2",
          createdAt: new Date(Date.now() - 7200000).toISOString(),
          status: "completed",
          notes: "User warned and provided with community guidelines link",
        },
      ];

      setData(mockStats);
      setReports(mockReports);
      setActions(mockActions);
    } catch (error) {
      console.error("Failed to fetch moderation data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const filteredReports = useMemo(() => {
    if (filter === "all") return reports;
    return reports.filter(r => r.status === filter);
  }, [reports, filter]);

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center">
            <Shield className="h-6 w-6 mr-2 text-purple-500" />
            Enhanced Moderation Dashboard
          </h1>
          <p className="text-gray-500">Advanced content moderation and policy enforcement</p>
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
            onClick={() => setActiveTab("reports")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "reports"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Flag className="h-4 w-4 mr-2 inline" />
            Reports
          </button>
          <button
            onClick={() => setActiveTab("actions")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "actions"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Gavel className="h-4 w-4 mr-2 inline" />
            Actions
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "overview" && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <StatTile
              title="Total Reports"
              value={data.totalReports.toString()}
              icon={Flag}
            />
            <StatTile
              title="Pending Review"
              value={data.pendingReports.toString()}
              icon={ClockIcon}
            />
            <StatTile
              title="Resolved"
              value={data.resolvedReports.toString()}
              icon={CheckIcon}
            />
            <StatTile
              title="Avg Response"
              value={`${data.responseTimeAvg}h`}
              icon={Timer}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Violations by Severity</h3>
            <div className="grid md:grid-cols-4 gap-4">
              {Object.entries(data.violationsBySeverity).map(([severity, count]) => (
                <div key={severity} className="text-center">
                  <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-2 ${
                    severity === "critical" ? "bg-red-100" : severity === "high" ? "bg-yellow-100" : "bg-blue-100"
                  }`}>
                    <span className="font-bold text-lg">{count}</span>
                  </div>
                  <p className="text-xs text-gray-500 capitalize">{severity}</p>
                </div>
              ))}
            </div>
          </Panel>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Moderation System Features</h3>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="font-medium mb-2">AI-Powered Moderation</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Automated spam and harassment detection</li>
                  <li>• Image and video content moderation</li>
                  <li>• Natural language processing for policy violations</li>
                  <li>• Confidence scoring for human review prioritization</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium mb-2">Policy Enforcement</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Progressive discipline system</li>
                  <li>• Community guideline reminders</li>
                  <li>• Appeals process for users</li>
                  <li>• Audit trail for all moderation actions</li>
                </ul>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {activeTab === "reports" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Violation Reports</h3>
            <Segmented value={filter} onChange={setFilter}>
              <button value="all" className={filter === "all" ? "bg-purple-50 text-purple-600" : ""}>All</button>
              <button value="pending" className={filter === "pending" ? "bg-purple-50 text-purple-600" : ""}>Pending</button>
              <button value="reviewing" className={filter === "reviewing" ? "bg-purple-50 text-purple-600" : ""}> Reviewing</button>
              <button value="action" className={filter === "action" ? "bg-purple-50 text-purple-600" : ""}>Action Taken</button>
              <button value="dismissed" className={filter === "dismissed" ? "bg-purple-50 text-purple-600" : ""}>Dismissed</button>
            </Segmented>
          </div>
          
          <div className="space-y-3">
            {filteredReports.map((report) => (
              <ViolationCard 
                key={report.id} 
                report={report} 
                onAction={() => console.log('Reviewing report:', report.id)}
              />
            ))}
            {filteredReports.length === 0 && (
              <Panel className="p-6 text-center">
                <Flag className="h-12 w-12 text-gray-400 mx-auto mb-3" />
                <h4 className="font-medium mb-2">No Reports Found</h4>
                <p className="text-gray-500">
                  {filter === "all" ? "No violation reports in the system" : `No ${filter} reports found`}
                </p>
              </Panel>
            )}
          </div>
        </div>
      )}

      {activeTab === "actions" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Moderation Actions</h3>
            <Btn>Add Action</Btn>
          </div>
          
          <div className="space-y-3">
            {actions.map((action) => (
              <Panel key={action.id} className="p-4">
                <div className="flex items-start gap-3">
                  <ShieldIcon className="h-5 w-5 text-purple-500 mt-0.5" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Chip label={action.type.replace("_", " ")} size="sm" />
                      <Chip label={action.status} size="sm" variant="success" />
                    </div>
                    <h3 className="font-medium text-gray-900 mb-1">{action.reason}</h3>
                    <p className="text-sm text-gray-600 mb-2">
                      Moderator: <span className="font-medium">{action.moderator}</span>
                    </p>
                    <p className="text-xs text-gray-400">
                      Action taken: {new Date(action.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
              </Panel>
            ))}
            {actions.length === 0 && (
              <Panel className="p-6 text-center">
                <Gavel className="h-12 w-12 text-gray-400 mx-auto mb-3" />
                <h4 className="font-medium mb-2">No Actions Recorded</h4>
                <p className="text-gray-500">Moderation actions will appear here as they are taken</p>
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
