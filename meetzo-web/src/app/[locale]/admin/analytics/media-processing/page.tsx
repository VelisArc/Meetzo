"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  
  AlertCircle,
  BarChart3,
  CheckCircle,
  Image as ImageIcon,
  Video,
  Download as DownloadIcon,
  Settings,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  Panel,
  Segmented,
  SkeletonPage,
  StatTile,
  fmtBytes,
} from "@/components/admin/ui";

// Media Processing Pipeline - NEW MODULE
// Handles image optimization, video processing, and media analytics

interface MediaAsset {
  id: string;
  type: "image" | "video";
  url: string;
  size: number;
  width?: number;
  height?: number;
  duration?: number;
  uploadedAt: string;
  processed: boolean;
  optimized: boolean;
  status: "pending" | "processing" | "completed" | "failed";
  uid: string;
  matchId?: string;
  postType?: "profile" | "message" | "community_post";
}

interface MediaAnalytics {
  totalAssets: number;
  totalSize: number;
  images: number;
  videos: number;
  processedCount: number;
  failedCount: number;
  storageSaved: number;
}

function MediaAssetCard({ asset, onProcess }: { asset: MediaAsset; onProcess: (id: string) => void }) {
  return (
    <Panel className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-3">
          {asset.type === "image" ? (
            <ImageIcon className="h-5 w-5 text-green-500" />
          ) : (
            <Video className="h-5 w-5 text-blue-500" />
          )}
          <div className="flex-1">
            <h3 className="font-medium text-gray-900">{asset.id.slice(0, 8)}...</h3>
            <div className="text-xs text-gray-500">
              {fmtBytes(asset.size)} • Uploaded: {new Date(asset.uploadedAt).toLocaleString()}
            </div>
            <div className="flex items-center gap-2 mt-2">
              <Chip tone={asset.status === "completed" ? "ok" : asset.status === "failed" ? "danger" : "neutral"}>
                {asset.status}
              </Chip>
              {asset.width && asset.height && (
                <span className="text-xs text-gray-500">{asset.width}x{asset.height}</span>
              )}
            </div>
          </div>
        </div>
        <Btn 
          variant="ghost" 
          size="sm"
          onClick={() => onProcess(asset.id)}
          disabled={asset.status === "processing"}
        >
          <Settings className="h-4 w-4" />
        </Btn>
      </div>
    </Panel>
  );
}

