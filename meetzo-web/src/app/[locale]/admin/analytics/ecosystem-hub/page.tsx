"use client";

import { useCallback, useEffect, useState } from "react";
import {
  
  BarChart3,
  Brain,
  Database,
  Globe,
  Heart,
  MessageSquare,
  Package,
  Users,
  Shield,
  Settings,
  Check as CheckIcon,
  X as XIcon,
  Clock as ClockIcon,
  Grid3x3,
  Layers,
  Network,
  GitBranch,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { Badge, Btn, Chip, Panel, SkeletonPage, StatTile } from "@/components/admin/ui";

// Ecosystem Hub - NEW MODULE
// Central dashboard for all ecosystem components and integrations

interface EcosystemModule {
  id: string;
  name: string;
  category: string;
  status: "active" | "maintenance" | "disabled" | "deploying";
  version: string;
  statusIcon: React.ElementType;
  lastDeploy: string;
  endpoints: number;
  health: "healthy" | "warning" | "critical";
  description: string;
}

interface IntegrationStatus {
  id: string;
  name: string;
  provider: string;
  status: "connected" | "disconnected" | "error" | "setup_required";
  lastSync: string;
  dataVolume: number;
  errorCount: number;
}

interface DeploymentStatus {
  id: string;
  service: string;
  version: string;
  status: "success" | "failed" | "in_progress" | "pending";
  deployedAt: string;
  duration: number;
  changes: string[];
  deployedBy: string;
}

function ModuleCard({ module }: { module: EcosystemModule }) {
  return (
    <Panel className="p-4">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-start gap-3">
          <div className={`p-2 bg-blue-50 rounded-lg ${
            module.health === "critical" ? "bg-red-50" : module.health === "warning" ? "bg-yellow-50" : ""
          }`}>
            <module.statusIcon className={`h-5 w-5 ${module.health === "critical" ? "text-red-500" : module.health === "warning" ? "text-yellow-500" : "text-blue-500"}`} />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <h3 className="font-medium text-gray-900">{module.name}</h3>
              <Chip 
                label={module.status} 
                size="sm"
                variant={module.status === "active" ? "success" : module.status === "maintenance" ? "warning" : "outline"}
              />
            </div>
            <p className="text-xs text-gray-500 mb-2">{module.description}</p>
            <div className="flex items-center gap-3 text-xs text-gray-400">
              <span>v{module.version}</span>
              <span>•</span>
              <span>{module.endpoints} endpoints</span>
              <span>•</span>
              <span>Last: {new Date(module.lastDeploy).toLocaleString()}</span>
            </div>
          </div>
        </div>
        <Btn variant="ghost" size="sm">
          <Settings className="h-4 w-4" />
        </Btn>
      </div>
    </Panel>
  );
}

export default function EcosystemHubPage() {
  const [modules, setModules] = useState<EcosystemModule[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatus[]>([]);
  const [deployments, setDeployments] = useState<DeploymentStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"modules" | "integrations" | "deployments">("modules");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockModules: EcosystemModule[] = [
        {
          id: "auth",
          name: "Authentication Service",
          category: "Core",
          status: "active",
          version: "2.33.0",
          statusIcon: Shield,
          lastDeploy: new Date(Date.now() - 86400000).toISOString(),
          endpoints: 12,
          health: "healthy",
          description: "JWT authentication, OAuth, and session management",
        },
        {
          id: "matching",
          name: "Matching Engine",
          category: "Core",
          status: "active",
          version: "2.32.1",
          statusIcon: Heart,
          lastDeploy: new Date(Date.now() - 43200000).toISOString(),
          endpoints: 8,
          health: "healthy",
          description: "Profile swiping, matching algorithms, and compatibility scoring",
        },
        {
          id: "chat",
          name: "Chat Service",
          category: "Real-time",
          status: "active",
          version: "2.33.0",
          statusIcon: MessageSquare,
          lastDeploy: new Date(Date.now() - 21600000).toISOString(),
          endpoints: 15,
          health: "healthy",
          description: "WebSocket chat, message persistence, and media sharing",
        },
        {
          id: "billing",
          name: "Billing Service",
          category: "Commerce",
          status: "active",
          version: "2.32.0",
          statusIcon: CreditCard,
          lastDeploy: new Date(Date.now() - 172800000).toISOString(),
          endpoints: 10,
          health: "healthy",
          description: "Payments, subscriptions, refunds, and financial records",
        },
        {
          id: "analytics",
          name: "Analytics Engine",
          category: "Insights",
          status: "active",
          version: "1.0.0",
          statusIcon: BarChart3,
          lastDeploy: new Date(Date.now() - 259200000).toISOString(),
          endpoints: 5,
          health: "healthy",
          description: "User behavior insights and performance metrics",
        },
        {
          id: "ai",
          name: "AI Conversation Engine",
          category: "AI",
          status: "deploying",
          version: "1.0.0-beta",
          statusIcon: Brain,
          lastDeploy: new Date(Date.now() - 3600000).toISOString(),
          endpoints: 8,
          health: "warning",
          description: "AI-powered conversation starters, suggestions, and moderation",
        },
        {
          id: "community",
          name: "Community System",
          category: "Social",
          status: "active",
          version: "1.0.0",
          statusIcon: Users,
          lastDeploy: new Date(Date.now() - 129600000).toISOString(),
          endpoints: 12,
          health: "healthy",
          description: "Community groups, posts, and member management",
        },
      ];

      const mockIntegrations: IntegrationStatus[] = [
        {
          id: "sendgrid",
          name: "SendGrid Email",
          provider: "SendGrid",
          status: "connected",
          lastSync: new Date(Date.now() - 900000).toISOString(),
          dataVolume: 12345,
          errorCount: 0,
        },
        {
          id: "firebase",
          name: "Firebase Auth",
          provider: "Google",
          status: "connected",
          lastSync: new Date(Date.now() - 3600000).toISOString(),
          dataVolume: 56789,
          errorCount: 2,
        },
        {
          id: "razorpay",
          name: "Razorpay Payments",
          provider: "Razorpay",
          status: "connected",
          lastSync: new Date(Date.now() - 1800000).toISOString(),
          dataVolume: 345,
          errorCount: 0,
        },
        {
          id: "telegram",
          name: "Telegram Bot",
          provider: "Telegram",
          status: "connected",
          lastSync: new Date(Date.now() - 600000).toISOString(),
          dataVolume: 890,
          errorCount: 1,
        },
        {
          id: "revenuecat",
          name: "RevenueCat IAP",
          provider: "RevenueCat",
          status: "setup_required",
          lastSync: new Date(Date.now() - 604800000).toISOString(),
          dataVolume: 0,
          errorCount: 0,
        },
      ];

      const mockDeployments: DeploymentStatus[] = [
        {
          id: "deploy_001",
          service: "AI Conversation Engine",
          version: "1.0.0-beta",
          status: "success",
          deployedAt: new Date(Date.now() - 3600000).toISOString(),
          duration: 45,
          changes: ["Added AI suggestion endpoint", "Implemented conversation templates", "Created usage tracking"],
          deployedBy: "system_admin",
        },
        {
          id: "deploy_002",
          service: "Community System",
          version: "1.0.0",
          status: "success",
          deployedAt: new Date(Date.now() - 129600000).toISOString(),
          duration: 120,
          changes: ["Created communities table", "Added member management", "Implemented post system"],
          deployedBy: "system_admin",
        },
      ];

      setModules(mockModules);
      setIntegrations(mockIntegrations);
      setDeployments(mockDeployments);
    } catch (error) {
      console.error("Failed to fetch ecosystem data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const activeModules = modules.filter(m => m.status === "active");

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center">
            <Grid3x3 className="h-6 w-6 mr-2 text-purple-500" />
            Ecosystem Hub
          </h1>
          <p className="text-gray-500">Central dashboard for all ecosystem components</p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatTile title="Active Modules" value={activeModules.length.toString()} icon={Package} />
        <StatTile title="Integrations" value={integrations.filter(i => i.status === "connected").length.toString()} icon={Globe} />
        <StatTile title="Total Endpoints" value={modules.reduce((sum, m) => sum + m.endpoints, 0).toString()} icon={Database} />
        <StatTile title="Avg Health" value={modules.length > 0 ? `${Math.round(modules.filter(m => m.health === "healthy").length / modules.length * 100)}%` : "0%"} icon={Shield} />
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-4">
          <button
            onClick={() => setActiveTab("modules")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "modules"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Layers className="h-4 w-4 mr-2 inline" />
            Modules
          </button>
          <button
            onClick={() => setActiveTab("integrations")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "integrations"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Network className="h-4 w-4 mr-2 inline" />
            Integrations
          </button>
          <button
            onClick={() => setActiveTab("deployments")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "deployments"
                ? "border-purple-500 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <GitBranch className="h-4 w-4 mr-2 inline" />
            Deployments
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "modules" && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Ecosystem Modules</h3>
          <p className="text-gray-500 mb-4">All microservices and features composing the Meetzo ecosystem</p>
          
          <div className="grid gap-4">
            {modules.map((module) => (
              <ModuleCard key={module.id} module={module} />
            ))}
          </div>
        </div>
      )}

      {activeTab === "integrations" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Third-Party Integrations</h3>
            <Btn>Add Integration</Btn>
          </div>
          
          <div className="space-y-3">
            {integrations.map((integration) => (
              <Panel key={integration.id} className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-medium text-gray-900">{integration.name}</h3>
                    <p className="text-sm text-gray-500">Provider: {integration.provider}</p>
                    <div className="text-xs text-gray-400 mt-1">
                      Sync: {new Date(integration.lastSync).toLocaleString()} • 
                      Volume: {integration.dataVolume.toLocaleString()} events
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Chip 
                      label={integration.status} 
                      size="sm"
                      variant={integration.status === "connected" ? "success" : integration.status === "error" ? "error" : "warning"}
                    />
                    {integration.errorCount > 0 && (
                      <Chip 
                        label={`${integration.errorCount} errors`} 
                        size="sm"
                        variant="danger"
                      />
                    )}
                  </div>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}

      {activeTab === "deployments" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Recent Deployments</h3>
            <Btn>View All Changes</Btn>
          </div>
          
          <div className="space-y-3">
            {deployments.map((deployment) => (
              <Panel key={deployment.id} className="p-4">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge icon={deployment.status === "success" ? CheckIcon : deployment.status === "failed" ? XIcon : ClockIcon} />
                      <h3 className="font-medium text-gray-900">{deployment.service}</h3>
                      <Chip label={`v${deployment.version}`} size="sm" />
                      <Chip 
                        label={deployment.status.replace("_", " ")} 
                        size="sm"
                         variant={deployment.status === "success" ? "success" : deployment.status === "failed" ? "error" : "warning"}
                      />
                    </div>
                    <div className="text-xs text-gray-500 mb-2">
                      Deployed: {new Date(deployment.deployedAt).toLocaleString()} • 
                      Duration: {deployment.duration}s
                    </div>
                    <ul className="text-xs text-gray-600 space-y-1">
                      {deployment.changes.map((change, i) => (
                        <li key={i}>• {change}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="text-xs text-gray-400">
                    by {deployment.deployedBy}
                  </div>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
