package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.domain.BarterRequest;
import com.gakbisa.backend.domain.BarterStatus;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.service.BarterAgreementService;
import com.gakbisa.backend.service.BarterService;
import com.gakbisa.backend.service.NotificationService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.UUID;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class BarterControllersMvcTest extends ControllerMvcTestSupport {
    private static final UUID BARTER_ID = UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    @AfterEach void cleanup() { clearAuthentication(); }

    @Test
    void inboxMengembalikanPermintaanUntukPenggunaLogin() throws Exception {
        authenticate(UserRole.STUDENT);
        BarterService service = mock(BarterService.class);
        when(service.inbox(USER_ID)).thenReturn(List.of());
        mvc(new BarterController(service, mock(BarterAgreementService.class))).perform(get("/api/barter/inbox"))
            .andExpect(status().isOk()).andExpect(content().json("[]"));
        verify(service).inbox(USER_ID);
    }

    @Test
    void aksiBarterNonPesertaMengembalikan403() throws Exception {
        authenticate(UserRole.STUDENT);
        BarterService service = mock(BarterService.class);
        when(service.respond(USER_ID, BARTER_ID, true)).thenThrow(new ForbiddenException("Barter ini bukan milik Anda"));
        mvc(new BarterController(service, mock(BarterAgreementService.class))).perform(post("/api/barter/{id}/respond", BARTER_ID)
                .contentType("application/json").content("{\"accept\":true}"))
            .andExpect(status().isForbidden());
    }

    @Test
    void penutupanBarterMenungguPersetujuanPihakPertamaLaluSelesaiPadaPihakKedua() throws Exception {
        UUID secondUser = UUID.fromString("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
        BarterRequest barter = mock(BarterRequest.class);
        var requester = user(UserRole.STUDENT);
        var target = user(UserRole.STUDENT);
        target.setId(secondUser);
        when(barter.getStatus()).thenReturn(BarterStatus.ACCEPTED);
        when(barter.getRequester()).thenReturn(requester);
        when(barter.getTargetUser()).thenReturn(target);
        BarterService barters = mock(BarterService.class);
        when(barters.viewFor(any(), eq(BARTER_ID))).thenReturn(barter);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("SELECT id"), eq(UUID.class), eq(BARTER_ID))).thenReturn(BARTER_ID);
        when(jdbc.update(contains("INSERT INTO barter_close_confirmations"), eq(BARTER_ID), any(UUID.class))).thenReturn(1, 1);
        when(jdbc.queryForObject(contains("SELECT count(*)"), eq(Integer.class), eq(BARTER_ID))).thenReturn(1, 2);
        NotificationService notifications = mock(NotificationService.class);
        BarterCompletionController controller = new BarterCompletionController(jdbc, barters, notifications);

        authenticate(UserRole.STUDENT);
        mvc(controller).perform(post("/api/barter/{id}/close", BARTER_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ACCEPTED"))
            .andExpect(jsonPath("$.confirmations").value(1));
        clearAuthentication();
        authenticate(UserRole.STUDENT);
        // Simulasikan pihak kedua dengan identitas principal berbeda.
        var second = user(UserRole.STUDENT); second.setId(secondUser);
        var details = new com.gakbisa.backend.security.GakbisaUserDetails(second);
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
            new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(details, "test", details.getAuthorities()));
        mvc(controller).perform(post("/api/barter/{id}/close", BARTER_ID))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("COMPLETED"))
            .andExpect(jsonPath("$.confirmations").value(2));
        verify(barters).complete(BARTER_ID);
        verify(notifications, times(3)).push(any(), anyString(), anyString(), anyString());
    }
}
