package com.gakbisa.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.UUID;

/**
 * Pengiriman email transaksional. Bila SMTP belum dikonfigurasi (spring.mail.host kosong),
 * email ditulis ke berkas di gakbisa.mail.outbox-dir supaya alur reset/verifikasi tetap
 * bisa diuji tanpa server email. Isi berkas memuat tautan bertoken: jangan dibagikan.
 */
@Service
public class MailService {

    private static final Logger log = LoggerFactory.getLogger(MailService.class);
    private static final DateTimeFormatter STAMP =
        DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss").withZone(ZoneId.systemDefault());

    private final JavaMailSender sender;
    private final String from;
    private final Path outbox;

    public MailService(ObjectProvider<JavaMailSender> senders,
                       @Value("${gakbisa.mail.from:no-reply@gakbisa.test}") String from,
                       @Value("${gakbisa.mail.outbox-dir:target/dev-mail}") String outboxDir) {
        this.sender = senders.getIfAvailable();
        this.from = from;
        this.outbox = Path.of(outboxDir);
    }

    public boolean liveDelivery() {
        return sender != null;
    }

    public void send(String to, String subject, String body) {
        if (sender != null) {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(from);
            message.setTo(to);
            message.setSubject(subject);
            message.setText(body);
            sender.send(message);
            return;
        }
        writeToOutbox(to, subject, body);
    }

    private void writeToOutbox(String to, String subject, String body) {
        try {
            Files.createDirectories(outbox);
            String slug = (to == null ? "email" : to.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9@.-]", "_"))
                .replace("@", "-at-");
            Path file = outbox.resolve(STAMP.format(Instant.now()) + "-" + slug + "-"
                + UUID.randomUUID().toString().substring(0, 8) + ".txt");
            String content = "Dari    : " + from + "\n"
                + "Kepada  : " + to + "\n"
                + "Subjek  : " + subject + "\n\n"
                + body + "\n";
            Files.writeString(file, content, StandardCharsets.UTF_8,
                StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            log.info("SMTP belum dikonfigurasi: email disimpan di {} (mode pengembangan)", file.toAbsolutePath());
        } catch (IOException e) {
            throw new UncheckedIOException("Gagal menulis email ke folder outbox", e);
        }
    }
}