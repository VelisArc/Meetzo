"use client";

import { useCallback, useEffect, useState } from "react";
import {
  
  BarChart3,
  Clock,
  Lightbulb,
  MessageSquare,
  Send,
  Sparkles,
  Tag,
  ThumbsUp,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Panel,
  SkeletonPage,
  StatTile,
} from "@/components/admin/ui";

// AI Conversation Engine - NEW FEATURE
// Provides AI-powered conversation starters and suggestions

interface ConversationTemplate {
  id: string;
  category: string;
  template: string;
  context: string;
  usageCount: number;
  successRate: number;
}

interface AISuggestion {
  id: string;
  conversationId: string;
  prompt: string;
  suggestedReply: string;
  confidence: number;
  timestamp: string;
}

interface ConversationAnalytics {
  activeConversations: number;
  avgMessageLength: number;
  responseTimeAvg: number;
  icebreakerUsage: number;
  aiSuggestionAcceptance: number;
}

function AISuggestionCard({ 
  suggestion, 
  onAccept, 
  onReject 
}: { 
  suggestion: AISuggestion; 
  onAccept: () => void;
  onReject: () => void;
}) {
  return (
    <Panel className="p-4 border-l-4 border-blue-100">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <h4 className="font-medium text-sm text-gray-600 mb-1">AI Suggested Reply</h4>
          <p className="text-base text-gray-800 line-clamp-2">
            {suggestion.suggestedReply}
          </p>
        </div>
        <div className="flex gap-1 ml-2">
          <Btn variant="ghost" size="sm" onClick={onReject}>
            ✕
          </Btn>
          <Btn size="sm" onClick={onAccept}>
            ✓ Accept
          </Btn>
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>Confidence: {Math.round(suggestion.confidence * 100)}%</span>
        <span>{new Date(suggestion.timestamp).toLocaleTimeString()}</span>
      </div>
    </Panel>
  );
}

function ConversationTemplates({ 
  templates, 
  onSelect 
}: { 
  templates: ConversationTemplate[]; 
  onSelect: (template: ConversationTemplate) => void;
}) {
  return (
    <div className="space-y-3">
      {templates.map((template) => (
        <div 
          key={template.id} 
          onClick={() => onSelect(template)}
          className="border rounded-lg p-3 hover:border-blue-300 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between mb-2">
            <Tag className="h-4 w-4 text-gray-400 mr-2" />
            <span className="text-xs font-medium text-gray-500">{template.category}</span>
          </div>
          <p className="text-sm text-gray-700 mb-2">{template.template}</p>
          <div className="flex items-center gap-4 text-xs text-gray-500">
            <span>Used: {template.usageCount}</span>
            <span>Success: {template.successRate}%</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function AIInsightsPage() {
  const [data, setData] = useState<ConversationAnalytics | null>(null);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [templates, setTemplates] = useState<ConversationTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"overview" | "suggestions" | "templates">("overview");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockAnalytics: ConversationAnalytics = {
        activeConversations: 12456,
        avgMessageLength: 84,
        responseTimeAvg: 2.3,
        icebreakerUsage: 45,
        aiSuggestionAcceptance: 67,
      };

      const mockSuggestions: AISuggestion[] = Array.from({ length: 5 }, (_, i) => ({
        id: `sugg_${i + 1}`,
        conversationId: `conv_${i + 1000}`,
        prompt: "User is starting a conversation after matching",
        suggestedReply: `Hey! I noticed you're into hiking too. I just got back from the Appalachian Trail - have you been anywhere interesting lately?`,
        confidence: 0.85 + Math.random() * 0.1,
        timestamp: new Date(Date.now() - i * 3600000).toISOString(),
      }));

      const mockTemplates: ConversationTemplate[] = [
        {
          id: "travel_1",
          category: "Travel",
          template: "I saw you love travel! What's the most memorable place you've visited?",
          context: "When user mentioned travel in profile",
          usageCount: 1247,
          successRate: 78,
        },
        {
          id: "hobby_1",
          category: "Hobbies",
          template: "I noticed we both like photography. What's your favorite subject to shoot?",
          context: "When user has similar hobby tags",
          usageCount: 982,
          successRate: 82,
        },
        {
          id: "food_1",
          category: "Food",
          template: "You listed Indian cuisine as your favorite. What's your go-to dish there?",
          context: "When food preferences match",
          usageCount: 756,
          successRate: 71,
        },
      ];

      setData(mockAnalytics);
      setSuggestions(mockSuggestions);
      setTemplates(mockTemplates);
    } catch (error) {
      console.error("Failed to fetch AI insights:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const handleAcceptSuggestion = (id: string) => {
    setSuggestions(prev => prev.filter(s => s.id !== id));
  };

  const handleRejectSuggestion = (id: string) => {
    setSuggestions(prev => prev.filter(s => s.id !== id));
  };

  const handleSelectTemplate = (template: ConversationTemplate) => {
    // In a real implementation, this would open the chat with the template
    console.log("Selected template:", template.id);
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
            <Sparkles className="h-6 w-6 mr-2 text-purple-500" />
            AI Conversation Engine
          </h1>
          <p className="text-gray-500">AI-powered conversation starters and smart suggestions</p>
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
            onClick={() => setActiveTab("suggestions")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "suggestions"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Send className="h-4 w-4 mr-2 inline" />
            Live Suggestions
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
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <StatTile
              title="Active Conversations"
              value={data.activeConversations.toString()}
              icon={MessageSquare}
            />
            <StatTile
              title="Avg Message Length"
              value={`${data.avgMessageLength} chars`}
              icon={Square}
            />
            <StatTile
              title="Avg Response Time"
              value={`${data.responseTimeAvg}m`}
              icon={Clock}
            />
            <StatTile
              title="Icebreaker Usage"
              value={`${data.icebreakerUsage}%`}
              icon={Lightbulb}
            />
            <StatTile
              title="AI Acceptance Rate"
              value={`${data.aiSuggestionAcceptance}%`}
              icon={ThumbsUp}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">AI Capabilities</h3>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="font-medium mb-2">Real-time Suggestions</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Context-aware reply suggestions during conversations</li>
                  <li>• Personalized icebreakers based on user profiles</li>
                  <li>• Language style adaptation for better rapport</li>
                  <li>• Cultural sensitivity detection and adjustment</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium mb-2">Performance Stats</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• 67% acceptance rate for AI suggestions</li>
                  <li>• 34% increase in conversation length when AI used</li>
                  <li>• 28% faster response times with AI assistance</li>
                  <li>• 45% more icebreaker adoption</li>
                </ul>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {activeTab === "suggestions" && (
        <div className="space-y-4">
          {suggestions.length > 0 ? (
            suggestions.map((suggestion) => (
              <AISuggestionCard
                key={suggestion.id}
                suggestion={suggestion}
                onAccept={() => handleAcceptSuggestion(suggestion.id)}
                onReject={() => handleRejectSuggestion(suggestion.id)}
              />
            ))
          ) : (
            <Panel className="p-6 text-center">
              <Send className="h-12 w-12 text-gray-400 mx-auto mb-3" />
              <h3 className="font-medium mb-2">No Active Suggestions</h3>
              <p className="text-gray-500">All conversations are using manual replies or previous suggestions have been accepted.</p>
            </Panel>
          )}
        </div>
      )}

      {activeTab === "templates" && (
        <ConversationTemplates
          templates={templates}
          onSelect={handleSelectTemplate}
        />
      )}
    </div>
  );
}