export default function MediaProcessingPage() {
  const [data, setData] = useState<MediaAnalytics | null>(null);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"overview" | "assets" | "jobs">("overview");
  const [filter, setFilter] = useState<"all" | "pending" | "processed" | "failed">("all");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockAnalytics: MediaAnalytics = {
        totalAssets: 56789,
        totalSize: 12.5, // GB
        images: 48923,
        videos: 7867,
        processedCount: 45234,
        failedCount: 123,
        storageSaved: 8.7, // GB saved through optimization
      };

      const mockAssets: MediaAsset[] = [
        {
          id: "asset_001",
          type: "image",
          url: "https://via.placeholder.com/300x400",
          size: 245760,
          width: 300,
          height: 400,
          uploadedAt: new Date(Date.now() - 3600000).toISOString(),
          processed: false,
          optimized: false,
          status: "pending",
          uid: "uid_123",
        },
        {
          id: "asset_002",
          type: "video",
          url: "https://via.placeholder.com/480x640",
          size: 5242880,
          width: 480,
          height: 640,
          duration: 15,
          uploadedAt: new Date(Date.now() - 7200000).toISOString(),
          processed: true,
          optimized: true,
          status: "completed",
          uid: "uid_456",
        },
        {
          id: "asset_003",
          type: "image",
          url: "https://via.placeholder.com/600x800",
          size: 491520,
          width: 600,
          height: 800,
          uploadedAt: new Date(Date.now() - 86400000).toISOString(),
          processed: false,
          optimized: false,
          status: "pending",
          uid: "uid_789",
        },
      ];

      setData(mockAnalytics);
      setAssets(mockAssets);
    } catch (error) {
      console.error("Failed to fetch media data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const filteredAssets = useMemo(() => {
    if (filter === "all") return assets;
    return assets.filter(a => a.status === filter);
  }, [assets, filter]);

  const handleProcessAsset = (id: string) => {
    // In a real implementation, this would trigger processing
    console.log("Processing asset:", id);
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
            <ImageIcon className="h-6 w-6 mr-2 text-green-500" />
            Media Processing Pipeline
          </h1>
          <p className="text-gray-500">Optimize and manage all platform media assets</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-4">
          <button
            onClick={() => setActiveTab("overview")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "overview"
                ? "border-green-500 text-green-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <BarChart3 className="h-4 w-4 mr-2 inline" />
            Overview
          </button>
          <button
            onClick={() => setActiveTab("assets")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "assets"
                ? "border-green-500 text-green-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <ImageIcon className="h-4 w-4 mr-2 inline" />
            Assets
          </button>
          <button
            onClick={() => setActiveTab("jobs")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "jobs"
                ? "border-green-500 text-green-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Settings className="h-4 w-4 mr-2 inline" />
            Processing Jobs
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "overview" && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
            <StatTile
              title="Total Assets"
              value={data.totalAssets.toString()}
              icon={Image}
            />
            <StatTile
              title="Images"
              value={data.images.toString()}
              icon={Image}
            />
            <StatTile
              title="Videos"
              value={data.videos.toString()}
              icon={Video}
            />
            <StatTile
              title="Processed"
              value={data.processedCount.toString()}
              icon={CheckCircle}
            />
            <StatTile
              title="Failed"
              value={data.failedCount.toString()}
              icon={AlertCircle}
            />
            <StatTile
              title="Space Saved"
              value={fmtBytes(data.storageSaved)}
              icon={DownloadIcon}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Processing Pipeline</h3>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="font-medium mb-2">Automated Processing</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Auto-compress images to WebP format (avg 40% size reduction)</li>
                  <li>• Generate multiple thumbnail sizes for quick loading</li>
                  <li>• Transcode videos to adaptive bitrate streaming</li>
                  <li>• Apply watermarks to protect user content</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium mb-2">Storage Optimization</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Saved {fmtBytes(data.storageSaved)} through compression</li>
                  <li>• CDN integration for global distribution</li>
                  <li>• Automatic cleanup of expired content</li>
                  <li>• Backup and archive for important media</li>
                </ul>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {activeTab === "assets" && (
        <div className="space-y-4">
          <div className="flex gap-2 mb-4">
            <Segmented value={filter} onChange={setFilter}>
              <button value="all" className={filter === "all" ? "bg-green-50 text-green-600" : ""}>All</button>
              <button value="pending" className={filter === "pending" ? "bg-green-50 text-green-600" : ""}>Pending</button>
              <button value="completed" className={filter === "completed" ? "bg-green-50 text-green-600" : ""}>Completed</button>
              <button value="failed" className={filter === "failed" ? "bg-green-50 text-green-600" : ""}>Failed</button>
            </Segmented>
            <Btn>Add Filter</Btn>
          </div>
          
          <div className="grid gap-4">
            {filteredAssets.map((asset) => (
              <MediaAssetCard 
                key={asset.id} 
                asset={asset} 
                onProcess={handleProcessAsset}
              />
            ))}
            {filteredAssets.length === 0 && (
              <Panel className="p-6 text-center">
                <ImageIcon className="h-12 w-12 text-gray-400 mx-auto mb-3" />
                <h3 className="font-medium mb-2">No Assets Found</h3>
                <p className="text-gray-500">
                  {filter === "all" ? "No media assets in the system" : `No ${filter} assets found`}
                </p>
              </Panel>
            )}
          </div>
        </div>
      )}

      {activeTab === "jobs" && (
        <div className="space-y-4">
          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Processing Queue</h3>
            <div className="text-center py-8">
              <Settings className="h-12 w-12 text-gray-400 mx-auto mb-3" />
              <p className="text-gray-500">Processing jobs are executed in the background</p>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
