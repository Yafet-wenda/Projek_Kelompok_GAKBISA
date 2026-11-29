package com.gakbisa.backend.controller;

import com.gakbisa.backend.service.ChatMessageService;
import com.gakbisa.backend.service.ChatRoomService;
import com.gakbisa.backend.service.ChatService;
import com.gakbisa.backend.domain.UserRole;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.UUID;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ChatControllersMvcTest extends ControllerMvcTestSupport {
    private static final UUID CONTEXT_ID = UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    private static final UUID MESSAGE_ID = UUID.fromString("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    private static final UUID ROOM_ID = UUID.fromString("cccccccc-cccc-4ccc-8ccc-cccccccccccc");

    @AfterEach void cleanup() { clearAuthentication(); }

    private ChatRoomService rooms(String type) {
        ChatRoomService rooms = mock(ChatRoomService.class);
        when(rooms.resolveContextRoom(USER_ID, type, CONTEXT_ID)).thenReturn(
            new ChatRoomService.RoomDto(ROOM_ID, "Ruang uji", null, "PRIVATE", type, CONTEXT_ID,
                1, null, null, 0, false, false));
        return rooms;
    }

    @Test
    void endpointRoomKontekstualSesiMengembalikanRoomId() throws Exception {
        authenticate(UserRole.STUDENT);
        mvc(new ChatController(mock(ChatService.class), rooms("SESSION"), mock(ChatMessageService.class)))
            .perform(get("/api/sessions/{id}/chat/room", CONTEXT_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.roomId").value(ROOM_ID.toString()));
    }

    @Test
    void endpointRoomKontekstualBarterMengembalikanRoomId() throws Exception {
        authenticate(UserRole.STUDENT);
        mvc(new BarterChatController(null, rooms("BARTER"), mock(ChatMessageService.class)))
            .perform(get("/api/barter/{id}/chat/room", CONTEXT_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.roomId").value(ROOM_ID.toString()));
    }

    @Test
    void endpointRoomKontekstualKelompokMengembalikanRoomId() throws Exception {
        authenticate(UserRole.STUDENT);
        mvc(new StudyGroupChatController(null, rooms("GROUP"), mock(ChatMessageService.class)))
            .perform(get("/api/groups/{id}/chat/room", CONTEXT_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.roomId").value(ROOM_ID.toString()));
    }

    @Test
    void hapusPesanSesiMeneruskanRoomDanPemilik() throws Exception {
        authenticate(UserRole.STUDENT);
        ChatMessageService messages = mock(ChatMessageService.class);
        when(messages.delete(USER_ID, ROOM_ID, MESSAGE_ID)).thenReturn(Map.of("deleted", true));
        mvc(new ChatModerationController(rooms("SESSION"), messages))
            .perform(delete("/api/sessions/{sessionId}/chat/{messageId}", CONTEXT_ID, MESSAGE_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.deleted").value(true));
    }

    @Test
    void moderasiLaporanChatMenyimpanKeputusanAdmin() throws Exception {
        UUID reportId = UUID.fromString("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
        org.springframework.jdbc.core.JdbcTemplate jdbc = mock(org.springframework.jdbc.core.JdbcTemplate.class);
        when(jdbc.update(contains("UPDATE chat_message_reports"), eq("RESOLVED"), eq(reportId))).thenReturn(1);
        mvc(new ChatReportAdminController(jdbc)).perform(post("/api/admin/chat-reports/{id}/review", reportId)
                .contentType("application/json").content("{\"dismiss\":false}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RESOLVED"));
    }
}
