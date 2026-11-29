package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.repository.UserRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/** Pencatatan strike tunggal agar eskalasi admin berjalan konsisten dari semua alur. */
@Service
public class StrikeService {
    private static final int REPEATED_STRIKE_THRESHOLD = 2;

    private final JdbcTemplate jdbc;
    private final UserRepository users;
    private final NotificationService notifications;

    public StrikeService(JdbcTemplate jdbc, UserRepository users, NotificationService notifications) {
        this.jdbc = jdbc;
        this.users = users;
        this.notifications = notifications;
    }

    /**
     * Menambahkan satu strike secara atomik. Eskalasi hanya dikirim ketika jumlah
     * pertama kali mencapai ambang, sehingga strike berikutnya tidak menimbulkan spam.
     */
    @Transactional
    public int addStrike(UUID userId) {
        Integer count = jdbc.queryForObject(
            "UPDATE users SET strike_count=strike_count+1 WHERE id=? RETURNING strike_count",
            Integer.class, userId);
        if (count == null) throw new NotFoundException("Pengguna tidak ditemukan");

        if (count == REPEATED_STRIKE_THRESHOLD) {
            User target = users.findById(userId)
                .orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
            String body = target.getFullName() + " telah mencapai " + count
                + " strike. Tinjau catatan pengguna di panel admin.";
            users.findByRoleAndStatus(UserRole.ADMIN, AccountStatus.ACTIVE)
                .forEach(admin -> notifications.push(admin, NotificationService.TYPE_MODERATION,
                    "Tinjauan strike berulang", body));
        }
        return count;
    }
}
