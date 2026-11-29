package com.gakbisa.backend.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.net.URI;
import java.util.regex.Pattern;

/** Konfigurasi HTTP mail provider untuk kode verifikasi kampus; rahasia hanya dipakai server. */
@ConfigurationProperties(prefix = "gakbisa.mail")
public record MailProperties(String apiKey, String from, String apiUrl) {
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$");

    /** Memeriksa kelengkapan format konfigurasi tanpa menghubungi provider atau menampilkan key. */
    public boolean configured() {
        if (apiKey == null || apiKey.isBlank() || from == null || apiUrl == null) return false;
        String address = from.trim();
        int open = address.lastIndexOf('<');
        int close = address.lastIndexOf('>');
        if (open >= 0 && close > open) address = address.substring(open + 1, close).trim();
        if (!EMAIL.matcher(address).matches()) return false;
        try {
            URI uri = URI.create(apiUrl.trim());
            return uri.isAbsolute() && uri.getHost() != null
                && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    @Override
    public String toString() {
        return "MailProperties[configured=" + configured() + "]";
    }
}
