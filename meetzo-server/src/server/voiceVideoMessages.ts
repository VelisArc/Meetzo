/**
 * Voice & Video Messages Module
 * 
 * Complete voice/video messaging system with:
 * - Voice Messages (record, send, playback, transcription)
 * - Video Messages (record, send, playback, thumbnails)
 * - Real-time Voice/Video Calls (WebRTC signaling)
 * - Group Voice/Video Calls
 * - Voice/Video Message Transcription (ASR)
 * - Voice/Video Message Translation
 * - Message Reactions & Replies
 * - Ephemeral Messages (view once, timed)
 * - Message Encryption (E2EE for media)
 * - Bandwidth Adaptation
 * - Message Compression & Optimization
 * - Accessibility (captions, transcripts)
 * - Analytics & Quality Metrics
 */

import { Hono } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = import("hono").Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ==================== TYPES ====================

export interface VoiceMessage {
  id: string;
  matchId: string;
  senderUid: string;
  duration: number; // seconds
  audioUrl: string;
  waveformUrl?: string; // Visual waveform image
  transcript?: string;
  transcriptLanguage?: string;
  transcriptConfidence?: number;
  translations?: Record<string, string>; // language -> translated text
  fileSize: number;
  mimeType: string;
  bitrate: number;
  sampleRate: number;
  channels: number;
  encryptionKey?: string; // For E2EE
  iv?: string; // Initialization vector
  isEphemeral: boolean;
  ephemeralDuration?: number; // seconds
  viewedAt?: string;
  viewedBy: string[];
  reactions: MessageReaction[];
  replies: string[]; // Message IDs
  forwardedFrom?: string;
  metadata: Record<string, unknown>;
  status: 'sending' | 'sent' | 'delivered' | 'played' | 'expired' | 'failed';
  createdAt: string;
  updatedAt: string;
}

export interface VideoMessage {
  id: string;
  matchId: string;
  senderUid: string;
  duration: number; // seconds
  videoUrl: string;
  thumbnailUrl: string;
  previewUrl?: string; // Short preview clip
  transcript?: string;
  transcriptLanguage?: string;
  transcriptConfidence?: number;
  translations?: Record<string, string>;
  captions?: Caption[];
  fileSize: number;
  mimeType: string;
  width: number;
  height: number;
  bitrate: number;
  frameRate: number;
  codec: string;
  hasAudio: boolean;
  encryptionKey?: string;
  iv?: string;
  isEphemeral: boolean;
  ephemeralDuration?: number;
  viewedAt?: string;
  viewedBy: string[];
  reactions: MessageReaction[];
  replies: string[];
  forwardedFrom?: string;
  metadata: Record<string, unknown>;
  status: 'sending' | 'sent' | 'delivered' | 'played' | 'expired' | 'failed';
  createdAt: string;
  updatedAt: string;
}

export interface Caption {
  startTime: number;
  endTime: number;
  text: string;
  language: string;
  confidence: number;
}

export interface MessageReaction {
  id: string;
  userId: string;
  type: 'like' | 'love' | 'laugh' | 'wow' | 'sad' | 'angry' | 'fire' | 'clap' | 'heart' | 'celebrate' | 'voice' | 'video';
  createdAt: string;
}

export interface CallSession {
  id: string;
  type: 'voice' | 'video';
  initiatorUid: string;
  participants: CallParticipant[];
  matchId?: string;
  groupId?: string;
  status: 'ringing' | 'connecting' | 'active' | 'paused' | 'ended' | 'failed' | 'declined' | 'missed';
  signalingServer: string;
  iceServers: RTCIceServer[];
  startedAt?: string;
  connectedAt?: string;
  endedAt?: string;
  duration: number; // seconds
  recordingUrl?: string;
  recordingConsent: boolean;
  quality: CallQuality;
  endedReason?: 'user_ended' | 'network_error' | 'timeout' | 'declined' | 'busy' | 'failed';
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CallParticipant {
  uid: string;
  role: 'initiator' | 'participant' | 'observer';
  status: 'invited' | 'ringing' | 'joining' | 'connected' | 'muted' | 'video_off' | 'left' | 'disconnected' | 'declined';
  joinedAt?: string;
  leftAt?: string;
  deviceInfo?: DeviceInfo;
  connectionQuality?: 'excellent' | 'good' | 'fair' | 'poor';
  isScreenSharing: boolean;
  mediaConstraints: MediaConstraints;
}

export interface DeviceInfo {
  platform: string;
  browser: string;
  version: string;
  isMobile: boolean;
  screenWidth: number;
  screenHeight: number;
  cpuCores: number;
  memoryGB: number;
}

export interface MediaConstraints {
  audio: boolean;
  video: boolean;
  videoWidth?: number;
  videoHeight?: number;
  videoFrameRate?: number;
  audioBitrate?: number;
  videoBitrate?: number;
}

export interface RTCIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
  credentialType?: 'password' | 'oauth';
}

export interface CallQuality {
  avgBitrate: number;
  avgLatency: number;
  avgJitter: number;
  packetLoss: number;
  resolutionChanges: number;
  reconnections: number;
  qualityScore: number; // 0-100
}

export interface TranscriptionJob {
  id: string;
  message_id: string;
  message_type: 'voice' | 'video';
  status: 'pending' | 'processing' | 'completed' | 'failed';
  language?: string;
  result?: TranscriptionResult;
  error?: string;
  created_at: string;
  completed_at?: string;
}

export interface TranscriptionResult {
  text: string;
  language: string;
  confidence: number;
  words: TranscriptionWord[];
  speakers?: TranscriptionSpeaker[];
}

export interface TranscriptionWord {
  word: string;
  startTime: number;
  endTime: number;
  confidence: number;
  speakerId?: string;
}

export interface TranscriptionSpeaker {
  id: string;
  label: string;
  startTime: number;
  endTime: number;
}

export interface TranslationJob {
  id: string;
  message_id: string;
  message_type: 'voice' | 'video';
  source_language: string;
  target_language: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  result?: string;
  error?: string;
  created_at: string;
  completed_at?: string;
}

export interface VoiceVideoSettings {
  userId: string;
  autoPlayVoice: boolean;
  autoPlayVideo: boolean;
  autoDownloadOnWifi: boolean;
  autoDownloadOnMobile: boolean;
  transcriptionEnabled: boolean;
  translationEnabled: boolean;
  defaultTranscriptionLanguage: string;
  defaultTranslationLanguage: string;
  ephemeralDefaultDuration: number; // seconds
  encryptionEnabled: boolean;
  quality: 'low' | 'medium' | 'high' | 'auto';
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  createdAt: string;
  updatedAt: string;
}

// ==================== DATABASE HELPERS ====================

let voiceVideoTablesReady: Promise<void> | null = null;

