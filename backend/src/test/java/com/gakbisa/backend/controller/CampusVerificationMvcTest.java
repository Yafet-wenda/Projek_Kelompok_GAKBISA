package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.MailProperties;
import com.gakbisa.backend.domain.UserRole;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;
import java.util.UUID;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class CampusVerificationMvcTest extends ControllerMvcTestSupport {
    private static final UUID REQUEST_ID = UUID.fromString("ffffffff-ffff-4fff-8fff-ffffffffffff");
    @AfterEach void cleanup() { clearAuthentication(); }

    private CampusVerificationController controller(JdbcTemplate jdbc, String apiKey) {
        return new CampusVerificationController(jdbc, "ac.id,edu.ac.id",
            new MailProperties(apiKey, "GAKBISA <onboarding@example.edu>", "https://mail.example.test/emails"));
    }

    @Test
    void domainDiLuarDaftarDitolakSebelumMengaksesDatabase() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        mvc(controller(jdbc, "test-key")).perform(post("/api/me/campus-verification")
                .contentType("application/json").content("{\"campusEmail\":\"user@gmail.com\"}"))
            .andExpect(status().isBadRequest());
        verifyNoInteractions(jdbc);
    }

    @Test
    void permintaanVerifikasiDitolakJikaMailKeyKosong() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        mvc(controller(jdbc, "")).perform(post("/api/me/campus-verification")
                .contentType("application/json").content("{\"campusEmail\":\"user@kampus.ac.id\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.containsString("belum aktif")));
        verifyNoInteractions(jdbc);
    }

    @Test
    void otpSalahAtauKedaluwarsaMengembalikan400() throws Exception {
        authenticate(UserRole.STUDENT);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<UUID>>any(),
            org.mockito.ArgumentMatchers.<Object[]>any())).thenReturn(List.of());
        mvc(controller(jdbc, "mail-test-key")).perform(post("/api/me/campus-verification/confirm")
                .contentType("application/json").content("{\"code\":\"123456\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.containsString("kedaluwarsa")));
    }

    @Test
    void otpValidMengaktifkanVerifikasiKampus() throws Exception {
        authenticate(UserRole.STUDENT);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        doReturn(List.of(REQUEST_ID)).when(jdbc).query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<UUID>>any(),
            eq(USER_ID), anyString());
        when(jdbc.update(anyString(), eq(REQUEST_ID))).thenReturn(1);
        when(jdbc.update(anyString(), eq(USER_ID))).thenReturn(1);
        mvc(controller(jdbc, "mail-test-key")).perform(post("/api/me/campus-verification/confirm")
                .contentType("application/json").content("{\"code\":\"123456\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.verified").value(true))
            .andExpect(jsonPath("$.status").value("APPROVED"));
        verify(jdbc, times(2)).update(anyString(), any(UUID.class));
    }
}
