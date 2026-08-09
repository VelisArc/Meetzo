import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : [];

app.set('trust proxy', 1);
app.use(cors({ origin: allowedOrigins.length > 0 ? allowedOrigins : true }));

const server = createServer(app);
const io = new Server(server, {
  serveClient: false,
  transports: ['websocket', 'polling'],
  maxHttpBufferSize: 5_000_000,
  pingInterval: 25000,
  pingTimeout: 20000,
  cors: {
    origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
    methods: ['GET', 'POST'],
  },
});

const connectedUsers = new Map();

io.use((socket, next) => {
  const { uid, publicKey } = socket.handshake.auth;
  if (!uid || !publicKey) {
    return next(new Error('Authentication required: uid and publicKey'));
  }
  socket.data.uid = uid;
  socket.data.publicKey = publicKey;
  next();
});

io.on('connection', (socket) => {
  const uid = socket.data.uid;
  const publicKey = socket.data.publicKey;

  const existingSocketId = getSocketIdForUid(uid);
  if (existingSocketId && existingSocketId !== socket.id) {
    const existing = io.sockets.sockets.get(existingSocketId);
    existing?.emit('session_replaced', { message: 'Account connected from another device.' });
    existing?.disconnect(true);
    connectedUsers.delete(existingSocketId);
  }

  connectedUsers.set(socket.id, {
    uid,
    publicKey,
    socketId: socket.id,
    connectedAt: Date.now(),
  });

  socket.join(`user:${uid}`);
  socket.emit('connected', { socketId: socket.id, uid });

  socket.on('request_public_key', ({ targetUid } = {}, callback) => {
    const targetSocketId = getSocketIdForUid(targetUid);
    if (!targetSocketId) {
      callback?.({ error: 'User is offline' });
      return;
    }
    const target = connectedUsers.get(targetSocketId);
    if (!target) {
      callback?.({ error: 'User not found' });
      return;
    }
    callback?.({ publicKey: target.publicKey });
  });

  socket.on('send_encrypted_message', (payload, callback) => {
    try {
      const { matchId, targetUid, encryptedContent, encryptedKey, iv, messageId } = payload;

      if (!matchId || !targetUid || !encryptedContent || !encryptedKey || !iv) {
        callback?.({ error: 'Missing required fields' });
        return;
      }

      const message = {
        id: messageId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        matchId,
        senderUid: uid,
        encryptedContent,
        encryptedKey,
        iv,
        timestamp: new Date().toISOString(),
        read: false,
      };

      io.to(`user:${targetUid}`).emit('new_encrypted_message', message);
      socket.emit('message_sent', { messageId: message.id, matchId });

      callback?.({ success: true, messageId: message.id });
    } catch (err) {
      callback?.({ error: 'Failed to relay message' });
    }
  });

  socket.on('typing', ({ matchId, targetUid } = {}) => {
    if (targetUid && matchId) {
      io.to(`user:${targetUid}`).emit('partner_typing', { matchId, fromUid: uid });
    }
  });

  socket.on('stop_typing', ({ matchId, targetUid } = {}) => {
    if (targetUid && matchId) {
      io.to(`user:${targetUid}`).emit('partner_stop_typing', { matchId, fromUid: uid });
    }
  });

  socket.on('message_read', ({ matchId, targetUid, messageIds } = {}) => {
    if (targetUid && matchId) {
      io.to(`user:${targetUid}`).emit('messages_read', {
        matchId,
        byUid: uid,
        messageIds: messageIds || [],
      });
    }
  });

  socket.on('disconnect', () => {
    connectedUsers.delete(socket.id);
  });
});

function getSocketIdForUid(uid) {
  if (!uid) return null;
  for (const [socketId, user] of connectedUsers.entries()) {
    if (user.uid === uid) return socketId;
  }
  return null;
}

app.get('/', (_req, res) => {
  res.status(200).type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Meetzo Chat Server</title>
  <style>
    :root { color-scheme: dark; font-family: system-ui, sans-serif; }
    body { margin:0; min-height:100vh; display:grid; place-items:center; background:#0f0f23; color:#e2e8f0; }
    main { width:min(600px,calc(100vw - 32px)); background:#1e1e3f; border:1px solid #333; border-radius:16px; padding:32px; text-align:center; }
    h1 { font-size:28px; margin:8px 0; }
    p { color:#94a3b8; }
    .status { display:inline-block; padding:6px 14px; border-radius:999px; background:#064e3b; color:#6ee7b7; font-weight:600; font-size:14px; }
    .stats { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-top:24px; }
    .card { background:#16163a; border:1px solid #2a2a5a; border-radius:12px; padding:16px; }
    .label { font-size:12px; color:#64748b; text-transform:uppercase; letter-spacing:0.1em; }
    .value { font-size:24px; font-weight:700; margin-top:4px; }
  </style>
</head>
<body>
  <main>
    <span class="status">Encrypted Chat Server</span>
    <h1>Meetzo Chat</h1>
    <p>End-to-end encrypted realtime messaging is running.</p>
    <div class="stats">
      <div class="card"><div class="label">Connected</div><div class="value">${connectedUsers.size}</div></div>
      <div class="card"><div class="label">Uptime</div><div class="value">${Math.floor(process.uptime() / 60)}m</div></div>
    </div>
  </main>
</body>
</html>`);
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, connectedUsers: connectedUsers.size, uptime: process.uptime() });
});

const PORT = Number(process.env.PORT || 3001);
server.listen(PORT, () => {
  console.log(`Meetzo encrypted chat server running on port ${PORT}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}. Shutting down...`);
  io.emit('server_shutdown', { message: 'Server restarting. Please reconnect.' });
  io.close(() => {
    server.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
