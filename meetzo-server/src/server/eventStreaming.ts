/**
 * Real-Time Analytics & Event Streaming Platform
 * 
 * High-performance event streaming, real-time dashboards, 
 * complex event processing, and streaming analytics
 */

import { Context } from "hono";
import { getDB, json, err, requireInternal } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type EventCategory = "user" | "engagement" | "business" | "system" | "security" | "custom";
export type StreamType = "kafka" | "pulsar" | "redis_streams" | "memory" | "websocket";
export type AggregationType = "count" | "sum" | "avg" | "min" | "max" | "percentile" | "distinct_count" | "rate";
export type WindowType = "tumbling" | "sliding" | "session" | "hopping";
export type OutputType = "websocket" | "webhook" | "database" | "file" | "kafka";

export interface Event {
  id: string;
  eventType: string;
  category: EventCategory;
  source: string;
  userId?: string;
  sessionId?: string;
  timestamp: string;
  payload: Record<string, unknown>;
  metadata: EventMetadata;
  schemaVersion: number;
}

export interface EventMetadata {
  correlationId?: string;
  causationId?: string;
  traceId?: string;
  spanId?: string;
  tags: Record<string, string>;
  priority: "low" | "normal" | "high" | "critical";
  ttl?: number; // seconds
}

export interface EventSchema {
  id: string;
  name: string;
  version: number;
  eventType: string;
  schema: Record<string, unknown>; // JSON Schema
  requiredFields: string[];
  deprecated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Stream {
  id: string;
  name: string;
  description: string;
  type: StreamType;
  config: StreamConfig;
  partitions: number;
  retentionHours: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StreamConfig {
  brokers?: string[];
  topics?: string[];
  consumerGroup?: string;
  redisUrl?: string;
  webhookUrl?: string;
  batchSize: number;
  flushInterval: number; // ms
  compression?: "gzip" | "snappy" | "lz4" | "zstd";
}

export interface StreamProcessor {
  id: string;
  name: string;
  description: string;
  inputStreams: string[];
  outputStreams: string[];
  logic: ProcessorLogic;
  state: ProcessorState;
  config: ProcessorConfig;
  isRunning: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessorLogic {
  type: "filter" | "map" | "aggregate" | "join" | "window" | "custom";
  filter?: FilterCondition;
  map?: MapFunction;
  aggregate?: AggregateConfig;
  join?: JoinConfig;
  window?: WindowConfig;
  customCode?: string; // JavaScript/TypeScript
}

export interface FilterCondition {
  field: string;
  operator: "equals" | "not_equals" | "in" | "not_in" | "greater_than" | "less_than" | "contains" | "regex" | "exists";
  value: unknown;
}

export interface MapFunction {
  fields: Record<string, string>; // outputField: inputField or expression
  addFields?: Record<string, unknown>;
  removeFields?: string[];
}

export interface AggregateConfig {
  groupBy: string[];
  aggregations: Aggregation[];
  window: WindowConfig;
}

export interface Aggregation {
  field: string;
  type: AggregationType;
  outputField: string;
  percentile?: number; // for percentile type
}

export interface JoinConfig {
  leftStream: string;
  rightStream: string;
  leftKey: string;
  rightKey: string;
  type: "inner" | "left" | "right" | "full";
  window: WindowConfig;
}

export interface WindowConfig {
  type: WindowType;
  size: number; // milliseconds
  advance?: number; // for hopping/sliding
  sessionGap?: number; // for session windows
}

export interface ProcessorState {
  lastProcessedEventId?: string;
  lastProcessedTimestamp?: string;
  processedCount: number;
  errorCount: number;
  lag: number; // milliseconds
  throughput: number; // events/sec
}

export interface ProcessorConfig {
  parallelism: number;
  checkpointInterval: number; // ms
  maxRetries: number;
  retryDelay: number; // ms
  deadLetterQueue?: string;
}

export interface RealTimeDashboard {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  isPublic: boolean;
  widgets: DashboardWidget[];
  refreshInterval: number; // ms
  timeRange: { start: string; end: string; relative?: string };
  createdAt: string;
  updatedAt: string;
}

export interface DashboardWidget {
  id: string;
  type: "metric" | "line" | "bar" | "area" | "pie" | "table" | "gauge" | "heatmap" | "funnel" | "sankey";
  title: string;
  position: { x: number; y: number; w: number; h: number };
  query: WidgetQuery;
  visualization: WidgetVisualization;
  refreshInterval: number;
}

export interface WidgetQuery {
  streamId: string;
  eventType?: string;
  filters?: Record<string, unknown>;
  groupBy?: string[];
  metrics: WidgetMetric[];
  timeRange: { start: string; end: string; granularity: string };
  limit?: number;
}

export interface WidgetMetric {
  field: string;
  aggregation: AggregationType;
  alias: string;
  format?: "number" | "currency" | "percentage" | "duration" | "count";
}

export interface WidgetVisualization {
  colors?: string[];
  showLegend?: boolean;
  showGrid?: boolean;
  axes?: { x?: AxisConfig; y?: AxisConfig };
  thresholds?: Threshold[];
  annotations?: Annotation[];
}

export interface AxisConfig {
  label: string;
  type: "linear" | "log" | "time" | "category";
  min?: number;
  max?: number;
  format?: string;
}

export interface Threshold {
  value: number;
  color: string;
  label: string;
  operator: "gt" | "lt" | "gte" | "lte";
}

export interface Annotation {
  timestamp: string;
  label: string;
  color: string;
  description: string;
}

export interface AlertRule {
  id: string;
  name: string;
  description: string;
  streamId: string;
  condition: AlertCondition;
  severity: "info" | "warning" | "critical";
  channels: AlertChannel[];
  cooldown: number; // seconds
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlertCondition {
  type: "threshold" | "anomaly" | "rate_of_change" | "absence" | "pattern";
  metric: string;
  operator: "gt" | "lt" | "gte" | "lte" | "eq" | "neq";
  threshold: number;
  window: number; // seconds
  evaluationInterval: number; // seconds
  groupBy?: string[];
}

export interface AlertChannel {
  type: "websocket" | "webhook" | "email" | "slack" | "pagerduty" | "sms";
  config: Record<string, unknown>;
}

export interface AlertEvent {
  id: string;
  ruleId: string;
  streamId: string;
  value: number;
  threshold: number;
  severity: "info" | "warning" | "critical";
  message: string;
  context: Record<string, unknown>;
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface Subscription {
  id: string;
  userId: string;
  streamId: string;
  filters?: Record<string, unknown>;
  delivery: "websocket" | "webhook" | "sse";
  webhookUrl?: string;
  isActive: boolean;
  createdAt: string;
}

export interface EventReplay {
  id: string;
  streamId: string;
  startTime: string;
  endTime: string;
  filters?: Record<string, unknown>;
  speed: number; // 1x, 2x, 10x, etc.
  outputStream?: string;
  status: "pending" | "running" | "completed" | "failed";
  progress: number; // 0-100
  eventsProcessed: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

// ============================================================================
// EVENT INGESTION
// ============================================================================

const eventBuffer: Event[] = [];
const BUFFER_FLUSH_INTERVAL = 100; // ms
const BUFFER_MAX_SIZE = 1000;
let bufferFlushTimer: NodeJS.Timeout | null = null;

/**
 * Ingest event into stream
 */
export async function ingestEvent(event: Omit<Event, "id" | "timestamp" | "schemaVersion">): Promise<Event> {
  const db = getDB();
  const now = nowIso();
  
  const fullEvent: Event = {
    ...event,
    id: `evt_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`,
    timestamp: now,
    schemaVersion: 1
  };
  
  // Validate schema
  const schema = await getEventSchema(event.eventType);
  if (schema && !validateEvent(fullEvent, schema)) {
    throw new Error(`Event validation failed for ${event.eventType}`);
  }
  
  // Add to buffer for batch processing
  eventBuffer.push(fullEvent);
  
  if (eventBuffer.length >= BUFFER_MAX_SIZE) {
    await flushEventBuffer();
  }
  
  // Also persist to database for durability
  await db.prepare(`
    INSERT INTO events (id, event_type, category, source, user_id, session_id, timestamp, payload, metadata, schema_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    fullEvent.id, fullEvent.eventType, fullEvent.category, fullEvent.source,
    fullEvent.userId || null, fullEvent.sessionId || null, fullEvent.timestamp,
    JSON.stringify(fullEvent.payload), JSON.stringify(fullEvent.metadata), fullEvent.schemaVersion
  ).run();
  
  // Process through stream processors
  await processEvent(fullEvent);
  
  return fullEvent;
}

/**
 * Batch ingest events
 */
export async function ingestEvents(events: Omit<Event, "id" | "timestamp" | "schemaVersion">[]): Promise<Event[]> {
  const db = getDB();
  const now = nowIso();
  
  const fullEvents = events.map(e => ({
    ...e,
    id: `evt_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`,
    timestamp: now,
    schemaVersion: 1
  }));
  
  // Validate all
  for (const event of fullEvents) {
    const schema = await getEventSchema(event.eventType);
    if (schema && !validateEvent(event, schema)) {
      throw new Error(`Event validation failed for ${event.eventType}`);
    }
  }
  
  // Batch insert
  const stmt = db.prepare(`
    INSERT INTO events (id, event_type, category, source, user_id, session_id, timestamp, payload, metadata, schema_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  const statements = fullEvents.map(event =>
    stmt.bind(event.id, event.eventType, event.category, event.source, event.userId || null, event.sessionId || null, event.timestamp, JSON.stringify(event.payload), JSON.stringify(event.metadata), event.schemaVersion)
  );
  await db.batch(statements);
  
  // Add to buffer
  eventBuffer.push(...fullEvents);
  if (eventBuffer.length >= BUFFER_MAX_SIZE) {
    await flushEventBuffer();
  }
  
  // Process
  for (const event of fullEvents) {
    await processEvent(event);
  }
  
  return fullEvents;
}

async function flushEventBuffer(): Promise<void> {
  if (eventBuffer.length === 0) return;
  
  const events = eventBuffer.splice(0, eventBuffer.length);
  
  // Send to stream processors, webhooks, websockets, etc.
  for (const event of events) {
    await dispatchEvent(event);
  }
}

function validateEvent(event: Event, schema: EventSchema): boolean {
  // Check required fields
  for (const field of schema.requiredFields) {
    if (!hasNestedField(event, field)) return false;
  }
  
  // Would validate against JSON schema in production
  return true;
}

function hasNestedField(obj: unknown, path: string): boolean {
  return path.split(".").reduce<unknown>((current, key) => (current as Record<string, unknown>)?.[key], obj) !== undefined;
}

async function getEventSchema(eventType: string): Promise<EventSchema | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM event_schemas WHERE event_type = ? AND deprecated = 0 ORDER BY version DESC LIMIT 1").bind(eventType).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    id: row.id as string,
    name: row.name as string,
    version: Number(row.version),
    eventType: row.event_type as string,
    schema: JSON.parse(row.schema as string),
    requiredFields: JSON.parse(row.required_fields as string || "[]"),
    deprecated: Boolean(row.deprecated),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

// ============================================================================
// EVENT SCHEMAS
// ============================================================================

export async function registerEventSchema(
  ownerId: string,
  data: {
    name: string;
    eventType: string;
    schema: Record<string, unknown>;
    requiredFields: string[];
  }
): Promise<EventSchema> {
  const db = getDB();
  const now = nowIso();
  
  // Get latest version
  const latest = await db.prepare("SELECT version FROM event_schemas WHERE event_type = ? ORDER BY version DESC LIMIT 1").bind(data.eventType).first<{ version: number }>();
  const version = (latest?.version || 0) + 1;
  
  const id = `schema_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const eventSchema: EventSchema = {
    id,
    name: data.name,
    version,
    eventType: data.eventType,
    schema: data.schema,
    requiredFields: data.requiredFields,
    deprecated: false,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO event_schemas (id, name, version, event_type, schema, required_fields, deprecated, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).bind(id, eventSchema.name, eventSchema.version, eventSchema.eventType, JSON.stringify(eventSchema.schema), JSON.stringify(eventSchema.requiredFields), now, now).run();
  
  return eventSchema;
}

// ============================================================================
// STREAM PROCESSING
// ============================================================================

export async function createStreamProcessor(
  ownerId: string,
  data: {
    name: string;
    description: string;
    inputStreams: string[];
    outputStreams: string[];
    logic: ProcessorLogic;
    config?: Partial<ProcessorConfig>;
  }
): Promise<StreamProcessor> {
  const db = getDB();
  const now = nowIso();
  
  const id = `proc_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const config: ProcessorConfig = {
    parallelism: data.config?.parallelism || 1,
    checkpointInterval: data.config?.checkpointInterval || 30000,
    maxRetries: data.config?.maxRetries || 3,
    retryDelay: data.config?.retryDelay || 1000,
    deadLetterQueue: data.config?.deadLetterQueue
  };
  
  const processor: StreamProcessor = {
    id,
    name: data.name,
    description: data.description,
    inputStreams: data.inputStreams,
    outputStreams: data.outputStreams,
    logic: data.logic,
    state: {
      processedCount: 0,
      errorCount: 0,
      lag: 0,
      throughput: 0
    },
    config,
    isRunning: false,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO stream_processors (id, name, description, input_streams, output_streams, logic, state, config, is_running, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).bind(id, processor.name, processor.description, JSON.stringify(processor.inputStreams), JSON.stringify(processor.outputStreams), JSON.stringify(processor.logic), JSON.stringify(processor.state), JSON.stringify(processor.config), now, now).run();
  
  return processor;
}

export async function startStreamProcessor(processorId: string): Promise<StreamProcessor | null> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare("UPDATE stream_processors SET is_running = 1, updated_at = ? WHERE id = ?").bind(now, processorId).run();
  
  // Start processing loop (in production, this would be a separate worker)
  startProcessorLoop(processorId);
  
  return getStreamProcessor(processorId);
}

export async function stopStreamProcessor(processorId: string): Promise<StreamProcessor | null> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare("UPDATE stream_processors SET is_running = 0, updated_at = ? WHERE id = ?").bind(now, processorId).run();
  
  return getStreamProcessor(processorId);
}

function startProcessorLoop(processorId: string): void {
  // In production, this would run in a separate process/worker
  // For now, we simulate with a timer
  const interval = setInterval(async () => {
    const processor = await getStreamProcessor(processorId);
    if (!processor || !processor.isRunning) {
      clearInterval(interval);
      return;
    }
    
    // Process events
    await processStreamBatch(processor);
  }, 1000);
  
  // Store interval for cleanup
  processorLoops.set(processorId, interval);
}

const processorLoops = new Map<string, NodeJS.Timeout>();

async function processStreamBatch(processor: StreamProcessor): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  // Get unprocessed events from input streams
  // This is simplified - in production would use proper stream consumption
  
  const startTime = Date.now();
  let processed = 0;
  let errors = 0;
  
  try {
    // Simulate processing
    await new Promise(r => setTimeout(r, 10));
    processed = 100; // would be actual count
  } catch (e) {
    errors = 1;
  }
  
  // Update state
  await db.prepare(`
    UPDATE stream_processors SET 
      state = json_set(state, '$.lastProcessedTimestamp', ?, '$.processedCount', json_extract(state, '$.processedCount') + ?, '$.errorCount', json_extract(state, '$.errorCount') + ?, '$.throughput', ?, '$.lag', ?)
    WHERE id = ?
  `).bind(now, processed, errors, processed / ((Date.now() - startTime) / 1000), Date.now() - startTime, processor.id).run();
}

export async function getStreamProcessor(processorId: string): Promise<StreamProcessor | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM stream_processors WHERE id = ?").bind(processorId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    inputStreams: JSON.parse(row.input_streams as string),
    outputStreams: JSON.parse(row.output_streams as string),
    logic: JSON.parse(row.logic as string),
    state: JSON.parse(row.state as string),
    config: JSON.parse(row.config as string),
    isRunning: Boolean(row.is_running),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

async function processEvent(event: Event): Promise<void> {
  const db = getDB();
  
  // Find matching processors
  const processors = await db.prepare(`
    SELECT * FROM stream_processors 
    WHERE is_running = 1 AND (input_streams LIKE ? OR input_streams LIKE ? OR input_streams LIKE ?)
  `).bind(`%"${event.eventType}"%`, `%"${event.category}"%`, '%"all"%').all<Record<string, unknown>>();
  
  for (const proc of processors.results || []) {
    const processor: StreamProcessor = {
      id: proc.id as string,
      name: proc.name as string,
      description: proc.description as string,
      inputStreams: JSON.parse(proc.input_streams as string),
      outputStreams: JSON.parse(proc.output_streams as string),
      logic: JSON.parse(proc.logic as string),
      state: JSON.parse(proc.state as string),
      config: JSON.parse(proc.config as string),
      isRunning: Boolean(proc.is_running),
      createdAt: proc.created_at as string,
      updatedAt: proc.updated_at as string
    };
    
    // Apply processor logic
    const output = applyProcessorLogic(event, processor.logic);
    if (output) {
      // Send to output streams
      for (const outputStream of processor.outputStreams) {
        await dispatchToStream(outputStream, output);
      }
    }
  }
}

function applyProcessorLogic(event: Event, logic: ProcessorLogic): Event | null {
  switch (logic.type) {
    case "filter":
      if (logic.filter && !evaluateFilter(event, logic.filter)) return null;
      return event;
      
    case "map":
      if (logic.map) return mapEvent(event, logic.map);
      return event;
      
    case "aggregate":
      // Aggregation is handled by windowed processors
      return event;
      
    case "custom":
      // Would evaluate custom JavaScript code
      return event;
      
    default:
      return event;
  }
}

function evaluateFilter(event: Event, filter: FilterCondition): boolean {
  const value = getNestedValue(event, filter.field);
  
  switch (filter.operator) {
    case "equals": return value === filter.value;
    case "not_equals": return value !== filter.value;
    case "in": return Array.isArray(filter.value) && (filter.value as unknown[]).includes(value);
    case "not_in": return Array.isArray(filter.value) && !(filter.value as unknown[]).includes(value);
    case "greater_than": return Number(value) > Number(filter.value);
    case "less_than": return Number(value) < Number(filter.value);
    case "contains": return String(value).includes(String(filter.value));
    case "regex": return new RegExp(filter.value as string).test(String(value));
    case "exists": return value !== undefined && value !== null;
    default: return true;
  }
}

function mapEvent(event: Event, mapFn: MapFunction): Event {
  const newPayload: Record<string, unknown> = {};
  
  // Map fields
  for (const [outputField, inputField] of Object.entries(mapFn.fields)) {
    newPayload[outputField] = getNestedValue(event, inputField);
  }
  
  // Add fields
  if (mapFn.addFields) {
    Object.assign(newPayload, mapFn.addFields);
  }
  
  // Remove fields
  if (mapFn.removeFields) {
    for (const field of mapFn.removeFields) {
      delete newPayload[field];
    }
  }
  
  return {
    ...event,
    payload: newPayload
  };
}

function getNestedValue(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => (current as Record<string, unknown>)?.[key], obj);
}

// ============================================================================
// EVENT DISPATCH
// ============================================================================

async function dispatchEvent(event: Event): Promise<void> {
  // Dispatch to websockets, webhooks, etc.
  const subscriptions = await getActiveSubscriptions(event.eventType, event.category);
  
  for (const sub of subscriptions) {
    if (matchesSubscriptionFilters(event, sub.filters)) {
      await deliverEvent(sub, event);
    }
  }
}

async function dispatchToStream(streamId: string, event: Event): Promise<void> {
  // In production, would publish to Kafka, Pulsar, Redis Streams, etc.
  console.log(`[EventStream] Dispatching to stream ${streamId}: ${event.eventType}`);
}

async function getActiveSubscriptions(eventType: string, category: EventCategory): Promise<Subscription[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM subscriptions 
    WHERE is_active = 1 AND (stream_id = ? OR stream_id = ? OR stream_id = 'all')
  `).bind(eventType, category).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    userId: row.user_id as string,
    streamId: row.stream_id as string,
    filters: JSON.parse(row.filters as string || "{}"),
    delivery: row.delivery as Subscription["delivery"],
    webhookUrl: row.webhook_url as string | undefined,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string
  }));
}

function matchesSubscriptionFilters(event: Event, filters?: Record<string, unknown>): boolean {
  if (!filters) return true;
  
  for (const [key, value] of Object.entries(filters)) {
    const eventValue = getNestedValue(event, key);
    if (eventValue !== value) return false;
  }
  
  return true;
}

async function deliverEvent(subscription: Subscription, event: Event): Promise<void> {
  try {
    switch (subscription.delivery) {
      case "websocket":
        // Would send via WebSocket connection
        break;
      case "webhook":
        if (subscription.webhookUrl) {
          await fetch(subscription.webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(event)
          });
        }
        break;
      case "sse":
        // Would send via SSE connection
        break;
    }
  } catch (e) {
    console.error(`Failed to deliver event to subscription ${subscription.id}:`, e);
  }
}

// ============================================================================
// REAL-TIME DASHBOARDS
// ============================================================================

export async function createRealTimeDashboard(
  ownerId: string,
  data: {
    name: string;
    description: string;
    isPublic?: boolean;
    widgets: Omit<DashboardWidget, "id">[];
    refreshInterval?: number;
    timeRange?: { start: string; end: string; relative?: string };
  }
): Promise<RealTimeDashboard> {
  const db = getDB();
  const now = nowIso();
  
  const id = `dash_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const widgets: DashboardWidget[] = data.widgets.map((w, i) => ({
    ...w,
    id: `widget_${i}_${crypto.randomBytes(4).toString("hex")}`
  }));
  
  const dashboard: RealTimeDashboard = {
    id,
    name: data.name,
    description: data.description,
    ownerId,
    isPublic: data.isPublic || false,
    widgets,
    refreshInterval: data.refreshInterval || 5000,
    timeRange: data.timeRange || { start: new Date(Date.now() - 3600000).toISOString(), end: now, relative: "1h" },
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO real_time_dashboards (id, name, description, owner_id, is_public, widgets, refresh_interval, time_range, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, dashboard.name, dashboard.description, ownerId, dashboard.isPublic ? 1 : 0, JSON.stringify(dashboard.widgets), dashboard.refreshInterval, JSON.stringify(dashboard.timeRange), now, now).run();
  
  return dashboard;
}

export async function getDashboardData(dashboardId: string): Promise<Record<string, unknown>> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM real_time_dashboards WHERE id = ?").bind(dashboardId).first<Record<string, unknown>>();
  if (!row) throw new Error("Dashboard not found");
  
  const dashboard: RealTimeDashboard = {
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    ownerId: row.owner_id as string,
    isPublic: Boolean(row.is_public),
    widgets: JSON.parse(row.widgets as string),
    refreshInterval: Number(row.refresh_interval),
    timeRange: JSON.parse(row.time_range as string),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
  
  const widgetData: Record<string, unknown> = {};
  
  for (const widget of dashboard.widgets) {
    widgetData[widget.id] = await executeWidgetQuery(widget.query);
  }
  
  return {
    dashboard: { id: dashboard.id, name: dashboard.name, widgets: dashboard.widgets },
    data: widgetData,
    timestamp: nowIso()
  };
}

async function executeWidgetQuery(query: WidgetQuery): Promise<unknown[]> {
  const db = getDB();
  
  // Build query based on widget config
  let sql = `SELECT `;
  
  if (query.groupBy && query.groupBy.length > 0) {
    sql += query.groupBy.join(", ") + ", ";
  }
  
  sql += query.metrics.map(m => `${m.aggregation}(${m.field}) as ${m.alias}`).join(", ");
  
  sql += ` FROM events WHERE timestamp >= ? AND timestamp <= ?`;
  
  const params: unknown[] = [query.timeRange.start, query.timeRange.end];
  
  if (query.eventType) {
    sql += ` AND event_type = ?`;
    params.push(query.eventType);
  }
  
  if (query.filters) {
    for (const [key, value] of Object.entries(query.filters)) {
      sql += ` AND json_extract(payload, '$."${key}"') = ?`;
      params.push(value);
    }
  }
  
  if (query.groupBy && query.groupBy.length > 0) {
    sql += ` GROUP BY ${query.groupBy.join(", ")}`;
  }
  
  sql += ` ORDER BY timestamp DESC`;
  
  if (query.limit) {
    sql += ` LIMIT ${query.limit}`;
  }
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return rows.results || [];
}

// ============================================================================
// ALERTS
// ============================================================================

export async function createAlertRule(
  ownerId: string,
  data: {
    name: string;
    description: string;
    streamId: string;
    condition: AlertCondition;
    severity: "info" | "warning" | "critical";
    channels: AlertChannel[];
    cooldown?: number;
  }
): Promise<AlertRule> {
  const db = getDB();
  const now = nowIso();
  
  const id = `alert_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const rule: AlertRule = {
    id,
    name: data.name,
    description: data.description,
    streamId: data.streamId,
    condition: data.condition,
    severity: data.severity,
    channels: data.channels,
    cooldown: data.cooldown || 300,
    isActive: true,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO stream_alert_rules (id, name, description, stream_id, condition, severity, channels, cooldown, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(id, rule.name, rule.description, rule.streamId, JSON.stringify(rule.condition), rule.severity, JSON.stringify(rule.channels), rule.cooldown, now, now).run();
  
  // Start evaluation loop
  startAlertEvaluation(rule);
  
  return rule;
}

function startAlertEvaluation(rule: AlertRule): void {
  const interval = setInterval(async () => {
    await evaluateAlertRule(rule);
  }, rule.condition.evaluationInterval * 1000);
  
  alertEvaluationLoops.set(rule.id, interval);
}

const alertEvaluationLoops = new Map<string, NodeJS.Timeout>();

async function evaluateAlertRule(rule: AlertRule): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  // Check cooldown
  const lastAlert = await db.prepare(`
    SELECT created_at FROM stream_alert_events WHERE rule_id = ? ORDER BY created_at DESC LIMIT 1
  `).bind(rule.id).first<{ created_at: string }>();
  
  if (lastAlert) {
    const lastTime = new Date(lastAlert.created_at).getTime();
    if (Date.now() - lastTime < rule.cooldown * 1000) return;
  }
  
  // Query metric value
  const value = await queryAlertMetric(rule);
  if (value === null) return;
  
  let shouldAlert = false;
  let message = "";
  
  switch (rule.condition.operator) {
    case "gt":
      shouldAlert = value > rule.condition.threshold;
      message = `${rule.name}: ${value} > ${rule.condition.threshold}`;
      break;
    case "lt":
      shouldAlert = value < rule.condition.threshold;
      message = `${rule.name}: ${value} < ${rule.condition.threshold}`;
      break;
    case "gte":
      shouldAlert = value >= rule.condition.threshold;
      message = `${rule.name}: ${value} >= ${rule.condition.threshold}`;
      break;
    case "lte":
      shouldAlert = value <= rule.condition.threshold;
      message = `${rule.name}: ${value} <= ${rule.condition.threshold}`;
      break;
    case "eq":
      shouldAlert = value === rule.condition.threshold;
      message = `${rule.name}: ${value} == ${rule.condition.threshold}`;
      break;
    case "neq":
      shouldAlert = value !== rule.condition.threshold;
      message = `${rule.name}: ${value} != ${rule.condition.threshold}`;
      break;
  }
  
  if (shouldAlert) {
    const eventId = `alert_evt_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
    
    await db.prepare(`
      INSERT INTO stream_alert_events (id, rule_id, stream_id, value, threshold, severity, message, context, acknowledged, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).bind(eventId, rule.id, rule.streamId, value, rule.condition.threshold, rule.severity, message, JSON.stringify({}), now).run();
    
    // Send notifications
    for (const channel of rule.channels) {
      await sendAlertNotification(channel, { id: eventId, ruleId: rule.id, value, threshold: rule.condition.threshold, severity: rule.severity, message });
    }
  }
}

async function queryAlertMetric(rule: AlertRule): Promise<number | null> {
  const db = getDB();
  const now = new Date();
  const windowStart = new Date(now.getTime() - rule.condition.window * 1000).toISOString();
  
  let sql = `SELECT ${rule.condition.metric} FROM events WHERE timestamp >= ?`;
  const params: unknown[] = [windowStart];
  
  if (rule.condition.groupBy) {
    sql += ` GROUP BY ${rule.condition.groupBy.join(", ")}`;
  }
  
  // For simplicity, return latest value
  const row = await db.prepare(`SELECT ${rule.condition.metric} FROM events WHERE timestamp >= ? ORDER BY timestamp DESC LIMIT 1`).bind(windowStart).first<Record<string, unknown>>();
  
  return row ? Number(Object.values(row)[0]) : null;
}

async function sendAlertNotification(channel: AlertChannel, event: { id: string; ruleId: string; value: number; threshold: number; severity: string; message: string }): Promise<void> {
  try {
    switch (channel.type) {
      case "webhook":
        if (channel.config.url) {
          await fetch(channel.config.url as string, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...event, channel: channel.config })
          });
        }
        break;
      case "websocket":
        // Broadcast to WebSocket connections
        break;
      case "email":
        // Send email
        break;
      case "slack":
        // Send to Slack
        break;
    }
  } catch (e) {
    console.error(`Failed to send alert via ${channel.type}:`, e);
  }
}

// ============================================================================
// EVENT REPLAY
// ============================================================================

export async function createEventReplay(
  ownerId: string,
  data: {
    streamId: string;
    startTime: string;
    endTime: string;
    filters?: Record<string, unknown>;
    speed?: number;
    outputStream?: string;
  }
): Promise<EventReplay> {
  const db = getDB();
  const now = nowIso();
  
  const id = `replay_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const replay: EventReplay = {
    id,
    streamId: data.streamId,
    startTime: data.startTime,
    endTime: data.endTime,
    filters: data.filters,
    speed: data.speed || 1,
    outputStream: data.outputStream,
    status: "pending",
    progress: 0,
    eventsProcessed: 0,
    createdAt: now
  };
  
  await db.prepare(`
    INSERT INTO event_replays (id, stream_id, start_time, end_time, filters, speed, output_stream, status, progress, events_processed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?)
  `).bind(id, replay.streamId, replay.startTime, replay.endTime, JSON.stringify(replay.filters || {}), replay.speed, replay.outputStream || null, now).run();
  
  // Start replay asynchronously
  startEventReplay(replay);
  
  return replay;
}

function startEventReplay(replay: EventReplay): void {
  // Run in background
  setImmediate(async () => {
    const db = getDB();
    const now = nowIso();
    
    await db.prepare("UPDATE event_replays SET status = 'running', started_at = ? WHERE id = ?").bind(now, replay.id).run();
    
    try {
      // Query events
      let sql = `SELECT * FROM events WHERE timestamp >= ? AND timestamp <= ?`;
      const params: unknown[] = [replay.startTime, replay.endTime];
      
      if (replay.filters) {
        for (const [key, value] of Object.entries(replay.filters)) {
          sql += ` AND json_extract(payload, '$."${key}"') = ?`;
          params.push(value);
        }
      }
      
      sql += ` ORDER BY timestamp ASC`;
      
      const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
      const events = rows.results || [];
      
      let processed = 0;
      for (const event of events) {
        const fullEvent: Event = {
          id: event.id as string,
          eventType: event.event_type as string,
          category: event.category as EventCategory,
          source: event.source as string,
          userId: event.user_id as string | undefined,
          sessionId: event.session_id as string | undefined,
          timestamp: event.timestamp as string,
          payload: JSON.parse(event.payload as string),
          metadata: JSON.parse(event.metadata as string),
          schemaVersion: Number(event.schema_version)
        };
        
        if (replay.outputStream) {
          await dispatchToStream(replay.outputStream!, fullEvent);
        }
        
        processed++;
        
        // Update progress
        if (processed % 100 === 0) {
          const progress = Math.round((processed / events.length) * 100);
          await db.prepare("UPDATE event_replays SET progress = ?, events_processed = ? WHERE id = ?").bind(progress, processed, replay.id).run();
        }
        
        // Simulate speed
        if (replay.speed > 0) {
          await new Promise(r => setTimeout(r, 1 / replay.speed));
        }
      }
      
      await db.prepare("UPDATE event_replays SET status = 'completed', progress = 100, events_processed = ?, completed_at = ? WHERE id = ?").bind(processed, nowIso(), replay.id).run();
    } catch (e) {
      await db.prepare("UPDATE event_replays SET status = 'failed', completed_at = ? WHERE id = ?").bind(nowIso(), replay.id).run();
    }
  });
}

// ============================================================================
// SUBSCRIPTIONS
// ============================================================================

export async function createSubscription(
  userId: string,
  data: {
    streamId: string;
    filters?: Record<string, unknown>;
    delivery: "websocket" | "webhook" | "sse";
    webhookUrl?: string;
  }
): Promise<Subscription> {
  const db = getDB();
  const now = nowIso();
  
  const id = `sub_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const subscription: Subscription = {
    id,
    userId,
    streamId: data.streamId,
    filters: data.filters,
    delivery: data.delivery,
    webhookUrl: data.webhookUrl,
    isActive: true,
    createdAt: now
  };
  
  await db.prepare(`
    INSERT INTO subscriptions (id, user_id, stream_id, filters, delivery, webhook_url, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).bind(id, userId, subscription.streamId, JSON.stringify(subscription.filters || {}), subscription.delivery, subscription.webhookUrl || null, now).run();
  
  return subscription;
}

export async function getUserSubscriptions(userId: string): Promise<Subscription[]> {
  const db = getDB();
  
  const rows = await db.prepare("SELECT * FROM subscriptions WHERE user_id = ? AND is_active = 1").bind(userId).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    userId: row.user_id as string,
    streamId: row.stream_id as string,
    filters: JSON.parse(row.filters as string || "{}"),
    delivery: row.delivery as Subscription["delivery"],
    webhookUrl: row.webhook_url as string | undefined,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string
  }));
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerEventStreamingRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Event Ingestion
  app.post("/api/events", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const event = await ingestEvent(body);
    return json({ event }, 201);
  });
  
  app.post("/api/events/batch", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const events = await ingestEvents(body.events);
    return json({ events }, 201);
  });
  
  // Event Schemas
  app.post("/api/events/schemas", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const schema = await registerEventSchema(auth.uid, body);
    return json({ schema }, 201);
  });
  
  // Stream Processors
  app.post("/api/streams/processors", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const processor = await createStreamProcessor(auth.uid, body);
    return json({ processor }, 201);
  });
  
