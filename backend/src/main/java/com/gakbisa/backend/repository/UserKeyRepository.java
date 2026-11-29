package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.UserKey;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserKeyRepository extends JpaRepository<UserKey, UUID> {
    Optional<UserKey> findByUser_IdAndActiveTrue(UUID userId);
    List<UserKey> findByUser_IdInAndActiveTrue(Collection<UUID> userIds);

    @Modifying
    @Query("update UserKey k set k.active = false, k.revokedAt = CURRENT_TIMESTAMP where k.user.id = :userId and k.active = true")
    int revokeActiveForUser(@Param("userId") UUID userId);
}
