package com.gakbisa.backend.controller;

import com.gakbisa.backend.domain.BarterRequest;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.service.BarterService;
import com.gakbisa.backend.service.ChatRoomService;
import com.gakbisa.backend.service.NotificationService;
import com.gakbisa.backend.service.StrikeService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class CommunityControllersMvcTest extends ControllerMvcTestSupport {
    private static final UUID BARTER_ID = UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    private static final UUID GROUP_ID = UUID.fromString("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    private static final UUID NEW_ID = UUID.fromString("dddddddd-dddd-4ddd-8ddd-dddddddddddd");

    @AfterEach void cleanup() { clearAuthentication(); }

    @Test
    void sengketaDibuatUntukPihakBarter() throws Exception {
        authenticate(UserRole.STUDENT);
        BarterRequest barter = mock(BarterRequest.class);
        var requester = user(UserRole.STUDENT);
        var target = user(UserRole.STUDENT);
        target.setId(NEW_ID);
        when(barter.getId()).thenReturn(BARTER_ID);
        when(barter.getRequester()).thenReturn(requester);
        when(barter.getTargetUser()).thenReturn(target);
        BarterService barters = mock(BarterService.class);
        when(barters.viewFor(USER_ID, BARTER_ID)).thenReturn(barter);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("INSERT INTO disputes"), eq(UUID.class), eq(BARTER_ID), eq(USER_ID), eq(NEW_ID), eq("Perlu ditinjau"))).thenReturn(NEW_ID);

        mvc(new DisputeController(jdbc, barters, mock(StrikeService.class))).perform(post("/api/disputes")
                .contentType("application/json").content("{\"barterRequestId\":\"" + BARTER_ID + "\",\"reason\":\"Perlu ditinjau\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(NEW_ID.toString()))
            .andExpect(jsonPath("$.status").value("OPEN"));
    }

    @Test
    void keputusanSengketaMeneruskanStrikeKeLayananEskalasi() throws Exception {
        authenticate(UserRole.ADMIN);
        UUID disputeId = UUID.fromString("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(contains("SELECT reporter_id,partner_id"), eq(disputeId)))
            .thenReturn(List.of(Map.of("reporter_id", USER_ID, "partner_id", NEW_ID)));
        StrikeService strikes = mock(StrikeService.class);

        mvc(new DisputeController(jdbc, mock(BarterService.class), strikes))
            .perform(post("/api/disputes/admin/{id}/resolve", disputeId)
                .contentType("application/json")
                .content("{\"resolution\":\"Pelanggaran telah ditinjau\",\"addStrikeToPartner\":true,\"removeStrikeFromReporter\":false}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RESOLVED"));

        verify(strikes).addStrike(NEW_ID);
    }

    @Test
    void targetBelajarMengembalikanDaftarMilikBarter() throws Exception {
        authenticate(UserRole.STUDENT);
        BarterService barters = mock(BarterService.class);
        when(barters.viewFor(USER_ID, BARTER_ID)).thenReturn(mock(BarterRequest.class));
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(BARTER_ID))).thenReturn(List.of(Map.of("id", NEW_ID, "description", "Belajar API")));

        mvc(new LearningGoalController(jdbc, barters, mock(NotificationService.class)))
            .perform(get("/api/barter/{id}/goals", BARTER_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].description").value("Belajar API"));
    }

    @Test
    void kebutuhanBelajarBaruMeneruskanDataPengguna() throws Exception {
        authenticate(UserRole.STUDENT);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("INSERT INTO learning_needs"), eq(UUID.class), eq(USER_ID), eq("Kalkulus"),
            eq("BEGINNER"), isNull(), eq("Belajar limit"))).thenReturn(NEW_ID);

        mvc(new LearningNeedController(jdbc)).perform(post("/api/learning-needs")
                .contentType("application/json").content("{\"topic\":\"Kalkulus\",\"details\":\"Belajar limit\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(NEW_ID.toString()))
            .andExpect(jsonPath("$.status").value("OPEN"));
    }

    @Test
    void umpanBalikAplikasiMenyimpanPesanPengguna() throws Exception {
        authenticate(UserRole.STUDENT);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForMap(contains("INSERT INTO app_feedback"), eq(USER_ID), eq("Aplikasi mudah digunakan")))
            .thenReturn(Map.of("id", NEW_ID, "createdAt", "2026-01-01T00:00:00Z"));

        mvc(new AppFeedbackController(jdbc)).perform(post("/api/feedback")
                .contentType("application/json").content("{\"message\":\"Aplikasi mudah digunakan\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(NEW_ID.toString()));
    }

    @Test
    void daftarKelompokBelajarTersediaUntukPenggunaLogin() throws Exception {
        authenticate(UserRole.STUDENT);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(List.of());
        mvc(new StudyGroupController(jdbc, mock(ChatRoomService.class))).perform(get("/api/groups"))
            .andExpect(status().isOk()).andExpect(content().json("[]"));
        verify(jdbc).queryForList(anyString(), any(Object[].class));
    }

    @Test
    void endpointJadwalKelompokMelindungiKelompokYangTidakAda() throws Exception {
        authenticate(UserRole.STUDENT);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        mvc(new StudyGroupSessionController(jdbc, mock(NotificationService.class)))
            .perform(get("/api/groups/{id}/sessions", GROUP_ID))
            .andExpect(status().isNotFound());
    }
}
