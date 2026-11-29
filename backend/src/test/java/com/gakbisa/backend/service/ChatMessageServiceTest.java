package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.ChatMessage;
import com.gakbisa.backend.domain.ChatMessageType;
import com.gakbisa.backend.domain.ChatRoom;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.ChatMemberRepository;
import com.gakbisa.backend.repository.ChatMessageRepository;
import com.gakbisa.backend.repository.ChatRoomKeyRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ChatMessageServiceTest {
    private ChatRoomService rooms;
    private ChatMessageRepository messages;
    private ChatRoomKeyRepository roomKeys;
    private ChatMemberRepository members;
    private UserRepository users;
    private JdbcTemplate jdbc;
    private NotificationService notifications;
    private RealtimeEventService realtime;
    private SupabaseStorageService storage;
    private ChatMessageService service;
    private ChatRoom room;
    private User sender;
    private UUID roomId;
    private UUID userId;

    @BeforeEach
    void setUp() {
        rooms = mock(ChatRoomService.class);
        messages = mock(ChatMessageRepository.class);
        roomKeys = mock(ChatRoomKeyRepository.class);
        members = mock(ChatMemberRepository.class);
        users = mock(UserRepository.class);
        jdbc = mock(JdbcTemplate.class);
        notifications = mock(NotificationService.class);
        realtime = mock(RealtimeEventService.class);
        storage = mock(SupabaseStorageService.class);
        service = new ChatMessageService(rooms, messages, roomKeys, members, users, jdbc, notifications, realtime, storage);

        userId = UUID.randomUUID();
        roomId = UUID.randomUUID();
        room = new ChatRoom();
        room.setId(roomId);
        room.setCurrentKeyVersion(3);
        sender = new User();
        sender.setId(userId);
        sender.setFullName("Pengirim Uji");
        when(rooms.requireRoom(roomId)).thenReturn(room);
        when(roomKeys.existsByRoom_IdAndUser_IdAndKeyVersion(roomId, userId, 3)).thenReturn(true);
        when(users.findById(userId)).thenReturn(Optional.of(sender));
        when(users.getReferenceById(userId)).thenReturn(sender);
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<UUID>>any(),
            org.mockito.ArgumentMatchers.<Object[]>any())).thenReturn(List.of());
        when(messages.saveAndFlush(any(ChatMessage.class))).thenAnswer(invocation -> {
            ChatMessage saved = invocation.getArgument(0);
            if (saved.getId() == null) saved.setId(UUID.randomUUID());
            if (saved.getCreatedAt() == null) saved.setCreatedAt(Instant.now());
            return saved;
        });
    }

    @Test
    void simpanPesanE2eeHanyaMenyimpanCiphertext() {
        String ciphertext = "AQIDBA==";

        ChatMessageService.MessageDto result = service.send(userId, roomId,
            new ChatMessageService.SendRequest(3, "TEXT", ciphertext, iv(), null, null));

        assertTrue(result.encrypted());
        assertNull(result.content());
        assertEquals(ciphertext, result.ciphertext());
        verify(messages).saveAndFlush(argThat(message -> message.isEncrypted()
            && ciphertext.equals(message.getCiphertext()) && message.getMessageType() == ChatMessageType.TEXT));
        verify(realtime).publishToRoom(eq(roomId), argThat(event -> "CHAT_MESSAGE_CREATED".equals(event.get("type"))));
    }

    @Test
    void hanyaAnggotaAktifYangBolehMengirim() {
        doThrow(new ForbiddenException("bukan anggota")).when(rooms).ensureActiveMember(room, userId);

        assertThrows(ForbiddenException.class, () -> service.send(userId, roomId,
            new ChatMessageService.SendRequest(3, "TEXT", "AQIDBA==", iv(), null, null)));

        verify(messages, never()).saveAndFlush(any(ChatMessage.class));
    }

    @Test
    void ivPesanHarusTepatDuaBelasByte() {
        assertThrows(ValidationException.class, () -> service.send(userId, roomId,
            new ChatMessageService.SendRequest(3, "TEXT", "AQIDBA==", "AQID", null, null)));

        verify(messages, never()).saveAndFlush(any(ChatMessage.class));
    }

    @Test
    void pengirimanMenolakVersiKunciYangSudahKedaluwarsa() {
        assertThrows(ValidationException.class, () -> service.send(userId, roomId,
            new ChatMessageService.SendRequest(2, "TEXT", "AQIDBA==", iv(), null, null)));

        verify(messages, never()).saveAndFlush(any(ChatMessage.class));
    }

    @Test
    void jalurLamaTetapMenyimpanPesanSebagaiPraE2ee() {
        ChatMessageService.MessageDto result = service.sendLegacy(userId, roomId, "  pesan lama  ");

        assertFalse(result.encrypted());
        assertEquals("pesan lama", result.content());
        assertEquals("cGVzYW4gbGFtYQ==", result.ciphertext());
        verify(messages).saveAndFlush(argThat(message -> !message.isEncrypted()
            && "cGVzYW4gbGFtYQ==".equals(message.getCiphertext())));
    }

    @Test
    void editMemperbaruiCiphertextPesanTeksMilikSendiri() {
        ChatMessage message = message(sender, ChatMessageType.TEXT, true);
        when(messages.findById(message.getId())).thenReturn(Optional.of(message));

        ChatMessageService.MessageDto edited = service.edit(userId, roomId, message.getId(),
            new ChatMessageService.EditRequest(3, "BQYHCA==", iv()));

        assertEquals("BQYHCA==", edited.ciphertext());
        assertTrue(edited.encrypted());
        assertNotNull(edited.editedAt());
        verify(messages).saveAndFlush(message);
    }

    @Test
    void hapusMengosongkanPayloadDanLampiranPesan() {
        ChatMessage message = message(sender, ChatMessageType.TEXT, true);
        message.setCiphertext("AQIDBA==");
        message.setIv(iv());
        when(messages.findById(message.getId())).thenReturn(Optional.of(message));

        var result = service.delete(userId, roomId, message.getId());

        assertEquals(Boolean.TRUE, result.get("deleted"));
        assertTrue(message.isDeleted());
        assertNull(message.getCiphertext());
        assertNull(message.getIv());
        assertNull(message.getAttachmentPath());
        verify(realtime).publishToRoom(eq(roomId), argThat(event -> "CHAT_MESSAGE_DELETED".equals(event.get("type"))));
    }

    @Test
    void laporanPesanE2eeMenyimpanKutipanHanyaAtasPermintaanPelapor() {
        User partner = new User();
        partner.setId(UUID.randomUUID());
        partner.setFullName("Partner Uji");
        ChatMessage message = message(partner, ChatMessageType.TEXT, true);
        when(messages.findById(message.getId())).thenReturn(Optional.of(message));

        var result = service.report(userId, roomId, message.getId(), new ChatMessageService.ReportRequest("Spam berulang", "kutipan pilihan"));

        assertEquals(Boolean.TRUE, result.get("reported"));
        verify(jdbc).update(contains("insert into chat_message_reports"), eq(message.getId()), eq(userId),
            eq("Spam berulang"), eq("kutipan pilihan"));
    }

    @Test
    void kutipanLaporanTidakBolehMelebihiBatas() {
        User partner = new User();
        partner.setId(UUID.randomUUID());
        ChatMessage message = message(partner, ChatMessageType.TEXT, true);
        when(messages.findById(message.getId())).thenReturn(Optional.of(message));

        assertThrows(ValidationException.class, () -> service.report(userId, roomId, message.getId(),
            new ChatMessageService.ReportRequest("Spam berulang", "x".repeat(2001))));

        verify(jdbc, never()).update(contains("insert into chat_message_reports"), any(), any(), any(), any());
    }

    private ChatMessage message(User author, ChatMessageType type, boolean encrypted) {
        ChatMessage message = new ChatMessage();
        message.setId(UUID.randomUUID());
        message.setRoom(room);
        message.setSender(author);
        message.setKeyVersion(3);
        message.setMessageType(type);
        message.setEncrypted(encrypted);
        message.setCiphertext("AQIDBA==");
        message.setIv(iv());
        message.setCreatedAt(Instant.now());
        return message;
    }

    private static String iv() { return "AAAAAAAAAAAAAAAA"; }
}
