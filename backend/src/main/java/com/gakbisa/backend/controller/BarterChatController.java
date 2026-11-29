package com.gakbisa.backend.controller;

import com.gakbisa.backend.service.ChatMessageService;
import com.gakbisa.backend.service.ChatRoomService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Endpoint lama dipertahankan; payload baru diarahkan ke penyimpanan E2EE terpadu. */
@RestController
@RequestMapping("/api/barter/{barterId}/chat")
public class BarterChatController {
    private final JdbcTemplate jdbc;
    private final ChatRoomService rooms;
    private final ChatMessageService messages;

    public BarterChatController(JdbcTemplate jdbc, ChatRoomService rooms, ChatMessageService messages) {
        this.jdbc = jdbc;
        this.rooms = rooms;
        this.messages = messages;
    }

    @GetMapping("/room")
    public Map<String, UUID> roomId(@PathVariable UUID barterId) {
        return Map.of("roomId", rooms.resolveContextRoom(CurrentUser.id(), "BARTER", barterId).id());
    }

    @GetMapping
    public List<Map<String, Object>> list(@PathVariable UUID barterId) {
        UUID roomId = rooms.resolveContextRoom(CurrentUser.id(), "BARTER", barterId).id();
        return jdbc.queryForList("""
            select m.id,m.room_id,m.sender_id as "senderId",u.full_name as "senderName",m.key_version as "keyVersion",
                   m.message_type as "messageType",m.ciphertext,m.iv,m.attachment_path as "attachmentPath",
                   m.reply_to_id as "replyToId",m.created_at as "createdAt",m.edited_at as "editedAt",
                   m.deleted_at as "deletedAt",m.encrypted
              from chat_messages m join users u on u.id=m.sender_id
             where m.room_id=? and m.deleted_at is null order by m.created_at,m.id
            """, roomId).stream().map(row -> {
                boolean encrypted = Boolean.TRUE.equals(row.get("encrypted"));
                Object ciphertext = row.get("ciphertext");
                if (!encrypted && ciphertext != null) {
                    try { row.put("content", new String(Base64.getDecoder().decode(ciphertext.toString()), StandardCharsets.UTF_8)); }
                    catch (IllegalArgumentException e) { row.put("content", ""); }
                } else row.put("content", null);
                row.put("deleted", row.get("deletedAt") != null);
                row.put("isMe", CurrentUser.id().toString().equals(row.get("senderId").toString()));
                row.put("roomId", roomId);
                row.remove("deletedAt");
                return row;
            }).toList();
    }

    @PostMapping
    public Object send(@PathVariable UUID barterId, @RequestBody SendBody body) {
        UUID userId = CurrentUser.id();
        UUID roomId = rooms.resolveContextRoom(userId, "BARTER", barterId).id();
        if (body.ciphertext() != null) {
            return messages.send(userId, roomId, new ChatMessageService.SendRequest(body.keyVersion(), body.messageType(),
                body.ciphertext(), body.iv(), body.attachmentPath(), body.replyToId()));
        }
        return messages.sendLegacy(userId, roomId, body.message());
    }

    @DeleteMapping("/{messageId}")
    public Map<String, Object> delete(@PathVariable UUID barterId, @PathVariable UUID messageId) {
        UUID roomId = rooms.resolveContextRoom(CurrentUser.id(), "BARTER", barterId).id();
        return messages.delete(CurrentUser.id(), roomId, messageId);
    }

    @PostMapping("/{messageId}/report")
    public Map<String, Object> report(@PathVariable UUID barterId, @PathVariable UUID messageId, @RequestBody ReportBody body) {
        UUID roomId = rooms.resolveContextRoom(CurrentUser.id(), "BARTER", barterId).id();
        return messages.report(CurrentUser.id(), roomId, messageId,
            new ChatMessageService.ReportRequest(body.reason(), body.quotedText()));
    }

    public record SendBody(String message, Integer keyVersion, String messageType, String ciphertext,
                           String iv, String attachmentPath, UUID replyToId) {}
    public record ReportBody(String reason, String quotedText) {}
}
