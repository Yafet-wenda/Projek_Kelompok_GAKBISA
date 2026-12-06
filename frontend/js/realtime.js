import { API_BASE } from "./config.js";
import { invalidateCache, token } from "./api.js";

const roomSubscriptions = new Map();
const listeners = new Map();
let socket = null;
let authenticated = false;
let reconnectTimer = null;
let reconnectDelay = 1000;
let reconnectAttempt = 0;
let heartbeatTimer = null;
let everConnected = false;

function websocketUrl() {
  const url = new URL(API_BASE);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/ws/realtime`;
  url.search = "";
  return url.toString();
}

export function on(eventType, handler) {
  if (!listeners.has(eventType)) listeners.set(eventType, new Set());
  listeners.get(eventType).add(handler);
  return () => {
    const set = listeners.get(eventType);
    set?.delete(handler);
    if (!set?.size) listeners.delete(eventType);
  };
}

function emit(eventType, data) {
  for (const handler of listeners.get(eventType) || []) {
    try { handler(data); } catch (error) { console.error("Realtime handler gagal", error); }
  }
}

function emitConnection(connected, reconnected = false) {
  emit("CONNECTION", { connected, reconnected });
}

export function connectRealtime() {
  if (!token.get() || !("WebSocket" in window)) {
    startAllFallbacks();
    return;
  }
  if (socket && [WebSocket.OPEN, WebSocket.CONNECTING].includes(socket.readyState)) return;
  try { socket = new WebSocket(websocketUrl()); }
  catch { startAllFallbacks(); scheduleReconnect(); return; }

  socket.addEventListener("open", () => {
    const active = socket;
    if (active?.readyState === WebSocket.OPEN) active.send(JSON.stringify({ type: "AUTH", token: token.get() }));
  });
  socket.addEventListener("message", (message) => {
    let data;
    try { data = JSON.parse(message.data); } catch { return; }
    if (data.type === "AUTHENTICATED") {
      const reconnected = everConnected;
      everConnected = true;
      authenticated = true;
      reconnectDelay = 1000;
      reconnectAttempt = 0;
      // Polling pengaman TIDAK dimatikan saat WebSocket terhubung (hanya diperlambat), karena
      // server bisa membuang sesi tanpa memberi tahu browser.
      for (const roomId of roomSubscriptions.keys()) send({ type: "SUBSCRIBE_ROOM", roomId });
      clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => send({ type: "PING" }), 25_000);
      emitConnection(true, reconnected);
      if (reconnected) emit("SYNC_REQUIRED", {});
      return;
    }
    if (data.type === "AUTH_REQUIRED" || data.type === "PONG" || data.type === "ROOM_SUBSCRIBED") return;
    if (data.type === "ERROR") { emit("ERROR", data); return; }

    if (data.type?.startsWith("NOTIFICATION_")) invalidateCache("/api/notifications");
    if (data.roomId && data.type?.startsWith("CHAT_MESSAGE_")) invalidateCache(`/api/chat/rooms/${data.roomId}`);
    if (data.roomId && roomSubscriptions.has(data.roomId)) {
      for (const subscription of roomSubscriptions.get(data.roomId).values()) subscription.onEvent?.(data);
    }
    emit(data.type, data);
  });
  socket.addEventListener("close", () => {
    authenticated = false;
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    socket = null;
    startAllFallbacks();
    emitConnection(false);
    scheduleReconnect();
  });
  socket.addEventListener("error", () => {
    authenticated = false;
    startAllFallbacks();
    emitConnection(false);
  });
}

export function subscribeRoom(roomId, onEvent, onFallback) {
  const id = Symbol(roomId);
  const subscription = { onEvent, onFallback, fallbackTimer: null, active: true };
  if (!roomSubscriptions.has(roomId)) roomSubscriptions.set(roomId, new Map());
  roomSubscriptions.get(roomId).set(id, subscription);
  connectRealtime();
  if (authenticated) send({ type: "SUBSCRIBE_ROOM", roomId });
  startFallback(subscription);
  return () => {
    subscription.active = false;
    clearTimeout(subscription.fallbackTimer);
    const set = roomSubscriptions.get(roomId);
    set?.delete(id);
    if (!set?.size) {
      roomSubscriptions.delete(roomId);
      if (authenticated) send({ type: "UNSUBSCRIBE_ROOM", roomId });
    }
  };
}

export function sendTyping(roomId, typing = true) {
  if (authenticated) send({ type: "TYPING", roomId, typing: Boolean(typing) });
}

export function isConnected() { return authenticated; }

export function disconnectRealtime() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  clearAllFallbacks();
  roomSubscriptions.clear();
  authenticated = false;
  everConnected = false;
  reconnectAttempt = 0;
  if (socket) { const active = socket; socket = null; active.close(1000, "logout"); }
}

function send(payload) {
  if (!authenticated || !socket || socket.readyState !== WebSocket.OPEN) return;
  try { socket.send(JSON.stringify(payload)); } catch { startAllFallbacks(); }
}

// Polling pengaman: 5 dtk saat WebSocket putus, 15 dtk saat terhubung. Ditunda bila tab disembunyikan.
function startFallback(subscription) {
  if (!subscription.onFallback || subscription.fallbackTimer) return;
  const tick = () => {
    subscription.fallbackTimer = setTimeout(async () => {
      if (!subscription.active) return;
      if (!document.hidden) {
        try { await subscription.onFallback?.(); } catch { /* percobaan berikutnya menyusul */ }
      }
      if (subscription.active) tick();
    }, authenticated ? 15_000 : 5_000);
  };
  tick();
}

function startAllFallbacks() {
  for (const set of roomSubscriptions.values()) for (const subscription of set.values()) startFallback(subscription);
}

function clearAllFallbacks() {
  for (const set of roomSubscriptions.values()) {
    for (const subscription of set.values()) {
      subscription.active = false;
      clearTimeout(subscription.fallbackTimer);
      subscription.fallbackTimer = null;
    }
  }
}

function scheduleReconnect() {
  if (!token.get() || reconnectTimer) return;
  const wait = Math.min(30_000, reconnectDelay) * (0.8 + Math.random() * 0.4);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectAttempt++;
    reconnectDelay = Math.min(30_000, 1000 * (2 ** reconnectAttempt));
    connectRealtime();
  }, wait);
}
