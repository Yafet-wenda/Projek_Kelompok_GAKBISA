package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.ChatMember;
import com.gakbisa.backend.domain.ChatMemberRole;
import com.gakbisa.backend.domain.ChatRoom;
import com.gakbisa.backend.domain.ChatRoomType;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.ChatMemberRepository;
import com.gakbisa.backend.repository.ChatRoomKeyRepository;
import com.gakbisa.backend.repository.ChatRoomRepository;
import com.gakbisa.backend.repository.UserKeyRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ChatRoomServiceTest {
    private JdbcTemplate jdbc;
    private ChatRoomRepository rooms;
    private ChatMemberRepository members;
    private ChatRoomKeyRepository roomKeys;
    private UserKeyRepository userKeys;
    private UserRepository users;
    private RealtimeEventService realtime;
    private ChatRoomService service;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        rooms = mock(ChatRoomRepository.class);
        members = mock(ChatMemberRepository.class);
        roomKeys = mock(ChatRoomKeyRepository.class);
        userKeys = mock(UserKeyRepository.class);
        users = mock(UserRepository.class);
        realtime = mock(RealtimeEventService.class);
        service = new ChatRoomService(jdbc, rooms, members, roomKeys, userKeys, users, realtime);
    }

    @Test
    void anggotaYangKeluarTidakMembentukKunciBaruYangDapatDibacanya() {
        UUID groupId = UUID.randomUUID();
        UUID roomId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID remainingId = UUID.randomUUID();
        ChatRoom room = new ChatRoom();
        room.setId(roomId);
        room.setType(ChatRoomType.GROUP);
        room.setName("Kelompok uji");
        room.setStudyGroupId(groupId);
        User owner = user(ownerId);
        room.setCreatedBy(owner);
        ChatMember ownerMember = member(room, owner, ChatMemberRole.OWNER);
        ChatMember remainingMember = member(room, user(remainingId), ChatMemberRole.MEMBER);

        when(rooms.findByStudyGroupId(groupId)).thenReturn(Optional.of(room));
        when(jdbc.queryForObject("select owner_id from study_groups where id=?", UUID.class, groupId)).thenReturn(ownerId);
        when(jdbc.queryForList("select user_id from group_members where group_id=? and status='ACTIVE'", UUID.class, groupId))
            .thenReturn(List.of(ownerId, remainingId));
        when(members.findByRoom_IdAndUser_Id(roomId, ownerId)).thenReturn(Optional.of(ownerMember));
        when(members.findByRoom_IdAndUser_Id(roomId, remainingId)).thenReturn(Optional.of(remainingMember));
        when(members.findByRoom_IdAndLeftAtIsNull(roomId)).thenReturn(List.of(ownerMember, remainingMember));
        when(jdbc.queryForObject(contains("returning current_key_version"), eq(Integer.class), eq(roomId))).thenReturn(2);

        service.advanceStudyGroupKeyAfterExit(groupId);

        verify(jdbc).queryForObject(contains("returning current_key_version"), eq(Integer.class), eq(roomId));
        verify(realtime).publishToRoom(eq(roomId), argThat(event -> "ROOM_KEY_ROTATED".equals(event.get("type"))
            && Integer.valueOf(2).equals(event.get("keyVersion"))));
        verify(roomKeys, never()).save(any());
    }

    @Test
    void pemilikGrupChatTidakDapatMengeluarkanDirinyaSendiri() {
        UUID roomId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        ChatRoom room = new ChatRoom();
        room.setId(roomId);
        room.setType(ChatRoomType.GROUP);
        room.setName("Grup mandiri");
        ChatMember owner = member(room, user(ownerId), ChatMemberRole.OWNER);
        when(rooms.findById(roomId)).thenReturn(Optional.of(room));
        when(members.findByRoom_IdAndUser_Id(roomId, ownerId)).thenReturn(Optional.of(owner));

        assertThrows(ValidationException.class, () -> service.removeMember(ownerId, roomId, ownerId, null));

        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    private static User user(UUID id) {
        User user = new User();
        user.setId(id);
        user.setFullName("Anggota uji");
        return user;
    }

    private static ChatMember member(ChatRoom room, User user, ChatMemberRole role) {
        ChatMember member = new ChatMember();
        member.setRoom(room);
        member.setUser(user);
        member.setRole(role);
        return member;
    }
}
