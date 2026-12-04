"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Calendar,
  Clock,
  Download,
  Heart,
  MessageSquare,
  FileJson,
  FileSpreadsheet,
  FileText,
  CloudDownload,
  User,
  Check as CheckIcon,
  Settings,
  History as HistoryIcon,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { Badge, Btn, Chip, Panel, SkeletonPage } from "@/components/admin/ui";

// Data Portability API v2 - NEW MODULE
// Enhanced data export and portability features

interface ExportFormat {
  id: string;
  name: string;
  icon: React.ElementType;
  description: string;
  extension: string;
  size: string;
}

interface ExportJob {
  id: string;
  type: string;
  format: string;
  createdAt: string;
  status: "pending" | "processing" | "completed" | "failed";
  progress: number;
  size: string;
  downloaded: boolean;
}

interface DataCategory {
  id: string;
  name: string;
  description: string;
  icon: React.ElementType;
  included: boolean;
}


const mockCategories: DataCategory[] = [
  {
    id: "profile",
    name: "Profile Data",
    description: "Profile information, photos, preferences, and settings",
    icon: User,
    included: true,
  },
  {
    id: "messages",
    name: "Messages",
    description: "All chat history with matches",
    icon: MessageSquare,
    included: true,
  },
  {
    id: "matches",
    name: "Matches & Swipes",
    description: "Match history, swipes, and likes received",
    icon: Heart,
    included: true,
  },
  {
    id: "activity",
    name: "Activity Log",
    description: "Login history, profile views, and actions taken",
    icon: Activity,
    included: false,
  },
  {
    id: "payments",
    name: "Payment History",
    description: "Subscription records and purchase history",
    icon: Calendar,
    included: false,
  },
  {
    id: "analytics",
    name: "Personal Analytics",
    description: "Your usage statistics and insights",
    icon: BarChart3,
    included: false,
  },
];
function ExportFormatCard({ format, onSelect }: { format: ExportFormat; onSelect: (id: string) => void }) {
  return (
    <Panel 
      className="cursor-pointer hover:shadow-md transition-shadow"
      onClick={() => onSelect(format.id)}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-50 rounded-lg">
            <format.icon className="h-6 w-6 text-blue-500" />
          </div>
          <div>
            <h3 className="font-medium text-gray-900">{format.name}</h3>
            <p className="text-sm text-gray-500">{format.description}</p>
            <p className="text-xs text-gray-400">File size: {format.size}</p>
          </div>
        </div>
        <Btn variant="ghost" size="sm">
          <Download className="h-4 w-4" />
        </Btn>
      </div>
    </Panel>
  );
}

