import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

import { getModerationBlockMessage } from '../src/shared/meetzo-governance.mjs';
import { getUserGovernancePatch, getUserProfilePatch } from '../src/shared/meetzo-store.mjs';

const app = express();
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : [];
const pingIntervalMs = Number(process.env.SOCKET_PING_INTERVAL_MS || 25000);
const pingTimeoutMs = Number(process.env.SOCKET_PING_TIMEOUT_MS || 20000);
const maxHttpBufferSize = Number(process.env.SOCKET_MAX_HTTP_BUFFER_SIZE || 1_000_000);
const queueLimitPerMode = Number(process.env.QUEUE_LIMIT_PER_MODE || 5000);

app.set('trust proxy', 1);
app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
  }),
);

const server = createServer(app);
const io = new Server(server, {
  serveClient: false,
  transports: ['websocket', 'polling'],
  maxHttpBufferSize,
  pingInterval: pingIntervalMs,
  pingTimeout: pingTimeoutMs,
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: true,
  },
  cors: {
    origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
    methods: ['GET', 'POST'],
  },
});

const waitingQueueText = new Set();
const waitingQueueVideo = new Set();
const connectedUsers = new Map();

const allowedGenders = new Set(['woman', 'man', 'non_binary', 'prefer_not_to_say']);
const allowedMatchPreferences = new Set(['everyone', 'women', 'men']);

function getQueue(mode) {
  return mode === 'video' ? waitingQueueVideo : waitingQueueText;
}

function getQueueSize(mode) {
  return getQueue(mode).size;
}

function removeFromQueues(socketId) {
  waitingQueueText.delete(socketId);
  waitingQueueVideo.delete(socketId);
}

function normalizeGender(gender) {
  return allowedGenders.has(gender) ? gender : 'prefer_not_to_say';
}

function normalizePreference(preferredGender) {
  return allowedMatchPreferences.has(preferredGender) ? preferredGender : 'everyone';
}

function canMatchPreference(preferredGender, candidateGender) {
  if (preferredGender === 'women') {
    return candidateGender === 'woman';
  }

  if (preferredGender === 'men') {
    return candidateGender === 'man';
  }

  return true;
}

function areUsersCompatible(requester, candidate) {
  return (
    requester.profile.verified === candidate.profile.verified &&
    canMatchPreference(requester.filters.preferredGender, candidate.profile.gender) &&
    canMatchPreference(candidate.filters.preferredGender, requester.profile.gender)
  );
}

function getLane(user) {
  return user?.profile?.verified ? 'verified' : 'pending';
}

function getMemorySnapshot() {
  const usage = process.memoryUsage();

  return {
    rssMb: Math.round((usage.rss / 1024 / 1024) * 10) / 10,
    heapUsedMb: Math.round((usage.heapUsed / 1024 / 1024) * 10) / 10,
    heapTotalMb: Math.round((usage.heapTotal / 1024 / 1024) * 10) / 10,
  };
}

function countActiveRooms() {
  let activeRooms = 0;

  for (const [roomId, socketsInRoom] of io.sockets.adapter.rooms) {
    if (!io.sockets.sockets.has(roomId) && socketsInRoom.size > 1) {
      activeRooms += 1;
    }
  }

  return activeRooms;
}

function buildStatsPayload() {
  return {
    textQueue: getQueueSize('text'),
    videoQueue: getQueueSize('video'),
    connectedUsers: connectedUsers.size,
    activeRooms: countActiveRooms(),
    queueLimitPerMode,
    memory: getMemorySnapshot(),
    uptime: process.uptime(),
  };
}

function pruneQueue(mode) {
  const queue = getQueue(mode);

  for (const socketId of [...queue]) {
    const candidate = connectedUsers.get(socketId);
    const candidateSocket = io.sockets.sockets.get(socketId);

    if (!candidate || !candidateSocket || candidate.room || candidate.mode !== mode) {
      queue.delete(socketId);
    }
  }
}

