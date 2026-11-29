package com.gakbisa.backend.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.lang.reflect.Method;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class RealtimeEventServiceTest {
    @Test
    void mengirimEventRoomMelaluiHandlerSetelahEventDiterima() {
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        ChatWebSocketHandler websocket = mock(ChatWebSocketHandler.class);
        RealtimeEventService service = new RealtimeEventService(events, websocket);
        UUID roomId = UUID.randomUUID();
        Map<String, ?> payload = Map.of("type", "CHAT_MESSAGE_CREATED", "roomId", roomId);

        service.publishToRoom(roomId, payload);
        service.dispatch(new RealtimeEventService.Delivery(null, roomId, payload));

        verify(events).publishEvent(new RealtimeEventService.Delivery(null, roomId, payload));
        verify(websocket).broadcastRoom(roomId, payload);
    }

    @Test
    void listenerDikirimSesudahCommitDanMendukungEventDiLuarTransaksi() throws Exception {
        Method dispatch = RealtimeEventService.class.getMethod("dispatch", RealtimeEventService.Delivery.class);
        TransactionalEventListener listener = dispatch.getAnnotation(TransactionalEventListener.class);
        assertEquals(TransactionPhase.AFTER_COMMIT, listener.phase());
        org.junit.jupiter.api.Assertions.assertTrue(listener.fallbackExecution());
    }
}
