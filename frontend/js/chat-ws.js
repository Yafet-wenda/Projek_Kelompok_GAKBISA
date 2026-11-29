// Kompatibilitas untuk modul lama; komunikasi dijalankan oleh singleton realtime.js.
import { connectRealtime, disconnectRealtime, isConnected } from "./realtime.js";

export { sendTyping, subscribeRoom } from "./realtime.js";
export const connectChatSocket = connectRealtime;
export const closeChatSocket = disconnectRealtime;
export const isChatSocketConnected = isConnected;