function getNextAvailableStranger(mode, currentSocketId) {
  const queue = getQueue(mode);
  const currentUser = connectedUsers.get(currentSocketId);

  if (!currentUser) {
    return null;
  }

  pruneQueue(mode);

  for (const candidateId of queue) {
    if (!candidateId || candidateId === currentSocketId) {
      queue.delete(candidateId);
      continue;
    }

    const candidate = connectedUsers.get(candidateId);
    const candidateSocket = io.sockets.sockets.get(candidateId);

    if (!candidate || !candidateSocket || candidate.room || candidate.mode !== mode) {
      queue.delete(candidateId);
      continue;
    }

    if (!areUsersCompatible(currentUser, candidate)) {
      continue;
    }

    queue.delete(candidateId);
    return candidate;
  }

  return null;
}

function leaveChat(socketId) {
  const user = connectedUsers.get(socketId);

  if (!user) {
    return;
  }

  removeFromQueues(socketId);

  if (!user.room) {
    user.mode = null;
    user.queuedAt = null;
    user.sessionStartedAt = null;
    return;
  }

  const roomId = user.room;
  const socketsInRoom = io.sockets.adapter.rooms.get(roomId);
  const endedAt = Date.now();

  if (socketsInRoom) {
    for (const clientId of [...socketsInRoom]) {
      const client = connectedUsers.get(clientId);
      const clientSocket = io.sockets.sockets.get(clientId);
      const durationMs = client?.sessionStartedAt ? Math.max(0, endedAt - client.sessionStartedAt) : 0;

      if (client) {
        client.room = null;
        client.mode = null;
        client.queuedAt = null;
        client.sessionStartedAt = null;
      }

      clientSocket?.leave(roomId);

      if (clientId !== socketId) {
        clientSocket?.emit('stranger_disconnected', {
          endedAt,
          durationMs,
        });
      }
    }
  }

  user.room = null;
  user.mode = null;
  user.queuedAt = null;
  user.sessionStartedAt = null;
}

function touchUser(socketId) {
  const user = connectedUsers.get(socketId);

  if (user) {
    user.lastSeenAt = Date.now();
  }
}

function getSocketIdForUid(uid, exceptSocketId = null) {
  if (!uid) {
    return null;
  }

  for (const [socketId, user] of connectedUsers.entries()) {
    if (socketId !== exceptSocketId && user?.profile?.uid === uid) {
      return socketId;
    }
  }

  return null;
}

