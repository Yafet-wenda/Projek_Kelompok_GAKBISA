package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.*;
import com.gakbisa.backend.dto.SessionCreateRequest;
import com.gakbisa.backend.repository.BarterRequestRepository;
import com.gakbisa.backend.repository.LearningSessionRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** Skenario uji §8.2 no.7 & no.8: sesi ditolak sebelum diterima; akses khusus peserta. */
class SessionServiceTest {

    private LearningSessionRepository sessions;
    private BarterRequestRepository barter;
    private NotificationService notifications;
    private SessionService service;

    private User requester;
    private User target;
    private BarterRequest accepted;
    private BarterRequest pending;

    @BeforeEach
    void setup() {
        sessions = mock(LearningSessionRepository.class);
        barter = mock(BarterRequestRepository.class);
        notifications = mock(NotificationService.class);
        service = new SessionService(sessions, barter, notifications);

        requester = user("Rina");
        target = user("Tono");

        accepted = barterOf(BarterStatus.ACCEPTED);
        pending = barterOf(BarterStatus.PENDING);
        when(sessions.save(any(LearningSession.class))).thenAnswer(inv -> {
            LearningSession s = inv.getArgument(0);
            if (s.getId() == null) s.setId(UUID.randomUUID());
            return s;
        });
    }

    private BarterRequest barterOf(BarterStatus status) {
        BarterRequest b = new BarterRequest();
        b.setId(UUID.randomUUID());
        b.setRequester(requester);
        b.setTargetUser(target);
        b.setStatus(status);
        UserSkill wanted = new UserSkill();
        wanted.setSkill(skill("Java"));
        b.setWantedUserSkill(wanted);
        return b;
    }

    @Test
    void sesiDitolakSaatBarterBelumditerima() {
        when(barter.findById(pending.getId())).thenReturn(Optional.of(pending));

        var req = new SessionCreateRequest(pending.getId(), Instant.now().plus(1, ChronoUnit.DAYS), 60, null);
        var ex = assertThrows(ValidationException.class, () -> service.schedule(requester.getId(), req));
        assertTrue(ex.getMessage().contains("ACCEPTED"));
        verify(sessions, never()).save(any());
    }

    @Test
    void sesiDitolakUntukBukanPeserta() {
        when(barter.findById(accepted.getId())).thenReturn(Optional.of(accepted));

        var req = new SessionCreateRequest(accepted.getId(), Instant.now().plus(1, ChronoUnit.DAYS), 60, null);
        assertThrows(ForbiddenException.class, () -> service.schedule(user("Orang asing").getId(), req));
    }

