package com.gakbisa.backend.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.gakbisa.backend.repository.ChatMemberRepository;
import com.gakbisa.backend.security.JwtUserAuthenticationConverter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/** Native WebSocket chat. JWT dikirim sebagai pesan pertama agar tidak bocor ke access log URL. */
@Component
public class ChatWebSocketHandler extends TextWebSocketHandler {
    private static final Logger log = LoggerFactory.getLogger(ChatWebSocketHandler.class);
    private static final ScheduledExecutorService AUTH_TIMER = Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "gakbisa-ws-auth-timeout");
        thread.setDaemon(true);
        return thread;
    });
    private record Client(WebSocketSession session, UUID userId, Jwt jwt) {}

    private final ObjectMapper mapper;
    private final JwtDecoder decoder;
    private final JwtUserAuthenticationConverter converter;
    private final ChatMemberRepository members;
    private final JdbcTemplate jdbc;
    private final Map<String, Client> clients = new ConcurrentHashMap<>();
    private final Map<UUID, Set<String>> subscriptions = new ConcurrentHashMap<>();
    private final Map<UUID, Set<String>> userSessions = new ConcurrentHashMap<>();
    private final Map<String, ScheduledFuture<?>> authTimeouts = new ConcurrentHashMap<>();

    public ChatWebSocketHandler(ObjectMapper mapper, JwtDecoder decoder, JwtUserAuthenticationConverter converter,
                                ChatMemberRepository members, JdbcTemplate jdbc) {
        this.mapper = mapper;
        this.decoder = decoder;
        this.converter = converter;
        this.members = members;
        this.jdbc = jdbc;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession raw) throws Exception {
        clients.put(raw.getId(), new Client(raw, null, null));
        authTimeouts.put(raw.getId(), AUTH_TIMER.schedule(() -> {
            Client current = clients.get(raw.getId());
            if (current != null && current.userId() == null) {
                closeClient(raw.getId());
                try { raw.close(CloseStatus.NOT_ACCEPTABLE); } catch (Exception ignored) { }
            }
        }, 5, TimeUnit.SECONDS));
        send(raw, Map.of("type", "AUTH_REQUIRED"));
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        try {
            JsonNode json = mapper.readTree(message.getPayload());
            String type = json.path("type").asString("");
            Client client = clients.get(session.getId());
            if (client == null) return;
            if (client.userId() == null) {
                authenticate(session, client, type, json);
                return;
            }
            if (!isAuthenticated(client)) {
                sendError(session, "Token WebSocket sudah tidak berlaku atau akun tidak aktif");
                closeClient(session.getId());
                session.close(CloseStatus.NOT_ACCEPTABLE);
                return;
            }
            switch (type) {
                case "SUBSCRIBE", "SUBSCRIBE_ROOM" -> subscribe(session, client, json);
                case "UNSUBSCRIBE", "UNSUBSCRIBE_ROOM" -> unsubscribe(session, json);
                case "TYPING" -> typing(client, json);
                case "PING" -> send(session, Map.of("type", "PONG"));
                default -> sendError(session, "Perintah WebSocket tidak dikenal");
            }
        } catch (Exception e) {
            sendError(session, "Pesan WebSocket tidak valid");
        }
    }

    private void authenticate(WebSocketSession session, Client client, String type, JsonNode json) throws Exception {
        if (!"AUTH".equals(type)) {
            sendError(session, "Kirim autentikasi terlebih dahulu");
            session.close(CloseStatus.NOT_ACCEPTABLE);
            return;
        }
        String token = json.path("token").asString("");
        if (token.isBlank() || token.length() > 8192) {
            sendError(session, "Token tidak valid");
            session.close(CloseStatus.NOT_ACCEPTABLE);
            return;
        }
        try {
            Jwt jwt = decoder.decode(token);
            // Converter memuat akun dari database dan menolak akun yang bukan ACTIVE.
            converter.convert(jwt);
            UUID userId = UUID.fromString(jwt.getSubject());
            session.getAttributes().put("userId", userId.toString());
            clients.put(session.getId(), new Client(session, userId, jwt));
            ScheduledFuture<?> timeout = authTimeouts.remove(session.getId());
            if (timeout != null) timeout.cancel(false);
            userSessions.computeIfAbsent(userId, ignored -> ConcurrentHashMap.newKeySet()).add(session.getId());
            send(session, Map.of("type", "AUTHENTICATED", "userId", userId));
        } catch (Exception e) {
            sendError(session, "Autentikasi WebSocket gagal");
            closeClient(session.getId());
            try { session.close(CloseStatus.NOT_ACCEPTABLE); } catch (Exception ignored) { }
        }
    }

    private void subscribe(WebSocketSession session, Client client, JsonNode json) throws Exception {
        UUID roomId = UUID.fromString(json.path("roomId").asString(""));
        if (!isActiveMember(roomId, client.userId())) {
            sendError(session, "Kamu bukan anggota aktif ruang chat ini");
            return;
        }
        subscriptions.computeIfAbsent(roomId, ignored -> ConcurrentHashMap.newKeySet()).add(session.getId());
        send(session, Map.of("type", "ROOM_SUBSCRIBED", "roomId", roomId));
    }

    private void unsubscribe(WebSocketSession session, JsonNode json) {
        try {
            UUID roomId = UUID.fromString(json.path("roomId").asString(""));
            Set<String> subscribed = subscriptions.get(roomId);
            if (subscribed != null) {
                subscribed.remove(session.getId());
                if (subscribed.isEmpty()) subscriptions.remove(roomId, subscribed);
            }
        } catch (IllegalArgumentException ignored) { }
    }

    private void typing(Client client, JsonNode json) throws Exception {
        UUID roomId = UUID.fromString(json.path("roomId").asString(""));
        if (!isActiveMember(roomId, client.userId())) return;
        boolean typing = json.path("typing").asBoolean(true);
        broadcast(roomId, Map.of("type", "TYPING", "roomId", roomId, "userId", client.userId(), "typing", typing));
    }

    public void broadcast(UUID roomId, Map<String, ?> event) {
        Set<String> subscribed = subscriptions.get(roomId);
        if (subscribed == null) return;
        for (String sessionId : subscribed) {
            Client client = clients.get(sessionId);
            if (client == null || client.userId() == null) continue;
            if (!isAuthenticated(client)) {
                closeClient(sessionId);
                continue;
            }
            if (!isActiveMember(roomId, client.userId())) {
                subscribed.remove(sessionId);
                continue;
            }
            try { send(client.session(), event); }
            catch (Exception e) { closeClient(sessionId); }
        }
        if (subscribed.isEmpty()) subscriptions.remove(roomId, subscribed);
    }

    /** Pesan dan perubahan room dikirim ke seluruh anggota aktif yang sedang daring. */
    public void broadcastRoom(UUID roomId, Map<String, ?> event) {
        for (UUID userId : jdbc.queryForList("select user_id from chat_members where room_id=? and left_at is null", UUID.class, roomId)) {
            if (isActiveMember(roomId, userId)) broadcastUser(userId, event);
        }
    }

    /** Mengirim event akun ke seluruh tab dan perangkat aktif milik pengguna. */
    public void broadcastUser(UUID userId, Map<String, ?> event) {
        Set<String> sessions = userSessions.get(userId);
        if (sessions == null) return;
        for (String sessionId : sessions) {
            Client client = clients.get(sessionId);
            if (client == null) continue;
            if (!isAuthenticated(client)) {
                // Token kedaluwarsa/akun tidak aktif: putuskan koneksi sungguhan supaya browser tahu
                // dan beralih ke polling + sambung ulang, bukan diam-diam berhenti menerima pesan.
                dropSession(client, "Sesi realtime berakhir, silakan masuk ulang");
                continue;
            }
            try { send(client.session(), event); }
            catch (Exception e) {
                log.warn("Gagal mengirim event {} ke sesi {}: {}", event.get("type"), sessionId, e.toString());
                if (!client.session().isOpen()) closeClient(sessionId);
            }
        }
    }

    private void dropSession(Client client, String reason) {
        sendError(client.session(), reason);
        closeClient(client.session().getId());
        try { client.session().close(CloseStatus.NOT_ACCEPTABLE); } catch (Exception ignored) { }
    }

    private boolean isActiveMember(UUID roomId, UUID userId) {
        if (!members.existsByRoom_IdAndUser_IdAndLeftAtIsNull(roomId, userId)) return false;
        try {
            UUID studyGroupId = jdbc.query("select study_group_id from chat_rooms where id=?", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, roomId);
            if (studyGroupId == null) return true;
            Integer active = jdbc.queryForObject("select count(*) from study_groups g join group_members gm on gm.group_id=g.id " +
                "where g.id=? and g.status='ACTIVE' and gm.user_id=? and gm.status='ACTIVE'", Integer.class, studyGroupId, userId);
            return active != null && active > 0;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private boolean isAuthenticated(Client client) {
        if (client.jwt() == null || client.jwt().getExpiresAt() == null || !client.jwt().getExpiresAt().isAfter(Instant.now())) return false;
        try { converter.convert(client.jwt()); return true; }
        catch (RuntimeException e) { return false; }
    }

    private void send(WebSocketSession session, Object payload) throws Exception {
        synchronized (session) {
            if (session.isOpen()) session.sendMessage(new TextMessage(mapper.writeValueAsString(payload)));
        }
    }

    private void sendError(WebSocketSession session, String message) {
        try { send(session, Map.of("type", "ERROR", "message", message)); }
        catch (Exception ignored) { closeClient(session.getId()); }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        closeClient(session.getId());
    }

    private void closeClient(String sessionId) {
        ScheduledFuture<?> timeout = authTimeouts.remove(sessionId);
        if (timeout != null) timeout.cancel(false);
        Client removed = clients.remove(sessionId);
        if (removed != null && removed.userId() != null) {
            Set<String> sessions = userSessions.get(removed.userId());
            if (sessions != null) {
                sessions.remove(sessionId);
                if (sessions.isEmpty()) userSessions.remove(removed.userId(), sessions);
            }
        }
        subscriptions.forEach((room, set) -> {
            set.remove(sessionId);
            if (set.isEmpty()) subscriptions.remove(room, set);
        });
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        log.debug("Koneksi WebSocket chat terputus: {}", exception.getClass().getSimpleName());
        closeClient(session.getId());
    }
}
