package com.gakbisa.backend.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.gakbisa.backend.repository.ChatMemberRepository;
import com.gakbisa.backend.security.JwtUserAuthenticationConverter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ChatWebSocketHandlerTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private JwtDecoder decoder;
    private JwtUserAuthenticationConverter converter;
    private ChatMemberRepository members;
    private JdbcTemplate jdbc;
    private ChatWebSocketHandler handler;
    private WebSocketSession session;
    private List<String> sent;
    private UUID userId;

    @BeforeEach
    void setUp() throws Exception {
        decoder = mock(JwtDecoder.class);
        converter = mock(JwtUserAuthenticationConverter.class);
        members = mock(ChatMemberRepository.class);
        jdbc = mock(JdbcTemplate.class);
        handler = new ChatWebSocketHandler(mapper, decoder, converter, members, jdbc);
        session = mock(WebSocketSession.class);
        sent = new ArrayList<>();
        userId = UUID.randomUUID();
        when(session.getId()).thenReturn("chat-socket-1");
        when(session.isOpen()).thenReturn(true);
        when(session.getAttributes()).thenReturn(new HashMap<>());
        doAnswer(invocation -> {
            sent.add(((TextMessage) invocation.getArgument(0)).getPayload());
            return null;
        }).when(session).sendMessage(any(TextMessage.class));
        Instant now = Instant.now();
        Jwt jwt = Jwt.withTokenValue("valid-token").header("alg", "HS256").subject(userId.toString())
            .issuedAt(now).expiresAt(now.plusSeconds(300)).build();
        when(decoder.decode("valid-token")).thenReturn(jwt);
    }

    @Test
    void autentikasiJwtDiperlukanSebelumSubscribeDanNonAnggotaDitolak() throws Exception {
        UUID roomId = UUID.randomUUID();
        when(members.existsByRoom_IdAndUser_IdAndLeftAtIsNull(roomId, userId)).thenReturn(false);
        handler.afterConnectionEstablished(session);

        handler.handleTextMessage(session, new TextMessage("{\"type\":\"AUTH\",\"token\":\"valid-token\"}"));
        handler.handleTextMessage(session, new TextMessage("{\"type\":\"SUBSCRIBE\",\"roomId\":\"" + roomId + "\"}"));

        assertTrue(sent.stream().map(this::json).anyMatch(event -> "AUTH_REQUIRED".equals(event.path("type").stringValue())));
        assertTrue(sent.stream().map(this::json).anyMatch(event -> "AUTHENTICATED".equals(event.path("type").stringValue())));
        assertTrue(sent.stream().map(this::json).anyMatch(event -> "ERROR".equals(event.path("type").stringValue())
            && event.path("message").stringValue().contains("bukan anggota")));
        verify(converter, atLeastOnce()).convert(any(Jwt.class));
    }

    @Test
    void jwtTidakValidMenutupKoneksiWebSocket() throws Exception {
        when(decoder.decode("valid-token")).thenThrow(new IllegalArgumentException("token salah"));
        handler.afterConnectionEstablished(session);

        handler.handleTextMessage(session, new TextMessage("{\"type\":\"AUTH\",\"token\":\"valid-token\"}"));

        verify(session).close(any());
        assertTrue(sent.stream().map(this::json).anyMatch(event -> "ERROR".equals(event.path("type").stringValue())
            && event.path("message").stringValue().equals("Autentikasi WebSocket gagal")));
        verifyNoInteractions(converter);
    }

    @Test
    void protokolRealtimeMengizinkanAnggotaAktifSubscribeDanMenerimaEventNotifikasi() throws Exception {
        UUID roomId = UUID.randomUUID();
        when(members.existsByRoom_IdAndUser_IdAndLeftAtIsNull(roomId, userId)).thenReturn(true);
        handler.afterConnectionEstablished(session);

        handler.handleTextMessage(session, new TextMessage("{\"type\":\"AUTH\",\"token\":\"valid-token\"}"));
        handler.handleTextMessage(session, new TextMessage("{\"type\":\"SUBSCRIBE_ROOM\",\"roomId\":\"" + roomId + "\"}"));
        handler.broadcastUser(userId, java.util.Map.of("type", "NOTIFICATION_NEW", "id", UUID.randomUUID()));

        assertTrue(sent.stream().map(this::json).anyMatch(event -> "ROOM_SUBSCRIBED".equals(event.path("type").stringValue())));
        assertTrue(sent.stream().map(this::json).anyMatch(event -> "NOTIFICATION_NEW".equals(event.path("type").stringValue())));
        verify(members).existsByRoom_IdAndUser_IdAndLeftAtIsNull(roomId, userId);
    }

    @Test
    void akunTidakAktifDitolakSaatAuth() throws Exception {
        doThrow(new IllegalArgumentException("akun ditangguhkan")).when(converter).convert(any(Jwt.class));
        handler.afterConnectionEstablished(session);

        handler.handleTextMessage(session, new TextMessage("{\"type\":\"AUTH\",\"token\":\"valid-token\"}"));

        verify(session).close(any());
        assertTrue(sent.stream().map(this::json).anyMatch(event -> "ERROR".equals(event.path("type").stringValue())
            && "Autentikasi WebSocket gagal".equals(event.path("message").stringValue())));
    }

    private JsonNode json(String payload) {
        try { return mapper.readTree(payload); }
        catch (Exception e) { throw new AssertionError(e); }
    }
}
