import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

import { getModerationBlockMessage } from '../src/shared/meetzo-governance.mjs';
import { getUserGovernancePatch } from '../src/shared/meetzo-store.mjs';

const app = express();
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : [];

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
  }),
);

const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
    methods: ['GET', 'POST'],
  },
});

let waitingQueueText = [];
let waitingQueueVideo = [];
const connectedUsers = new Map();

const allowedGenders = new Set(['woman', 'man', 'non_binary', 'prefer_not_to_say']);
const allowedMatchPreferences = new Set(['everyone', 'women', 'men']);

app.get('/', (_request, response) => {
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
        width: min(680px, calc(100vw - 32px));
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
          <div class="value">${waitingQueueText.length}</div>
        </section>
        <section class="card">
          <div class="label">Video Queue</div>
          <div class="value">${waitingQueueVideo.length}</div>
        </section>
      </div>
    </main>
  </body>
</html>`);
});

app.get('/health', (_request, response) => {
  response.json({
    ok: true,
    uptime: process.uptime(),
    textQueue: waitingQueueText.length,
    videoQueue: waitingQueueVideo.length,
    connectedUsers: connectedUsers.size,
  });
});

app.get('/stats', (_request, response) => {
  response.json({
    textQueue: waitingQueueText.length,
    videoQueue: waitingQueueVideo.length,
    connectedUsers: connectedUsers.size,
    activeRooms: io.sockets.adapter.rooms.size,
  });
});

function getQueue(mode) {
  return mode === 'video' ? waitingQueueVideo : waitingQueueText;
}

function setQueue(mode, nextQueue) {
  if (mode === 'video') {
    waitingQueueVideo = nextQueue;
    return;
  }

  waitingQueueText = nextQueue;
}

function removeFromQueues(socketId) {
  waitingQueueText = waitingQueueText.filter((id) => id !== socketId);
  waitingQueueVideo = waitingQueueVideo.filter((id) => id !== socketId);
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

function getNextAvailableStranger(mode, currentSocketId) {
  const queue = [...getQueue(mode)];
  const deferredQueue = [];
  const currentUser = connectedUsers.get(currentSocketId);

  if (!currentUser) {
    return null;
  }

  while (queue.length > 0) {
    const candidateId = queue.shift();

    if (!candidateId || candidateId === currentSocketId) {
      continue;
    }

    const candidate = connectedUsers.get(candidateId);
    const candidateSocket = io.sockets.sockets.get(candidateId);

    if (!candidate || !candidateSocket || candidate.room) {
      continue;
    }

    if (!areUsersCompatible(currentUser, candidate)) {
      deferredQueue.push(candidateId);
      continue;
    }

    setQueue(mode, [...deferredQueue, ...queue]);
    return candidate;
  }

  setQueue(mode, deferredQueue);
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
    return;
  }

  const roomId = user.room;
  const socketsInRoom = io.sockets.adapter.rooms.get(roomId);

  if (socketsInRoom) {
    for (const clientId of [...socketsInRoom]) {
      const client = connectedUsers.get(clientId);
      const clientSocket = io.sockets.sockets.get(clientId);

      if (client) {
        client.room = null;
      }

      clientSocket?.leave(roomId);

      if (clientId !== socketId) {
        clientSocket?.emit('stranger_disconnected');
      }
    }
  }

  user.room = null;
  user.mode = null;
}

io.on('connection', (socket) => {
  connectedUsers.set(socket.id, {
    id: socket.id,
    room: null,
    mode: null,
    connectedAt: Date.now(),
    profile: {
      uid: null,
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

      const governance = await getUserGovernancePatch(uid);
      const moderationBlockMessage = getModerationBlockMessage(governance);
      const verified = Boolean(profile?.verified) && governance.moderationStatus === 'clear';

      user.profile = {
        uid,
        gender: normalizeGender(profile?.gender),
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

      const stranger = getNextAvailableStranger(mode, socket.id);

      if (!stranger) {
        const queue = getQueue(mode);

        if (!queue.includes(socket.id)) {
          queue.push(socket.id);
        }

        socket.emit('waiting', {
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

      user.room = roomId;
      stranger.room = roomId;

      socket.join(roomId);
      strangerSocket.join(roomId);

      socket.emit('match_found', {
        roomId,
        initiator: true,
        stranger: {
          uid: stranger.profile.uid,
          gender: stranger.profile.gender,
          verified: stranger.profile.verified,
          planTier: stranger.profile.planTier,
        },
      });
      strangerSocket.emit('match_found', {
        roomId,
        initiator: false,
        stranger: {
          uid: user.profile.uid,
          gender: user.profile.gender,
          verified: user.profile.verified,
          planTier: user.profile.planTier,
        },
      });
    } catch {
      socket.emit('queue_error', { message: 'The queue is temporarily unavailable. Please try again.' });
    }
  });

  socket.on('send_message', (data) => {
    const user = connectedUsers.get(socket.id);
    if (user && user.room) {
      socket.to(user.room).emit('receive_message', data);
    }
  });

  socket.on('typing', () => {
    const user = connectedUsers.get(socket.id);
    if (user && user.room) {
      socket.to(user.room).emit('stranger_typing');
    }
  });

  socket.on('webrtc_signal', (data) => {
    const user = connectedUsers.get(socket.id);
    if (user && user.room) {
      socket.to(user.room).emit('webrtc_signal', data);
    }
  });

  socket.on('next', () => {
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