export default function DataExportPage() {
  const [formats, setFormats] = useState<ExportFormat[]>([]);
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"formats" | "history" | "categories">("formats");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockFormats: ExportFormat[] = [
        {
          id: "json",
          name: "JSON",
          icon: FileJson,
          description: "Structured JSON data for developers and researchers",
          extension: ".json",
          size: "~10-50 MB per user",
        },
        {
          id: "csv",
          name: "CSV Spreadsheets",
          icon: FileSpreadsheet,
          description: "Tabular format for easy import into Excel or Google Sheets",
          extension: ".csv",
          size: "~5-20 MB per user",
        },
        {
          id: "pdf",
          name: "PDF Report",
          icon: FileText,
          description: "Comprehensive PDF report with all personal data",
          extension: ".pdf",
          size: "~1-5 MB per user",
        },
        {
          id: "zip",
          name: "Complete Archive",
          icon: CloudDownload,
          description: "Full ZIP archive with all data including photos and messages",
          extension: ".zip",
          size: "Includes all media files",
        },
      ];

      const mockJobs: ExportJob[] = [
        {
          id: "job_001",
          type: "Complete Data Export",
          format: "json",
          createdAt: new Date(Date.now() - 3600000).toISOString(),
          status: "completed",
          progress: 100,
          size: "24.5 MB",
          downloaded: true,
        },
        {
          id: "job_002",
          type: "Messages Export",
          format: "csv",
          createdAt: new Date(Date.now() - 86400000).toISOString(),
          status: "completed",
          progress: 100,
          size: "1.2 MB",
          downloaded: false,
        },
        {
          id: "job_003",
          type: "Profile Data Export",
          format: "pdf",
          createdAt: new Date(Date.now() - 172800000).toISOString(),
          status: "processing",
          progress: 45,
          size: "0.8 MB",
          downloaded: false,
        },
      ];



      setFormats(mockFormats);
      setJobs(mockJobs);
    } catch (error) {
      console.error("Failed to fetch export data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);
  useAdminRefreshSignal(fetchData);

  const handleDownload = (jobId: string) => {
    // In a real implementation, this would trigger the download
    setJobs(prev => prev.map(job => 
      job.id === jobId ? { ...job, downloaded: true } : job
    ));
  };

  const handleStartExport = (formatId: string) => {
    // In a real implementation, this would create a new export job
    console.log("Starting export with format:", formatId);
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
            <CloudDownload className="h-6 w-6 mr-2 text-blue-500" />
            Data Portability Center
          </h1>
          <p className="text-gray-500">Export your data in multiple formats</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-4">
          <button
            onClick={() => setActiveTab("formats")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "formats"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <FileJson className="h-4 w-4 mr-2 inline" />
            Export Formats
          </button>
          <button
            onClick={() => setActiveTab("history")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "history"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <HistoryIcon className="h-4 w-4 mr-2 inline" />
            Export History
          </button>
          <button
            onClick={() => setActiveTab("categories")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "categories"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Settings className="h-4 w-4 mr-2 inline" />
            Data Categories
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "formats" && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Choose Export Format</h3>
          <p className="text-gray-500 mb-4">Select the format that best suits your needs</p>
          
          <div className="grid md:grid-cols-2 gap-4">
            {formats.map((format) => (
              <ExportFormatCard 
                key={format.id} 
                format={format} 
                onSelect={handleStartExport}
              />
            ))}
          </div>
          
          <Panel className="p-4">
            <h4 className="font-medium mb-2">Data Included in Exports</h4>
            <ul className="text-sm text-gray-600 space-y-1">
              <li>• Profile information (name, bio, preferences)</li>
              <li>• Photos and media files</li>
              <li>• All messages and chat history</li>
              <li>• Matches and swipes data</li>
              <li>• Account settings and privacy preferences</li>
            </ul>
          </Panel>
        </div>
      )}

      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Export History</h3>
            <Btn>Refresh</Btn>
          </div>
          
          <div className="space-y-3">
            {jobs.map((job) => (
              <Panel key={job.id} className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge icon={job.status === "completed" ? CheckIcon : Clock} />
                      <h3 className="font-medium text-gray-900">{job.type}</h3>
                      <Chip label={job.format.toUpperCase()} size="sm" />
                    </div>
                    <div className="text-xs text-gray-500">
                      Created: {new Date(job.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {job.status === "completed" && !job.downloaded && (
                      <Btn size="sm" onClick={() => handleDownload(job.id)}>
                        <Download className="h-4 w-4 mr-1" />
                        Download
                      </Btn>
                    )}
                    {job.status === "processing" ? (
                      <div className="text-xs text-gray-500">
                        Processing... {job.progress}%
                      </div>
                     ) : (
                      <span className="text-xs text-gray-400">
                        {job.downloaded ? "Downloaded ✓" : "Ready to download"}
                      </span>
                    )}
                  </div>
                </div>
              </Panel>
            ))}
            {jobs.length === 0 && (
              <Panel className="p-6 text-center">
                <HistoryIcon className="h-12 w-12 text-gray-400 mx-auto mb-3" />
                <h4 className="font-medium mb-2">No Export History</h4>
                <p className="text-gray-500">Your previous exports will appear here</p>
              </Panel>
            )}
          </div>
        </div>
      )}

      {activeTab === "categories" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Data Categories</h3>
            <Btn>Manage All</Btn>
          </div>
          
          <div className="grid gap-4">
            {mockCategories.map((category) => (
              <Panel key={category.id} className="p-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3">
                    <category.icon className="h-5 w-5 text-gray-400 mt-0.5" />
                    <div>
                      <h3 className="font-medium text-gray-900">{category.name}</h3>
                      <p className="text-sm text-gray-500 mb-2">{category.description}</p>
                      <Chip 
                        label={category.included ? "Included" : "Excluded"} 
                        size="sm"
                        variant={category.included ? "success" : "outline"}
                      />
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={category.included}
                      onChange={() => {
                        // In a real implementation, this would update the export settings
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:.content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:h-5 after:w-5 after:rounded-full after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>
              </Panel>
            ))}
          </div>
          
          <Panel className="p-4">
            <h4 className="font-medium mb-2">GDPR Compliance</h4>
            <p className="text-sm text-gray-600">
              All data exports are encrypted and processed in compliance with GDPR regulations. 
              You have the right to access, correct, or delete your personal data at any time.
            </p>
          </Panel>
        </div>
      )}
    </div>
  );
}
