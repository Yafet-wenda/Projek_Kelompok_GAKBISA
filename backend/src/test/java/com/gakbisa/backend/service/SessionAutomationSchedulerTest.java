package com.gakbisa.backend.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;
import java.util.UUID;
import java.sql.Timestamp;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SessionAutomationSchedulerTest {
    @Test
    void prosesNoShowMemakaiStrikeServiceUntukPesertaYangTidakCheckIn() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        NotificationService notifications = mock(NotificationService.class);
        StrikeService strikes = mock(StrikeService.class);
        UUID sessionId = UUID.randomUUID();
        UUID absent = UUID.randomUUID();
        UUID present = UUID.randomUUID();
        doReturn(List.of(sessionId)).when(jdbc).query(contains("no_show_processed=FALSE"),
            org.mockito.ArgumentMatchers.<RowMapper<UUID>>any(), any(Timestamp.class));
        doReturn(List.of(absent, present)).when(jdbc).query(contains("UNION SELECT target_user_id"),
            org.mockito.ArgumentMatchers.<RowMapper<UUID>>any(), eq(sessionId), eq(sessionId));
        doReturn(List.of(present)).when(jdbc).query(contains("FROM session_attendance"),
            org.mockito.ArgumentMatchers.<RowMapper<UUID>>any(), eq(sessionId));

        new SessionAutomationScheduler(jdbc, notifications, strikes).sendRemindersAndProcessNoShows();

        verify(strikes).addStrike(absent);
        verify(notifications).pushToUserId(absent, "MODERATION", "Ketidakhadiran dicatat",
            "Partner mengonfirmasi kehadiran, sementara kamu tidak melakukan check-in. Strike ditambahkan; ajukan sengketa jika pencatatan keliru.");
    }
}
