import { io } from "socket.io-client";

const renderRealtimeUrl = "https://meetzo-realtime.onrender.com";
const localRealtimeUrl = "http://localhost:3001";

function resolveSocketUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();

  if (typeof window !== "undefined") {
    const { hostname } = window.location;

    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return configuredUrl || localRealtimeUrl;
    }

    if (hostname.endsWith(".onrender.com")) {
      return renderRealtimeUrl;
    }
  }

  return configuredUrl || renderRealtimeUrl;
}

export const socket = io(resolveSocketUrl(), {
  autoConnect: false,
  transports: ["websocket", "polling"],
  timeout: 10000,
  reconnection: true,
  reconnectionAttempts: 8,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
});
