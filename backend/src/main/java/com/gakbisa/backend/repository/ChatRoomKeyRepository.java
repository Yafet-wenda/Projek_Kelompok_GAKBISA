package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.ChatRoomKey;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ChatRoomKeyRepository extends JpaRepository<ChatRoomKey, UUID> {
    List<ChatRoomKey> findByRoom_IdAndUser_IdOrderByKeyVersionAsc(UUID roomId, UUID userId);
    List<ChatRoomKey> findByRoom_IdAndKeyVersion(UUID roomId, int keyVersion);
    Optional<ChatRoomKey> findByRoom_IdAndUser_IdAndKeyVersion(UUID roomId, UUID userId, int keyVersion);
    boolean existsByRoom_IdAndKeyVersion(UUID roomId, int keyVersion);
    boolean existsByRoom_IdAndUser_IdAndKeyVersion(UUID roomId, UUID userId, int keyVersion);
}
