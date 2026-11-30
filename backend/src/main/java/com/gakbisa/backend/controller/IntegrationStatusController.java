package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.MailProperties;
import com.gakbisa.backend.config.StorageProperties;
import com.gakbisa.backend.service.JitsiMeetingService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.util.unit.DataSize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;

/** Mengirim ringkasan kesiapan layanan tanpa pernah mengembalikan kredensial atau path private key. */
@RestController
@RequestMapping("/api/admin/integrations")
@PreAuthorize("hasRole('ADMIN')")
public class IntegrationStatusController {
    private static final long MAX_PORTFOLIO_BYTES = 10L * 1024 * 1024;
    private static final long GCM_TAG_BYTES = 16L;
    private static final Set<String> EXPECTED_MIME_TYPES = Set.of(
        "image/jpeg", "image/png", "image/webp", "application/pdf");

    public record ServiceStatus(boolean configured, String status) {}
    public record UploadStatus(boolean configured, long maxFileSizeBytes,
                               long multipartMaxFileSizeBytes, long multipartMaxRequestSizeBytes,
                               String status) {}
    public record Status(ServiceStatus supabaseStorage, ServiceStatus campusEmail,
                         ServiceStatus jaas, ServiceStatus cors, UploadStatus multipartUpload) {}

    private final StorageProperties storage;
    private final MailProperties mail;
    private final JitsiMeetingService jitsi;
    private final String allowedDomains;
    private final String corsAllowedOrigins;
    private final long multipartMaxFileSizeBytes;
    private final long multipartMaxRequestSizeBytes;

    public IntegrationStatusController(StorageProperties storage, MailProperties mail, JitsiMeetingService jitsi,
        @Value("${gakbisa.verification.allowed-domains:ac.id}") String allowedDomains,
        @Value("${gakbisa.security.cors-allowed-origins:}") String corsAllowedOrigins,
        @Value("${spring.servlet.multipart.max-file-size:11MB}") String multipartMaxFileSize,
        @Value("${spring.servlet.multipart.max-request-size:11MB}") String multipartMaxRequestSize) {
        this.storage = storage;
        this.mail = mail;
        this.jitsi = jitsi;
        this.allowedDomains = allowedDomains;
        this.corsAllowedOrigins = corsAllowedOrigins;
        this.multipartMaxFileSizeBytes = parseDataSize(multipartMaxFileSize);
        this.multipartMaxRequestSizeBytes = parseDataSize(multipartMaxRequestSize);
    }

    @GetMapping("/status")
    public Status status() {
        boolean storageReady = storage.configured() && hasHttpHost(storage.baseUrl())
            && storage.bucket() != null && !storage.bucket().isBlank();
        boolean mailReady = mail.configured() && hasEntries(allowedDomains);
        boolean jaasReady = jitsi.jaasReady();
        int originCount = entries(corsAllowedOrigins);
        boolean corsReady = originCount > 0;

        Set<String> configuredMimeTypes = storage.allowedMimeTypes() == null ? Set.of()
            : storage.allowedMimeTypes().stream().map(value -> value.trim().toLowerCase(Locale.ROOT))
                .filter(value -> !value.isBlank()).collect(java.util.stream.Collectors.toUnmodifiableSet());
        boolean uploadLimitsAligned = storage.maxFileSizeBytes() == MAX_PORTFOLIO_BYTES
            && multipartMaxFileSizeBytes >= MAX_PORTFOLIO_BYTES + GCM_TAG_BYTES
            && multipartMaxRequestSizeBytes >= MAX_PORTFOLIO_BYTES + GCM_TAG_BYTES;
        boolean uploadReady = uploadLimitsAligned && configuredMimeTypes.equals(EXPECTED_MIME_TYPES);
        UploadStatus upload = new UploadStatus(uploadReady, storage.maxFileSizeBytes(),
            multipartMaxFileSizeBytes, multipartMaxRequestSizeBytes,
            uploadReady ? "ALIGNED" : "CHECK_LIMITS_OR_MIME_TYPES");

        return new Status(
            serviceStatus(storageReady, "CONFIGURED", "NEEDS_CONFIGURATION"),
            serviceStatus(mailReady, "CONFIGURED", "EMAIL_DISABLED"),
            serviceStatus(jaasReady, "READY", "PUBLIC_JITSI_FALLBACK"),
            new ServiceStatus(corsReady, corsReady ? "CONFIGURED_" + originCount + "_ORIGINS" : "NEEDS_CONFIGURATION"),
            upload);
    }

    private static ServiceStatus serviceStatus(boolean configured, String ready, String notReady) {
        return new ServiceStatus(configured, configured ? ready : notReady);
    }

    private static int entries(String value) {
        if (value == null || value.isBlank()) return 0;
        return (int) Arrays.stream(value.split(",")).map(String::trim).filter(item -> !item.isBlank()).count();
    }

    private static boolean hasEntries(String value) { return entries(value) > 0; }

    private static boolean hasHttpHost(String value) {
        try {
            URI uri = URI.create(value == null ? "" : value.trim());
            return uri.getHost() != null && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static long parseDataSize(String value) {
        try { return DataSize.parse(value).toBytes(); }
        catch (RuntimeException e) { return -1; }
    }
}
