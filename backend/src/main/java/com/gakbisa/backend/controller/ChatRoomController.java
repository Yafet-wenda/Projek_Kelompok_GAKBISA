package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.service.ChatMessageService;
import com.gakbisa.backend.service.ChatRoomService;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/chat/rooms")
public class ChatRoomController {
    private final ChatRoomService rooms;
    private final ChatMessageService messages;

    public ChatRoomController(ChatRoomService rooms, ChatMessageService messages) {
        this.rooms = rooms;
        this.messages = messages;
    }

    @GetMapping
    public List<ChatRoomService.RoomDto> list() { return rooms.listRooms(CurrentUser.id()); }

    @GetMapping("/{roomId}")
    public ChatRoomService.RoomDto get(@PathVariable UUID roomId) { return rooms.getRoom(CurrentUser.id(), roomId); }

    @GetMapping("/unread-count")
    public Map<String, Long> unreadCount() { return Map.of("count", rooms.unreadCount(CurrentUser.id())); }

    @PostMapping("/direct")
    public ChatRoomService.RoomDto direct(@RequestBody ChatRoomService.CreateDirectRequest request) {
        return rooms.createDirect(CurrentUser.id(), request == null ? null : request.targetUserId());
    }

    @PostMapping("/group")
    public ChatRoomService.RoomDto group(@RequestBody ChatRoomService.CreateGroupRequest request) {
        return rooms.createGroup(CurrentUser.id(), request);
    }

    @GetMapping("/context")
    public ChatRoomService.RoomDto context(@RequestParam String type, @RequestParam UUID id) {
        return rooms.resolveContextRoom(CurrentUser.id(), type, id);
    }

    @GetMapping("/{roomId}/members")
    public List<ChatRoomService.MemberDto> members(@PathVariable UUID roomId) { return rooms.listMembers(CurrentUser.id(), roomId); }

    @PostMapping("/{roomId}/members")
    public ChatRoomService.RoomDto addMembers(@PathVariable UUID roomId, @RequestBody ChatRoomService.AddMembersRequest request) {
        return rooms.addMembers(CurrentUser.id(), roomId, request);
    }

    @DeleteMapping("/{roomId}/members/{userId}")
    public ChatRoomService.RoomDto removeMember(@PathVariable UUID roomId, @PathVariable UUID userId,
                                               @RequestBody(required = false) ChatRoomService.RemoveMemberRequest request) {
        return rooms.removeMember(CurrentUser.id(), roomId, userId, request);
    }

    @GetMapping("/{roomId}/keys")
    public List<ChatRoomService.RoomKeyDto> keys(@PathVariable UUID roomId) { return rooms.keysForMe(CurrentUser.id(), roomId); }

    @PostMapping("/{roomId}/keys")
    public List<ChatRoomService.RoomKeyDto> saveKeys(@PathVariable UUID roomId, @RequestBody ChatRoomService.RoomKeysRequest request) {
        return rooms.saveRoomKeys(CurrentUser.id(), roomId, request);
    }

    @PostMapping("/{roomId}/read")
    public Map<String, Boolean> read(@PathVariable UUID roomId) { rooms.markRead(CurrentUser.id(), roomId); return Map.of("read", true); }

    @PatchMapping("/{roomId}/mute")
    public ChatRoomService.RoomDto mute(@PathVariable UUID roomId, @RequestBody MuteRequest request) {
        return rooms.setMuted(CurrentUser.id(), roomId, request != null && request.muted());
    }

    @GetMapping("/{roomId}/messages")
    public ChatMessageService.MessagePage listMessages(@PathVariable UUID roomId,
        @RequestParam(required = false) Instant beforeAt, @RequestParam(required = false) UUID beforeId,
        @RequestParam(required = false) Integer limit) {
        return messages.list(CurrentUser.id(), roomId, beforeAt, beforeId, limit);
    }

    @PostMapping("/{roomId}/messages")
    public ChatMessageService.MessageDto send(@PathVariable UUID roomId, @RequestBody ChatMessageService.SendRequest request) {
        return messages.send(CurrentUser.id(), roomId, request);
    }

    @PatchMapping("/{roomId}/messages/{messageId}")
    public ChatMessageService.MessageDto edit(@PathVariable UUID roomId, @PathVariable UUID messageId,
                                             @RequestBody ChatMessageService.EditRequest request) {
        return messages.edit(CurrentUser.id(), roomId, messageId, request);
    }

    @DeleteMapping("/{roomId}/messages/{messageId}")
    public Map<String, Object> delete(@PathVariable UUID roomId, @PathVariable UUID messageId) {
        return messages.delete(CurrentUser.id(), roomId, messageId);
    }

    @PostMapping("/{roomId}/messages/{messageId}/report")
    public Map<String, Object> report(@PathVariable UUID roomId, @PathVariable UUID messageId,
                                      @RequestBody ChatMessageService.ReportRequest request) {
        return messages.report(CurrentUser.id(), roomId, messageId, request);
    }

    @PostMapping(value = "/{roomId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, String> upload(@PathVariable UUID roomId, @RequestPart("file") MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) throw new ValidationException("Lampiran wajib dipilih");
        if (file.getSize() > 10L * 1024 * 1024 + 16) throw new ValidationException("Lampiran terenkripsi maksimal 10 MB");
        return Map.of("attachmentPath", messages.uploadAttachment(CurrentUser.id(), roomId, file.getBytes()));
    }

    @GetMapping("/{roomId}/attachments/{messageId}")
    public ResponseEntity<ByteArrayResource> download(@PathVariable UUID roomId, @PathVariable UUID messageId) {
        var file = messages.downloadAttachment(CurrentUser.id(), roomId, messageId);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_OCTET_STREAM)
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment")
            .contentLength(file.bytes().length).body(new ByteArrayResource(file.bytes()));
    }

    public record MuteRequest(boolean muted) {}
}
