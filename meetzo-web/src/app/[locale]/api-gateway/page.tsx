"use client";

import { useSession } from "@/hooks/useSession";
import { useApiKeys, useFeatureFlags, useExperiments, useAssignExperimentVariant } from "@/hooks/useAdvancedApi";
import { useState } from "react";

export default function ApiGatewayPage() {
  const { user } = useSession();
  const { apiKeys, createApiKey, revokeApiKey, isLoading, error } = useApiKeys();
  const { data: featureFlags = [], isLoading: flagsLoading } = useFeatureFlags();
  const { data: experiments = [], isLoading: expLoading } = useExperiments();
  const { mutate: assignExperiment } = useAssignExperimentVariant();
  const assignVariant = (experimentKey: string, userId: string) => {
    assignExperiment({ experimentKey, userId });
  };
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>([]);
  
  if (!user) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-2xl font-bold mb-4">API Gateway</h1>
        <p className="text-muted-foreground">Please sign in to access API management.</p>
      </div>
    );
  }

  const availableScopes = [
    "analytics:read",
    "analytics:write",
    "features:read",
    "experiments:read",
    "profiles:read",
    "profiles:write",
    "matches:read",
    "matches:write",
    "chat:read",
    "chat:write"
  ];

  const toggleScope = (scope: string) => {
    setNewKeyScopes(prev => 
      prev.includes(scope) 
        ? prev.filter(s => s !== scope)
        : [...prev, scope]
    );
  };

  const handleCreateKey = async () => {
    const scopes = newKeyScopes.length > 0 ? newKeyScopes : ["analytics:read"];
    try {
      await createApiKey({ name: newKeyName || "New API Key", scopes });
      setNewKeyName("");
      setNewKeyScopes([]);
    } catch (e) {
      console.error("Failed to create key:", e);
    }
  };

  return (
    <div className="max-w-6xl mx-auto py-8 px-4 space-y-8">
      <div>
        <h1 className="text-3xl font-bold mb-2">API Gateway</h1>
        <p className="text-muted-foreground">Manage API keys, feature flags, and experiments</p>
      </div>

      {/* API Keys Section */}
      <section className="bg-card rounded-lg border p-6">
        <h2 className="text-xl font-semibold mb-4">API Keys</h2>
        
        {isLoading ? (
          <p>Loading API keys...</p>
        ) : error ? (
          <p className="text-destructive">Error loading API keys: {error}</p>
        ) : (
          <div className="space-y-4">
            {apiKeys.length === 0 ? (
              <p className="text-muted-foreground">No API keys found. Create one below.</p>
            ) : (
              <div className="grid gap-4">
                {apiKeys.map(key => (
                  <div key={key.id} className="flex items-center justify-between p-4 border rounded">
                    <div>
                      <p className="font-medium">{key.name}</p>
                      <p className="text-sm text-muted-foreground">
                        Scopes: {key.scopes.join(", ")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Created: {new Date(key.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      onClick={() => revokeApiKey(key.id)}
                      className="text-destructive hover:underline text-sm"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Create Key Form */}
        <div className="mt-6 pt-6 border-t">
          <h3 className="text-lg font-medium mb-4">Create New Key</h3>
          <div className="space-y-4">
            <input
              type="text"
              placeholder="Key Name"
              value={newKeyName}
              onChange={e => setNewKeyName(e.target.value)}
              className="w-full p-2 border rounded"
            />
            <div>
              <p className="text-sm font-medium mb-2">Select Scopes</p>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                {availableScopes.map(scope => (
                  <label key={scope} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={newKeyScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                    />
                    <span className="text-sm">{scope}</span>
                  </label>
                ))}
              </div>
            </div>
            <button
              onClick={handleCreateKey}
              disabled={isLoading || newKeyScopes.length === 0}
              className="bg-primary text-primary-foreground px-4 py-2 rounded hover:opacity-90"
            >
              Create API Key
            </button>
          </div>
        </div>
      </section>

      {/* Feature Flags Section */}
      <section className="bg-card rounded-lg border p-6">
        <h2 className="text-xl font-semibold mb-4">Feature Flags</h2>
        
        {flagsLoading ? (
          <p>Loading feature flags...</p>
        ) : (
          <div className="grid gap-4">
            {featureFlags.map(flag => (
              <div key={flag.key} className="flex items-center justify-between p-4 border rounded">
                <div>
                  <p className="font-medium">{flag.name}</p>
                  <p className="text-sm text-muted-foreground">{flag.key}</p>
                </div>
                <label className="flex items-center gap-2">
                  <span className="text-sm">Enabled</span>
                  <input
                    type="checkbox"
                    checked={flag.enabled}
                    readOnly
                    className="cursor-not-allowed opacity-50"
                  />
                </label>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Experiments Section */}
      <section className="bg-card rounded-lg border p-6">
        <h2 className="text-xl font-semibold mb-4">Experiments</h2>
        
        {expLoading ? (
          <p>Loading experiments...</p>
        ) : (
          <div className="space-y-4">
            {experiments.map(exp => (
              <div key={exp.key} className="p-4 border rounded">
                <h3 className="font-medium mb-2">{exp.name}</h3>
                <p className="text-sm text-muted-foreground mb-3">{exp.key}</p>
                <div className="grid gap-2">
                  {exp.variants.map(variant => (
                    <div key={variant.id} className="flex items-center justify-between p-2 bg-muted rounded">
                      <span className="text-sm">{variant.name}</span>
                      <button
                        onClick={() => assignVariant(exp.key, user?.uid || "")}
                        className="text-xs bg-primary text-primary-foreground px-2 py-1 rounded"
                      >
                        Assign
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
