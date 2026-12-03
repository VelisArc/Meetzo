"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  
  BarChart3,
  Globe,
  MessageSquare,
  Percent,
  Search,
  UserPlus,
  Users,
  Shield,
  UserCheck,
  UserMinus,
  UserPlus as UserPlusIcon,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  Panel,
  SkeletonPage,
  StatTile,
} from "@/components/admin/ui";

// Community & Groups System - NEW MODULE
// Enables community-based engagement and interest groups

interface Community {
  id: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  postCount: number;
  activityScore: number;
  isModerated: boolean;
  createdAt: string;
}

interface GroupMember {
  uid: string;
  email: string;
  joinedAt: string;
  role: "admin" | "moderator" | "member";
  posts: number;
  reputation: number;
}

interface CommunityAnalytics {
  activeCommunities: number;
  totalMembers: number;
  avgPostsPerDay: number;
  engagementRate: number;
  topCategories: { category: string; count: number }[];
}

function CommunityCard({ community, onClick }: { community: Community; onClick: () => void }) {
  return (
    <Panel 
      className="cursor-pointer hover:shadow-md transition-shadow"
      onClick={onClick}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <h3 className="font-medium text-gray-900 mb-1">{community.name}</h3>
          <p className="text-sm text-gray-500 line-clamp-2">{community.description}</p>
          <div className="flex items-center gap-2 mt-2">
            <Chip label={community.category} size="sm" />
            <span className="text-xs text-gray-400">•</span>
            <span className="text-xs text-gray-400">{community.memberCount} members</span>
          </div>
        </div>
        <Users className="h-5 w-5 text-gray-400" />
      </div>
    </Panel>
  );
}

function GroupMemberCard({ member }: { member: GroupMember }) {
  return (
    <Panel className="p-4">
      <div className="flex items-center gap-4">
        <div className="bg-gradient-to-r from-blue-500 to-purple-500 rounded-full w-12 h-12 flex items-center justify-center">
          <Users className="h-6 w-6 text-white" />
        </div>
        <div className="flex-1">
          <h3 className="font-medium">{member.email}</h3>
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <Chip label={member.role} size="sm" />
            <span>{member.posts} posts • {member.reputation} reputation</span>
          </div>
        </div>
        <Btn variant="ghost" size="sm">
          {member.role === "admin" ? <Shield className="h-4 w-4" /> : <UserPlusIcon className="h-4 w-4" />}
        </Btn>
      </div>
    </Panel>
  );
}

