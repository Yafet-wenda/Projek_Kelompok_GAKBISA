package com.gakbisa.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.Map;
import java.util.UUID;

/** Mengantrekan event WebSocket dan mengirimkannya setelah perubahan database berhasil commit. */
@Service
public class RealtimeEventService {
    private static final Logger log = LoggerFactory.getLogger(RealtimeEventService.class);

    public record Delivery(UUID userId, UUID roomId, Map<String, ?> payload) {}

    private final ApplicationEventPublisher events;
    private final ChatWebSocketHandler websocket;

    public RealtimeEventService(ApplicationEventPublisher events, ChatWebSocketHandler websocket) {
        this.events = events;
        this.websocket = websocket;
    }

    public void publishToRoom(UUID roomId, Map<String, ?> payload) {
        events.publishEvent(new Delivery(null, roomId, Map.copyOf(payload)));
    }

    public void publishToUser(UUID userId, Map<String, ?> payload) {
        events.publishEvent(new Delivery(userId, null, Map.copyOf(payload)));
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void dispatch(Delivery delivery) {
        try {
            if (delivery.roomId() != null) websocket.broadcastRoom(delivery.roomId(), delivery.payload());
            else if (delivery.userId() != null) websocket.broadcastUser(delivery.userId(), delivery.payload());
        } catch (RuntimeException e) {
            // Pesan sudah tersimpan; kegagalan siaran tidak boleh membatalkan permintaan, tetapi harus terlihat di log.
            log.error("Gagal menyiarkan event realtime {}", delivery.payload().get("type"), e);
        }
    }
}
