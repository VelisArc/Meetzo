import { io } from "socket.io-client";

export const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "https://ws.meetzo.online", {
  autoConnect: false,
  transports: ["websocket", "polling"],
});
