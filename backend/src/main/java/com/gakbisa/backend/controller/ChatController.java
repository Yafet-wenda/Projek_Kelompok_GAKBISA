package com.gakbisa.backend.controller;

import com.gakbisa.backend.service.ChatMessageService;
import com.gakbisa.backend.service.ChatRoomService;
import com.gakbisa.backend.service.ChatService;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Endpoint lama tetap tersedia; payload teks masuk jalur legacy dan ciphertext masuk layanan E2EE bersama. */
@RestController
@RequestMapping("/api/sessions/{sessionId}/chat")
public class ChatController {
    private final ChatService legacy;
    private final ChatRoomService rooms;
    private final ChatMessageService messages;

    public ChatController(ChatService legacy, ChatRoomService rooms, ChatMessageService messages) {
        this.legacy = legacy;
        this.rooms = rooms;
        this.messages = messages;
    }

    @GetMapping("/room")
    public Map<String, UUID> room(@PathVariable UUID sessionId) {
        return Map.of("roomId", rooms.resolveContextRoom(CurrentUser.id(), "SESSION", sessionId).id());
    }

    @GetMapping
    public List<ChatService.ChatMessageDto> listMessages(@PathVariable UUID sessionId) {
        return legacy.listSessionMessages(CurrentUser.id(), sessionId);
    }

    @PostMapping
    public Object sendMessage(@PathVariable UUID sessionId, @RequestBody SendBody body) {
        UUID userId = CurrentUser.id();
        UUID roomId = rooms.resolveContextRoom(userId, "SESSION", sessionId).id();
        if (body.ciphertext() != null) {
            return messages.send(userId, roomId, new ChatMessageService.SendRequest(body.keyVersion(), body.messageType(),
                body.ciphertext(), body.iv(), body.attachmentPath(), body.replyToId()));
        }
        return messages.sendLegacy(userId, roomId, body.message());
    }

    public record SendBody(String message, Integer keyVersion, String messageType, String ciphertext,
                           String iv, String attachmentPath, UUID replyToId) {}
}
