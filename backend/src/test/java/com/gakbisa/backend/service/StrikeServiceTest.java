package com.gakbisa.backend.service;

import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class StrikeServiceTest {
    private static final UUID USER_ID = UUID.randomUUID();

    @Test
    void ambangStrikeKeduaMengirimTinjauanKepadaAdminAktif() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UserRepository users = mock(UserRepository.class);
        NotificationService notifications = mock(NotificationService.class);
        User target = user(USER_ID, UserRole.STUDENT, "Mahasiswa");
        User activeAdmin = user(UUID.randomUUID(), UserRole.ADMIN, "Admin Aktif");
        when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(USER_ID))).thenReturn(2);
        when(users.findById(USER_ID)).thenReturn(Optional.of(target));
        when(users.findByRoleAndStatus(UserRole.ADMIN, AccountStatus.ACTIVE)).thenReturn(List.of(activeAdmin));

        int count = new StrikeService(jdbc, users, notifications).addStrike(USER_ID);

        assertEquals(2, count);
        verify(notifications).push(activeAdmin, NotificationService.TYPE_MODERATION,
            "Tinjauan strike berulang", "Mahasiswa telah mencapai 2 strike. Tinjau catatan pengguna di panel admin.");
    }

    @Test
    void strikeDiAtasAmbangTidakMengirimNotifikasiBerulang() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UserRepository users = mock(UserRepository.class);
        NotificationService notifications = mock(NotificationService.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(USER_ID))).thenReturn(3);

        int count = new StrikeService(jdbc, users, notifications).addStrike(USER_ID);

        assertEquals(3, count);
        verifyNoInteractions(users, notifications);
    }

    private static User user(UUID id, UserRole role, String name) {
        User user = new User();
        user.setId(id);
        user.setRole(role);
        user.setStatus(AccountStatus.ACTIVE);
        user.setFullName(name);
        return user;
    }
}
