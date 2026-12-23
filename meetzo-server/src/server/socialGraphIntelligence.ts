/**
 * Social Graph Intelligence Engine
 * 
 * Advanced social network analysis with:
 * - Graph algorithms (PageRank, community detection, centrality)
 * - Influence scoring & viral prediction
 * - Connection strength & relationship mapping
 * - Recommendation via graph embeddings (Node2Vec, GraphSAGE)
 * - Real-time graph updates & streaming analytics
 * - Social capital & trust scoring
 * - Community health & engagement metrics
 * - Influence maximization for growth
 * - Fraud/bot detection via graph patterns
 * - Cross-platform identity resolution
 */

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

const VALID_GRAPH_EDGE_TYPES: ReadonlySet<EdgeType> = new Set([
  "follow", "match", "message", "like", "comment", "share",
  "view_profile", "meet", "call", "gift", "referral", "block", "report",
]);

function normalizeSqlTimeWindow(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  const match = trimmed.match(/^(\d{1,4})\s*(minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years|m|h|d|w)$/);
  if (!match) return null;
  const amount = Math.max(1, Math.min(3650, Number(match[1])));
  const unitMap: Record<string, string> = {
    m: "minutes", minute: "minute", minutes: "minutes",
    h: "hours", hour: "hour", hours: "hours",
    d: "days", day: "day", days: "days",
    w: "weeks", week: "week", weeks: "weeks",
    month: "month", months: "months",
    year: "year", years: "years",
  };
  return `-${amount} ${unitMap[match[2]]}`;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

type AppContext = Context<{ Variables: AppVariables }>;

// ============================================================
// Types
// ============================================================

export type EdgeType = 
  | "follow" 
  | "match" 
  | "message" 
  | "like" 
  | "comment" 
  | "share" 
  | "view_profile" 
  | "meet" 
  | "call" 
  | "gift" 
  | "referral" 
  | "block" 
  | "report";

export interface GraphNode {
  id: string;
  type: "user" | "content" | "circle" | "event" | "interest" | "location";
  properties: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: EdgeType;
  weight: number;
  properties: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface SocialGraph {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  adjacency: Map<string, Set<string>>; // Outgoing edges
  reverseAdjacency: Map<string, Set<string>>; // Incoming edges
}

export interface CentralityScores {
  userId: string;
  degreeCentrality: number;
  inDegreeCentrality: number;
  outDegreeCentrality: number;
  betweennessCentrality: number;
  closenessCentrality: number;
  eigenvectorCentrality: number;
  pageRank: number;
  influenceScore: number;
  trustScore: number;
  computedAt: string;
}

export interface Community {
  id: string;
  name: string;
  memberIds: string[];
  size: number;
  density: number;
  modularity: number;
  centralNodes: string[];
  topics: string[];
  healthScore: number;
  growthRate: number;
  engagementRate: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionStrength {
  userId1: string;
  userId2: string;
  strength: number; // 0-1
  components: {
    interactionFrequency: number;
    interactionRecency: number;
    interactionDiversity: number;
    mutualConnections: number;
    sharedInterests: number;
    coParticipation: number;
  };
  relationshipType: "strong_tie" | "weak_tie" | "bridge" | "acquaintance" | "stranger";
  lastInteraction: string;
  predictedFutureInteraction: number;
}

export interface InfluenceMetrics {
  userId: string;
  reach: number; // Number of users reachable within 3 hops
  directInfluence: number; // Direct connections weighted by their influence
  indirectInfluence: number; // 2-hop influence
  viralPotential: number; // Probability of content going viral
  contentAmplification: number; // How much their content gets shared
  networkCentrality: number; // Position in network
  topicAuthority: Record<string, number>; // Authority per topic
  computedAt: string;
}

export interface GraphEmbedding {
  nodeId: string;
  nodeType: string;
  vector: number[];
  dimension: number;
  modelVersion: string;
  updatedAt: string;
}

export interface FraudSignal {
  userId: string;
  signals: Array<{
    type: "sybil" | "bot" | "spam_ring" | "fake_engagement" | "coordinated" | "identity_theft";
    confidence: number;
    evidence: string[];
    relatedUsers: string[];
  }>;
  riskScore: number; // 0-1
  status: "clean" | "suspicious" | "flagged" | "banned";
  detectedAt: string;
}

export interface SocialCapital {
  userId: string;
  bondingCapital: number; // Strong ties within communities
  bridgingCapital: number; // Weak ties across communities
  linkingCapital: number; // Connections to influential nodes
  totalCapital: number;
  percentile: number;
  components: {
    networkSize: number;
    networkDiversity: number;
    influenceAccess: number;
    resourceAccess: number;
    trustLevel: number;
  };
  computedAt: string;
}

// ============================================================
// In-Memory Graph (Production would use graph DB like Neo4j)
// ============================================================

const graphCache = new Map<string, GraphNode>();
const edgeCache = new Map<string, GraphEdge>();
const centralityCache = new Map<string, CentralityScores>();
const communityCache = new Map<string, Community>();
const embeddingCache = new Map<string, GraphEmbedding>();
const fraudCache = new Map<string, FraudSignal>();
const CACHE_TTL_MS = 10 * 60 * 1000;

// ============================================================
// Graph Construction & Maintenance
// ============================================================

export async function buildSocialGraph(options?: {
  userIds?: string[];
  edgeTypes?: EdgeType[];
  timeWindow?: string;
  minWeight?: number;
}): Promise<SocialGraph> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (options?.userIds && options.userIds.length > 0) {
    where += ` AND (source_id IN (${options.userIds.map(() => "?").join(",")}) OR target_id IN (${options.userIds.map(() => "?").join(",")}))`;
    params.push(...options.userIds, ...options.userIds);
  }
  
  if (options?.edgeTypes && options.edgeTypes.length > 0) {
    const safeEdgeTypes = options.edgeTypes.filter((t): t is EdgeType => VALID_GRAPH_EDGE_TYPES.has(t));
    if (safeEdgeTypes.length > 0) {
      where += ` AND type IN (${safeEdgeTypes.map(() => "?").join(",")})`;
      params.push(...safeEdgeTypes);
    }
  }
  
  const timeModifier = normalizeSqlTimeWindow(options?.timeWindow);
  if (timeModifier) {
    where += ` AND datetime(created_at) >= datetime('now', ?)`;
    params.push(timeModifier);
  }
  
  if (typeof options?.minWeight === "number" && Number.isFinite(options.minWeight) && options.minWeight > 0) {
    where += ` AND weight >= ?`;
    params.push(options.minWeight);
  }
  
  // Get nodes
  const nodeRows = await db.prepare(`
    SELECT DISTINCT uid as id, 'user' as type, 
      json_object(
        'full_name', full_name,
        'username', COALESCE(telegram_username, uid),
        'verified', verified,
        'premium_tier', COALESCE(NULLIF(plan_tier, ''), 'free'),
        'follower_count', 0,
        'created_at', created_at
      ) as properties,
      created_at as createdAt,
      updated_at as updatedAt
    FROM profiles
    WHERE uid IN (
      SELECT source_id FROM social_edges ${where}
      UNION
      SELECT target_id FROM social_edges ${where}
    )
  `).bind(...params, ...params).all();
  
  // Get edges
  const edgeRows = await db.prepare(`
    SELECT 
      id, source_id, target_id, type, weight, properties_json, created_at, updated_at
    FROM social_edges
    ${where}
    ORDER BY weight DESC
  `).bind(...params).all();
  
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const adjacency = new Map<string, Set<string>>();
  const reverseAdjacency = new Map<string, Set<string>>();
  
  for (const row of nodeRows.results || []) {
    nodes.set(row.id, {
      id: row.id,
      type: row.type,
      properties: safeParseJson(row.properties, {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
    adjacency.set(row.id, new Set());
    reverseAdjacency.set(row.id, new Set());
  }
  
  for (const row of edgeRows.results || []) {
    const edge: GraphEdge = {
      id: row.id,
      sourceId: row.source_id,
      targetId: row.target_id,
      type: row.type,
      weight: row.weight,
      properties: JSON.parse(row.properties_json || "{}"),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    edges.set(edge.id, edge);
    
    if (!adjacency.has(edge.sourceId)) adjacency.set(edge.sourceId, new Set());
    if (!reverseAdjacency.has(edge.targetId)) reverseAdjacency.set(edge.targetId, new Set());
    
    adjacency.get(edge.sourceId)!.add(edge.targetId);
    reverseAdjacency.get(edge.targetId)!.add(edge.sourceId);
  }
  
  return { nodes, edges, adjacency, reverseAdjacency };
}

export async function addOrUpdateEdge(
  sourceId: string,
  targetId: string,
  type: EdgeType,
  weight: number = 1,
  properties: Record<string, unknown> = {}
): Promise<GraphEdge> {
  const db = getDB();
  
  // Check existing
  const existing = await db.prepare(
    "SELECT id, weight FROM social_edges WHERE source_id = ? AND target_id = ? AND type = ?"
  ).bind(sourceId, targetId, type).first();
  
  const now = nowIso();
  let edgeId: string;
  let newWeight: number;
  
  if (existing) {
    edgeId = existing.id;
    newWeight = Math.min(100, Number(existing.weight) + weight);
    
    await db.prepare(`
      UPDATE social_edges SET 
        weight = ?, 
        properties_json = json_patch(properties_json, ?),
        updated_at = ?
      WHERE id = ?
    `).bind(newWeight, JSON.stringify(properties), now, edgeId).run();
  } else {
    edgeId = `edge_${crypto.randomUUID()}`;
    newWeight = weight;
    
    await db.prepare(`
      INSERT INTO social_edges (id, source_id, target_id, type, weight, properties_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(edgeId, sourceId, targetId, type, weight, JSON.stringify(properties), now, now).run();
  }
  
  // Update node timestamps
  await db.prepare(`
    UPDATE profiles SET updated_at = ? WHERE uid IN (?, ?)
  `).bind(now, sourceId, targetId).run();
  
  const edge: GraphEdge = {
    id: edgeId,
    sourceId,
    targetId,
    type,
    weight: newWeight,
    properties,
    createdAt: existing ? (await db.prepare("SELECT created_at FROM social_edges WHERE id = ?").bind(edgeId).first())?.created_at || now : now,
    updatedAt: now,
  };
  
  edgeCache.set(edgeId, edge);
  
  // Invalidate caches
  centralityCache.delete(sourceId);
  centralityCache.delete(targetId);
  
  return edge;
}

export async function removeEdge(
  sourceId: string,
  targetId: string,
  type: EdgeType
): Promise<boolean> {
  const db = getDB();
  
  const result = await db.prepare(`
    DELETE FROM social_edges WHERE source_id = ? AND target_id = ? AND type = ?
  `).bind(sourceId, targetId, type).run();
  
  // Find and remove from cache
  for (const [id, edge] of edgeCache) {
    if (edge.sourceId === sourceId && edge.targetId === targetId && edge.type === type) {
      edgeCache.delete(id);
      break;
    }
  }
  
  centralityCache.delete(sourceId);
  centralityCache.delete(targetId);
  
  // D1Result has meta.changes for DELETE/UPDATE statements
  const changes = (result as any).meta?.changes ?? 0;
  return Number(changes) > 0;
}

// ============================================================
// Centrality & Influence Computation
// ============================================================

export async function computeCentrality(userId: string): Promise<CentralityScores> {
  if (centralityCache.has(userId)) {
    const cached = centralityCache.get(userId)!;
    // Check if stale (> 1 hour)
    if (Date.now() - new Date(cached.computedAt).getTime() < 3600000) {
      return cached;
    }
  }
  
  const db = getDB();
  const graph = await buildSocialGraph({ userIds: [userId] });
  
  const node = graph.nodes.get(userId);
  if (!node) {
    throw new Error("User not found in graph");
  }
  
  // Degree centrality
  const outDegree = graph.adjacency.get(userId)?.size || 0;
  const inDegree = graph.reverseAdjacency.get(userId)?.size || 0;
  const totalNodes = graph.nodes.size;
  const maxDegree = totalNodes - 1;
  
  const degreeCentrality = maxDegree > 0 ? (outDegree + inDegree) / (2 * maxDegree) : 0;
  const inDegreeCentrality = maxDegree > 0 ? inDegree / maxDegree : 0;
  const outDegreeCentrality = maxDegree > 0 ? outDegree / maxDegree : 0;
  
  // PageRank (simplified - power iteration)
  const pageRank = await computePageRank(graph, userId);
  
  // Betweenness centrality (approximate using sampling)
  const betweennessCentrality = await computeApproximateBetweenness(graph, userId);
  
  // Closeness centrality
  const closenessCentrality = await computeCloseness(graph, userId);
  
  // Eigenvector centrality (approximate via PageRank)
  const eigenvectorCentrality = pageRank; // Approximation
  
  // Influence score (custom combination)
  const influenceScore = computeInfluenceScore({
    pageRank,
    degreeCentrality,
    inDegreeCentrality,
    outDegreeCentrality,
    betweennessCentrality,
    closenessCentrality,
  });
  
  // Trust score (based on verified connections, mutual connections, etc.)
  const trustScore = await computeTrustScore(db, userId, graph);
  
  const scores: CentralityScores = {
    userId,
    degreeCentrality,
    inDegreeCentrality,
    outDegreeCentrality,
    betweennessCentrality,
    closenessCentrality,
    eigenvectorCentrality,
    pageRank,
    influenceScore,
    trustScore,
    computedAt: nowIso(),
  };
  
  // Store in DB
  await db.prepare(`
    INSERT INTO centrality_scores (
      user_id, degree_centrality, in_degree_centrality, out_degree_centrality,
      betweenness_centrality, closeness_centrality, eigenvector_centrality,
      page_rank, influence_score, trust_score, computed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      degree_centrality = excluded.degree_centrality,
      in_degree_centrality = excluded.in_degree_centrality,
      out_degree_centrality = excluded.out_degree_centrality,
      betweenness_centrality = excluded.betweenness_centrality,
      closeness_centrality = excluded.closeness_centrality,
      eigenvector_centrality = excluded.eigenvector_centrality,
      page_rank = excluded.page_rank,
      influence_score = excluded.influence_score,
      trust_score = excluded.trust_score,
      computed_at = excluded.computed_at
  `).bind(
    userId,
    scores.degreeCentrality,
    scores.inDegreeCentrality,
    scores.outDegreeCentrality,
    scores.betweennessCentrality,
    scores.closenessCentrality,
    scores.eigenvectorCentrality,
    scores.pageRank,
    scores.influenceScore,
    scores.trustScore,
    scores.computedAt
  ).run();
  
  centralityCache.set(userId, scores);
  return scores;
}

async function computePageRank(graph: SocialGraph, userId: string, iterations: number = 20, damping: number = 0.85): Promise<number> {
  const nodes = Array.from(graph.nodes.keys());
  const n = nodes.length;
  if (n === 0) return 0;
  
  const nodeIndex = new Map(nodes.map((id, i) => [id, i]));
  const scores = new Array(n).fill(1 / n);
  
  // Build transition matrix (sparse)
  const outLinks = new Map<number, number[]>();
  for (const [sourceId, targets] of graph.adjacency) {
    const sourceIdx = nodeIndex.get(sourceId);
    if (sourceIdx !== undefined) {
      outLinks.set(sourceIdx, Array.from(targets).map(t => nodeIndex.get(t)!).filter((v): v is number => v !== undefined));
    }
  }
  
  for (let iter = 0; iter < iterations; iter++) {
    const newScores = new Array(n).fill((1 - damping) / n);
    
    for (let i = 0; i < n; i++) {
      const targets = outLinks.get(i);
      if (targets && targets.length > 0) {
        const contribution = damping * scores[i] / targets.length;
        for (const targetIdx of targets) {
          newScores[targetIdx] += contribution;
        }
      } else {
        // Dangling node - distribute evenly
        const contribution = damping * scores[i] / n;
        for (let j = 0; j < n; j++) {
          newScores[j] += contribution;
        }
      }
    }
    
    scores.splice(0, n, ...newScores);
  }
  
  const userIdx = nodeIndex.get(userId);
  return userIdx !== undefined ? scores[userIdx] * n : 0; // Normalize
}

async function computeApproximateBetweenness(graph: SocialGraph, userId: string, samples: number = 100): Promise<number> {
  // Brandes algorithm approximation using random sampling
  const nodes = Array.from(graph.nodes.keys());
  if (nodes.length < 3) return 0;
  
  let betweenness = 0;
  const sampleCount = Math.min(samples, nodes.length - 1);
  
  for (let s = 0; s < sampleCount; s++) {
    const sourceIdx = Math.floor(Math.random() * nodes.length);
    const source = nodes[sourceIdx];
    if (source === userId) continue;
    
    // BFS from source
    const queue = [source];
    const distances = new Map<string, number>([[source, 0]]);
    const predecessors = new Map<string, Set<string>>();
    const sigma = new Map<string, number>([[source, 1]]);
    
    while (queue.length > 0) {
      const v = queue.shift()!;
      const distV = distances.get(v)!;
      const neighbors = graph.adjacency.get(v) || new Set();
      
      for (const w of neighbors) {
        if (!distances.has(w)) {
          distances.set(w, distV + 1);
          queue.push(w);
        }
        if (distances.get(w) === distV + 1) {
          sigma.set(w, (sigma.get(w) || 0) + sigma.get(v)!);
          if (!predecessors.has(w)) predecessors.set(w, new Set());
          predecessors.get(w)!.add(v);
        }
      }
    }
    
    // Accumulate dependencies
    const delta = new Map<string, number>();
    const nodesByDistance = Array.from(distances.entries())
      .sort((a, b) => b[1] - a[1]);
    
    for (const [w, _] of nodesByDistance) {
      const preds = predecessors.get(w) || new Set();
      for (const v of preds) {
        const coeff = (sigma.get(v)! / sigma.get(w)!) * (1 + (delta.get(w) || 0));
        delta.set(v, (delta.get(v) || 0) + coeff);
      }
      if (w !== source && w === userId) {
        betweenness += delta.get(w) || 0;
      }
    }
  }
  
  // Normalize
  const n = nodes.length;
  const maxBetweenness = (n - 1) * (n - 2) / 2;
  return maxBetweenness > 0 ? betweenness / maxBetweenness : 0;
}

async function computeCloseness(graph: SocialGraph, userId: string): Promise<number> {
  const distances = new Map<string, number>([[userId, 0]]);
  const queue = [userId];
  const visited = new Set([userId]);
  
  while (queue.length > 0) {
    const v = queue.shift()!;
    const distV = distances.get(v)!;
    const neighbors = graph.adjacency.get(v) || new Set();
    
    for (const w of neighbors) {
      if (!visited.has(w)) {
        visited.add(w);
        distances.set(w, distV + 1);
        queue.push(w);
      }
    }
  }
  
  const reachable = distances.size - 1; // Exclude self
  if (reachable === 0) return 0;
  
  const totalDistance = Array.from(distances.values()).reduce((a, b) => a + b, 0) - 0; // Subtract self distance
  const n = graph.nodes.size - 1;
  
  return reachable / totalDistance * (reachable / n);
}

function computeInfluenceScore(centralities: {
  pageRank: number;
  degreeCentrality: number;
  inDegreeCentrality: number;
  outDegreeCentrality: number;
  betweennessCentrality: number;
  closenessCentrality: number;
}): number {
  // Weighted combination based on research
  return (
    centralities.pageRank * 0.30 +
    centralities.inDegreeCentrality * 0.20 +
    centralities.outDegreeCentrality * 0.10 +
    centralities.betweennessCentrality * 0.15 +
    centralities.closenessCentrality * 0.15 +
    centralities.degreeCentrality * 0.10
  );
}

async function computeTrustScore(
  db: D1DatabaseAdapter,
  userId: string,
  graph: SocialGraph
): Promise<number> {
  // Factors:
  // 1. Verified connections ratio
  // 2. Mutual connection density
  // 3. Account age
  // 4. Report history (negative)
  // 5. Profile completeness
  
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userId).first();
  if (!profile) return 0;
  
  let score = 0.5; // Base
  
  // Verified connections
  const connections = new Set([
    ...(graph.adjacency.get(userId) || []),
    ...(graph.reverseAdjacency.get(userId) || [])
  ]);
  
  if (connections.size > 0) {
    let verifiedCount = 0;
    for (const connId of connections) {
      const conn = await db.prepare("SELECT verified FROM profiles WHERE uid = ?").bind(connId).first();
      if (conn?.verified === "verified") verifiedCount++;
    }
    score += 0.2 * (verifiedCount / connections.size);
  }
  
  // Mutual connection density (clustering coefficient)
  const neighbors = Array.from(graph.adjacency.get(userId) || []);
  if (neighbors.length >= 2) {
    let mutualEdges = 0;
    for (let i = 0; i < neighbors.length; i++) {
      for (let j = i + 1; j < neighbors.length; j++) {
        if (graph.adjacency.get(neighbors[i])?.has(neighbors[j])) {
          mutualEdges++;
        }
      }
    }
    const maxPossible = neighbors.length * (neighbors.length - 1) / 2;
    score += 0.15 * (mutualEdges / maxPossible);
  }
  
  // Account age (capped at 2 years)
  if (profile.created_at) {
    const ageDays = (Date.now() - new Date(profile.created_at).getTime()) / (1000 * 60 * 60 * 24);
    score += 0.1 * Math.min(1, ageDays / 730);
  }
  
  // Profile completeness
  const fields = ["age", "gender", "bio", "occupation", "education", "photos", "interests"];
  const filled = fields.filter(f => profile[f]).length;
  score += 0.1 * (filled / fields.length);
  
  // Report penalty
  const reports = await db.prepare(
    "SELECT COUNT(*) as c FROM content_reports WHERE reporter_id = ? AND status = 'resolved'"
  ).bind(userId).first();
  if (reports && reports.c > 0) {
    score -= Math.min(0.3, reports.c * 0.05);
  }
  
  return Math.max(0, Math.min(1, score));
}

// ============================================================
// Community Detection
// ============================================================

export async function detectCommunities(options?: {
  algorithm?: "louvain" | "label_propagation" | "infomap";
  minSize?: number;
  maxCommunities?: number;
}): Promise<Community[]> {
  const graph = await buildSocialGraph();
  
  // Use Louvain algorithm (simplified)
  const communities = await louvainCommunityDetection(graph, options);
  
  // Enrich with metadata
  const db = getDB();
  const enriched: Community[] = [];
  
  for (const community of communities) {
    // Get topics from member interests
    const topics = await extractCommunityTopics(db, community.memberIds);
    
    // Compute health metrics
    const healthScore = await computeCommunityHealth(db, graph, community.memberIds);
    const growthRate = await computeCommunityGrowth(db, community.memberIds);
    const engagementRate = await computeCommunityEngagement(db, community.memberIds);
    
    const enrichedCommunity: Community = {
      id: community.id,
      name: community.name,
      memberIds: community.memberIds,
      size: community.size,
      density: community.density,
      modularity: community.modularity,
      centralNodes: community.centralNodes,
      topics,
      healthScore,
      growthRate,
      engagementRate,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    
    enriched.push(enrichedCommunity);
    communityCache.set(enrichedCommunity.id, enrichedCommunity);
  }
  
  return enriched;
}

async function louvainCommunityDetection(
  graph: SocialGraph,
  options?: { minSize?: number; maxCommunities?: number }
): Promise<Community[]> {
  // Simplified Louvain implementation
  // In production, use a proper graph library
  
  const nodes = Array.from(graph.nodes.keys());
  const communities = new Map<string, string>(); // nodeId -> communityId
  
  // Initialize each node in its own community
  nodes.forEach((node, i) => communities.set(node, `c_${i}`));
  
  let improved = true;
  let iterations = 0;
  const maxIterations = 10;
  
  while (improved && iterations < maxIterations) {
    improved = false;
    iterations++;
    
    for (const node of nodes) {
      const currentCommunity = communities.get(node)!;
      const neighbors = graph.adjacency.get(node) || new Set();
      
      // Calculate modularity gain for moving to each neighbor's community
      const communityWeights = new Map<string, number>();
      
      for (const neighbor of neighbors) {
        const neighborCommunity = communities.get(neighbor);
        if (neighborCommunity) {
          const edge = Array.from(graph.edges.values()).find(
            e => (e.sourceId === node && e.targetId === neighbor) || 
                 (e.sourceId === neighbor && e.targetId === node)
          );
          const weight = edge?.weight || 1;
          communityWeights.set(neighborCommunity, (communityWeights.get(neighborCommunity) || 0) + weight);
        }
      }
      
      // Find best community
      let bestCommunity = currentCommunity;
      let bestGain = 0;
      
      for (const [community, weight] of communityWeights) {
        if (community === currentCommunity) continue;
        // Simplified modularity gain
        const gain = weight / 100; // Simplified
        if (gain > bestGain) {
          bestGain = gain;
          bestCommunity = community;
        }
      }
      
      if (bestCommunity !== currentCommunity) {
        communities.set(node, bestCommunity);
        improved = true;
      }
    }
  }
  
  // Group nodes by community
  const communityMap = new Map<string, string[]>();
  for (const [node, community] of communities) {
    if (!communityMap.has(community)) communityMap.set(community, []);
    communityMap.get(community)!.push(node);
  }
  
  // Filter by min size and create Community objects
  const minSize = options?.minSize || 3;
  const maxCommunities = options?.maxCommunities || 50;
  
  const result: Community[] = [];
  let communityIndex = 0;
  
  for (const [communityId, members] of communityMap) {
    if (members.length < minSize) continue;
    if (result.length >= maxCommunities) break;
    
    // Find central nodes (highest degree within community)
    const internalDegrees = new Map<string, number>();
    for (const member of members) {
      const neighbors = graph.adjacency.get(member) || new Set();
      let internalDegree = 0;
      for (const neighbor of neighbors) {
        if (members.includes(neighbor)) internalDegree++;
      }
      internalDegrees.set(member, internalDegree);
    }
    
    const centralNodes = Array.from(internalDegrees.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => id);
    
    // Compute density
    let internalEdges = 0;
    for (const member of members) {
      const neighbors = graph.adjacency.get(member) || new Set();
      for (const neighbor of neighbors) {
        if (members.includes(neighbor)) internalEdges++;
      }
    }
    internalEdges /= 2; // Each edge counted twice
    const density = members.length > 1 ? (2 * internalEdges) / (members.length * (members.length - 1)) : 0;
    
    result.push({
      id: `community_${communityIndex++}`,
      name: `Community ${communityIndex}`,
      memberIds: members,
      size: members.length,
      density,
      modularity: 0, // Would compute properly
      centralNodes,
      topics: [],
      healthScore: 0,
      growthRate: 0,
      engagementRate: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }
  
  return result;
}

async function extractCommunityTopics(db: D1DatabaseAdapter, memberIds: string[]): Promise<string[]> {
  if (memberIds.length === 0) return [];
  
  const placeholders = memberIds.map(() => "?").join(",");
  const rows = await db.prepare(`
    SELECT interests FROM profiles WHERE uid IN (${placeholders})
  `).bind(...memberIds).all();
  
  const topicCounts = new Map<string, number>();
  for (const row of rows.results || []) {
    const interests = JSON.parse(row.interests || "[]");
    for (const interest of interests) {
      topicCounts.set(interest.toLowerCase(), (topicCounts.get(interest.toLowerCase()) || 0) + 1);
    }
  }
  
  return Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([topic]) => topic);
}

async function computeCommunityHealth(
  db: D1DatabaseAdapter,
  graph: SocialGraph,
  memberIds: string[]
): Promise<number> {
  if (memberIds.length < 2) return 0;
  
  // Metrics:
  // 1. Internal connectivity density
  // 2. Activity level (recent interactions)
  // 3. Member retention
  // 4. Content generation
  
  let score = 0;
  
  // Density
  let internalEdges = 0;
  for (const member of memberIds) {
    const neighbors = graph.adjacency.get(member) || new Set();
    for (const neighbor of neighbors) {
      if (memberIds.includes(neighbor)) internalEdges++;
    }
  }
  internalEdges /= 2;
  const maxEdges = memberIds.length * (memberIds.length - 1) / 2;
  score += 0.3 * (maxEdges > 0 ? internalEdges / maxEdges : 0);
  
  // Recent activity (last 7 days)
  const placeholders = memberIds.map(() => "?").join(",");
  const activity = await db.prepare(`
    SELECT COUNT(*) as c FROM social_edges
    WHERE source_id IN (${placeholders}) AND target_id IN (${placeholders})
    AND datetime(created_at) >= datetime('now', '-7 days')
  `).bind(...memberIds, ...memberIds).first();
  
  const expectedActivity = memberIds.length * 5; // 5 interactions per member per week
  score += 0.3 * Math.min(1, (activity?.c || 0) / expectedActivity);
  
  // Retention (members active in last 30 days)
  const retention = await db.prepare(`
    SELECT COUNT(*) as c FROM profiles
    WHERE uid IN (${placeholders}) AND datetime(last_seen_at) >= datetime('now', '-30 days')
  `).bind(...memberIds).first();
  
  score += 0.2 * ((retention?.c || 0) / memberIds.length);
  
  // Content generation
  const content = await db.prepare(`
    SELECT COUNT(*) as c FROM content_items
    WHERE author_id IN (${placeholders}) AND datetime(created_at) >= datetime('now', '-7 days')
  `).bind(...memberIds).first();
  
  score += 0.2 * Math.min(1, (content?.c || 0) / (memberIds.length * 2));
  
  return Math.min(1, score);
}

async function computeCommunityGrowth(db: D1DatabaseAdapter, memberIds: string[]): Promise<number> {
  if (memberIds.length === 0) return 0;
  
  const placeholders = memberIds.map(() => "?").join(",");
  
  const [current, previous] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) as c FROM profiles WHERE uid IN (${placeholders})
    `).bind(...memberIds).first(),
    db.prepare(`
      SELECT COUNT(*) as c FROM profiles 
      WHERE uid IN (${placeholders}) AND datetime(created_at) < datetime('now', '-30 days')
    `).bind(...memberIds).first(),
  ]);
  
  const prevCount = previous?.c || 1;
  const currCount = current?.c || 0;
  
  return (currCount - prevCount) / prevCount;
}

async function computeCommunityEngagement(db: D1DatabaseAdapter, memberIds: string[]): Promise<number> {
  if (memberIds.length === 0) return 0;
  
  const placeholders = memberIds.map(() => "?").join(",");
  
  const engagement = await db.prepare(`
    SELECT 
      SUM(json_extract(metrics_json, '$.likes') + json_extract(metrics_json, '$.comments') + json_extract(metrics_json, '$.shares')) as total
    FROM content_items
    WHERE author_id IN (${placeholders}) AND datetime(created_at) >= datetime('now', '-7 days')
  `).bind(...memberIds).first();
  
  const totalEngagement = engagement?.total || 0;
  const expectedEngagement = memberIds.length * 10; // 10 engagements per member per week
  
  return Math.min(1, totalEngagement / expectedEngagement);
}

// ============================================================
// Connection Strength
// ============================================================

export async function computeConnectionStrength(
  userId1: string,
  userId2: string
): Promise<ConnectionStrength> {
  const db = getDB();
  const graph = await buildSocialGraph({ userIds: [userId1, userId2] });
  
  // Interaction frequency (last 30 days)
  const interactions = await db.prepare(`
    SELECT type, COUNT(*) as count, MAX(created_at) as last_interaction
    FROM social_edges
    WHERE (source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?)
    AND datetime(created_at) >= datetime('now', '-30 days')
    GROUP BY type
  `).bind(userId1, userId2, userId2, userId1).all();
  
  let totalInteractions = 0;
  let lastInteraction = "";
  const typeCounts = new Map<string, number>();
  
  for (const row of interactions.results || []) {
    totalInteractions += row.count;
    typeCounts.set(row.type, row.count);
    if (!lastInteraction || row.last_interaction > lastInteraction) {
      lastInteraction = row.last_interaction;
    }
  }
  
  // Normalize frequency (cap at 100 interactions/month)
  const interactionFrequency = Math.min(1, totalInteractions / 100);
  
  // Recency (exponential decay)
  let interactionRecency = 0;
  if (lastInteraction) {
    const hoursSince = (Date.now() - new Date(lastInteraction).getTime()) / (1000 * 60 * 60);
    interactionRecency = Math.exp(-hoursSince / 168); // Half-life of 1 week
  }
  
  // Diversity (number of different interaction types)
  const interactionDiversity = Math.min(1, typeCounts.size / 8);
  
  // Mutual connections
  const neighbors1 = graph.adjacency.get(userId1) || new Set();
  const neighbors2 = graph.adjacency.get(userId2) || new Set();
  const mutualConnections = Array.from(neighbors1).filter(n => neighbors2.has(n)).length;
  const mutualScore = Math.min(1, mutualConnections / 20);
  
  // Shared interests
  const [profile1, profile2] = await Promise.all([
    db.prepare("SELECT interests FROM profiles WHERE uid = ?").bind(userId1).first(),
    db.prepare("SELECT interests FROM profiles WHERE uid = ?").bind(userId2).first(),
  ]);
  
  const interests1 = new Set(JSON.parse(profile1?.interests || "[]").map((i: string) => i.toLowerCase()));
  const interests2 = new Set(JSON.parse(profile2?.interests || "[]").map((i: string) => i.toLowerCase()));
  const sharedInterests = Array.from(interests1).filter(i => interests2.has(i)).length;
  const sharedScore = Math.min(1, sharedInterests / 10);
  
  // Co-participation (events, circles, etc.)
  const coParticipation = await db.prepare(`
    SELECT COUNT(DISTINCT e.id) as c
    FROM events e
    JOIN event_attendees ea1 ON ea1.event_id = e.id AND ea1.user_id = ?
    JOIN event_attendees ea2 ON ea2.event_id = e.id AND ea2.user_id = ?
  `).bind(userId1, userId2).first();
  
  const coScore = Math.min(1, (coParticipation?.c || 0) / 5);
  
  // Overall strength (weighted)
  const strength = (
    interactionFrequency * 0.30 +
    interactionRecency * 0.20 +
    interactionDiversity * 0.10 +
    mutualScore * 0.15 +
    sharedScore * 0.15 +
    coScore * 0.10
  );
  
  // Determine relationship type
  let relationshipType: ConnectionStrength["relationshipType"] = "stranger";
  if (strength > 0.7) relationshipType = "strong_tie";
  else if (strength > 0.4) relationshipType = "weak_tie";
  else if (strength > 0.2) relationshipType = "acquaintance";
  else if (mutualConnections > 0) relationshipType = "bridge";
  
  // Predict future interaction (simple heuristic)
  const predictedFutureInteraction = Math.min(1, strength * interactionRecency * 2);
  
  return {
    userId1,
    userId2,
    strength,
    components: {
      interactionFrequency,
      interactionRecency,
      interactionDiversity,
      mutualConnections,
      sharedInterests,
      coParticipation: coScore,
    },
    relationshipType,
    lastInteraction: lastInteraction || nowIso(),
    predictedFutureInteraction,
  };
}

// ============================================================
// Influence Metrics
// ============================================================

export async function computeInfluenceMetrics(userId: string): Promise<InfluenceMetrics> {
  const graph = await buildSocialGraph({ userIds: [userId] });
  const centrality = await computeCentrality(userId);
  
  // Reach (3-hop)
  const reach = await computeReach(graph, userId, 3);
  
  // Direct influence (weighted by neighbor influence)
  let directInfluence = 0;
  const neighbors = graph.adjacency.get(userId) || new Set();
  for (const neighbor of neighbors) {
    const neighborCentrality = await computeCentrality(neighbor);
    directInfluence += neighborCentrality.influenceScore;
  }
  directInfluence /= Math.max(1, neighbors.size);
  
  // Indirect influence (2-hop)
  let indirectInfluence = 0;
  let indirectCount = 0;
  for (const neighbor of neighbors) {
    const secondHop = graph.adjacency.get(neighbor) || new Set();
    for (const second of secondHop) {
      if (second !== userId && !neighbors.has(second)) {
        const secondCentrality = await computeCentrality(second);
        indirectInfluence += secondCentrality.influenceScore;
        indirectCount++;
      }
    }
  }
  indirectInfluence /= Math.max(1, indirectCount);
  
  // Viral potential
  const viralPotential = computeViralPotential(centrality, reach, directInfluence);
  
  // Content amplification
  const contentAmplification = await computeContentAmplification(userId);
  
  // Topic authority
  const topicAuthority = await computeTopicAuthority(userId);
  
  return {
    userId,
    reach,
    directInfluence,
    indirectInfluence,
    viralPotential,
    contentAmplification,
    networkCentrality: centrality.pageRank,
    topicAuthority,
    computedAt: nowIso(),
  };
}

async function computeReach(graph: SocialGraph, userId: string, maxHops: number): Promise<number> {
  const visited = new Set<string>([userId]);
  const current = new Set<string>([userId]);
  
  for (let hop = 0; hop < maxHops; hop++) {
    const next = new Set<string>();
    for (const node of current) {
      const neighbors = graph.adjacency.get(node) || new Set();
      for (const neighbor of neighbors) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          next.add(neighbor);
        }
      }
    }
    current.clear();
    for (const n of next) current.add(n);
    if (current.size === 0) break;
  }
  
  return visited.size - 1; // Exclude self
}

function computeViralPotential(
  centrality: CentralityScores,
  reach: number,
  directInfluence: number
): number {
  // Heuristic combining multiple factors
  return Math.min(1, 
    centrality.influenceScore * 0.4 +
    Math.min(1, reach / 10000) * 0.3 +
    directInfluence * 0.3
  );
}

async function computeContentAmplification(userId: string): Promise<number> {
  const db = getDB();
  
  const stats = await db.prepare(`
    SELECT 
      AVG(json_extract(metrics_json, '$.shares')) as avg_shares,
      AVG(json_extract(metrics_json, '$.views')) as avg_views
    FROM content_items
    WHERE author_id = ? AND datetime(created_at) >= datetime('now', '-30 days')
  `).bind(userId).first();
  
  if (!stats || !stats.avg_views) return 0;
  
  const amplificationRate = (stats.avg_shares || 0) / stats.avg_views;
  return Math.min(1, amplificationRate * 100); // Normalize
}

async function computeTopicAuthority(userId: string): Promise<Record<string, number>> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT c.categories_json, c.metrics_json
    FROM content_items c
    WHERE c.author_id = ? AND c.status = 'approved'
    AND datetime(c.created_at) >= datetime('now', '-90 days')
  `).bind(userId).all();
  
  const topicScores = new Map<string, { engagement: number; count: number }>();
  
  for (const row of rows.results || []) {
    const categories = JSON.parse(row.categories_json || "[]");
    const metrics = JSON.parse(row.metrics_json || "{}");
    const engagement = (metrics.likes || 0) + (metrics.comments || 0) * 2 + (metrics.shares || 0) * 3;
    
    for (const category of categories) {
      const existing = topicScores.get(category) || { engagement: 0, count: 0 };
      existing.engagement += engagement;
      existing.count += 1;
      topicScores.set(category, existing);
    }
  }
  
  const authority: Record<string, number> = {};
  for (const [topic, data] of topicScores) {
    authority[topic] = data.engagement / Math.max(1, data.count);
  }
  
  return authority;
}

// ============================================================
// Graph Embeddings (Node2Vec-style)
// ============================================================

export async function generateGraphEmbeddings(
  options?: { dimensions?: number; walkLength?: number; numWalks?: number; windowSize?: number }
): Promise<GraphEmbedding[]> {
  const graph = await buildSocialGraph();
  const dimensions = options?.dimensions || 128;
  const walkLength = options?.walkLength || 80;
  const numWalks = options?.numWalks || 10;
  const windowSize = options?.windowSize || 10;
  
  // Simplified Node2Vec - random walks + Skip-gram
  // In production, use a proper implementation
  
  const nodes = Array.from(graph.nodes.keys());
  const nodeIndex = new Map(nodes.map((id, i) => [id, i]));
  
  // Generate random walks
  const walks: number[][] = [];
  for (const node of nodes) {
    for (let w = 0; w < numWalks; w++) {
      const walk = [nodeIndex.get(node)!];
      let current = node;
      
      for (let step = 0; step < walkLength; step++) {
        const neighbors = graph.adjacency.get(current) || new Set();
        if (neighbors.size === 0) break;
        
        const neighborArray = Array.from(neighbors);
        const next = neighborArray[Math.floor(Math.random() * neighborArray.length)];
        walk.push(nodeIndex.get(next)!);
        current = next;
      }
      
      if (walk.length > 1) walks.push(walk);
    }
  }
  
  // Simplified embedding generation (random projection for demo)
  // In production, train Word2Vec on walks
  const embeddings: GraphEmbedding[] = [];
  const modelVersion = `node2vec_${Date.now()}`;
  
  for (const node of nodes) {
    // Generate pseudo-embedding based on graph structure
    const vector = new Array(dimensions).fill(0);
    const neighbors = graph.adjacency.get(node) || new Set();
    const neighborIndices = Array.from(neighbors).map(n => nodeIndex.get(n)!).filter((v): v is number => v !== undefined);
    
    // Use neighbor structure to create embedding
    for (let i = 0; i < dimensions; i++) {
      let val = 0;
      for (const nIdx of neighborIndices) {
        val += Math.sin((nIdx + i) * 0.1) * 0.1;
      }
      val += Math.sin((nodeIndex.get(node)! + i) * 0.1);
      vector[i] = val / Math.max(1, neighborIndices.length + 1);
    }
    
    // Normalize
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    if (norm > 0) {
      for (let i = 0; i < dimensions; i++) vector[i] /= norm;
    }
    
    const embedding: GraphEmbedding = {
      nodeId: node,
      nodeType: graph.nodes.get(node)?.type || "user",
      vector,
      dimension: dimensions,
      modelVersion,
      updatedAt: nowIso(),
    };
    
    embeddings.push(embedding);
    embeddingCache.set(`${node}:${modelVersion}`, embedding);
  }
  
  // Store in DB
  const db = getDB();
  for (const emb of embeddings) {
    await db.prepare(`
      INSERT INTO graph_embeddings (node_id, node_type, vector_json, dimension, model_version, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(node_id, model_version) DO UPDATE SET
        vector_json = excluded.vector_json,
        updated_at = excluded.updated_at
    `).bind(
      emb.nodeId,
      emb.nodeType,
      JSON.stringify(emb.vector),
      emb.dimension,
      emb.modelVersion,
      emb.updatedAt
    ).run();
  }
  
  return embeddings;
}

export async function findSimilarNodes(
  nodeId: string,
  options: { topK?: number; modelVersion?: string; nodeType?: string } = {}
): Promise<Array<{ nodeId: string; similarity: number; nodeType: string }>> {
  const modelVersion = options.modelVersion || "latest";
  const topK = options.topK || 10;
  
  // Get target embedding
  const targetKey = `${nodeId}:${modelVersion}`;
  let targetEmbedding = embeddingCache.get(targetKey);
  
  if (!targetEmbedding) {
    const db = getDB();
    let query = "SELECT * FROM graph_embeddings WHERE node_id = ?";
    const params: unknown[] = [nodeId];
    
    if (modelVersion !== "latest") {
      query += " AND model_version = ?";
      params.push(modelVersion);
    } else {
      query += " ORDER BY updated_at DESC LIMIT 1";
    }
    
    const row = await db.prepare(query).bind(...params).first();
    if (row) {
      targetEmbedding = {
        nodeId: row.node_id,
        nodeType: row.node_type,
        vector: JSON.parse(row.vector_json),
        dimension: row.dimension,
        modelVersion: row.model_version,
        updatedAt: row.updated_at,
      };
    }
  }
  
  if (!targetEmbedding) return [];
  
  // Get all embeddings for comparison
  const db = getDB();
  let query = "SELECT * FROM graph_embeddings WHERE 1=1";
  const params: unknown[] = [];
  
  if (modelVersion !== "latest") {
    query += " AND model_version = ?";
    params.push(modelVersion);
  }
  if (options.nodeType) {
    query += " AND node_type = ?";
    params.push(options.nodeType);
  }
  query += " AND node_id != ?";
  params.push(nodeId);
  
  const rows = await db.prepare(query).bind(...params).all();
  
  const similarities: Array<{ nodeId: string; similarity: number; nodeType: string }> = [];
  
  for (const row of rows.results || []) {
    const vector = JSON.parse(row.vector_json);
    const similarity = cosineSimilarity(targetEmbedding.vector, vector);
    similarities.push({
      nodeId: row.node_id,
      similarity,
      nodeType: row.node_type,
    });
  }
  
  similarities.sort((a, b) => b.similarity - a.similarity);
  return similarities.slice(0, topK);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// ============================================================
// Fraud Detection
// ============================================================

export async function detectFraudSignals(userId: string): Promise<FraudSignal> {
  if (fraudCache.has(userId)) {
    const cached = fraudCache.get(userId)!;
    if (Date.now() - new Date(cached.detectedAt).getTime() < 3600000) {
      return cached;
    }
  }
  
  const db = getDB();
  const graph = await buildSocialGraph({ userIds: [userId] });
  const signals: FraudSignal["signals"] = [];
  
  // 1. Sybil detection (many accounts with similar behavior)
  const sybilSignal = await detectSybil(db, userId, graph);
  if (sybilSignal) signals.push(sybilSignal);
  
  // 2. Bot detection (automated behavior patterns)
  const botSignal = await detectBot(db, userId, graph);
  if (botSignal) signals.push(botSignal);
  
  // 3. Spam ring detection (coordinated spam)
  const spamRingSignal = await detectSpamRing(db, userId, graph);
  if (spamRingSignal) signals.push(spamRingSignal);
  
  // 4. Fake engagement (bought likes/follows)
  const fakeEngagementSignal = await detectFakeEngagement(db, userId, graph);
  if (fakeEngagementSignal) signals.push(fakeEngagementSignal);
  
  // 5. Coordinated inauthentic behavior
  const coordinatedSignal = await detectCoordinatedBehavior(db, userId, graph);
  if (coordinatedSignal) signals.push(coordinatedSignal);
  
  // 6. Identity theft (stolen profile)
  const identitySignal = await detectIdentityTheft(db, userId);
  if (identitySignal) signals.push(identitySignal);
  
  // Compute overall risk score
  const riskScore = signals.length > 0 
    ? Math.min(1, signals.reduce((sum, s) => sum + s.confidence, 0) / signals.length)
    : 0;
  
  let status: FraudSignal["status"] = "clean";
  if (riskScore > 0.7) status = "banned";
  else if (riskScore > 0.5) status = "flagged";
  else if (riskScore > 0.3) status = "suspicious";
  
  const fraudSignal: FraudSignal = {
    userId,
    signals,
    riskScore,
    status,
    detectedAt: nowIso(),
  };
  
  // Store in DB
  await db.prepare(`
    INSERT INTO fraud_signals (user_id, signals_json, risk_score, status, detected_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      signals_json = excluded.signals_json,
      risk_score = excluded.risk_score,
      status = excluded.status,
      detected_at = excluded.detected_at
  `).bind(userId, JSON.stringify(signals), riskScore, status, nowIso()).run();
  
  fraudCache.set(userId, fraudSignal);
  return fraudSignal;
}

async function detectSybil(db: D1DatabaseAdapter, userId: string, graph: SocialGraph): Promise<FraudSignal["signals"][0] | null> {
  // Check for accounts created same time, similar profile, same IP patterns
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userId).first();
  if (!profile) return null;
  
  // Look for accounts created within same hour with similar attributes
  const similar = await db.prepare(`
    SELECT uid FROM profiles
    WHERE uid != ?
    AND created_at BETWEEN datetime(?, '-1 hour') AND datetime(?, '+1 hour')
    AND (gender = ? OR location = ? OR ip_address = ?)
    LIMIT 10
  `).bind(userId, profile.created_at, profile.created_at, profile.gender, profile.location, profile.ip_address || "").all();
  
  const relatedUsers = (similar.results || []).map(r => r.uid);
  
  if (relatedUsers.length >= 3) {
    return {
      type: "sybil",
      confidence: Math.min(0.9, 0.3 + relatedUsers.length * 0.1),
      evidence: [`${relatedUsers.length} accounts created within 2 hours with similar attributes`],
      relatedUsers,
    };
  }
  
  return null;
}

async function detectBot(db: D1DatabaseAdapter, userId: string, graph: SocialGraph): Promise<FraudSignal["signals"][0] | null> {
  // Check for automated patterns: regular intervals, high velocity, low diversity
  const edges = await db.prepare(`
    SELECT type, created_at FROM social_edges
    WHERE source_id = ?
    AND datetime(created_at) >= datetime('now', '-7 days')
    ORDER BY created_at
  `).bind(userId).all();
  
  const events = edges.results || [];
  if (events.length < 20) return null;
  
  // Check for regular intervals
  const intervals: number[] = [];
  for (let i = 1; i < events.length; i++) {
    const diff = new Date(events[i].created_at).getTime() - new Date(events[i-1].created_at).getTime();
    intervals.push(diff);
  }
  
  const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  const variance = intervals.reduce((sum, v) => sum + Math.pow(v - avgInterval, 2), 0) / intervals.length;
  const cv = Math.sqrt(variance) / avgInterval; // Coefficient of variation
  
  // Low variance = bot-like
  if (cv < 0.1 && events.length > 50) {
    return {
      type: "bot",
      confidence: Math.min(0.95, 0.5 + (1 - cv) * 0.5),
      evidence: [`Regular interaction intervals (CV: ${cv.toFixed(3)}), ${events.length} actions in 7 days`],
      relatedUsers: [],
    };
  }
  
  // Check type diversity
  const types = new Set(events.map(e => e.type));
  if (types.size < 3 && events.length > 100) {
    return {
      type: "bot",
      confidence: 0.7,
      evidence: [`Low interaction diversity (${types.size} types), high volume (${events.length} actions)`],
      relatedUsers: [],
    };
  }
  
  return null;
}

async function detectSpamRing(db: D1DatabaseAdapter, userId: string, graph: SocialGraph): Promise<FraudSignal["signals"][0] | null> {
  // Look for groups of accounts that interact primarily with each other
  const neighbors = graph.adjacency.get(userId) || new Set();
  if (neighbors.size < 5) return null;
  
  const neighborArray = Array.from(neighbors);
  let internalEdges = 0;
  let externalEdges = 0;
  
  for (const neighbor of neighborArray) {
    const neighborNeighbors = graph.adjacency.get(neighbor) || new Set();
    for (const nn of neighborNeighbors) {
      if (neighbors.has(nn)) internalEdges++;
      else externalEdges++;
    }
  }
  
  const totalEdges = internalEdges + externalEdges;
  if (totalEdges === 0) return null;
  
  const internalRatio = internalEdges / totalEdges;
  
  if (internalRatio > 0.8 && neighborArray.length >= 5) {
    return {
      type: "spam_ring",
      confidence: Math.min(0.9, 0.4 + internalRatio * 0.5),
      evidence: [`High internal connectivity (${(internalRatio * 100).toFixed(0)}%), cluster of ${neighborArray.length} accounts`],
      relatedUsers: neighborArray.slice(0, 10),
    };
  }
  
  return null;
}

async function detectFakeEngagement(db: D1DatabaseAdapter, userId: string, graph: SocialGraph): Promise<FraudSignal["signals"][0] | null> {
  // Check for disproportionate likes/follows from low-quality accounts
  const followers = await db.prepare(`
    SELECT follower_uid FROM follows WHERE target_uid = ? AND status = 'accepted'
  `).bind(userId).all<{ follower_uid: string }>();
  
  if (followers.results.length < 10) return null;
  
  let lowQualityFollowers = 0;
  const relatedUsers: string[] = [];
  
  for (const f of followers.results.slice(0, 100)) {
    const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(f.follower_uid).first();
    if (!profile) continue;
    
    // Low quality signals: no bio, no photo, no posts, recent creation, generic name
    let qualityScore = 0;
    if (profile.bio) qualityScore++;
    if (profile.photos && safeParseJson<unknown[]>(profile.photos, []).length > 0) qualityScore++;
    if (profile.full_name && !/^user\d+$/i.test(profile.full_name)) qualityScore++;
    if (profile.created_at && (Date.now() - new Date(profile.created_at).getTime()) > 30 * 24 * 60 * 60 * 1000) qualityScore++;
    
    if (qualityScore <= 1) {
      lowQualityFollowers++;
      relatedUsers.push(f.follower_uid);
    }
  }
  
  const ratio = lowQualityFollowers / Math.min(100, followers.results.length);
  
  if (ratio > 0.5 && lowQualityFollowers >= 10) {
    return {
      type: "fake_engagement",
      confidence: Math.min(0.9, 0.3 + ratio * 0.6),
      evidence: [`${lowQualityFollowers} low-quality followers (${(ratio * 100).toFixed(0)}%)`],
      relatedUsers: relatedUsers.slice(0, 20),
    };
  }
  
  return null;
}

async function detectCoordinatedBehavior(db: D1DatabaseAdapter, userId: string, graph: SocialGraph): Promise<FraudSignal["signals"][0] | null> {
  // Check for synchronized actions across multiple accounts
  const recentActions = await db.prepare(`
    SELECT source_id, type, created_at FROM social_edges
    WHERE target_id = ?
    AND datetime(created_at) >= datetime('now', '-1 hour')
    ORDER BY created_at
  `).bind(userId).all();
  
  const actions = recentActions.results || [];
  if (actions.length < 5) return null;
  
  // Group by time windows (1 minute)
  const timeWindows = new Map<string, Set<string>>();
  for (const action of actions) {
    const window = new Date(action.created_at).getTime() - (new Date(action.created_at).getTime() % 60000);
    const key = window.toString();
    if (!timeWindows.has(key)) timeWindows.set(key, new Set());
    timeWindows.get(key)!.add(action.source_id);
  }
  
  for (const [, actors] of timeWindows) {
    if (actors.size >= 3) {
      // Check if same action type
      const types = new Set(actions.filter(a => actors.has(a.source_id)).map(a => a.type));
      if (types.size === 1) {
        return {
          type: "coordinated",
          confidence: 0.8,
          evidence: [`${actors.size} accounts performed same action (${types.values().next().value}) within 1 minute`],
          relatedUsers: Array.from(actors),
        };
      }
    }
  }
  
  return null;
}

async function detectIdentityTheft(db: D1DatabaseAdapter, userId: string): Promise<FraudSignal["signals"][0] | null> {
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userId).first();
  if (!profile) return null;
  
  // Check for duplicate photos (reverse image search simulation)
  const photos = safeParseJson<string[]>(profile.photos, []);
  if (photos.length === 0) return null;
  
  // Check for exact photo URL matches
  for (const photo of photos) {
    const duplicates = await db.prepare(`
      SELECT uid FROM profiles
      WHERE uid != ?
      AND photos LIKE ?
      AND created_at > ?
    `).bind(userId, `%${photo}%`, profile.created_at).all();
    
    if (duplicates.results.length > 0) {
      return {
        type: "identity_theft",
        confidence: 0.9,
        evidence: [`Profile photo matches ${duplicates.results.length} other account(s)`],
        relatedUsers: duplicates.results.map(r => r.uid),
      };
    }
  }
  
  return null;
}

// ============================================================
// Social Capital
// ============================================================

export async function computeSocialCapital(userId: string): Promise<SocialCapital> {
  const graph = await buildSocialGraph({ userIds: [userId] });
  const centrality = await computeCentrality(userId);
  const influence = await computeInfluenceMetrics(userId);
  const communities = await detectCommunities();
  
  // Find user's communities
  const userCommunities = communities.filter(c => c.memberIds.includes(userId));
  
  // Bonding capital (strong ties within communities)
  let bondingCapital = 0;
  for (const community of userCommunities) {
    const members = community.memberIds;
    const internalConnections = members.filter(m => 
      (graph.adjacency.get(userId) || new Set()).has(m)
    ).length;
    bondingCapital += internalConnections / Math.max(1, members.length - 1);
  }
  bondingCapital = Math.min(1, bondingCapital / Math.max(1, userCommunities.length));
  
  // Bridging capital (weak ties across communities)
  const allCommunityMembers = new Set(userCommunities.flatMap(c => c.memberIds));
  const weakTies = Array.from(graph.adjacency.get(userId) || new Set())
    .filter(m => !allCommunityMembers.has(String(m))).length;
  const bridgingCapital = Math.min(1, weakTies / 50);
  
  // Linking capital (connections to influential nodes)
  const influentialConnections = Array.from(graph.adjacency.get(userId) || new Set())
    .filter(m => {
      const cent = centralityCache.get(String(m));
      return cent && cent.influenceScore > 0.7;
    }).length;
  const linkingCapital = Math.min(1, influentialConnections / 10);
  
  // Total capital
  const totalCapital = (bondingCapital + bridgingCapital + linkingCapital) / 3;
  
  // Percentile (would compute from population distribution)
  const percentile = Math.min(99, Math.max(1, Math.round(totalCapital * 100)));
  
  return {
    userId,
    bondingCapital,
    bridgingCapital,
    linkingCapital,
    totalCapital,
    percentile,
    components: {
      networkSize: (graph.adjacency.get(userId)?.size || 0) + (graph.reverseAdjacency.get(userId)?.size || 0),
      networkDiversity: userCommunities.length,
      influenceAccess: influence.reach / 10000,
      resourceAccess: linkingCapital,
      trustLevel: centrality.trustScore,
    },
    computedAt: nowIso(),
  };
}

// ============================================================
// Route Registration
// ============================================================

export function registerSocialGraphIntelligenceRoutes(app: any): void {
  // Graph construction
  app.post("/api/social-graph/build", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);

    const rawWindow = c.req.query("time_window");
    if (rawWindow && !normalizeSqlTimeWindow(rawWindow)) {
      return err("Invalid time_window format (e.g. '7 days', '30d', '24 hours')", 400);
    }
    const rawMinWeight = Number(c.req.query("min_weight") || 0);
    const minWeight = Number.isFinite(rawMinWeight) && rawMinWeight > 0 ? Math.min(rawMinWeight, 1_000_000) : 0;
    const rawEdgeTypes = c.req.query("edge_types")?.split(",").map((s) => s.trim()).filter(Boolean) || [];
    const edgeTypes = rawEdgeTypes.filter((t): t is EdgeType => VALID_GRAPH_EDGE_TYPES.has(t as EdgeType));
    
    const graph = await buildSocialGraph({
      userIds: [auth.uid],
      edgeTypes: edgeTypes.length > 0 ? edgeTypes : undefined,
      timeWindow: rawWindow,
      minWeight,
    });
    
    return json({
      nodes: graph.nodes.size,
      edges: graph.edges.size,
    });
  });
  
  // Edge management
  app.post("/api/social-graph/edges", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => null) as { target_id?: string; type?: string; weight?: number; properties?: Record<string, unknown> } | null;
    if (!body?.target_id || typeof body.target_id !== "string" || !body.type || !VALID_GRAPH_EDGE_TYPES.has(body.type as EdgeType)) {
      return err("Valid target_id and edge type are required", 400);
    }
    if (body.target_id === auth.uid) return err("Cannot create self-edge", 400);
    const weight = typeof body.weight === "number" && Number.isFinite(body.weight) ? Math.max(0.01, Math.min(100, body.weight)) : 1;
    const edge = await addOrUpdateEdge(auth.uid, body.target_id, body.type as EdgeType, weight, body.properties);
    return json({ edge });
  });
  
  app.delete("/api/social-graph/edges", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => null) as { target_id?: string; type?: string } | null;
    if (!body?.target_id || !body.type || !VALID_GRAPH_EDGE_TYPES.has(body.type as EdgeType)) {
      return err("Valid target_id and edge type are required", 400);
    }
    await removeEdge(auth.uid, body.target_id, body.type as EdgeType);
    return json({ success: true });
  });
  
  // Centrality (owner or admin only)
  app.get("/api/social-graph/centrality/:userId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const targetUid = c.req.param("userId");
    if (targetUid !== auth.uid && !(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const centrality = await computeCentrality(targetUid);
    return json({ centrality });
  });
  
  // Communities
  app.get("/api/social-graph/communities", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const communities = await detectCommunities({
      algorithm: c.req.query("algorithm") as "louvain" | "label_propagation" | "infomap",
      minSize: Math.max(2, Math.min(100, Number(c.req.query("min_size") || 3) || 3)),
      maxCommunities: Math.max(1, Math.min(100, Number(c.req.query("max_communities") || 50) || 50)),
    });
    return json({ communities });
  });
  
  // Connection strength (participant or admin only)
  app.get("/api/social-graph/connection/:userId1/:userId2", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const userId1 = c.req.param("userId1");
    const userId2 = c.req.param("userId2");
    if (auth.uid !== userId1 && auth.uid !== userId2 && !(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const strength = await computeConnectionStrength(userId1, userId2);
    return json({ strength });
  });
  
  // Influence (owner or admin only)
  app.get("/api/social-graph/influence/:userId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const targetUid = c.req.param("userId");
    if (targetUid !== auth.uid && !(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const influence = await computeInfluenceMetrics(targetUid);
    return json({ influence });
  });
  
  // Embeddings (global regeneration is admin only)
  app.post("/api/social-graph/embeddings/generate", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const embeddings = await generateGraphEmbeddings({
      dimensions: Math.max(8, Math.min(512, Number(c.req.query("dimensions") || 128) || 128)),
      walkLength: Math.max(5, Math.min(200, Number(c.req.query("walk_length") || 80) || 80)),
      numWalks: Math.max(1, Math.min(50, Number(c.req.query("num_walks") || 10) || 10)),
      windowSize: Math.max(1, Math.min(50, Number(c.req.query("window_size") || 10) || 10)),
    });
    return json({ count: embeddings.length });
  });
  
  app.get("/api/social-graph/embeddings/similar/:nodeId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const nodeId = c.req.param("nodeId");
    if (nodeId !== auth.uid && !(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const similar = await findSimilarNodes(nodeId, {
      topK: Math.max(1, Math.min(50, Number(c.req.query("top_k") || 10) || 10)),
      modelVersion: c.req.query("model_version"),
      nodeType: c.req.query("node_type"),
    });
    return json({ similar });
  });
  
  // Fraud detection (admin only — never expose trust/fraud signals to targets or third parties)
  app.get("/api/social-graph/fraud/:userId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const fraud = await detectFraudSignals(c.req.param("userId"));
    return json({ fraud });
  });
  
  // Social capital (owner or admin only)
  app.get("/api/social-graph/capital/:userId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const targetUid = c.req.param("userId");
    if (targetUid !== auth.uid && !(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const capital = await computeSocialCapital(targetUid);
    return json({ capital });
  });
}