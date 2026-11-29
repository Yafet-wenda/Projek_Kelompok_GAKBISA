package com.gakbisa.backend.controller;

import com.gakbisa.backend.service.ChatMessageService;
import com.gakbisa.backend.service.ChatRoomService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/sessions/{sessionId}/chat/{messageId}")
public class ChatModerationController {
    private final ChatRoomService rooms;
    private final ChatMessageService messages;

    public ChatModerationController(ChatRoomService rooms, ChatMessageService messages) {
        this.rooms = rooms;
        this.messages = messages;
    }

    @DeleteMapping
    public Map<String, Object> delete(@PathVariable UUID sessionId, @PathVariable UUID messageId) {
        UUID roomId = rooms.resolveContextRoom(CurrentUser.id(), "SESSION", sessionId).id();
        return messages.delete(CurrentUser.id(), roomId, messageId);
    }

    @PostMapping("/report")
    public Map<String, Object> report(@PathVariable UUID sessionId, @PathVariable UUID messageId, @RequestBody Body body) {
        UUID roomId = rooms.resolveContextRoom(CurrentUser.id(), "SESSION", sessionId).id();
        return messages.report(CurrentUser.id(), roomId, messageId,
            new ChatMessageService.ReportRequest(body.reason(), body.quotedText()));
    }

    public record Body(String reason, String quotedText) {}
}
