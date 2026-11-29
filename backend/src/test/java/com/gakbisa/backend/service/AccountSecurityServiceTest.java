package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.AuthToken;
import com.gakbisa.backend.domain.AuthTokenPurpose;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.AuthTokenRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Alur lupa sandi & verifikasi email: token sekali pakai, hanya hash yang disimpan. */
class AccountSecurityServiceTest {

    private UserRepository users;
    private AuthTokenRepository tokens;
    private PasswordEncoder encoder;
    private MailService mail;
    private AccountSecurityService service;
    private User user;

    @BeforeEach
    void setup() {
        users = mock(UserRepository.class);
        tokens = mock(AuthTokenRepository.class);
        encoder = mock(PasswordEncoder.class);
        mail = mock(MailService.class);
        service = new AccountSecurityService(users, tokens, encoder, mail, "https://gakbisa.example.com");

        user = new User();
        user.setId(UUID.randomUUID());
        user.setFullName("Yafet");
        user.setEmail("yafet@gakbisa.test");
        user.setPasswordHash("hash-lama");
        user.setStatus(AccountStatus.ACTIVE);
        user.setEmailVerified(false);
    }

    @Test
    void resetMengirimTautanDanMenggantiKataSandiSekaliPakai() {
        when(users.findByEmail("yafet@gakbisa.test")).thenReturn(Optional.of(user));
        when(tokens.existsByUserAndPurposeAndUsedAtIsNullAndExpiresAtAfter(any(), any(), any())).thenReturn(false);

        service.requestPasswordReset("  Yafet@Gakbisa.Test ");

        var body = ArgumentCaptor.forClass(String.class);
        verify(mail).send(eq("yafet@gakbisa.test"), contains("Atur ulang kata sandi"), body.capture());
        String raw = extractToken(body.getValue(), "/reset-sandi?token=");
        assertNotNull(raw);

        var saved = ArgumentCaptor.forClass(AuthToken.class);
        verify(tokens, atLeastOnce()).save(saved.capture());
        assertEquals(AuthTokenPurpose.PASSWORD_RESET, saved.getValue().getPurpose());
        assertNotEquals(raw, saved.getValue().getTokenHash(), "token mentah tidak boleh disimpan");
        assertTrue(saved.getValue().getExpiresAt().isAfter(java.time.Instant.now()));

        when(tokens.findByTokenHash(anyString())).thenReturn(Optional.of(saved.getValue()));
        when(encoder.encode("sandiBaru123")).thenReturn("hash-baru");

        service.resetPassword(raw, "sandiBaru123");

        assertEquals("hash-baru", user.getPasswordHash());
        assertNotNull(saved.getValue().getUsedAt());
        verify(tokens).deleteByUserIdAndPurpose(user.getId(), AuthTokenPurpose.PASSWORD_RESET);
    }

    @Test
    void tokenSalahKedaluwarsaAtauSalahTujuanDitolak() {
        when(tokens.findByTokenHash(anyString())).thenReturn(Optional.empty());
        assertThrows(ValidationException.class, () -> service.resetPassword("token-palsu", "sandiBaru123"));

        AuthToken expired = tokenOf(AuthTokenPurpose.PASSWORD_RESET);
        expired.setExpiresAt(java.time.Instant.now().minusSeconds(1));
        when(tokens.findByTokenHash(anyString())).thenReturn(Optional.of(expired));
        assertThrows(ValidationException.class, () -> service.resetPassword("token-mentah", "sandiBaru123"));

        AuthToken wrongPurpose = tokenOf(AuthTokenPurpose.EMAIL_VERIFY);
        when(tokens.findByTokenHash(anyString())).thenReturn(Optional.of(wrongPurpose));
        assertThrows(ValidationException.class, () -> service.resetPassword("token-mentah", "sandiBaru123"));

        verify(encoder, never()).encode(anyString());
    }

    @Test
    void permintaanResetSenyapUntukEmailTakTerdaftarAtauNonaktif() {
        when(users.findByEmail(anyString())).thenReturn(Optional.empty());
        service.requestPasswordReset("tidak-ada@gakbisa.test");

        User suspended = new User();
        suspended.setStatus(AccountStatus.SUSPENDED);
        when(users.findByEmail("beku@gakbisa.test")).thenReturn(Optional.of(suspended));
        service.requestPasswordReset("beku@gakbisa.test");

        verify(tokens, never()).save(any());
        verify(mail, never()).send(anyString(), anyString(), anyString());
    }

    @Test
    void verifikasiEmailMenandaiAkunTerpercaya() {
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        when(tokens.existsByUserAndPurposeAndUsedAtIsNullAndExpiresAtAfter(any(), any(), any())).thenReturn(false);

        service.resendVerification(user.getId());

        var body = ArgumentCaptor.forClass(String.class);
        verify(mail).send(eq("yafet@gakbisa.test"), contains("Verifikasi email"), body.capture());
        String raw = extractToken(body.getValue(), "/verifikasi-email?token=");
        assertNotNull(raw);

        var saved = ArgumentCaptor.forClass(AuthToken.class);
        verify(tokens, atLeastOnce()).save(saved.capture());
        when(tokens.findByTokenHash(anyString())).thenReturn(Optional.of(saved.getValue()));

        assertTrue(service.verifyEmail(raw));
        assertTrue(user.isEmailVerified());
    }

    @Test
    void kirimUlangDilewatiBilaEmailSudahTerverifikasi() {
        user.setEmailVerified(true);
        when(users.findById(user.getId())).thenReturn(Optional.of(user));

        service.resendVerification(user.getId());

        verify(tokens, never()).save(any());
        verify(mail, never()).send(anyString(), anyString(), anyString());
    }

    private AuthToken tokenOf(AuthTokenPurpose purpose) {
        AuthToken token = new AuthToken();
        token.setUser(user);
        token.setPurpose(purpose);
        token.setTokenHash("hash");
        token.setExpiresAt(java.time.Instant.now().plusSeconds(60));
        return token;
    }

    private static String extractToken(String body, String marker) {
        Matcher m = Pattern.compile(Pattern.quote(marker) + "([A-Za-z0-9_-]{20,})").matcher(body);
        return m.find() ? m.group(1) : null;
    }
}