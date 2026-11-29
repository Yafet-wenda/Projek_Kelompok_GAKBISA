package com.gakbisa.backend.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserKey;
import com.gakbisa.backend.repository.UserKeyRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class ChatKeyService {

    public record KeyRequest(String publicKey, String encryptedPrivateKey, String backupSalt, String backupIv) {}
    public record UserKeyDto(UUID keyId, UUID userId, String publicKey, String encryptedPrivateKey,
                             String backupSalt, String backupIv, Instant createdAt) {}
    public record PublicKeyDto(UUID userId, UUID keyId, String publicKey) {}

    private final UserKeyRepository keys;
    private final UserRepository users;
    private final ObjectMapper mapper;

    public ChatKeyService(UserKeyRepository keys, UserRepository users, ObjectMapper mapper) {
        this.keys = keys;
        this.users = users;
        this.mapper = mapper;
    }

    @Transactional(readOnly = true)
    public UserKeyDto activeKey(UUID userId) {
        return keys.findByUser_IdAndActiveTrue(userId)
            .map(k -> new UserKeyDto(k.getId(), userId, k.getPublicKey(), k.getEncryptedPrivateKey(),
                k.getBackupSalt(), k.getBackupIv(), k.getCreatedAt()))
            .orElseThrow(() -> new NotFoundException("Kunci chat belum dibuat di perangkat ini."));
    }

    @Transactional
    public UserKeyDto saveOrRotate(UUID userId, KeyRequest request) {
        if (request == null) throw new ValidationException("Data kunci chat wajib diisi");
        validatePublicKey(request.publicKey());
        validateBackup(request);

        User user = users.findByIdForUpdate(userId)
            .orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
        UserKey current = keys.findByUser_IdAndActiveTrue(userId).orElse(null);
        if (current != null && current.getPublicKey().equals(request.publicKey())) {
            // Registrasi ulang dari perangkat yang sama tidak boleh menghapus backup yang sudah ada.
            if (request.encryptedPrivateKey() != null) {
                current.setEncryptedPrivateKey(request.encryptedPrivateKey());
                current.setBackupSalt(request.backupSalt());
                current.setBackupIv(request.backupIv());
            }
            return toDto(keys.save(current));
        }

        keys.revokeActiveForUser(userId);
        UserKey replacement = new UserKey();
        replacement.setUser(user);
        replacement.setPublicKey(request.publicKey());
        replacement.setAlgorithm("ECDH-P256");
        replacement.setEncryptedPrivateKey(request.encryptedPrivateKey());
        replacement.setBackupSalt(request.backupSalt());
        replacement.setBackupIv(request.backupIv());
        return toDto(keys.saveAndFlush(replacement));
    }

    @Transactional(readOnly = true)
    public List<PublicKeyDto> activeKeysForUsers(UUID currentUserId, String ids) {
        if (ids == null || ids.isBlank()) throw new ValidationException("Parameter ids wajib diisi");
        String[] values = ids.split(",");
        if (values.length > 100) throw new ValidationException("Maksimal 100 kunci publik per permintaan");
        List<UUID> requested = new ArrayList<>();
        for (String value : values) {
            try {
                UUID userId = UUID.fromString(value.trim());
                if (!userId.equals(currentUserId) && !requested.contains(userId)) requested.add(userId);
            } catch (IllegalArgumentException e) {
                throw new ValidationException("Daftar ids memuat UUID yang tidak valid");
            }
        }
        Map<UUID, PublicKeyDto> result = new LinkedHashMap<>();
        for (UserKey key : keys.findByUser_IdInAndActiveTrue(requested)) {
            result.put(key.getUser().getId(), new PublicKeyDto(key.getUser().getId(), key.getId(), key.getPublicKey()));
        }
        return requested.stream().map(result::get).filter(java.util.Objects::nonNull).toList();
    }

    private UserKeyDto toDto(UserKey key) {
        return new UserKeyDto(key.getId(), key.getUser().getId(), key.getPublicKey(), key.getEncryptedPrivateKey(),
            key.getBackupSalt(), key.getBackupIv(), key.getCreatedAt());
    }

    private void validateBackup(KeyRequest request) {
        String encrypted = request.encryptedPrivateKey();
        String salt = request.backupSalt();
        String iv = request.backupIv();
        if (encrypted == null && salt == null && iv == null) return;
        if (encrypted == null || encrypted.isBlank() || encrypted.length() > 32_000
            || salt == null || salt.isBlank() || salt.length() > 256
            || iv == null || iv.isBlank() || iv.length() > 256) {
            throw new ValidationException("Cadangan kunci harus berisi ciphertext, salt, dan IV yang valid");
        }
    }

    private void validatePublicKey(String json) {
        if (json == null || json.isBlank() || json.length() > 8192) {
            throw new ValidationException("Kunci publik ECDH-P256 wajib diisi dan ukurannya wajar");
        }
        try {
            JsonNode jwk = mapper.readTree(json);
            if (!"EC".equals(jwk.path("kty").stringValue()) || !"P-256".equals(jwk.path("crv").stringValue())
                || jwk.has("d")) {
                throw new ValidationException("Kunci publik harus berupa JWK ECDH P-256 tanpa kunci privat");
            }
            byte[] x = Base64.getUrlDecoder().decode(jwk.path("x").stringValue());
            byte[] y = Base64.getUrlDecoder().decode(jwk.path("y").stringValue());
            if (x.length != 32 || y.length != 32) throw new ValidationException("Koordinat kunci P-256 tidak valid");
        } catch (ValidationException e) {
            throw e;
        } catch (Exception e) {
            throw new ValidationException("Kunci publik harus berupa JWK P-256 yang valid");
        }
    }
}