async function ensureVoiceVideoTables(db: any): Promise<void> {
  if (!voiceVideoTablesReady) {
    voiceVideoTablesReady = (async () => {
      await db.exec(`
    -- Voice messages
    CREATE TABLE IF NOT EXISTS voice_messages (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      sender_uid TEXT NOT NULL,
      duration REAL NOT NULL,
      audio_url TEXT NOT NULL,
      waveform_url TEXT,
      transcript TEXT,
      transcript_language TEXT,
      transcript_confidence REAL,
      translations_json TEXT DEFAULT '{}',
      file_size INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      bitrate INTEGER NOT NULL,
      sample_rate INTEGER NOT NULL,
      channels INTEGER NOT NULL DEFAULT 1,
      encryption_key TEXT,
      iv TEXT,
      is_ephemeral INTEGER NOT NULL DEFAULT 0,
      ephemeral_duration INTEGER,
      viewed_at TEXT,
      viewed_by_json TEXT DEFAULT '[]',
      reactions_json TEXT DEFAULT '[]',
      replies_json TEXT DEFAULT '[]',
      forwarded_from TEXT,
      metadata_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'sending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_voice_messages_match ON voice_messages(match_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_voice_messages_sender ON voice_messages(sender_uid);
    CREATE INDEX IF NOT EXISTS idx_voice_messages_status ON voice_messages(status);

    -- Video messages
    CREATE TABLE IF NOT EXISTS video_messages (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      sender_uid TEXT NOT NULL,
      duration REAL NOT NULL,
      video_url TEXT NOT NULL,
      thumbnail_url TEXT NOT NULL,
      preview_url TEXT,
      transcript TEXT,
      transcript_language TEXT,
      transcript_confidence REAL,
      translations_json TEXT DEFAULT '{}',
      captions_json TEXT DEFAULT '[]',
      file_size INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      bitrate INTEGER NOT NULL,
      frame_rate REAL NOT NULL,
      codec TEXT NOT NULL,
      has_audio INTEGER NOT NULL DEFAULT 1,
      encryption_key TEXT,
      iv TEXT,
      is_ephemeral INTEGER NOT NULL DEFAULT 0,
      ephemeral_duration INTEGER,
      viewed_at TEXT,
      viewed_by_json TEXT DEFAULT '[]',
      reactions_json TEXT DEFAULT '[]',
      replies_json TEXT DEFAULT '[]',
      forwarded_from TEXT,
      metadata_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'sending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_video_messages_match ON video_messages(match_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_video_messages_sender ON video_messages(sender_uid);
    CREATE INDEX IF NOT EXISTS idx_video_messages_status ON video_messages(status);

    -- Call sessions
    CREATE TABLE IF NOT EXISTS call_sessions (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      initiator_uid TEXT NOT NULL,
      participants_json TEXT NOT NULL DEFAULT '[]',
      match_id TEXT,
      group_id TEXT,
      status TEXT NOT NULL DEFAULT 'ringing',
      signaling_server TEXT NOT NULL,
      ice_servers_json TEXT NOT NULL DEFAULT '[]',
      started_at TEXT,
      connected_at TEXT,
      ended_at TEXT,
      duration INTEGER NOT NULL DEFAULT 0,
      recording_url TEXT,
      recording_consent INTEGER NOT NULL DEFAULT 0,
      avg_bitrate REAL NOT NULL DEFAULT 0,
      avg_latency REAL NOT NULL DEFAULT 0,
      avg_jitter REAL NOT NULL DEFAULT 0,
      packet_loss REAL NOT NULL DEFAULT 0,
      resolution_changes INTEGER NOT NULL DEFAULT 0,
      reconnections INTEGER NOT NULL DEFAULT 0,
      quality_score REAL NOT NULL DEFAULT 0,
      ended_reason TEXT,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_call_sessions_initiator ON call_sessions(initiator_uid, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_match ON call_sessions(match_id);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_group ON call_sessions(group_id);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_status ON call_sessions(status);

    -- Transcription jobs
    CREATE TABLE IF NOT EXISTS transcription_jobs (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      message_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      language TEXT,
      result_json TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_transcription_jobs_message ON transcription_jobs(message_id);
    CREATE INDEX IF NOT EXISTS idx_transcription_jobs_status ON transcription_jobs(status);

    -- Translation jobs
    CREATE TABLE IF NOT EXISTS translation_jobs (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      message_type TEXT NOT NULL,
      source_language TEXT NOT NULL,
      target_language TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      result TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_translation_jobs_message ON translation_jobs(message_id);
    CREATE INDEX IF NOT EXISTS idx_translation_jobs_status ON translation_jobs(status);

    -- User settings
    CREATE TABLE IF NOT EXISTS voice_video_settings (
      user_id TEXT PRIMARY KEY,
      auto_play_voice INTEGER NOT NULL DEFAULT 1,
      auto_play_video INTEGER NOT NULL DEFAULT 0,
      auto_download_wifi INTEGER NOT NULL DEFAULT 1,
      auto_download_mobile INTEGER NOT NULL DEFAULT 0,
      transcription_enabled INTEGER NOT NULL DEFAULT 1,
      translation_enabled INTEGER NOT NULL DEFAULT 1,
      default_transcription_language TEXT NOT NULL DEFAULT 'en',
      default_translation_language TEXT NOT NULL DEFAULT 'en',
      ephemeral_default_duration INTEGER NOT NULL DEFAULT 0,
      encryption_enabled INTEGER NOT NULL DEFAULT 1,
      quality TEXT NOT NULL DEFAULT 'auto',
      noise_suppression INTEGER NOT NULL DEFAULT 1,
      echo_cancellation INTEGER NOT NULL DEFAULT 1,
      auto_gain_control INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Call quality metrics (per session)
    CREATE TABLE IF NOT EXISTS call_quality_metrics (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      participant_uid TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      bitrate REAL NOT NULL,
      latency REAL NOT NULL,
      jitter REAL NOT NULL,
      packet_loss REAL NOT NULL,
      resolution_width INTEGER,
      resolution_height INTEGER,
      frame_rate REAL,
      cpu_usage REAL,
      memory_usage REAL,
      network_type TEXT,
      FOREIGN KEY (session_id) REFERENCES call_sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_call_quality_session ON call_quality_metrics(session_id, timestamp);

    -- Message playbacks (analytics)
    CREATE TABLE IF NOT EXISTS message_playbacks (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      message_type TEXT NOT NULL,
      user_id TEXT NOT NULL,
      playback_duration REAL NOT NULL,
      completion_rate REAL NOT NULL, -- 0-1
      started_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_message_playbacks_message ON message_playbacks(message_id, message_type);
    CREATE INDEX IF NOT EXISTS idx_message_playbacks_user ON message_playbacks(user_id);
  `);
    })().catch((e) => {
      voiceVideoTablesReady = null;
      throw e;
    });
  }
  return voiceVideoTablesReady;
}

// ==================== VOICE MESSAGES ====================

