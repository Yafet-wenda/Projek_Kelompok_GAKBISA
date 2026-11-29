package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.AuthToken;
import com.gakbisa.backend.domain.AuthTokenPurpose;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.AuthTokenRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

/** Alur lupa sandi dan verifikasi email: token acak sekali pakai, disimpan sebagai hash SHA-256. */
@Service
public class AccountSecurityService {

    static final Duration RESET_TTL = Duration.ofMinutes(30);
    static final Duration VERIFY_TTL = Duration.ofHours(24);

    private final UserRepository users;
    private final AuthTokenRepository tokens;
    private final PasswordEncoder encoder;
    private final MailService mail;
    private final String baseUrl;
    private final SecureRandom random = new SecureRandom();

    public AccountSecurityService(UserRepository users, AuthTokenRepository tokens,
                                  PasswordEncoder encoder, MailService mail,
                                  @Value("${gakbisa.mail.base-url:http://localhost:8080}") String baseUrl) {
        this.users = users;
        this.tokens = tokens;
        this.encoder = encoder;
        this.mail = mail;
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
    }

    /** Selalu senyap terhadap keberadaan akun agar tidak bisa dipakai menebak email terdaftar. */
    @Transactional
    public void requestPasswordReset(String email) {
        if (email == null || email.isBlank()) return;
        User user = users.findByEmail(email.toLowerCase(Locale.ROOT).trim()).orElse(null);
        if (user == null || user.getStatus() != AccountStatus.ACTIVE) return;
        if (recentTokenExists(user, AuthTokenPurpose.PASSWORD_RESET)) return;

        String raw = issue(user, AuthTokenPurpose.PASSWORD_RESET, RESET_TTL);
        String link = baseUrl + "/reset-sandi?token=" + raw;
        mail.send(user.getEmail(), "Atur ulang kata sandi GAKBISA", """
            Halo %s,

            Kami menerima permintaan untuk mengatur ulang kata sandi akun GAKBISA-mu.
            Buka tautan berikut dalam 30 menit:

            %s

            Kalau kamu tidak meminta ini, abaikan email ini; kata sandimu tidak berubah.
            """.formatted(user.getFullName(), link));
    }

    @Transactional
    public void resetPassword(String rawToken, String newPassword) {
        if (newPassword == null || newPassword.length() < 8 || newPassword.length() > 72) {
            throw new ValidationException("Kata sandi baru harus 8-72 karakter.");
        }
        AuthToken token = consume(rawToken, AuthTokenPurpose.PASSWORD_RESET)
            .orElseThrow(() -> new ValidationException("Tautan atur ulang tidak valid atau sudah kedaluwarsa."));
        User user = token.getUser();
        if (user.getStatus() != AccountStatus.ACTIVE) {
            throw new ValidationException("Akun tidak aktif. Hubungi admin GAKBISA.");
        }
        user.setPasswordHash(encoder.encode(newPassword));
        users.save(user);
        tokens.deleteByUserIdAndPurpose(user.getId(), AuthTokenPurpose.PASSWORD_RESET);
    }

    @Transactional
    public void sendVerification(User user) {
        if (user.isEmailVerified() || user.getStatus() != AccountStatus.ACTIVE) return;
        if (recentTokenExists(user, AuthTokenPurpose.EMAIL_VERIFY)) return;

        String raw = issue(user, AuthTokenPurpose.EMAIL_VERIFY, VERIFY_TTL);
        String link = baseUrl + "/verifikasi-email?token=" + raw;
        mail.send(user.getEmail(), "Verifikasi email GAKBISA", """
            Halo %s,

            Satu langkah lagi: konfirmasi bahwa alamat email ini milikmu.
            Buka tautan berikut dalam 24 jam:

            %s

            Setelah terverifikasi, akunmu ditandai sebagai email tepercaya.
            """.formatted(user.getFullName(), link));
    }

    @Transactional
    public void resendVerification(UUID userId) {
        users.findById(userId)
            .filter(u -> u.getStatus() == AccountStatus.ACTIVE)
            .ifPresent(this::sendVerification);
    }

    @Transactional
    public boolean verifyEmail(String rawToken) {
        Optional<AuthToken> token = consume(rawToken, AuthTokenPurpose.EMAIL_VERIFY);
        if (token.isEmpty()) return false;
        User user = token.get().getUser();
        if (user.getStatus() != AccountStatus.ACTIVE) return false;
        if (!user.isEmailVerified()) {
            user.setEmailVerified(true);
            users.save(user);
        }
        return true;
    }

    private boolean recentTokenExists(User user, AuthTokenPurpose purpose) {
        return tokens.existsByUserAndPurposeAndUsedAtIsNullAndExpiresAtAfter(user, purpose, Instant.now());
    }

    private String issue(User user, AuthTokenPurpose purpose, Duration ttl) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        AuthToken token = new AuthToken();
        token.setUser(user);
        token.setPurpose(purpose);
        token.setTokenHash(hash(raw));
        token.setExpiresAt(Instant.now().plus(ttl));
        tokens.save(token);
        return raw;
    }

    private Optional<AuthToken> consume(String raw, AuthTokenPurpose purpose) {
        if (raw == null || raw.isBlank() || raw.length() > 128) return Optional.empty();
        AuthToken token = tokens.findByTokenHash(hash(raw.trim())).orElse(null);
        if (token == null || token.getPurpose() != purpose || token.getUsedAt() != null
            || token.getExpiresAt().isBefore(Instant.now())) {
            return Optional.empty();
        }
        token.setUsedAt(Instant.now());
        tokens.save(token);
        return Optional.of(token);
    }

    private static String hash(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 tidak tersedia", e);
        }
    }
}