  app.post("/api/streams/processors/:id/start", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const processor = await startStreamProcessor(c.req.param("id"));
    return json({ processor });
  });
  
  app.post("/api/streams/processors/:id/stop", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const processor = await stopStreamProcessor(c.req.param("id"));
    return json({ processor });
  });
  
  // Real-time Dashboards
  app.post("/api/dashboards", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const dashboard = await createRealTimeDashboard(auth.uid, body);
    return json({ dashboard }, 201);
  });
  
  app.get("/api/dashboards/:id/data", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const data = await getDashboardData(c.req.param("id"));
    return json(data);
  });
  
  // Alerts
  app.post("/api/streams/alerts", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const rule = await createAlertRule(auth.uid, body);
    return json({ rule }, 201);
  });
  
  // Event Replay
  app.post("/api/streams/replay", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const replay = await createEventReplay(auth.uid, body);
    return json({ replay }, 201);
  });
  
  // Subscriptions
  app.post("/api/subscriptions", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const subscription = await createSubscription(auth.uid, body);
    return json({ subscription }, 201);
  });
  
  app.get("/api/subscriptions", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const subscriptions = await getUserSubscriptions(auth.uid);
    return json({ subscriptions });
  });
  
  // Internal endpoint for worker
  app.post("/internal/flush-events", async (c) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    
    await flushEventBuffer();
    return json({ ok: true });
  });
}

const db = getDB();

