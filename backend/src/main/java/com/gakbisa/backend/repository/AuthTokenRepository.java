package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.AuthToken;
import com.gakbisa.backend.domain.AuthTokenPurpose;
import com.gakbisa.backend.domain.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface AuthTokenRepository extends JpaRepository<AuthToken, UUID> {

    Optional<AuthToken> findByTokenHash(String tokenHash);

    boolean existsByUserAndPurposeAndUsedAtIsNullAndExpiresAtAfter(
        User user, AuthTokenPurpose purpose, Instant now);

    void deleteByUserIdAndPurpose(UUID userId, AuthTokenPurpose purpose);
}