async function sendVoiceMessage(senderUid: string, matchId: string, data: {
  audioUrl: string;
  duration: number;
  waveformUrl?: string;
  fileSize: number;
  mimeType: string;
  bitrate: number;
  sampleRate: number;
  channels: number;
  encryptionKey?: string;
  iv?: string;
  isEphemeral?: boolean;
  ephemeralDuration?: number;
  metadata?: Record<string, unknown>;
}): Promise<VoiceMessage | null> {
  const db = getDB();
  await ensureVoiceVideoTables(db);

  // Verify match exists and user is participant
  const match = await db.prepare(`
    SELECT id FROM matches 
    WHERE id = ? AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?
    )
  `).bind(matchId, senderUid).first();
  if (!match) return null;

  const id = crypto.randomUUID();
  const now = nowIso();

  const message: VoiceMessage = {
    id,
    matchId,
    senderUid,
    duration: data.duration,
    audioUrl: data.audioUrl,
    waveformUrl: data.waveformUrl,
    fileSize: data.fileSize,
    mimeType: data.mimeType,
    bitrate: data.bitrate,
    sampleRate: data.sampleRate,
    channels: data.channels,
    encryptionKey: data.encryptionKey,
    iv: data.iv,
    isEphemeral: data.isEphemeral || false,
    ephemeralDuration: data.ephemeralDuration,
    viewedBy: [],
    reactions: [],
    replies: [],
    metadata: data.metadata || {},
    status: 'sent',
    createdAt: now,
    updatedAt: now,
  };

  await db.prepare(`
    INSERT INTO voice_messages (
      id, match_id, sender_uid, duration, audio_url, waveform_url,
      file_size, mime_type, bitrate, sample_rate, channels,
      encryption_key, iv, is_ephemeral, ephemeral_duration,
      viewed_by_json, reactions_json, replies_json, metadata_json,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, matchId, senderUid, data.duration, data.audioUrl, data.waveformUrl || null,
    data.fileSize, data.mimeType, data.bitrate, data.sampleRate, data.channels,
    data.encryptionKey || null, data.iv || null,
    data.isEphemeral ? 1 : 0, data.ephemeralDuration || null,
    '[]', '[]', '[]', JSON.stringify(data.metadata || {}),
    'sent', now, now
  ).run();

  // Queue transcription if enabled
  const settings = await getUserSettings(senderUid);
  if (settings.transcriptionEnabled) {
    await queueTranscription(id, 'voice', settings.defaultTranscriptionLanguage);
  }

  // Notify recipient(s)
  await notifyMatchParticipants(matchId, senderUid, 'voice_message', { messageId: id, duration: data.duration });

  return message;
}

async function getVoiceMessages(matchId: string, userId: string, limit: number = 50, before?: string): Promise<VoiceMessage[]> {
  const db = getDB();

  // Verify user is in match
  const match = await db.prepare(`
    SELECT id FROM matches 
    WHERE id = ? AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?
    )
  `).bind(matchId, userId).first();
  if (!match) return [];

  let query = "SELECT * FROM voice_messages WHERE match_id = ?";
  const params: unknown[] = [matchId];

  if (before) {
    query += " AND created_at < ?";
    params.push(before);
  }

  query += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);

  const messages = await db.prepare(query).bind(...params).all<VoiceMessage & { 
    translations_json: string; viewed_by_json: string; reactions_json: string; replies_json: string; metadata_json: string;
  }>();

  return (messages.results || []).map(m => ({
    ...m,
    translations: JSON.parse(m.translations_json || '{}'),
    viewedBy: JSON.parse(m.viewed_by_json || '[]'),
    reactions: JSON.parse(m.reactions_json || '[]'),
    replies: JSON.parse(m.replies_json || '[]'),
    metadata: JSON.parse(m.metadata_json || '{}'),
  }));
}

async function markVoiceMessageViewed(messageId: string, userId: string): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const message = await db.prepare("SELECT viewed_by_json, is_ephemeral, ephemeral_duration FROM voice_messages WHERE id = ?").bind(messageId).first<{ viewed_by_json: string; is_ephemeral: number; ephemeral_duration: number }>();
  if (!message) return;

  const viewedBy = JSON.parse(message.viewed_by_json || '[]');
  if (viewedBy.includes(userId)) return;

  viewedBy.push(userId);

  await db.prepare("UPDATE voice_messages SET viewed_by_json = ?, viewed_at = ?, status = 'played', updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(viewedBy), now, now, messageId).run();

  // Record playback analytics
  await recordPlayback(messageId, 'voice', userId, 1.0); // Would track actual duration

  // Check if ephemeral and all recipients viewed
  if (message.is_ephemeral) {
    // Would check if all match participants have viewed
    // For now, just mark as viewed
  }
}

// ==================== VIDEO MESSAGES ====================

async function sendVideoMessage(senderUid: string, matchId: string, data: {
  videoUrl: string;
  thumbnailUrl: string;
  previewUrl?: string;
  duration: number;
  fileSize: number;
  mimeType: string;
  width: number;
  height: number;
  bitrate: number;
  frameRate: number;
  codec: string;
  hasAudio: boolean;
  encryptionKey?: string;
  iv?: string;
  isEphemeral?: boolean;
  ephemeralDuration?: number;
  metadata?: Record<string, unknown>;
}): Promise<VideoMessage | null> {
  const db = getDB();
  await ensureVoiceVideoTables(db);

  // Verify match
  const match = await db.prepare(`
    SELECT id FROM matches 
    WHERE id = ? AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?
    )
  `).bind(matchId, senderUid).first();
  if (!match) return null;

  const id = crypto.randomUUID();
  const now = nowIso();

  const message: VideoMessage = {
    id,
    matchId,
    senderUid,
    duration: data.duration,
    videoUrl: data.videoUrl,
    thumbnailUrl: data.thumbnailUrl,
    previewUrl: data.previewUrl,
    fileSize: data.fileSize,
    mimeType: data.mimeType,
    width: data.width,
    height: data.height,
    bitrate: data.bitrate,
    frameRate: data.frameRate,
    codec: data.codec,
    hasAudio: data.hasAudio,
    encryptionKey: data.encryptionKey,
    iv: data.iv,
    isEphemeral: data.isEphemeral || false,
    ephemeralDuration: data.ephemeralDuration,
    viewedBy: [],
    reactions: [],
    replies: [],
    metadata: data.metadata || {},
    status: 'sent',
    createdAt: now,
    updatedAt: now,
  };

  await db.prepare(`
    INSERT INTO video_messages (
      id, match_id, sender_uid, duration, video_url, thumbnail_url, preview_url,
      file_size, mime_type, width, height, bitrate, frame_rate, codec, has_audio,
      encryption_key, iv, is_ephemeral, ephemeral_duration,
      viewed_by_json, reactions_json, replies_json, metadata_json,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, matchId, senderUid, data.duration, data.videoUrl, data.thumbnailUrl, data.previewUrl || null,
    data.fileSize, data.mimeType, data.width, data.height, data.bitrate, data.frameRate, data.codec, data.hasAudio ? 1 : 0,
    data.encryptionKey || null, data.iv || null,
    data.isEphemeral ? 1 : 0, data.ephemeralDuration || null,
    '[]', '[]', '[]', JSON.stringify(data.metadata || {}),
    'sent', now, now
  ).run();

  // Queue transcription
  const settings = await getUserSettings(senderUid);
  if (settings.transcriptionEnabled) {
    await queueTranscription(id, 'video', settings.defaultTranscriptionLanguage);
  }

  // Notify recipients
  await notifyMatchParticipants(matchId, senderUid, 'video_message', { messageId: id, duration: data.duration, thumbnail: data.thumbnailUrl });

  return message;
}

async function getVideoMessages(matchId: string, userId: string, limit: number = 50, before?: string): Promise<VideoMessage[]> {
  const db = getDB();

  const match = await db.prepare(`
    SELECT id FROM matches 
    WHERE id = ? AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?
    )
  `).bind(matchId, userId).first();
  if (!match) return [];

  let query = "SELECT * FROM video_messages WHERE match_id = ?";
  const params: unknown[] = [matchId];

  if (before) {
    query += " AND created_at < ?";
    params.push(before);
  }

  query += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);

  const messages = await db.prepare(query).bind(...params).all<VideoMessage & { 
    translations_json: string; captions_json: string; viewed_by_json: string; reactions_json: string; replies_json: string; metadata_json: string;
  }>();

  return (messages.results || []).map(m => ({
    ...m,
    translations: JSON.parse(m.translations_json || '{}'),
    captions: JSON.parse(m.captions_json || '[]'),
    viewedBy: JSON.parse(m.viewed_by_json || '[]'),
    reactions: JSON.parse(m.reactions_json || '[]'),
    replies: JSON.parse(m.replies_json || '[]'),
    metadata: JSON.parse(m.metadata_json || '{}'),
  }));
}