app.get('/', (_request, response) => {
  const stats = buildStatsPayload();

  response
    .status(200)
    .type('html')
    .send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Meetzo Realtime</title>
    <style>
      :root {
        color-scheme: light;
        font-family: Arial, sans-serif;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #f7f3ee;
        color: #0f172a;
      }
      main {
        width: min(760px, calc(100vw - 32px));
        background: #ffffff;
        border: 1px solid rgba(15, 23, 42, 0.08);
        border-radius: 24px;
        padding: 32px;
        box-shadow: 0 24px 80px rgba(15, 23, 42, 0.08);
      }
      .eyebrow {
        display: inline-block;
        padding: 8px 14px;
        border-radius: 999px;
        background: #fff4ed;
        border: 1px solid #edd7cb;
        color: #ab5a3c;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.18em;
        text-transform: uppercase;
      }
      h1 {
        margin: 18px 0 10px;
        font-size: 40px;
        line-height: 1.05;
      }
      p {
        margin: 0;
        color: #475569;
        line-height: 1.7;
      }
      .links {
        display: flex;
        gap: 12px;
        flex-wrap: wrap;
        margin-top: 24px;
      }
      a {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 44px;
        padding: 0 18px;
        border-radius: 999px;
        border: 1px solid rgba(15, 23, 42, 0.1);
        background: #ffffff;
        color: #0f172a;
        font-weight: 600;
        text-decoration: none;
      }
      a.primary {
        background: #0f172a;
        border-color: #0f172a;
        color: #ffffff;
      }
      .meta {
        margin-top: 24px;
        display: grid;
        gap: 12px;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      }
      .card {
        border: 1px solid rgba(15, 23, 42, 0.08);
        border-radius: 18px;
        padding: 16px;
        background: #fcfaf7;
      }
      .label {
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.14em;
        color: #64748b;
      }
      .value {
        margin-top: 8px;
        font-size: 20px;
        font-weight: 700;
        color: #0f172a;
      }
    </style>
  </head>
  <body>
    <main>
      <span class="eyebrow">Meetzo Realtime</span>
      <h1>Realtime service is running.</h1>
      <p>This service powers Meetzo text and video matchmaking. Use the links below for health and stats checks.</p>
      <div class="links">
        <a class="primary" href="/health">Open health</a>
        <a href="/stats">Open stats</a>
      </div>
      <div class="meta">
        <section class="card">
          <div class="label">Status</div>
          <div class="value">Live</div>
        </section>
        <section class="card">
          <div class="label">Text Queue</div>
          <div class="value">${stats.textQueue}</div>
        </section>
        <section class="card">
          <div class="label">Video Queue</div>
          <div class="value">${stats.videoQueue}</div>
        </section>
        <section class="card">
          <div class="label">Connected</div>
          <div class="value">${stats.connectedUsers}</div>
        </section>
      </div>
    </main>
  </body>
</html>`);
});

app.get('/health', (_request, response) => {
  response.json({
    ok: true,
    ...buildStatsPayload(),
  });
});

app.get('/stats', (_request, response) => {
  response.json(buildStatsPayload());
});

io.on('connection', (socket) => {
  connectedUsers.set(socket.id, {
    id: socket.id,
    room: null,
    mode: null,
    queuedAt: null,
    sessionStartedAt: null,
    connectedAt: Date.now(),
    lastSeenAt: Date.now(),
    profile: {
      uid: null,
      fullName: null,
      avatarUrl: null,
      gender: 'prefer_not_to_say',
      verified: false,
      planTier: 'free',
      moderationStatus: 'clear',
    },
    filters: {
      preferredGender: 'everyone',
    },
  });

  socket.on('join_queue', async ({ mode, profile, filters } = {}) => {
    try {
      touchUser(socket.id);

      if (mode !== 'text' && mode !== 'video') {
        socket.emit('queue_error', { message: 'Unsupported chat mode.' });
        return;
      }

      const user = connectedUsers.get(socket.id);

      if (!user) {
        return;
      }

      const uid = typeof profile?.uid === 'string' ? profile.uid : null;

      if (!uid) {
        socket.emit('queue_error', { message: 'Sign in again before joining the queue.' });
        return;
      }

      const [governance, profilePatch] = await Promise.all([getUserGovernancePatch(uid), getUserProfilePatch(uid)]);
      const moderationBlockMessage = getModerationBlockMessage(governance);
      const verified = Boolean(profilePatch?.isVerified) && governance.moderationStatus === 'clear';
      const duplicateSocketId = getSocketIdForUid(uid, socket.id);

      if (duplicateSocketId) {
        const duplicateSocket = io.sockets.sockets.get(duplicateSocketId);
        leaveChat(duplicateSocketId);
        duplicateSocket?.emit('session_replaced', {
          message: 'This account joined from another tab or device. You were removed from the active chat session.',
        });
        duplicateSocket?.disconnect(true);
        connectedUsers.delete(duplicateSocketId);
      }

      user.profile = {
        uid,
        fullName: typeof profilePatch.fullName === 'string' && profilePatch.fullName.trim() ? profilePatch.fullName.trim() : null,
        avatarUrl: typeof profilePatch.avatarUrl === 'string' ? profilePatch.avatarUrl : null,
        gender: normalizeGender(profilePatch?.gender || profile?.gender),
        verified,
        planTier: governance.planTier,
        moderationStatus: governance.moderationStatus,
      };
      user.filters = {
        preferredGender: governance.canUseGenderFilter ? normalizePreference(filters?.preferredGender) : 'everyone',
      };

      if (moderationBlockMessage) {
        socket.emit('queue_error', { message: moderationBlockMessage });
        return;
      }

      leaveChat(socket.id);
      user.mode = mode;
      user.queuedAt = Date.now();

      const queue = getQueue(mode);

      if (!queue.has(socket.id) && queue.size >= queueLimitPerMode) {
        socket.emit('queue_error', { message: 'The realtime queue is full right now. Please try again in a moment.' });
        return;
      }

      const stranger = getNextAvailableStranger(mode, socket.id);

      if (!stranger) {
        queue.add(socket.id);

        socket.emit('waiting', {
          queuedAt: user.queuedAt,
          queueSize: queue.size,
          position: queue.size,
          lane: getLane(user),
          mode,
          preference: user.filters.preferredGender,
          message:
            mode === 'video'
              ? user.profile.verified
                ? 'Waiting for a verified video match...'
                : 'Waiting for another pending user with camera access...'
              : governance.canUseGenderFilter
                ? user.profile.verified
                  ? 'Waiting for a premium-compatible verified stranger...'
                  : 'Waiting for a premium-compatible pending stranger...'
                : user.profile.verified
                  ? 'Waiting for a verified stranger...'
                  : 'Waiting for another pending stranger...',
        });
        return;
      }

      const roomId = `room_${Math.random().toString(36).slice(2, 10)}`;
      const strangerSocket = io.sockets.sockets.get(stranger.id);

      if (!strangerSocket) {
        socket.emit('waiting', { message: 'Finding someone else...' });
        return;
      }

      const matchedAt = Date.now();
      const userWaitMs = user.queuedAt ? Math.max(0, matchedAt - user.queuedAt) : 0;
      const strangerWaitMs = stranger.queuedAt ? Math.max(0, matchedAt - stranger.queuedAt) : 0;

      user.room = roomId;
      stranger.room = roomId;
      user.sessionStartedAt = matchedAt;
      stranger.sessionStartedAt = matchedAt;
      user.queuedAt = null;
      stranger.queuedAt = null;

      socket.join(roomId);
      strangerSocket.join(roomId);

      socket.emit('match_found', {
        roomId,
        initiator: true,
        matchedAt,
        waitMs: userWaitMs,
        lane: getLane(user),
        mode,
        preference: user.filters.preferredGender,
        stranger: {
          uid: stranger.profile.uid,
          fullName: stranger.profile.fullName,
          avatarUrl: stranger.profile.avatarUrl,
          gender: stranger.profile.gender,
          verified: stranger.profile.verified,
          planTier: stranger.profile.planTier,
        },
      });
      strangerSocket.emit('match_found', {
        roomId,
        initiator: false,
        matchedAt,
        waitMs: strangerWaitMs,
        lane: getLane(stranger),
        mode,
        preference: stranger.filters.preferredGender,
        stranger: {
          uid: user.profile.uid,
          fullName: user.profile.fullName,
          avatarUrl: user.profile.avatarUrl,
          gender: user.profile.gender,
          verified: user.profile.verified,
          planTier: user.profile.planTier,
        },
      });
    } catch {
      socket.emit('queue_error', { message: 'The queue is temporarily unavailable. Please try again.' });
    }
  });

  socket.on('send_message', (data = {}) => {
    touchUser(socket.id);
    const user = connectedUsers.get(socket.id);

    if (user && user.room) {
      const nextPayload =
        typeof data === 'object' && data
          ? {
              ...data,
              text: typeof data.text === 'string' ? data.text.slice(0, 2000) : data.text,
              sentAt: Date.now(),
            }
          : data;

      socket.to(user.room).emit('receive_message', nextPayload);
    }
  });

  socket.on('typing', () => {
    touchUser(socket.id);
    const user = connectedUsers.get(socket.id);
    if (user && user.room) {
      socket.to(user.room).emit('stranger_typing');
    }
  });

  socket.on('webrtc_signal', (data) => {
    touchUser(socket.id);
    const user = connectedUsers.get(socket.id);
    if (user && user.room) {
      socket.to(user.room).emit('webrtc_signal', data);
    }
  });

  socket.on('next', () => {
    touchUser(socket.id);
    leaveChat(socket.id);
  });

  socket.on('disconnect', () => {
    leaveChat(socket.id);
    connectedUsers.delete(socket.id);
  });
});

const PORT = Number(process.env.PORT || 3001);
const httpServer = server.listen(PORT, () => {
  console.log(`Socket.IO server running on port ${PORT}`);
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`Received ${signal}. Closing realtime server gracefully...`);

  io.emit('queue_error', {
    message: 'Meetzo is restarting the realtime service. Please reconnect in a moment.',
  });

  io.close(() => {
    httpServer.close(() => {
      process.exit(0);
    });
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
