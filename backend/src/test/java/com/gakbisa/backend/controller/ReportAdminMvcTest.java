package com.gakbisa.backend.controller;

import com.gakbisa.backend.domain.Report;
import com.gakbisa.backend.domain.ReportStatus;
import com.gakbisa.backend.domain.ReportTargetType;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.service.AdminService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
}