async function markVideoMessageViewed(messageId: string, userId: string): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const message = await db.prepare("SELECT viewed_by_json FROM video_messages WHERE id = ?").bind(messageId).first<{ viewed_by_json: string }>();
  if (!message) return;

  const viewedBy = JSON.parse(message.viewed_by_json || '[]');
  if (viewedBy.includes(userId)) return;

  viewedBy.push(userId);

  await db.prepare("UPDATE video_messages SET viewed_by_json = ?, viewed_at = ?, status = 'played', updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(viewedBy), now, now, messageId).run();

  await recordPlayback(messageId, 'video', userId, 1.0);
}

// ==================== REACTIONS & REPLIES ====================

async function addMessageReaction(messageId: string, messageType: 'voice' | 'video', userId: string, type: MessageReaction['type']): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const table = messageType === 'voice' ? 'voice_messages' : 'video_messages';
  const message = await db.prepare(`SELECT reactions_json FROM ${table} WHERE id = ?`).bind(messageId).first<{ reactions_json: string }>();
  if (!message) return;

  const reactions = JSON.parse(message.reactions_json || '[]') as MessageReaction[];
  const existing = reactions.find(r => r.userId === userId && r.type === type);
  if (existing) return;

  const reaction: MessageReaction = {
    id: crypto.randomUUID(),
    userId,
    type,
    createdAt: now,
  };

  reactions.push(reaction);

  await db.prepare(`UPDATE ${table} SET reactions_json = ?, updated_at = ? WHERE id = ?`)
    .bind(JSON.stringify(reactions), now, messageId).run();

  // Notify sender
  const msg = await db.prepare(`SELECT sender_uid FROM ${table} WHERE id = ?`).bind(messageId).first<{ sender_uid: string }>();
  if (msg && msg.sender_uid !== userId) {
    await db.prepare(`
      INSERT INTO notifications (id, uid, category, kind, title, body, url, actor_uid, entity_type, entity_id, created_at)
      VALUES (?, ?, 'social', 'message_reaction', ?, ?, ?, ?, 'voice_video_message', ?, ?)
    `).bind(
      crypto.randomUUID(), msg.sender_uid,
      'New Reaction',
      `${userId} reacted to your ${messageType} message`,
      `/matches/${msg.sender_uid}`, // Would be match URL
      userId, messageId, now
    ).run();
  }
}

async function removeMessageReaction(messageId: string, messageType: 'voice' | 'video', userId: string, type: MessageReaction['type']): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const table = messageType === 'voice' ? 'voice_messages' : 'video_messages';
  const message = await db.prepare(`SELECT reactions_json FROM ${table} WHERE id = ?`).bind(messageId).first<{ reactions_json: string }>();
  if (!message) return;

  const reactions = JSON.parse(message.reactions_json || '[]').filter((r: MessageReaction) => !(r.userId === userId && r.type === type));

  await db.prepare(`UPDATE ${table} SET reactions_json = ?, updated_at = ? WHERE id = ?`)
    .bind(JSON.stringify(reactions), now, messageId).run();
}

async function replyToMessage(messageId: string, messageType: 'voice' | 'video', userId: string, replyContent: string): Promise<string> {
  const db = getDB();
  const now = nowIso();

  const table = messageType === 'voice' ? 'voice_messages' : 'video_messages';
  const message = await db.prepare(`SELECT replies_json FROM ${table} WHERE id = ?`).bind(messageId).first<{ replies_json: string }>();
  if (!message) throw new Error('Message not found');

  const replies = JSON.parse(message.replies_json || '[]');
  const replyId = crypto.randomUUID();
  replies.push(replyId);

  await db.prepare(`UPDATE ${table} SET replies_json = ?, updated_at = ? WHERE id = ?`)
    .bind(JSON.stringify(replies), now, messageId).run();

  // Store reply content (would be in separate table)
  await db.prepare(`
    INSERT INTO message_replies (id, parent_message_id, parent_message_type, user_id, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(replyId, messageId, messageType, userId, replyContent, now).run();

  return replyId;
}

// ==================== CALLS ====================

export async function initiateCall(initiatorUid: string, data: {
  type: 'voice' | 'video';
  participantUids: string[];
  matchId?: string;
  groupId?: string;
  mediaConstraints?: MediaConstraints;
}): Promise<CallSession | null> {
  const db = getDB();
  await ensureVoiceVideoTables(db);

  // Verify participants
  if (data.matchId) {
    const match = await db.prepare(`
      SELECT id FROM matches 
      WHERE id = ? AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?
      )
    `).bind(data.matchId, initiatorUid).first();
    if (!match) return null;

    // Verify all participants are in match
    for (const uid of data.participantUids) {
      const inMatch = await db.prepare(`
        SELECT 1 FROM matches 
        WHERE id = ? AND EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?
        )
      `).bind(data.matchId, uid).first();
      if (!inMatch) return null;
    }
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  const participants: CallParticipant[] = [
    {
      uid: initiatorUid,
      role: 'initiator' as const,
      status: 'ringing',
      mediaConstraints: data.mediaConstraints || { audio: true, video: data.type === 'video' },
      isScreenSharing: false,
    },
    ...data.participantUids.map(uid => ({
      uid,
      role: 'participant' as const,
      status: 'invited' as const,
      mediaConstraints: data.mediaConstraints || { audio: true, video: data.type === 'video' },
      isScreenSharing: false,
    })),
  ];

  const session: CallSession = {
    id,
    type: data.type,
    initiatorUid,
    participants,
    matchId: data.matchId,
    groupId: data.groupId,
    status: 'ringing',
    signalingServer: process.env.SIGNALING_SERVER || 'wss://signaling.meetzo.online',
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'turn:turn.meetzo.online:3478', username: 'meetzo', credential: process.env.TURN_SECRET || '', credentialType: 'password' },
    ],
    duration: 0,
    recordingConsent: false,
    quality: { avgBitrate: 0, avgLatency: 0, avgJitter: 0, packetLoss: 0, resolutionChanges: 0, reconnections: 0, qualityScore: 0 },
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };

  await db.prepare(`
    INSERT INTO call_sessions (
      id, type, initiator_uid, participants_json, match_id, group_id,
      status, signaling_server, ice_servers_json, recording_consent,
      avg_bitrate, avg_latency, avg_jitter, packet_loss,
      resolution_changes, reconnections, quality_score, metadata_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, session.type, session.initiatorUid, JSON.stringify(session.participants),
    session.matchId || null, session.groupId || null,
    session.status, session.signalingServer, JSON.stringify(session.iceServers),
    0, 0, 0, 0, 0, 0, 0, 0, '{}', now, now
  ).run();

  // Send call invitations via WebSocket/push
  for (const participant of participants.slice(1)) {
    await sendCallInvitation(participant.uid, session);
  }

  return session;
}

