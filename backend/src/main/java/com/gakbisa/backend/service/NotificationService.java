package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.domain.Notification;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.repository.NotificationRepository;
import com.gakbisa.backend.repository.UserRepository;
import com.gakbisa.backend.controller.NotificationController;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class NotificationService {

    public static final String TYPE_BARTER = "BARTER";
    public static final String TYPE_SESSION = "SESSION";
    public static final String TYPE_REVIEW = "REVIEW";
    public static final String TYPE_MODERATION = "MODERATION";

    private final NotificationRepository notifications;
    private final UserRepository users;
    private final RealtimeEventService realtime;

    public NotificationService(NotificationRepository notifications, UserRepository users, RealtimeEventService realtime) {
        this.notifications = notifications;
        this.users = users;
        this.realtime = realtime;
    }

    @Transactional
    public void push(User recipient, String type, String title, String body) {
        pushToUserId(recipient.getId(), type, title, body);
    }

    @Transactional
    public void pushToUserId(UUID userId, String type, String title, String body) {
        Notification n = new Notification();
        n.setUser(users.getReferenceById(userId));
        n.setType(type);
        n.setTitle(title);
        n.setBody(body);
        Notification saved = notifications.saveAndFlush(n);
        Map<String, Object> event = new HashMap<>(NotificationController.toMap(saved));
        event.put("notificationType", event.get("type"));
        event.put("type", "NOTIFICATION_NEW");
        event.put("unreadCount", notifications.countByUserIdAndReadFalse(userId));
        realtime.publishToUser(userId, event);
    }

    @Transactional(readOnly = true)
    public List<Notification> inbox(UUID userId) {
        return notifications.findTop50ByUserIdOrderByCreatedAtDesc(userId);
    }

    @Transactional
    public void markRead(UUID userId, UUID notificationId) {
        Notification n = notifications.findById(notificationId)
            .orElseThrow(() -> new NotFoundException("Notifikasi tidak ditemukan"));
        if (!n.getUser().getId().equals(userId)) {
            throw new ForbiddenException("Notifikasi bukan milik Anda");
        }
        n.setRead(true);
        notifications.save(n);
        publishReadState(userId, notificationId);
    }

    @Transactional(readOnly = true)
    public long unreadCount(UUID userId) {
        return notifications.countByUserIdAndReadFalse(userId);
    }

    @Transactional
    public int markAllRead(UUID userId) {
        List<Notification> unread = notifications.findByUserIdAndReadFalse(userId);
        unread.forEach(n -> n.setRead(true));
        notifications.saveAll(unread);
        publishReadState(userId, null);
        return unread.size();
    }

    private void publishReadState(UUID userId, UUID notificationId) {
        long count = notifications.countByUserIdAndReadFalse(userId);
        if (notificationId != null) {
            realtime.publishToUser(userId, Map.of("type", "NOTIFICATION_READ", "id", notificationId, "unreadCount", count));
        } else realtime.publishToUser(userId, Map.of("type", "NOTIFICATION_READ", "all", true, "unreadCount", count));
        realtime.publishToUser(userId, Map.of("type", "NOTIFICATION_UNREAD_COUNT", "count", count));
    }
}
