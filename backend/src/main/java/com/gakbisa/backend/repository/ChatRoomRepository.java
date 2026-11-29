package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.ChatRoom;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.List;
import java.util.UUID;

public interface ChatRoomRepository extends JpaRepository<ChatRoom, UUID> {
    Optional<ChatRoom> findByDirectKey(String directKey);
    Optional<ChatRoom> findByStudyGroupId(UUID studyGroupId);
    List<ChatRoom> findByStudyGroupIdIn(List<UUID> studyGroupIds);
}