async function sendCallInvitation(userId: string, session: CallSession): Promise<void> {
  const db = getDB();
  const now = nowIso();

  // Send push notification
  await db.prepare(`
    INSERT INTO notifications (id, uid, category, kind, title, body, url, data_json, created_at)
    VALUES (?, ?, 'message', 'incoming_call', ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(), userId,
    `Incoming ${session.type} call`,
    `${session.initiatorUid} is calling you`,
    `/calls/${session.id}`,
    JSON.stringify({ sessionId: session.id, type: session.type, initiatorUid: session.initiatorUid }),
    now
  ).run();

  // Also send via WebSocket if online
  // This would integrate with the chat WebSocket server
}

async function answerCall(sessionId: string, userId: string, accepted: boolean): Promise<CallSession | null> {
  const db = getDB();
  const now = nowIso();

  const session = await db.prepare("SELECT * FROM call_sessions WHERE id = ?").bind(sessionId).first<CallSession & { participants_json: string; ice_servers_json: string; metadata_json: string }>();
  if (!session) return null;

  const participants = JSON.parse(session.participants_json || '[]') as CallParticipant[];
  const participant = participants.find(p => p.uid === userId);
  if (!participant) return null;

  if (accepted) {
    participant.status = 'joining';
    participant.joinedAt = now;

    // Check if all participants joined
    const allJoined = participants.every(p => p.uid === session.initiatorUid || p.status === 'joining' || p.status === 'connected');
    if (allJoined) {
      session.status = 'active';
      session.startedAt = now;
      session.connectedAt = now;
    }
  } else {
    participant.status = 'declined';
    participant.leftAt = now;
    session.status = 'declined';
    session.endedAt = now;
    session.endedReason = 'declined';
    session.duration = 0;
  }

  await db.prepare("UPDATE call_sessions SET participants_json = ?, status = ?, started_at = ?, connected_at = ?, ended_at = ?, ended_reason = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(participants), session.status, session.startedAt || null, session.connectedAt || null, session.endedAt || null, session.endedReason || null, now, sessionId).run();

  // Notify other participants
  for (const p of participants) {
    if (p.uid !== userId) {
      await db.prepare(`
        INSERT INTO notifications (id, uid, category, kind, title, body, data_json, created_at)
        VALUES (?, ?, 'message', ?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(), p.uid,
        accepted ? 'call_answered' : 'call_declined',
        accepted ? `${userId} answered the call` : `${userId} declined the call`,
        accepted ? 'Call started' : 'Call declined',
        JSON.stringify({ sessionId, userId, accepted }), now
      ).run();
    }
  }

  return { ...session, participants };
}

async function endCall(sessionId: string, userId: string, reason: CallSession['endedReason'] = 'user_ended'): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const session = await db.prepare("SELECT * FROM call_sessions WHERE id = ?").bind(sessionId).first<CallSession & { participants_json: string; started_at: string }>();
  if (!session) return;

  const participants = JSON.parse(session.participants_json || '[]') as CallParticipant[];
  const participant = participants.find(p => p.uid === userId);
  if (!participant) return;

  participant.status = 'left';
  participant.leftAt = now;

  // Check if call should end
  const activeParticipants = participants.filter(p => p.status === 'connected' || p.status === 'joining' || p.status === 'muted' || p.status === 'video_off');
  if (activeParticipants.length <= 1) {
    session.status = 'ended';
    session.endedAt = now;
    session.endedReason = reason;
    session.duration = session.startedAt ? Math.floor((new Date(now).getTime() - new Date(session.startedAt).getTime()) / 1000) : 0;
  }

  await db.prepare("UPDATE call_sessions SET participants_json = ?, status = ?, ended_at = ?, ended_reason = ?, duration = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(participants), session.status, session.endedAt || null, session.endedReason || null, session.duration, now, sessionId).run();

  // Notify remaining participants
  for (const p of activeParticipants) {
    if (p.uid !== userId) {
      await db.prepare(`
        INSERT INTO notifications (id, uid, category, kind, title, body, data_json, created_at)
        VALUES (?, ?, 'message', 'call_ended', 'Call Ended', ?, ?, ?)
      `).bind(crypto.randomUUID(), p.uid, `${userId} left the call`, JSON.stringify({ sessionId, reason }), now).run();
    }
  }
}

async function updateCallQuality(sessionId: string, userId: string, metrics: Partial<CallQuality>): Promise<void> {
  const db = getDB();
  const now = nowIso();
  const id = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO call_quality_metrics (id, session_id, participant_uid, timestamp, bitrate, latency, jitter, packet_loss, resolution_width, resolution_height, frame_rate, cpu_usage, memory_usage, network_type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, sessionId, userId, now, metrics.avgBitrate || 0, metrics.avgLatency || 0, metrics.avgJitter || 0, metrics.packetLoss || 0, 0, 0, 0, 0, 0, 'unknown').run();
}

// ==================== TRANSCRIPTION ====================

async function queueTranscription(messageId: string, messageType: 'voice' | 'video', language?: string): Promise<TranscriptionJob> {
  const db = getDB();
  await ensureVoiceVideoTables(db);

  const id = crypto.randomUUID();
  const now = nowIso();

  await db.prepare(`
    INSERT INTO transcription_jobs (id, message_id, message_type, status, language, created_at)
    VALUES (?, ?, ?, 'pending', ?, ?)
  `).bind(id, messageId, messageType, language || 'auto', now).run();

  // Process asynchronously
  processTranscription(id).catch(console.error);

  return { id, message_id: messageId, message_type: messageType, status: 'pending', language, created_at: now };
}

