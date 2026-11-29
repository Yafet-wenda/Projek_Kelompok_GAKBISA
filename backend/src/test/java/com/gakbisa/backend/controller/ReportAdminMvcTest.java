package com.gakbisa.backend.controller;

import com.gakbisa.backend.domain.Report;
import com.gakbisa.backend.domain.ReportStatus;
import com.gakbisa.backend.domain.ReportTargetType;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.service.AdminService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.UUID;
import java.time.Instant;
import java.util.List;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ReportAdminMvcTest extends ControllerMvcTestSupport {
    @AfterEach void cleanup() { clearAuthentication(); }

    @Test
    void penggunaDapatMengirimLaporanKonten() throws Exception {
        authenticate(UserRole.STUDENT);
        UUID targetId = UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
        UUID reportId = UUID.fromString("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
        Report report = new Report();
        report.setId(reportId);
        report.setTargetType(ReportTargetType.USER);
        report.setTargetId(targetId);
        report.setReason("Konten tidak pantas");
        report.setStatus(ReportStatus.OPEN);
        AdminService admin = mock(AdminService.class);
        when(admin.createReport(USER_ID, ReportTargetType.USER, targetId, "Konten tidak pantas")).thenReturn(report);

        mvc(new ReportAdminController(admin)).perform(post("/api/reports")
                .contentType("application/json").content("{\"targetType\":\"USER\",\"targetId\":\"" + targetId + "\",\"reason\":\"Konten tidak pantas\"}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.id").value(reportId.toString()))
            .andExpect(jsonPath("$.status").value("OPEN"));
    }

    @Test
    void daftarLaporanTanpaFilterMenampilkanOpenDanReviewing() throws Exception {
        authenticate(UserRole.ADMIN);
        Report report = report(ReportStatus.REVIEWING);
        AdminService admin = mock(AdminService.class);
        when(admin.pendingReports(500)).thenReturn(List.of(report));

        mvc(new ReportAdminController(admin)).perform(get("/api/admin/reports"))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("REVIEWING"));

        verify(admin).pendingReports(500);
        verify(admin, never()).reportsByStatus(any());
    }

    @Test
    void filterLaporanReviewingMemanggilDaftarStatusTertentu() throws Exception {
        authenticate(UserRole.ADMIN);
        AdminService admin = mock(AdminService.class);
        when(admin.reportsByStatus(ReportStatus.REVIEWING)).thenReturn(List.of(report(ReportStatus.REVIEWING)));

        mvc(new ReportAdminController(admin)).perform(get("/api/admin/reports").param("status", "REVIEWING"))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("REVIEWING"));

        verify(admin).reportsByStatus(ReportStatus.REVIEWING);
    }

    @Test
    void adminDapatMenyesuaikanStrikeMelaluiEndpointPatch() throws Exception {
        authenticate(UserRole.ADMIN);
        UUID targetId = UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
        var target = user(UserRole.STUDENT);
        target.setId(targetId);
        target.setStrikeCount(0);
        AdminService admin = mock(AdminService.class);
        when(admin.adjustStrikes(USER_ID, targetId, 0, "Tinjauan menyatakan catatan keliru")).thenReturn(target);

        mvc(new ReportAdminController(admin)).perform(patch("/api/admin/users/{id}/strikes", targetId)
                .contentType("application/json")
                .content("{\"strikeCount\":0,\"note\":\"Tinjauan menyatakan catatan keliru\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(targetId.toString()))
            .andExpect(jsonPath("$.strikeCount").value(0));
    }

    private static Report report(ReportStatus status) {
        Report report = new Report();
        report.setId(UUID.fromString("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"));
        report.setTargetType(ReportTargetType.USER);
        report.setTargetId(UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"));
        report.setReason("Perlu diperiksa moderator");
        report.setStatus(status);
        report.setCreatedAt(Instant.parse("2026-11-29T00:00:00Z"));
        return report;
    }
}
