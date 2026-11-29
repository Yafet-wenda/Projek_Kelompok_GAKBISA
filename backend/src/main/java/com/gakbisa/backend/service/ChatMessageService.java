package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.ChatMessage;
import com.gakbisa.backend.domain.ChatMessageType;
import com.gakbisa.backend.domain.ChatRoom;
import com.gakbisa.backend.domain.ChatRoomKey;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.ChatMessageRepository;
import com.gakbisa.backend.repository.ChatRoomKeyRepository;
import com.gakbisa.backend.repository.ChatMemberRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.Base64;

@Service
public class ChatMessageService {
    public record SendRequest(Integer keyVersion, String messageType, String ciphertext, String iv,
                              String attachmentPath, UUID replyToId) {}
    public record EditRequest(Integer keyVersion, String ciphertext, String iv) {}
    public record MessageDto(UUID id, UUID roomId, UUID senderId, String senderName, int keyVersion,
                             String messageType, String ciphertext, String iv, String attachmentPath,
                             UUID replyToId, Instant createdAt, Instant editedAt, boolean deleted,
                             boolean encrypted, boolean isMe, String content) {}
    public record MessagePage(List<MessageDto> messages, boolean hasMore, Instant nextBeforeAt, UUID nextBeforeId) {}
    public record ReportRequest(String reason, String quotedText) {}

    private static final int MAX_CIPHERTEXT_LENGTH = 350_000;
    private static final int MAX_PAGE_SIZE = 50;
    private final SecureRandom random = new SecureRandom();
    private final ChatRoomService rooms;
    private final ChatMessageRepository messages;
    private final ChatRoomKeyRepository roomKeys;
    private final ChatMemberRepository members;
    private final UserRepository users;
    private final JdbcTemplate jdbc;
    private final NotificationService notifications;
    private final RealtimeEventService realtime;
    private final SupabaseStorageService storage;

    public ChatMessageService(ChatRoomService rooms, ChatMessageRepository messages, ChatRoomKeyRepository roomKeys,
                              ChatMemberRepository members, UserRepository users, JdbcTemplate jdbc,
                              NotificationService notifications, RealtimeEventService realtime,
                              SupabaseStorageService storage) {
        this.rooms = rooms;
        this.messages = messages;
        this.roomKeys = roomKeys;
        this.members = members;
        this.users = users;
        this.jdbc = jdbc;
        this.notifications = notifications;
        this.realtime = realtime;
        this.storage = storage;
    }