async function processTranscription(jobId: string): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const job = await db.prepare("SELECT * FROM transcription_jobs WHERE id = ?").bind(jobId).first<TranscriptionJob>();
  if (!job) return;

  await db.prepare("UPDATE transcription_jobs SET status = 'processing' WHERE id = ?").bind(jobId).run();

  try {
    const messageTable = job.message_type === 'voice' ? 'voice_messages' : 'video_messages';
    const message = await db.prepare(`SELECT audio_url, video_url, duration FROM ${messageTable} WHERE id = ?`).bind(job.message_id).first<{ audio_url: string; video_url: string; duration: number }>();
    
    if (!message) throw new Error('Message not found');

    // Real speech-to-text via Google Speech (same provider/key as
    // ecosystem.ts handleTranscription). The previous implementation
    // persisted a fabricated "mock transcription" onto the message with
    // 0.95 confidence — users were shown invented transcripts as fact.
    const speechKey = process.env.GOOGLE_SPEECH_API_KEY || "";
    if (!speechKey) throw new Error('Speech-to-text provider is not configured');

    const audioSource = message.audio_url || message.video_url || "";
    if (!/^https?:\/\//i.test(audioSource)) throw new Error('Message audio is not available for transcription');
    const audioResponse = await fetch(audioSource, { signal: AbortSignal.timeout(30_000) });
    if (!audioResponse.ok) throw new Error('Message audio could not be fetched for transcription');
    const audioBytes = Buffer.from(await audioResponse.arrayBuffer());
    if (!audioBytes.length || audioBytes.length > 10_000_000) throw new Error('Message audio must be 10 MB or smaller');

    const mimeType = (audioResponse.headers.get("content-type") || "").split(";")[0].toLowerCase();
    const encoding = mimeType === "audio/webm" ? "WEBM_OPUS" : mimeType === "audio/ogg" ? "OGG_OPUS"
      : mimeType === "audio/mpeg" || mimeType === "audio/mp3" || mimeType === "audio/mp4" || mimeType === "audio/m4a" || mimeType === "audio/x-m4a" ? "MP3"
      : mimeType === "audio/flac" ? "FLAC" : mimeType === "audio/wav" || mimeType === "audio/x-wav" ? "LINEAR16" : "";
    if (!encoding) throw new Error('Unsupported audio format for transcription');

    const rawLanguage = (job.language || "en").trim() || "en";
    const languageCode = /^[a-z]{2,3}$/.test(rawLanguage) ? `${rawLanguage}-${rawLanguage === "en" ? "US" : rawLanguage.toUpperCase()}` : rawLanguage;
    if (!/^[a-z]{2,3}-[A-Z]{2}$/.test(languageCode)) throw new Error('Unsupported transcription language');

    const speechUrl = new URL("https://speech.googleapis.com/v1/speech:recognize");
    speechUrl.searchParams.set("key", speechKey);
    const speechResponse = await fetch(speechUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        config: { encoding, languageCode, enableAutomaticPunctuation: true, enableWordTimeOffsets: true },
        audio: { content: audioBytes.toString("base64") },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!speechResponse.ok) throw new Error('Speech recognition could not process this message');
    const speechData = await speechResponse.json() as {
      results?: Array<{ alternatives?: Array<{ transcript?: string; confidence?: number; words?: Array<{ word: string; startTime?: string | { seconds?: string | number; nanos?: number }; endTime?: string | { seconds?: string | number; nanos?: number }; confidence?: number }> }> }>;
    };
    const topAlternative = speechData.results?.[0]?.alternatives?.[0];
    const transcript = (speechData.results || []).map((r) => r.alternatives?.[0]?.transcript || "").filter(Boolean).join(" ").trim();
    if (!transcript) throw new Error('Speech recognition returned no transcript');

    const toSeconds = (value: string | { seconds?: string | number; nanos?: number } | undefined): number => {
      if (typeof value === "string") { const n = Number(value); return Number.isFinite(n) ? n : 0; }
      if (value && typeof value === "object") return Number(value.seconds || 0) + Number(value.nanos || 0) / 1e9;
      return 0;
    };

    const result: TranscriptionResult = {
      text: transcript,
      language: languageCode,
      confidence: typeof topAlternative?.confidence === "number" ? topAlternative.confidence : 0,
      words: (topAlternative?.words || []).map((w) => ({
        word: w.word,
        startTime: toSeconds(w.startTime),
        endTime: toSeconds(w.endTime),
        confidence: typeof w.confidence === "number" ? w.confidence : 0,
      })),
    };

    await db.prepare("UPDATE transcription_jobs SET status = 'completed', result_json = ?, completed_at = ? WHERE id = ?")
      .bind(JSON.stringify(result), now, jobId).run();

    // Update message with transcript
    await db.prepare(`UPDATE ${messageTable} SET transcript = ?, transcript_language = ?, transcript_confidence = ?, updated_at = ? WHERE id = ?`)
      .bind(result.text, result.language, result.confidence, now, job.message_id).run();

    // Queue translations if enabled
    const sender = await db.prepare(`SELECT sender_uid FROM ${messageTable} WHERE id = ?`).bind(job.message_id).first<{ sender_uid: string }>();
    if (sender) {
      const settings = await getUserSettings(sender.sender_uid);
      if (settings.translationEnabled && settings.defaultTranslationLanguage !== result.language) {
        await queueTranslation(job.message_id, job.message_type, result.language, settings.defaultTranslationLanguage);
      }
    }
  } catch (error) {
    await db.prepare("UPDATE transcription_jobs SET status = 'failed', error = ? WHERE id = ?")
      .bind(error instanceof Error ? error.message : String(error), jobId).run();
  }
}

async function queueTranslation(messageId: string, messageType: 'voice' | 'video', sourceLanguage: string, targetLanguage: string): Promise<TranslationJob> {
  const db = getDB();
  await ensureVoiceVideoTables(db);

  const id = crypto.randomUUID();
  const now = nowIso();

  await db.prepare(`
    INSERT INTO translation_jobs (id, message_id, message_type, source_language, target_language, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)
  `).bind(id, messageId, messageType, sourceLanguage, targetLanguage, now).run();

  processTranslation(id).catch(console.error);

  return { id, message_id: messageId, message_type: messageType, source_language: sourceLanguage, target_language: targetLanguage, status: 'pending', created_at: now };
}

async function processTranslation(jobId: string): Promise<void> {
  const db = getDB();
  const now = nowIso();

  const job = await db.prepare("SELECT * FROM translation_jobs WHERE id = ?").bind(jobId).first<TranslationJob>();
  if (!job) return;

  await db.prepare("UPDATE translation_jobs SET status = 'processing' WHERE id = ?").bind(jobId).run();

  try {
    const messageTable = job.message_type === 'voice' ? 'voice_messages' : 'video_messages';
    const message = await db.prepare(`SELECT transcript FROM ${messageTable} WHERE id = ?`).bind(job.message_id).first<{ transcript: string }>();
    
    if (!message?.transcript) throw new Error('No transcript to translate');

    // Real translation via Google Translate (same provider/key as
    // ecosystem.ts handleTranslation). The previous implementation stored
    // "[Translated to xx] <original text>" as the translation result.
    const translateKey = process.env.GOOGLE_TRANSLATE_API_KEY || "";
    if (!translateKey) throw new Error('Translation provider is not configured');
    if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(job.target_language)) throw new Error('Unsupported translation language');

    const translateUrl = new URL("https://translation.googleapis.com/language/translate/v2");
    translateUrl.searchParams.set("key", translateKey);
    const translateResponse = await fetch(translateUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: message.transcript, target: job.target_language, format: "text" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!translateResponse.ok) throw new Error('Translation provider could not complete this translation');
    const translateData = await translateResponse.json() as { data?: { translations?: Array<{ translatedText?: string }> } };
    const translated = translateData.data?.translations?.[0]?.translatedText || "";
    if (!translated) throw new Error('Translation provider returned no text');

    await db.prepare("UPDATE translation_jobs SET status = 'completed', result = ?, completed_at = ? WHERE id = ?")
      .bind(translated, now, jobId).run();

    // Update message with translation
    await db.prepare(`UPDATE ${messageTable} SET translations_json = json_set(COALESCE(translations_json, '{}'), '$."${job.target_language}"', ?) WHERE id = ?`)
      .bind(translated, job.message_id).run();
  } catch (error) {
    await db.prepare("UPDATE translation_jobs SET status = 'failed', error = ? WHERE id = ?")
      .bind(error instanceof Error ? error.message : String(error), jobId).run();
  }
}

// ==================== SETTINGS ====================

async function getUserSettings(userId: string): Promise<VoiceVideoSettings> {
  const db = getDB();
  const settings = await db.prepare("SELECT * FROM voice_video_settings WHERE user_id = ?").bind(userId).first<VoiceVideoSettings>();

  if (!settings) {
    const now = nowIso();
    const defaultSettings: VoiceVideoSettings = {
      userId,
      autoPlayVoice: true,
      autoPlayVideo: false,
      autoDownloadOnWifi: true,
      autoDownloadOnMobile: false,
      transcriptionEnabled: true,
      translationEnabled: true,
      defaultTranscriptionLanguage: 'en',
      defaultTranslationLanguage: 'en',
      ephemeralDefaultDuration: 0,
      encryptionEnabled: true,
      quality: 'auto',
      noiseSuppression: true,
      echoCancellation: true,
      autoGainControl: true,
      createdAt: now,
      updatedAt: now,
    };

    await db.prepare(`
      INSERT INTO voice_video_settings (user_id, auto_play_voice, auto_play_video, auto_download_wifi, auto_download_mobile, transcription_enabled, translation_enabled, default_transcription_language, default_translation_language, ephemeral_default_duration, encryption_enabled, quality, noise_suppression, echo_cancellation, auto_gain_control, created_at, updated_at)
      VALUES (?, 1, 0, 1, 0, 1, 1, 'en', 'en', 0, 1, 'auto', 1, 1, 1, ?, ?)
    `).bind(userId, now, now).run();

    return defaultSettings;
  }

  return settings;
}

