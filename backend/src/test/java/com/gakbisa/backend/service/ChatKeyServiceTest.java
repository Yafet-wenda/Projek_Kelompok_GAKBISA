package com.gakbisa.backend.service;

import tools.jackson.databind.ObjectMapper;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserKey;
import com.gakbisa.backend.repository.UserKeyRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Base64;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import org.mockito.InOrder;
import static org.mockito.Mockito.*;

class ChatKeyServiceTest {
    private UserKeyRepository keys;
    private UserRepository users;
    private ChatKeyService service;
    private User user;
    private UUID userId;

    @BeforeEach
    void setUp() {
        keys = mock(UserKeyRepository.class);
        users = mock(UserRepository.class);
        service = new ChatKeyService(keys, users, new ObjectMapper());
        userId = UUID.randomUUID();
        user = new User();
        user.setId(userId);
        user.setFullName("Mahasiswa Uji");
        when(users.findByIdForUpdate(userId)).thenReturn(Optional.of(user));
        when(keys.findByUser_IdAndActiveTrue(userId)).thenReturn(Optional.empty());
        when(keys.saveAndFlush(any(UserKey.class))).thenAnswer(invocation -> {
            UserKey saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
    }

    @Test
    void rotasiMenonaktifkanKunciLamaSebelumMenyimpanKunciBaruDalamLockUser() {
        String replacement = publicKey((byte) 1, (byte) 2);

        ChatKeyService.UserKeyDto saved = service.saveOrRotate(userId, new ChatKeyService.KeyRequest(replacement, null, null, null));

        assertEquals(userId, saved.userId());
        assertEquals(replacement, saved.publicKey());
        assertNotNull(saved.keyId());
        InOrder order = inOrder(users, keys);
        order.verify(users).findByIdForUpdate(userId);
        order.verify(keys).findByUser_IdAndActiveTrue(userId);
        order.verify(keys).revokeActiveForUser(userId);
        order.verify(keys).saveAndFlush(any(UserKey.class));
    }

    @Test
    void publicKeyBukanP256DitolakSebelumMenyentuhDatabase() {
        assertThrows(ValidationException.class, () -> service.saveOrRotate(userId,
            new ChatKeyService.KeyRequest("{\"kty\":\"RSA\"}", null, null, null)));

        verifyNoInteractions(users, keys);
    }

    @Test
    void cadanganKunciHarusLengkap() {
        assertThrows(ValidationException.class, () -> service.saveOrRotate(userId,
            new ChatKeyService.KeyRequest(publicKey((byte) 1, (byte) 2), "ciphertext", null, "iv")));

        verifyNoInteractions(users, keys);
    }

    @Test
    void registrasiUlangTanpaCadanganTidakMenghapusBackupYangSudahAda() {
        String sameKey = publicKey((byte) 1, (byte) 2);
        UserKey existing = new UserKey();
        existing.setId(UUID.randomUUID());
        existing.setUser(user);
        existing.setPublicKey(sameKey);
        existing.setEncryptedPrivateKey("private-ciphertext");
        existing.setBackupSalt("salt");
        existing.setBackupIv("backup-iv");
        when(keys.findByUser_IdAndActiveTrue(userId)).thenReturn(Optional.of(existing));
        when(keys.save(existing)).thenReturn(existing);

        ChatKeyService.UserKeyDto saved = service.saveOrRotate(userId, new ChatKeyService.KeyRequest(sameKey, null, null, null));

        assertEquals("private-ciphertext", saved.encryptedPrivateKey());
        assertEquals("salt", saved.backupSalt());
        assertEquals("backup-iv", saved.backupIv());
        verify(keys, never()).revokeActiveForUser(userId);
    }

    private static String publicKey(byte xValue, byte yValue) {
        byte[] x = new byte[32];
        byte[] y = new byte[32];
        java.util.Arrays.fill(x, xValue);
        java.util.Arrays.fill(y, yValue);
        Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        return "{\"kty\":\"EC\",\"crv\":\"P-256\",\"x\":\"" + encoder.encodeToString(x)
            + "\",\"y\":\"" + encoder.encodeToString(y) + "\"}";
    }
}