    @Transactional(readOnly = true)
    public MessagePage list(UUID userId, UUID roomId, Instant beforeAt, UUID beforeId, Integer requestedLimit) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        if ((beforeAt == null) != (beforeId == null)) throw new ValidationException("beforeAt dan beforeId harus dikirim bersama");
        int limit = requestedLimit == null ? MAX_PAGE_SIZE : requestedLimit;
        if (limit < 1 || limit > MAX_PAGE_SIZE) throw new ValidationException("limit harus antara 1 dan 50");
        String sql = "select m.id,m.room_id,m.sender_id,u.full_name,m.key_version,m.message_type,m.ciphertext,m.iv," +
            "m.attachment_path,m.reply_to_id,m.created_at,m.edited_at,m.deleted_at,m.encrypted " +
            "from chat_messages m join users u on u.id=m.sender_id where m.room_id=?";
        List<Object> args = new ArrayList<>();
        args.add(roomId);
        if (beforeAt != null) {
            sql += " and (m.created_at < ? or (m.created_at = ? and m.id < ?))";
            args.add(Timestamp.from(beforeAt));
            args.add(Timestamp.from(beforeAt));
            args.add(beforeId);
        }
        sql += " order by m.created_at desc,m.id desc limit ?";
        args.add(limit + 1);
        List<MessageDto> descending = jdbc.query(sql, (rs, n) -> {
            UUID senderId = rs.getObject("sender_id", UUID.class);
            boolean deleted = rs.getTimestamp("deleted_at") != null;
            boolean encrypted = rs.getBoolean("encrypted");
            String content = encrypted || deleted ? null : decodeLegacy(rs.getString("ciphertext"));
            return new MessageDto(rs.getObject("id", UUID.class), roomId, senderId, rs.getString("full_name"),
                rs.getInt("key_version"), rs.getString("message_type"), rs.getString("ciphertext"), rs.getString("iv"),
                rs.getString("attachment_path"), rs.getObject("reply_to_id", UUID.class),
                rs.getTimestamp("created_at").toInstant(), nullableInstant(rs.getTimestamp("edited_at")), deleted,
                encrypted, senderId.equals(userId), content);
        }, args.toArray());
        boolean hasMore = descending.size() > limit;
        if (hasMore) descending = new ArrayList<>(descending.subList(0, limit));
        Collections.reverse(descending);
        if (descending.isEmpty()) return new MessagePage(List.of(), false, null, null);
        MessageDto oldest = descending.getFirst();
        return new MessagePage(descending, hasMore, oldest.createdAt(), oldest.id());
    }

    @Transactional
    public MessageDto send(UUID userId, UUID roomId, SendRequest request) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        if (request == null || request.keyVersion() == null || request.keyVersion() != room.getCurrentKeyVersion()) {
            throw new ValidationException("Versi kunci ruang sudah berubah. Muat ulang sebelum mengirim pesan.");
        }
        if (!roomKeys.existsByRoom_IdAndUser_IdAndKeyVersion(roomId, userId, room.getCurrentKeyVersion())) {
            throw new ValidationException("Kunci E2EE ruang belum tersedia di akunmu");
        }
        ChatMessageType type = parseMessageType(request.messageType());
        validateCiphertext(request.ciphertext());
        validateIv(request.iv());
        validateAttachment(roomId, type, request.attachmentPath());
        if (request.replyToId() != null) {
            ChatMessage parent = messages.findById(request.replyToId())
                .filter(m -> m.getRoom().getId().equals(roomId) && !m.isDeleted())
                .orElseThrow(() -> new ValidationException("Pesan yang dibalas tidak tersedia di ruang ini"));
        }
        User sender = users.findById(userId).orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
        ChatMessage message = new ChatMessage();
        message.setRoom(room);
        message.setSender(sender);
        message.setKeyVersion(room.getCurrentKeyVersion());
        message.setMessageType(type);
        message.setCiphertext(request.ciphertext());
        message.setIv(request.iv());
        message.setEncrypted(true);
        message.setAttachmentPath(request.attachmentPath());
        if (request.replyToId() != null) message.setReplyTo(messages.getReferenceById(request.replyToId()));
        ChatMessage saved = messages.saveAndFlush(message);
        jdbc.update("update chat_rooms set updated_at=now() where id=?", roomId);
        MessageDto dto = toDto(saved, userId);
        notifyRoomMembers(roomId, userId);
        realtime.publishToRoom(roomId, Map.of("type", "CHAT_MESSAGE_CREATED", "roomId", roomId, "message", dto));
        return dto;
    }

    /** Jalur kompatibilitas untuk klien lama; isinya tetap ditandai legacy dan tidak dicampur dengan payload E2EE. */
    @Transactional
    public MessageDto sendLegacy(UUID userId, UUID roomId, String text) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        String normalized = text == null ? "" : text.trim();
        if (normalized.isBlank() || normalized.length() > 2000) throw new ValidationException("Pesan wajib diisi dan maksimal 2000 karakter");
        User sender = users.findById(userId).orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        ChatMessage message = new ChatMessage();
        message.setRoom(room);
        message.setSender(sender);
        message.setKeyVersion(room.getCurrentKeyVersion());
        message.setMessageType(ChatMessageType.TEXT);
        message.setCiphertext(Base64.getEncoder().encodeToString(normalized.getBytes(StandardCharsets.UTF_8)));
        message.setIv(Base64.getEncoder().encodeToString(nonce));
        message.setEncrypted(false);
        ChatMessage saved = messages.saveAndFlush(message);
        jdbc.update("update chat_rooms set updated_at=now() where id=?", roomId);
        notifyRoomMembers(roomId, userId);
        MessageDto dto = toDto(saved, userId);
        dto = new MessageDto(dto.id(), dto.roomId(), dto.senderId(), dto.senderName(), dto.keyVersion(), dto.messageType(),
            dto.ciphertext(), dto.iv(), dto.attachmentPath(), dto.replyToId(), dto.createdAt(), dto.editedAt(), dto.deleted(),
            false, true, normalized);
        realtime.publishToRoom(roomId, Map.of("type", "CHAT_MESSAGE_CREATED", "roomId", roomId, "message", dto));
        return dto;
    }

    @Transactional
    public MessageDto edit(UUID userId, UUID roomId, UUID messageId, EditRequest request) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        if (request == null || request.keyVersion() == null || request.keyVersion() != room.getCurrentKeyVersion()) {
            throw new ValidationException("Versi kunci ruang sudah berubah. Muat ulang sebelum mengedit pesan.");
        }
        if (!roomKeys.existsByRoom_IdAndUser_IdAndKeyVersion(roomId, userId, room.getCurrentKeyVersion())) {
            throw new ValidationException("Kunci E2EE ruang belum tersedia di akunmu");
        }
        validateCiphertext(request.ciphertext());
        validateIv(request.iv());
        ChatMessage message = messages.findById(messageId)
            .filter(m -> m.getRoom().getId().equals(roomId) && m.getSender().getId().equals(userId)
                && m.isEncrypted() && !m.isDeleted() && m.getMessageType() == ChatMessageType.TEXT)
            .orElseThrow(() -> new ForbiddenException("Pesan tidak ditemukan atau bukan pesan teks milikmu"));
        message.setCiphertext(request.ciphertext());
        message.setIv(request.iv());
        message.setKeyVersion(room.getCurrentKeyVersion());
        message.setEditedAt(Instant.now());
        MessageDto dto = toDto(messages.saveAndFlush(message), userId);
        realtime.publishToRoom(roomId, Map.of("type", "CHAT_MESSAGE_EDITED", "roomId", roomId, "message", dto));
        return dto;
    }

    @Transactional
    public Map<String, Object> delete(UUID userId, UUID roomId, UUID messageId) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        ChatMessage message = messages.findById(messageId)
            .filter(m -> m.getRoom().getId().equals(roomId) && m.getSender().getId().equals(userId) && !m.isDeleted())
            .orElseThrow(() -> new ForbiddenException("Pesan tidak ditemukan atau bukan milikmu"));
        String attachmentPath = message.getAttachmentPath();
        message.markDeleted();
        messages.saveAndFlush(message);
        if (attachmentPath != null) {
            try { storage.delete(attachmentPath); } catch (RuntimeException ignored) { /* Isi pesan sudah dihapus; berkas yatim tidak memuat plaintext. */ }
        }
        realtime.publishToRoom(roomId, Map.of("type", "CHAT_MESSAGE_DELETED", "roomId", roomId, "messageId", messageId));
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> report(UUID userId, UUID roomId, UUID messageId, ReportRequest request) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        if (request == null) throw new ValidationException("Alasan laporan wajib diisi");
        String reason = request.reason() == null ? "" : request.reason().trim();
        if (reason.length() < 5 || reason.length() > 500) throw new ValidationException("Alasan laporan harus 5–500 karakter");
        ChatMessage message = messages.findById(messageId)
            .filter(m -> m.getRoom().getId().equals(roomId) && !m.getSender().getId().equals(userId) && !m.isDeleted())
            .orElseThrow(() -> new ValidationException("Pesan tidak ditemukan atau tidak dapat dilaporkan"));
        String quote = request.quotedText() == null ? null : request.quotedText().trim();
        if (quote != null && quote.length() > 2000) throw new ValidationException("Kutipan laporan maksimal 2000 karakter");
        if (quote != null && !message.isEncrypted()) throw new ValidationException("Kutipan hanya dapat disertakan untuk pesan E2EE");
        jdbc.update("insert into chat_message_reports(message_id,reporter_id,reason,quoted_text) values (?,?,?,?) " +
            "on conflict(message_id,reporter_id) do nothing", messageId, userId, reason, quote);
        return Map.of("reported", true);
    }

    @Transactional
    public String uploadAttachment(UUID userId, UUID roomId, byte[] bytes) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        if (bytes == null || bytes.length == 0 || bytes.length > 10 * 1024 * 1024 + 16) {
            throw new ValidationException("Lampiran terenkripsi harus berukuran maksimal 10 MB");
        }
        return storage.uploadChatAttachment(roomId, bytes);
    }

    @Transactional(readOnly = true)
    public SupabaseStorageService.FileContent downloadAttachment(UUID userId, UUID roomId, UUID messageId) {
        ChatRoom room = rooms.requireRoom(roomId);
        rooms.ensureActiveMember(room, userId);
        ChatMessage message = messages.findById(messageId)
            .filter(m -> m.getRoom().getId().equals(roomId) && m.isEncrypted() && !m.isDeleted())
            .orElseThrow(() -> new NotFoundException("Lampiran tidak ditemukan"));
        if (message.getAttachmentPath() == null) throw new NotFoundException("Pesan ini tidak memiliki lampiran");
        return storage.downloadChatAttachment(roomId, message.getAttachmentPath());
    }

    private void notifyRoomMembers(UUID roomId, UUID senderId) {
        List<UUID> recipients = jdbc.query("select user_id from chat_members where room_id=? and left_at is null and muted=false and user_id<>?",
            (rs, n) -> rs.getObject(1, UUID.class), roomId, senderId);
        User sender = users.getReferenceById(senderId);
        for (UUID recipient : recipients) {
            notifications.push(users.getReferenceById(recipient), "CHAT", "Pesan baru dari " + sender.getFullName(), "Buka Inbox Chat untuk melihat pesan.");
        }
    }

    private MessageDto toDto(ChatMessage m, UUID currentUser) {
        return new MessageDto(m.getId(), m.getRoom().getId(), m.getSender().getId(), m.getSender().getFullName(),
            m.getKeyVersion(), m.getMessageType().name(), m.getCiphertext(), m.getIv(), m.getAttachmentPath(),
            m.getReplyTo() == null ? null : m.getReplyTo().getId(), m.getCreatedAt(), m.getEditedAt(), m.isDeleted(),
            m.isEncrypted(), m.getSender().getId().equals(currentUser), null);
    }

    private ChatMessageType parseMessageType(String value) {
        try { return ChatMessageType.valueOf(value == null ? "" : value.trim().toUpperCase(Locale.ROOT)); }
        catch (IllegalArgumentException e) { throw new ValidationException("messageType harus TEXT, IMAGE, atau FILE"); }
    }

    private void validateCiphertext(String ciphertext) {
        if (ciphertext == null || ciphertext.isBlank() || ciphertext.length() > MAX_CIPHERTEXT_LENGTH) {
            throw new ValidationException("Ciphertext wajib diisi dan ukurannya terlalu besar");
        }
        try { Base64.getDecoder().decode(ciphertext); }
        catch (IllegalArgumentException e) { throw new ValidationException("Ciphertext harus berupa Base64 valid"); }
    }

    private void validateIv(String iv) {
        try {
            if (iv == null || Base64.getDecoder().decode(iv).length != 12) throw new IllegalArgumentException();
        } catch (IllegalArgumentException e) { throw new ValidationException("IV AES-GCM harus berisi 12 byte acak"); }
    }

    private void validateAttachment(UUID roomId, ChatMessageType type, String path) {
        if (type == ChatMessageType.TEXT && path != null) throw new ValidationException("Pesan teks tidak boleh memiliki lampiran");
        if (type != ChatMessageType.TEXT && (path == null || !path.matches("chat/" + roomId + "/[0-9a-fA-F-]{36}\\.enc"))) {
            throw new ValidationException("Lampiran terenkripsi tidak ditemukan atau path tidak valid");
        }
    }

    private String decodeLegacy(String value) {
        if (value == null) return "";
        try { return new String(Base64.getDecoder().decode(value), java.nio.charset.StandardCharsets.UTF_8); }
        catch (IllegalArgumentException ignored) { return value; }
    }

    private Instant nullableInstant(java.sql.Timestamp value) { return value == null ? null : value.toInstant(); }
}
