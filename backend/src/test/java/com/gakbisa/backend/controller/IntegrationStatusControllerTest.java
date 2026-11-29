package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.MailProperties;
import com.gakbisa.backend.config.StorageProperties;
import com.gakbisa.backend.service.JitsiMeetingService;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class IntegrationStatusControllerTest {
    private static final String STORAGE_SECRET = "storage-test-secret-never-return";
    private static final String MAIL_SECRET = "mail-test-secret-never-return";

    @Test
    void statusSiapTidakMemuatKredensialAtauPathPrivateKey() throws Exception {
        StorageProperties storage = new StorageProperties("https://project.supabase.co", STORAGE_SECRET,
            "portfolio-files", 10L * 1024 * 1024,
            List.of("image/jpeg", "image/png", "image/webp", "application/pdf"));
        MailProperties mail = new MailProperties(MAIL_SECRET, "GAKBISA <onboarding@example.edu>", "https://api.example.edu/emails");
        JitsiMeetingService jitsi = mock(JitsiMeetingService.class);
        when(jitsi.jaasReady()).thenReturn(true);
        IntegrationStatusController controller = new IntegrationStatusController(storage, mail, jitsi,
            "ac.id", "http://localhost:5173,http://localhost:3000,http://localhost:5500,http://127.0.0.1:5500",
            "11MB", "11MB");

        IntegrationStatusController.Status status = controller.status();
        String json = new ObjectMapper().writeValueAsString(status);

        assertTrue(status.supabaseStorage().configured());
        assertTrue(status.campusEmail().configured());
        assertTrue(status.jaas().configured());
        assertTrue(status.cors().configured());
        assertTrue(status.multipartUpload().configured());
        assertFalse(json.contains(STORAGE_SECRET));
        assertFalse(json.contains(MAIL_SECRET));
        assertFalse(json.contains("private-key-file"));
        assertFalse(storage.toString().contains(STORAGE_SECRET));
        assertFalse(mail.toString().contains(MAIL_SECRET));
    }

    @Test
    void uploadDitandaiTidakSelarasJikaBatasDanMimeBerbeda() {
        StorageProperties storage = new StorageProperties("https://project.supabase.co", STORAGE_SECRET,
            "portfolio-files", 50L * 1024 * 1024,
            List.of("image/jpeg", "image/png", "image/webp", "video/mp4", "application/pdf"));
        MailProperties mail = new MailProperties("", "GAKBISA <onboarding@resend.dev>", "https://api.resend.com/emails");
        JitsiMeetingService jitsi = mock(JitsiMeetingService.class);
        IntegrationStatusController controller = new IntegrationStatusController(storage, mail, jitsi,
            "ac.id", "http://localhost:5173", "11MB", "11MB");

        assertFalse(controller.status().multipartUpload().configured());
        assertFalse(controller.status().campusEmail().configured());
    }
}