export default function CommunityGroupsPage() {
  const [data, setData] = useState<CommunityAnalytics | null>(null);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"overview" | "communities" | "members">("overview");
  const [searchQuery, setSearchQuery] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockAnalytics: CommunityAnalytics = {
        activeCommunities: 87,
        totalMembers: 12456,
        avgPostsPerDay: 234.5,
        engagementRate: 68.3,
        topCategories: [
          { category: "Travel", count: 2345 },
          { category: "Photography", count: 1876 },
          { category: "Music", count: 1543 },
          { category: "Gaming", count: 1289 },
        ],
      };

      const mockCommunities: Community[] = [
        {
          id: "travel_001",
          name: "Adventure Seekers",
          description: "Share your travel stories, tips, and dream destinations with fellow explorers.",
          category: "Travel",
          memberCount: 847,
          postCount: 3421,
          activityScore: 94.2,
          isModerated: true,
          createdAt: "2024-01-15",
        },
        {
          id: "photos_001",
          name: "Candid Moments",
          description: "A sanctuary for nature photographers and candid moment chasers.",
          category: "Photography",
          memberCount: 654,
          postCount: 2890,
          activityScore: 87.5,
          isModerated: true,
          createdAt: "2024-02-03",
        },
        {
          id: "music_001",
          name: "Soundtrack of Life",
          description: "From indie gems to classical symphonies, share the music that defines you.",
          category: "Music",
          memberCount: 523,
          postCount: 1987,
          activityScore: 76.8,
          isModerated: false,
          createdAt: "2024-01-28",
        },
        {
          id: "gaming_001",
          name: "Level Up Community",
          description: "For gamers who love to discuss, share, and connect over their passion.",
          category: "Gaming",
          memberCount: 412,
          postCount: 2654,
          activityScore: 82.1,
          isModerated: true,
          createdAt: "2024-03-12",
        },
      ];

      const mockMembers: GroupMember[] = [
        {
          uid: "uid_1",
          email: "traveler@example.com",
          joinedAt: "2024-01-20",
          role: "admin",
          posts: 145,
          reputation: 87,
        },
        {
          uid: "uid_2",
          email: "photographer@example.com",
          joinedAt: "2024-02-05",
          role: "moderator",
          posts: 89,
          reputation: 78,
        },
        {
          uid: "uid_3",
          email: "musiclover@example.com",
          joinedAt: "2024-02-28",
          role: "member",
          posts: 34,
          reputation: 65,
        },
      ];

      setData(mockAnalytics);
      setCommunities(mockCommunities);
      setMembers(mockMembers);
    } catch (error) {
      console.error("Failed to fetch community data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const filteredCommunities = useMemo(() => {
    if (!searchQuery) return communities;
    return communities.filter(c => 
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.category.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [communities, searchQuery]);

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center">
            <Users className="h-6 w-6 mr-2 text-blue-500" />
            Community & Groups
          </h1>
          <p className="text-gray-500">Build stronger connections through interest-based communities</p>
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
            onClick={() => setActiveTab("communities")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "communities"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Globe className="h-4 w-4 mr-2 inline" />
            Communities
          </button>
          <button
            onClick={() => setActiveTab("members")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "members"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <UserCheck className="h-4 w-4 mr-2 inline" />
            Members
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "overview" && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <StatTile
              title="Active Communities"
              value={data.activeCommunities.toString()}
              icon={Users}
            />
            <StatTile
              title="Total Members"
              value={data.totalMembers.toString()}
              icon={UserPlus}
            />
            <StatTile
              title="Avg Posts/Day"
              value={data.avgPostsPerDay.toFixed(1)}
              icon={MessageSquare}
            />
            <StatTile
              title="Engagement Rate"
              value={`${data.engagementRate}%`}
              icon={Percent}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Top Categories</h3>
            <div className="grid md:grid-cols-2 gap-4">
              {data.topCategories.map((cat) => (
                <div key={cat.category} className="flex items-center justify-between">
                  <span className="text-gray-600">{cat.category}</span>
                  <Chip label={`${cat.count} communities`} />
                </div>
              ))}
            </div>
          </Panel>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Community Benefits</h3>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="font-medium mb-2">User Benefits</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Connect with people sharing similar interests</li>
                  <li>• Get personalized content recommendations</li>
                  <li>• Build meaningful long-term relationships</li>
                  <li>• Access exclusive community events</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium mb-2">Platform Benefits</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Increased retention through community engagement</li>
                  <li>• Higher message completion rates</li>
                  <li>• More authentic connections</li>
                  <li>• Better content quality through moderation</li>
                </ul>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {activeTab === "communities" && (
        <div className="space-y-4">
          <div className="flex gap-2 mb-4">
            <div className="flex-1 relative">
              <Search className="h-4 w-4 absolute left-3 top-3 text-gray-400" />
              <input
                type="text"
                placeholder="Search communities..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <Btn>
              <UserPlusIcon className="h-4 w-4 mr-2" />
              Create Community
            </Btn>
          </div>
          
          <div className="grid md:grid-cols-2 gap-4">
            {filteredCommunities.map((community) => (
              <CommunityCard 
                key={community.id} 
                community={community} 
                onClick={() => console.log('Community selected:', community.id)}
              />
            ))}
          </div>
        </div>
      )}

      {activeTab === "members" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-4">
            <Search className="h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Search members..."
              className="flex-1 py-2 px-3 border rounded-lg focus:ring-2 focus:ring-blue-500"
            />
            <Btn variant="outline">
              <UserMinus className="h-4 w-4" />
            </Btn>
          </div>
          
          <div className="space-y-3">
            {members.map((member) => (
              <GroupMemberCard key={member.uid} member={member} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
