package com.gakbisa.backend.service;

import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;
import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Pemberitahuan realtime untuk chat lewat SSE. Payload hanya berisi penanda
 * ruang/pesan; ciphertext yang disertakan sudah tersimpan di server, jadi
 * jalur E2EE tidak berubah.
 */
@Service
public class ChatEventBroker {

    private static final Duration SUBSCRIPTION_TTL = Duration.ofMinutes(25);
    private static final long HEARTBEAT_SECONDS = 20;

    private final Map<UUID, Set<SseEmitter>> clients = new ConcurrentHashMap<>();
    private final ScheduledExecutorService heartbeat = Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "chat-sse-heartbeat");
        thread.setDaemon(true);
        return thread;
    });

    public ChatEventBroker() {
        // Komentar SSE menjaga koneksi tetap hidup melewati proxy yang memutus koneksi diam.
        heartbeat.scheduleAtFixedRate(this::pingAll, HEARTBEAT_SECONDS, HEARTBEAT_SECONDS, TimeUnit.SECONDS);
    }

    public SseEmitter subscribe(UUID userId) {
        SseEmitter emitter = new SseEmitter(SUBSCRIPTION_TTL.toMillis());
        Set<SseEmitter> mine = clients.computeIfAbsent(userId, key -> ConcurrentHashMap.newKeySet());
        mine.add(emitter);
        Runnable remove = () -> remove(userId, emitter);
        emitter.onCompletion(remove);
        emitter.onTimeout(remove);
        emitter.onError(error -> remove(userId, emitter));
        try {
            emitter.send(SseEmitter.event().comment("ready"));
        } catch (IOException ignored) {
            remove.run();
        }
        return emitter;
    }

    public void publish(Collection<UUID> userIds, String kind, UUID roomId) {
        publish(userIds, kind, roomId, null);
    }

    /**
     * @param extraJson objek JSON tambahan (mis. isi pesan) atau {@code null}.
     *                  Nilainya dirangkai oleh pemanggil dari data internal, bukan input klien.
     */
    public void publish(Collection<UUID> userIds, String kind, UUID roomId, String extraJson) {
        if (userIds == null || userIds.isEmpty()) return;
        // Nilai hanya berasal dari konstanta internal dan UUID, jadi aman dirangkai langsung.
        String payload = "{\"kind\":\"" + kind + "\",\"roomId\":\"" + roomId + "\""
            + (extraJson == null ? "" : ",\"message\":" + extraJson) + "}";
        for (UUID userId : userIds) {
            Set<SseEmitter> mine = clients.get(userId);
            if (mine == null) continue;
            for (SseEmitter emitter : mine) {
                try {
                    emitter.send(SseEmitter.event().name("chat").data(payload));
                } catch (Exception e) {
                    remove(userId, emitter);
                }
            }
        }
    }

    private void pingAll() {
        clients.forEach((userId, emitters) -> {
            for (SseEmitter emitter : emitters) {
                try {
                    emitter.send(SseEmitter.event().comment("ping"));
                } catch (Exception e) {
                    remove(userId, emitter);
                }
            }
        });
    }

    private void remove(UUID userId, SseEmitter emitter) {
        Set<SseEmitter> mine = clients.get(userId);
        if (mine == null) return;
        mine.remove(emitter);
        if (mine.isEmpty()) clients.remove(userId, mine);
        try {
            emitter.complete();
        } catch (Exception ignored) {
            // Sudah selesai atau terputus.
        }
    }

    @PreDestroy
    void shutdown() {
        heartbeat.shutdownNow();
        clients.values().forEach(set -> set.forEach(SseEmitter::complete));
        clients.clear();
    }
}