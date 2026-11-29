package com.gakbisa.backend.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class MailPropertiesTest {
    @Test
    void hanyaMenandaiTerkonfigurasiJikaKeyPengirimDanUrlValid() {
        assertFalse(new MailProperties("", "GAKBISA <onboarding@resend.dev>", "https://api.resend.com/emails").configured());
        assertFalse(new MailProperties("mail-secret", "bukan-email", "https://api.resend.com/emails").configured());
        assertTrue(new MailProperties("mail-secret", "GAKBISA <onboarding@resend.dev>", "https://api.resend.com/emails").configured());
        assertFalse(new MailProperties("mail-secret", "GAKBISA <onboarding@resend.dev>", "bukan-url").configured());
    }

    @Test
    void representasiLogTidakMenampilkanKey() {
        MailProperties properties = new MailProperties("sensitive-mail-key", "GAKBISA <onboarding@resend.dev>", "https://api.resend.com/emails");
        assertFalse(properties.toString().contains("sensitive-mail-key"));
    }
}