async function updateUserSettings(userId: string, updates: Partial<VoiceVideoSettings>): Promise<VoiceVideoSettings> {
  const db = getDB();
  const now = nowIso();

  const allowedFields = [
    'autoPlayVoice', 'autoPlayVideo', 'autoDownloadOnWifi', 'autoDownloadOnMobile',
    'transcriptionEnabled', 'translationEnabled', 'defaultTranscriptionLanguage',
    'defaultTranslationLanguage', 'ephemeralDefaultDuration', 'encryptionEnabled',
    'quality', 'noiseSuppression', 'echoCancellation', 'autoGainControl'
  ];

  const dbUpdates: string[] = [];
  const params: unknown[] = [];

  for (const field of allowedFields) {
    const value = updates[field as keyof typeof updates];
    if (value !== undefined) {
      const dbField = field.replace(/([A-Z])/g, '_$1').toLowerCase();
      dbUpdates.push(`${dbField} = ?`);
      params.push(typeof value === 'boolean' ? (value ? 1 : 0) : value);
    }
  }

  if (dbUpdates.length > 0) {
    dbUpdates.push("updated_at = ?");
    params.push(now);
    params.push(userId);
    await db.prepare(`UPDATE voice_video_settings SET ${dbUpdates.join(", ")} WHERE user_id = ?`).bind(...params).run();
  }

  return getUserSettings(userId);
}

// ==================== HELPER FUNCTIONS ====================

async function notifyMatchParticipants(matchId: string, senderUid: string, type: string, data: Record<string, unknown>): Promise<void> {
  const db = getDB();
  const now = nowIso();

  // Get other participants in match
  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return;

  const users = JSON.parse(match.users || '[]');
  const recipients = users.filter((uid: string) => uid !== senderUid);

  for (const uid of recipients) {
    await db.prepare(`
      INSERT INTO notifications (id, uid, category, kind, title, body, url, actor_uid, entity_type, entity_id, data_json, created_at)
      VALUES (?, ?, 'message', ?, ?, ?, ?, ?, 'match', ?, ?, ?)
    `).bind(
      crypto.randomUUID(), uid,
      type,
      'New Voice/Video Message',
      `${senderUid} sent a ${type.replace('_', ' ')}`,
      `/matches/${matchId}`,
      senderUid, matchId,
      JSON.stringify(data), now
    ).run();
  }
}

async function recordPlayback(messageId: string, messageType: 'voice' | 'video', userId: string, completionRate: number): Promise<void> {
  const db = getDB();
  const now = nowIso();
  const id = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO message_playbacks (id, message_id, message_type, user_id, playback_duration, completion_rate, started_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, messageId, messageType, userId, 0, completionRate, now, completionRate >= 1 ? now : null).run();
}

async function sendCallSignaling(sessionId: string, fromUid: string, toUid: string, signalType: string, payload: Record<string, unknown>): Promise<void> {
  // This would send via WebSocket to the recipient
  // Implementation depends on WebSocket server integration
  console.log(`[SIGNALING] ${sessionId}: ${fromUid} -> ${toUid} (${signalType})`, payload);
}

// ==================== ROUTE REGISTRATION ====================