    @Test
    void jadwalAwalHarusDisetujuiPartnerSebelumSesiDapatDimulai() {
        LearningSession s = sessionOf(accepted, SessionStatus.SCHEDULED);
        s.setScheduleConfirmed(false);
        s.setScheduleProposedBy(requester);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));

        LearningSession updated = service.confirmInitialSchedule(target.getId(), s.getId(), true);

        assertTrue(updated.isScheduleConfirmed());
        assertEquals(SessionStatus.SCHEDULED, updated.getStatus());
        verify(notifications).push(eq(requester), anyString(), eq("Jadwal sesi diterima"), anyString());
    }

    @Test
    void sesiBelumDapatDiselesaikanSebelumJadwalDisetujui() {
        LearningSession s = sessionOf(accepted, SessionStatus.SCHEDULED);
        s.setScheduleConfirmed(false);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));

        assertThrows(ValidationException.class,
            () -> service.setStatus(requester.getId(), s.getId(), SessionStatus.COMPLETED));

        verify(sessions, never()).save(any(LearningSession.class));
    }

    @Test
    void ruangJitsiAcakDanUnik() {
        when(barter.findById(accepted.getId())).thenReturn(Optional.of(accepted));

        var req = new SessionCreateRequest(accepted.getId(), Instant.now().plus(1, ChronoUnit.DAYS), 60, null);
        LearningSession s1 = service.schedule(requester.getId(), req);
        LearningSession s2 = service.schedule(requester.getId(), req);

        assertTrue(s1.getMeetingRoom().startsWith("gakbisa-"));
        assertNotEquals(s1.getMeetingRoom(), s2.getMeetingRoom(), "room id tidak boleh dapat ditebak/duplikat");
        assertTrue(s1.getMeetingUrl().contains(s1.getMeetingRoom()));
    }

    @Test
    void semuaSesiSelesaiBelumOtomatisMenyelesaikanBarter() {
        LearningSession s = sessionOf(accepted, SessionStatus.ONGOING);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(sessions.findByBarterRequestId(accepted.getId())).thenReturn(List.of(s));

        service.setStatus(requester.getId(), s.getId(), SessionStatus.COMPLETED);

        assertEquals(BarterStatus.ACCEPTED, accepted.getStatus());
        verify(barter, never()).save(any());
    }

    @Test
    void sesiLanjutanTetapDapatDiusulkanSetelahBatasSesiAwalTercapai() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        service.setJdbcTemplate(jdbc);
        LearningSession previous = sessionOf(accepted, SessionStatus.COMPLETED);
        Instant scheduledAt = Instant.now().plus(2, ChronoUnit.DAYS);
        when(sessions.findById(previous.getId())).thenReturn(Optional.of(previous));
        when(barter.findById(accepted.getId())).thenReturn(Optional.of(accepted));
        when(jdbc.queryForObject(contains("learning_goals"), eq(Integer.class), eq(accepted.getId())))
            .thenReturn(1);
        when(jdbc.queryForObject(contains("session_feedback"), eq(Integer.class), eq(previous.getId())))
            .thenReturn(0);
        when(jdbc.queryForObject(contains("FOR UPDATE"), eq(UUID.class), eq(accepted.getId())))
            .thenReturn(accepted.getId());
        doReturn(new Object[] {60, 1, true}).when(jdbc).query(contains("SELECT duration_minutes, session_count"),
            org.mockito.ArgumentMatchers.<ResultSetExtractor<Object[]>>any(), eq(accepted.getId()));

        LearningSession followup = service.scheduleFollowup(requester.getId(), previous.getId(), scheduledAt, 60);

        assertEquals(previous, followup.getFollowupOf());
        assertEquals(SessionStatus.SCHEDULED, followup.getStatus());
        assertEquals(scheduledAt, followup.getScheduledAt());
        verify(jdbc, never()).queryForObject(contains("SELECT count(*) FROM learning_sessions"),
            eq(Integer.class), eq(accepted.getId()));
    }

    @Test
    void barterTetapTerbukaBilaMasihAdaSesiBelumSelesai() {
        LearningSession s = sessionOf(accepted, SessionStatus.ONGOING);
        LearningSession lain = sessionOf(accepted, SessionStatus.SCHEDULED);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(sessions.findByBarterRequestId(accepted.getId())).thenReturn(List.of(s, lain));

        service.setStatus(requester.getId(), s.getId(), SessionStatus.COMPLETED);

        assertEquals(BarterStatus.ACCEPTED, accepted.getStatus());
        verify(barter, never()).save(any());
    }

    @Test
    void confirmRescheduleMenerapkanJadwalBaruDanMembersihkanProposal() {
        LearningSession s = sessionOf(accepted, SessionStatus.PENDING_RESCHEDULE);
        Instant proposedTime = Instant.now().plus(3, ChronoUnit.DAYS);
        s.setRescheduleProposedBy(requester);
        s.setRescheduleProposedAt(Instant.now());
        s.setRescheduleProposedTime(proposedTime);
        s.setRescheduleProposedDuration(90);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));

        LearningSession updated = service.confirmReschedule(target.getId(), s.getId());

        assertEquals(SessionStatus.SCHEDULED, updated.getStatus());
        assertEquals(proposedTime, updated.getScheduledAt());
        assertEquals(90, updated.getDurationMinutes());
        assertNull(updated.getRescheduleProposedBy());
        assertNull(updated.getRescheduleProposedAt());
        assertNull(updated.getRescheduleProposedTime());
        assertNull(updated.getRescheduleProposedDuration());
        verify(sessions).save(s);
        verify(notifications).push(eq(requester), anyString(), eq("Jadwal baru diterima"), anyString());
    }

    @Test
    void rejectRescheduleMempertahankanJadwalLamaDanMembersihkanProposal() {
        LearningSession s = sessionOf(accepted, SessionStatus.PENDING_RESCHEDULE);
        Instant originalTime = s.getScheduledAt();
        Instant proposedTime = Instant.now().plus(4, ChronoUnit.DAYS);
        s.setRescheduleProposedBy(requester);
        s.setRescheduleProposedAt(Instant.now());
        s.setRescheduleProposedTime(proposedTime);
        s.setRescheduleProposedDuration(120);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));

        LearningSession updated = service.rejectReschedule(target.getId(), s.getId());

        assertEquals(SessionStatus.SCHEDULED, updated.getStatus());
        assertEquals(originalTime, updated.getScheduledAt());
        assertEquals(60, updated.getDurationMinutes());
        assertNull(updated.getRescheduleProposedBy());
        assertNull(updated.getRescheduleProposedAt());
        assertNull(updated.getRescheduleProposedTime());
        assertNull(updated.getRescheduleProposedDuration());
        verify(sessions).save(s);
        verify(notifications).push(eq(requester), anyString(), eq("Usulan jadwal ditolak"), anyString());
    }

    private LearningSession sessionOf(BarterRequest b, SessionStatus status) {
        LearningSession s = new LearningSession();
        s.setId(UUID.randomUUID());
        s.setBarterRequest(b);
        s.setStatus(status);
        s.setScheduledAt(Instant.now());
        s.setDurationMinutes(60);
        s.setScheduleConfirmed(true);
        s.setMeetingProvider(MeetingProvider.JITSI);
        s.setMeetingRoom("gakbisa-x");
        return s;
    }

    private static User user(String name) {
        User u = new User();
        u.setId(UUID.randomUUID());
        u.setFullName(name);
        u.setEmail(name.toLowerCase().replace(" ", "") + "@gakbisa.test");
        u.setPasswordHash("x");
        u.setRole(UserRole.STUDENT);
        u.setStatus(AccountStatus.ACTIVE);
        return u;
    }

    private static Skill skill(String name) {
        Skill s = new Skill();
        s.setId(UUID.randomUUID());
        s.setName(name);
        return s;
    }
}
