package com.gakbisa.backend.service;

import com.gakbisa.backend.domain.Notification;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.NotificationRepository;
import com.gakbisa.backend.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NotificationServiceRealtimeTest {
    private NotificationRepository notifications;
    private UserRepository users;
    private RealtimeEventService realtime;
    private NotificationService service;
    private UUID userId;
    private User user;

    @BeforeEach
    void setUp() {
        notifications = mock(NotificationRepository.class);
        users = mock(UserRepository.class);
        realtime = mock(RealtimeEventService.class);
        service = new NotificationService(notifications, users, realtime);
        userId = UUID.randomUUID();
        user = new User();
        user.setId(userId);
        when(users.getReferenceById(userId)).thenReturn(user);
        when(notifications.countByUserIdAndReadFalse(userId)).thenReturn(2L);
        when(notifications.saveAndFlush(any(Notification.class))).thenAnswer(invocation -> {
            Notification saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            saved.setCreatedAt(Instant.now());
            return saved;
        });
    }

    @Test
    void notifikasiBaruMemuatPayloadDanJumlahBelumDibacaUntukEventRealtime() {
        service.pushToUserId(userId, "SESSION", "Sesi baru", "Jadwal diperbarui");

        verify(notifications).saveAndFlush(argThat(notification -> user.equals(notification.getUser())
            && "SESSION".equals(notification.getType())));
        verify(realtime).publishToUser(eq(userId), argThat(event ->
            "NOTIFICATION_NEW".equals(event.get("type"))
                && "SESSION".equals(event.get("notificationType"))
                && "Sesi baru".equals(event.get("title"))
                && Long.valueOf(2).equals(event.get("unreadCount"))));
    }

    @Test
    void menandaiNotifikasiDibacaMenyinkronkanSemuaTabPengguna() {
        UUID notificationId = UUID.randomUUID();
        Notification notification = new Notification();
        notification.setId(notificationId);
        notification.setUser(user);
        when(notifications.findById(notificationId)).thenReturn(Optional.of(notification));
        when(notifications.countByUserIdAndReadFalse(userId)).thenReturn(1L);

        service.markRead(userId, notificationId);

        verify(realtime).publishToUser(userId, Map.of("type", "NOTIFICATION_READ", "id", notificationId, "unreadCount", 1L));
        verify(realtime).publishToUser(userId, Map.of("type", "NOTIFICATION_UNREAD_COUNT", "count", 1L));
    }
}