export function registerVoiceVideoRoutes(app: Hono<{ Variables: AppVariables }>): void {
  const authMiddleware = async (c: Ctx, next: () => Promise<void>) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);
    await next();
  };

  // Tables are ensured lazily inside handlers after migrations complete.

  // ==================== VOICE MESSAGES ====================
  app.post("/api/voice-messages", authMiddleware, async (c) => {
    const auth = user(c);
    const body = await c.req.json() as {
      matchId: string;
      audioUrl: string;
      duration: number;
      waveformUrl?: string;
      fileSize: number;
      mimeType: string;
      bitrate: number;
      sampleRate: number;
      channels: number;
      encryptionKey?: string;
      iv?: string;
      isEphemeral?: boolean;
      ephemeralDuration?: number;
      metadata?: Record<string, unknown>;
    };

    if (!body.matchId || !body.audioUrl || !body.duration) return err("matchId, audioUrl, duration required", 400);

    const message = await sendVoiceMessage(auth.uid, body.matchId, body);
    if (!message) return err("Failed to send voice message", 400);

    return json({ success: true, message }, 201);
  });

  app.get("/api/voice-messages/:matchId", authMiddleware, async (c) => {
    const auth = user(c);
    const { matchId } = c.req.param();
    const limit = Math.min(Number(c.req.query("limit") || 50), 100);
    const before = c.req.query("before");
    const messages = await getVoiceMessages(matchId, auth.uid, limit, before);
    return json({ success: true, messages });
  });

  app.post("/api/voice-messages/:messageId/view", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    await markVoiceMessageViewed(messageId, auth.uid);
    return json({ success: true });
  });

  // ==================== VIDEO MESSAGES ====================
  app.post("/api/video-messages", authMiddleware, async (c) => {
    const auth = user(c);
    const body = await c.req.json() as {
      matchId: string;
      videoUrl: string;
      thumbnailUrl: string;
      previewUrl?: string;
      duration: number;
      fileSize: number;
      mimeType: string;
      width: number;
      height: number;
      bitrate: number;
      frameRate: number;
      codec: string;
      hasAudio: boolean;
      encryptionKey?: string;
      iv?: string;
      isEphemeral?: boolean;
      ephemeralDuration?: number;
      metadata?: Record<string, unknown>;
    };

    if (!body.matchId || !body.videoUrl || !body.thumbnailUrl || !body.duration) return err("matchId, videoUrl, thumbnailUrl, duration required", 400);

    const message = await sendVideoMessage(auth.uid, body.matchId, body);
    if (!message) return err("Failed to send video message", 400);

    return json({ success: true, message }, 201);
  });

  app.get("/api/video-messages/:matchId", authMiddleware, async (c) => {
    const auth = user(c);
    const { matchId } = c.req.param();
    const limit = Math.min(Number(c.req.query("limit") || 50), 100);
    const before = c.req.query("before");
    const messages = await getVideoMessages(matchId, auth.uid, limit, before);
    return json({ success: true, messages });
  });

  app.post("/api/video-messages/:messageId/view", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    await markVideoMessageViewed(messageId, auth.uid);
    return json({ success: true });
  });

  // ==================== REACTIONS ====================
  app.post("/api/voice-video-messages/:messageId/reactions", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    const body = await c.req.json() as { messageType: 'voice' | 'video'; type: MessageReaction['type'] };
    await addMessageReaction(messageId, body.messageType, auth.uid, body.type);
    return json({ success: true });
  });

  app.delete("/api/voice-video-messages/:messageId/reactions", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    const body = await c.req.json() as { messageType: 'voice' | 'video'; type: MessageReaction['type'] };
    await removeMessageReaction(messageId, body.messageType, auth.uid, body.type);
    return json({ success: true });
  });

  // ==================== REPLIES ====================
  app.post("/api/voice-video-messages/:messageId/replies", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    const body = await c.req.json() as { messageType: 'voice' | 'video'; content: string };
    const replyId = await replyToMessage(messageId, body.messageType, auth.uid, body.content);
    return json({ success: true, replyId });
  });

  // ==================== CALLS ====================
  app.post("/api/calls/initiate", authMiddleware, async (c) => {
    const auth = user(c);
    const body = await c.req.json() as { type: 'voice' | 'video'; participantUids: string[]; matchId?: string; groupId?: string; mediaConstraints?: MediaConstraints };
    
    if (!body.participantUids?.length) return err("At least one participant required", 400);
    if (body.participantUids.includes(auth.uid)) return err("Cannot call yourself", 400);

    const session = await initiateCall(auth.uid, body);
    if (!session) return err("Failed to initiate call", 400);

    return json({ success: true, session }, 201);
  });

  app.post("/api/calls/:sessionId/answer", authMiddleware, async (c) => {
    const auth = user(c);
    const { sessionId } = c.req.param();
    const body = await c.req.json() as { accepted: boolean };
    const session = await answerCall(sessionId, auth.uid, body.accepted);
    if (!session) return err("Call not found or unauthorized", 404);
    return json({ success: true, session });
  });

  app.post("/api/calls/:sessionId/end", authMiddleware, async (c) => {
    const auth = user(c);
    const { sessionId } = c.req.param();
    const body = await c.req.json() as { reason?: CallSession['endedReason'] };
    await endCall(sessionId, auth.uid, body.reason);
    return json({ success: true });
  });

  app.get("/api/calls/:sessionId", authMiddleware, async (c) => {
    const auth = user(c);
    const { sessionId } = c.req.param();
    const db = getDB();
    const session = await db.prepare("SELECT * FROM call_sessions WHERE id = ? AND (initiator_uid = ? OR participants_json LIKE ?)").bind(sessionId, auth.uid, `%"${auth.uid}"%`).first<CallSession & { participants_json: string; ice_servers_json: string; metadata_json: string }>();
    if (!session) return err("Call not found", 404);
    return json({ success: true, session: { ...session, participants: JSON.parse(session.participants_json || '[]'), iceServers: JSON.parse(session.ice_servers_json || '[]'), metadata: JSON.parse(session.metadata_json || '{}') } });
  });

  app.post("/api/calls/:sessionId/quality", authMiddleware, async (c) => {
    const auth = user(c);
    const { sessionId } = c.req.param();
    const body = await c.req.json() as Partial<CallQuality>;
    await updateCallQuality(sessionId, auth.uid, body);
    return json({ success: true });
  });

  // ==================== TRANSCRIPTION ====================
  app.post("/api/voice-video-messages/:messageId/transcribe", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    const body = await c.req.json() as { messageType: 'voice' | 'video'; language?: string };
    
    // Verify ownership or match membership
    const db = getDB();
    const table = body.messageType === 'voice' ? 'voice_messages' : 'video_messages';
    const message = await db.prepare(`SELECT match_id, sender_uid FROM ${table} WHERE id = ?`).bind(messageId).first<{ match_id: string; sender_uid: string }>();
    if (!message) return err("Message not found", 404);
    if (message.sender_uid !== auth.uid) {
      // Check if in same match
      const match = await db.prepare("SELECT 1 FROM matches WHERE id = ? AND EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?)").bind(message.match_id, auth.uid).first();
      if (!match) return err("Unauthorized", 403);
    }

    const job = await queueTranscription(messageId, body.messageType, body.language);
    return json({ success: true, job });
  });

  app.get("/api/voice-video-messages/:messageId/transcription", authMiddleware, async (c) => {
    const { messageId } = c.req.param();
    const db = getDB();
    const job = await db.prepare("SELECT * FROM transcription_jobs WHERE message_id = ? ORDER BY created_at DESC LIMIT 1").bind(messageId).first<TranscriptionJob & { result_json: string }>();
    if (!job) return err("Transcription not found", 404);
    return json({ success: true, job: { ...job, result: job.result_json ? JSON.parse(job.result_json) : undefined } });
  });

  // ==================== TRANSLATION ====================
  app.post("/api/voice-video-messages/:messageId/translate", authMiddleware, async (c) => {
    const { messageId } = c.req.param();
    const body = await c.req.json() as { messageType: 'voice' | 'video'; sourceLanguage: string; targetLanguage: string };
    
    const job = await queueTranslation(messageId, body.messageType, body.sourceLanguage, body.targetLanguage);
    return json({ success: true, job });
  });

  app.get("/api/voice-video-messages/:messageId/translations", authMiddleware, async (c) => {
    const { messageId } = c.req.param();
    const db = getDB();
    const jobs = await db.prepare("SELECT * FROM translation_jobs WHERE message_id = ? ORDER BY created_at DESC").bind(messageId).all();
    return json({ success: true, translations: jobs.results || [] });
  });

  // ==================== SETTINGS ====================
  app.get("/api/voice-video/settings", authMiddleware, async (c) => {
    const auth = user(c);
    const settings = await getUserSettings(auth.uid);
    return json({ success: true, settings });
  });

  app.patch("/api/voice-video/settings", authMiddleware, async (c) => {
    const auth = user(c);
    const body = await c.req.json() as Partial<VoiceVideoSettings>;
    const settings = await updateUserSettings(auth.uid, body);
    return json({ success: true, settings });
  });

  // ==================== PLAYBACK ANALYTICS ====================
  app.post("/api/voice-video-messages/:messageId/playback", authMiddleware, async (c) => {
    const auth = user(c);
    const { messageId } = c.req.param();
    const body = await c.req.json() as { messageType: 'voice' | 'video'; completionRate: number };
    await recordPlayback(messageId, body.messageType, auth.uid, body.completionRate);
    return json({ success: true });
  });

  // ==================== SIGNALING (WebSocket would handle this) ====================
  app.post("/api/calls/:sessionId/signal", authMiddleware, async (c) => {
    const auth = user(c);
    const { sessionId } = c.req.param();
    const body = await c.req.json() as { toUid: string; signalType: string; payload: Record<string, unknown> };
    await sendCallSignaling(sessionId, auth.uid, body.toUid, body.signalType, body.payload);
    return json({ success: true });
  });

  // Background workers
  setInterval(async () => {
    // Process pending transcription jobs
    const db = getDB();
    const pending = await db.prepare("SELECT id FROM transcription_jobs WHERE status = 'pending' LIMIT 10").all<{ id: string }>();
    for (const job of pending.results || []) {
      processTranscription(job.id).catch(console.error);
    }

    // Process pending translation jobs
    const pendingTranslations = await db.prepare("SELECT id FROM translation_jobs WHERE status = 'pending' LIMIT 10").all<{ id: string }>();
    for (const job of pendingTranslations.results || []) {
      processTranslation(job.id).catch(console.error);
    }

    // Clean up expired ephemeral messages
    const now = nowIso();
    await db.prepare("UPDATE voice_messages SET status = 'expired' WHERE is_ephemeral = 1 AND ephemeral_duration IS NOT NULL AND datetime(created_at, '+' || ephemeral_duration || ' seconds') <= ? AND status NOT IN ('expired', 'played')").bind(now).run();
    await db.prepare("UPDATE video_messages SET status = 'expired' WHERE is_ephemeral = 1 AND ephemeral_duration IS NOT NULL AND datetime(created_at, '+' || ephemeral_duration || ' seconds') <= ? AND status NOT IN ('expired', 'played')").bind(now).run();

    // Expire old call sessions
    await db.prepare("UPDATE call_sessions SET status = 'failed' WHERE status IN ('ringing', 'connecting') AND datetime(created_at, '+5 minutes') <= ?").bind(now).run();
  }, 30000).unref?.(); // Every 30 seconds
}

export default registerVoiceVideoRoutes;