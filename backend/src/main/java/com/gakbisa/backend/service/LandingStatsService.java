package com.gakbisa.backend.service;

import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.SkillType;
import com.gakbisa.backend.repository.UserRepository;
import com.gakbisa.backend.repository.UserSkillRepository;
import org.springframework.stereotype.Service;

/**
 * Angka nyata untuk hero landing page. Dipakai dua jalur: render awal halaman
 * (SSR) dan endpoint JSON yang di-polling browser agar angkanya tetap segar.
 */
@Service
public class LandingStatsService {

    private final UserRepository users;
    private final UserSkillRepository userSkills;

    public LandingStatsService(UserRepository users, UserSkillRepository userSkills) {
        this.users = users;
        this.userSkills = userSkills;
    }

    public Stats current() {
        return new Stats(
            users.countByStatus(AccountStatus.ACTIVE),
            userSkills.countByType(SkillType.OFFER));
    }

    public record Stats(long activeUsers, long offeredSkills) {
    }
}