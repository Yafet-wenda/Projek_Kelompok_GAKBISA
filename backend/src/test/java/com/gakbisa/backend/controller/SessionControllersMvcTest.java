package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.domain.BarterRequest;
import com.gakbisa.backend.domain.LearningSession;
import com.gakbisa.backend.domain.MeetingProvider;
import com.gakbisa.backend.domain.SessionStatus;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.service.SessionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.UUID;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class SessionControllersMvcTest extends ControllerMvcTestSupport {
    private static final UUID SESSION_ID = UUID.fromString("cccccccc-cccc-4ccc-8ccc-cccccccccccc");
    @AfterEach void cleanup() { clearAuthentication(); }

    private LearningSession session(SessionStatus status) {
        LearningSession session = mock(LearningSession.class);
        when(session.getId()).thenReturn(SESSION_ID);
        when(session.getScheduledAt()).thenReturn(Instant.now().minusSeconds(3600));
        when(session.getDurationMinutes()).thenReturn(60);
        when(session.getMeetingProvider()).thenReturn(MeetingProvider.JITSI);
        when(session.getStatus()).thenReturn(status);
        BarterRequest barter = mock(BarterRequest.class);
        var requester = user(UserRole.STUDENT);
        var target = user(UserRole.STUDENT);
        target.setId(UUID.fromString("dddddddd-dddd-4ddd-8ddd-dddddddddddd"));
        when(barter.getId()).thenReturn(UUID.fromString("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"));
        when(barter.getRequester()).thenReturn(requester);
        when(barter.getTargetUser()).thenReturn(target);
        when(session.getBarterRequest()).thenReturn(barter);
        when(session.isScheduleConfirmed()).thenReturn(true);
        when(session.isNoShowProcessed()).thenReturn(false);
        return session;
    }

    @Test
    void daftarSesiMemanggilServiceDenganIdentitasLogin() throws Exception {
        authenticate(UserRole.STUDENT);
        SessionService sessions = mock(SessionService.class);
        when(sessions.forUser(USER_ID)).thenReturn(java.util.List.of());
        mvc(new SessionController(sessions)).perform(get("/api/sessions"))
            .andExpect(status().isOk()).andExpect(content().json("[]"));
        verify(sessions).forUser(USER_ID);
    }

    @Test
    void konfirmasiDanPenolakanRescheduleMeneruskanIdPengguna() throws Exception {
        authenticate(UserRole.STUDENT);
        SessionService sessions = mock(SessionService.class);
        LearningSession confirmed = session(SessionStatus.SCHEDULED);
        LearningSession rejected = session(SessionStatus.SCHEDULED);
        when(sessions.confirmReschedule(USER_ID, SESSION_ID)).thenReturn(confirmed);
        when(sessions.rejectReschedule(USER_ID, SESSION_ID)).thenReturn(rejected);
        var mvc = mvc(new SessionController(sessions));
        mvc.perform(post("/api/sessions/{id}/reschedule/confirm", SESSION_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("SCHEDULED"));
        mvc.perform(post("/api/sessions/{id}/reschedule/reject", SESSION_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("SCHEDULED"));
        verify(sessions).confirmReschedule(USER_ID, SESSION_ID);
        verify(sessions).rejectReschedule(USER_ID, SESSION_ID);
    }

    @Test
    void nonPesertaTidakDapatKonfirmasiReschedule() throws Exception {
        authenticate(UserRole.STUDENT);
        SessionService sessions = mock(SessionService.class);
        when(sessions.confirmReschedule(USER_ID, SESSION_ID)).thenThrow(new ForbiddenException("Sesi ini bukan milik Anda"));
        mvc(new SessionController(sessions)).perform(post("/api/sessions/{id}/reschedule/confirm", SESSION_ID))
            .andExpect(status().isForbidden());
    }

    @Test
    void konfirmasiKehadiranBerhasilUntukSesiAktif() throws Exception {
        authenticate(UserRole.STUDENT);
        SessionService sessions = mock(SessionService.class);
        LearningSession ongoing = session(SessionStatus.ONGOING);
        when(sessions.viewFor(USER_ID, SESSION_ID)).thenReturn(ongoing);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.update(contains("INSERT INTO session_attendance"), eq(SESSION_ID), eq(USER_ID))).thenReturn(1);
        mvc(new SessionAttendanceController(jdbc, sessions)).perform(post("/api/sessions/{id}/attendance", SESSION_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.attended").value(true));
    }

    @Test
    void umpanBalikSesiTersimpanSetelahSesiSelesai() throws Exception {
        authenticate(UserRole.STUDENT);
        SessionService sessions = mock(SessionService.class);
        LearningSession completed = session(SessionStatus.COMPLETED);
        when(sessions.viewFor(USER_ID, SESSION_ID)).thenReturn(completed);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("SELECT count(*)"), eq(Integer.class), eq(SESSION_ID), eq(USER_ID))).thenReturn(0);
        when(jdbc.update(contains("INSERT INTO session_feedback"), eq(SESSION_ID), eq(USER_ID), eq("Paham Java"), eq(""), eq(true))).thenReturn(1);
        mvc(new SessionFeedbackController(jdbc, sessions)).perform(post("/api/sessions/{id}/feedback", SESSION_ID)
                .contentType("application/json").content("{\"achieved\":\"Paham Java\",\"remaining\":\"\",\"needsFollowup\":true}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.saved").value(true));
    }

    @Test
    void umpanBalikTidakDapatDikirimUntukSesiBelumSelesai() throws Exception {
        authenticate(UserRole.STUDENT);
        SessionService sessions = mock(SessionService.class);
        LearningSession ongoing = session(SessionStatus.ONGOING);
        when(sessions.viewFor(USER_ID, SESSION_ID)).thenReturn(ongoing);
        mvc(new SessionFeedbackController(mock(JdbcTemplate.class), sessions)).perform(post("/api/sessions/{id}/feedback", SESSION_ID)
                .contentType("application/json").content("{\"achieved\":\"Paham Java\",\"needsFollowup\":false}"))
            .andExpect(status().isBadRequest());
    }
}
