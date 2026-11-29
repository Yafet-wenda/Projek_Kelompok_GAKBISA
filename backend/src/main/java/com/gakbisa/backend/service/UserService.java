package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.Skill;
import com.gakbisa.backend.domain.SkillCategory;
import com.gakbisa.backend.domain.SkillLevel;
import com.gakbisa.backend.domain.SkillType;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserSkill;
import com.gakbisa.backend.repository.PortfolioRepository;
import com.gakbisa.backend.repository.ReviewRepository;
import com.gakbisa.backend.repository.SkillCategoryRepository;
import com.gakbisa.backend.repository.SkillRepository;
import com.gakbisa.backend.repository.UserRepository;
import com.gakbisa.backend.repository.UserSkillRepository;
import com.gakbisa.backend.repository.LearningSessionRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
public class UserService {

    private final UserRepository users;
    private final UserSkillRepository userSkills;
    private final SkillRepository skills;
    private final SkillCategoryRepository categories;
    private final PortfolioRepository portfolios;
    private final ReviewRepository reviews;
    private LearningSessionRepository sessions;

    public UserService(UserRepository users, UserSkillRepository userSkills, SkillRepository skills,
                       SkillCategoryRepository categories, PortfolioRepository portfolios, ReviewRepository reviews) {
        this.users = users;
        this.userSkills = userSkills;
        this.skills = skills;
        this.categories = categories;
        this.portfolios = portfolios;
        this.reviews = reviews;
    }

    @Autowired
    public void setLearningSessionRepository(LearningSessionRepository sessions) {
        this.sessions = sessions;
    }

    @Transactional(readOnly = true)
    public User require(UUID id) {
        return users.findById(id).orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
    }

    /** Perbarui profil; hanya pemilik yang boleh mengubah (kecuali admin). */
    @Transactional
    public User updateProfile(UUID actorId, UUID targetId, String fullName, String bio, String campus, String studyProgram, String interests, String avatarPath) {
        User actor = require(actorId);
        if (!actor.getId().equals(targetId) && actor.getRole() != com.gakbisa.backend.domain.UserRole.ADMIN) {
            throw new ForbiddenException("Hanya pemilik atau admin yang dapat mengubah profil");
        }
        User u = require(targetId);
        if (fullName != null && !fullName.isBlank()) u.setFullName(fullName.trim());
        if (bio != null) u.setBio(bio);
        if (campus != null) u.setCampus(campus.trim());
        if (studyProgram != null) u.setStudyProgram(studyProgram.trim());
        if (interests != null) u.setInterests(interests.trim());
        if (avatarPath != null) {
            String clean = avatarPath.trim();
            if (!clean.isBlank() && !clean.matches("(?i)^https://[^\\s]+$")) throw new ValidationException("Avatar harus menggunakan URL HTTPS");
            u.setAvatarPath(clean.isBlank() ? null : clean);
        }
        return users.save(u);
    }

    @Transactional(readOnly = true)
    public List<UserSkill> listSkills(UUID userId, SkillType type) {
        return type == null
            ? userSkills.findByUserId(userId)
            : userSkills.findByUserIdAndType(userId, type);
    }

    /** Tambah keahlian OFFER/WANT beserta level dan catatan. */
    @Transactional
    public UserSkill addSkill(UUID userId, UUID skillId, String skillName,
                              SkillType type, SkillLevel level, String notes) {
        User u = require(userId);
        Skill skill = resolveSkill(skillId, skillName);
        SkillLevel lv = level == null ? SkillLevel.BEGINNER : level;
        if (userSkills.existsByUserIdAndSkill_IdAndType(userId, skill.getId(), type)) {
            throw new ValidationException("Keahlian itu sudah ada di daftar kamu");
        }
        UserSkill us = new UserSkill();
        us.setUser(u);
        us.setSkill(skill);
        us.setType(type);
        us.setLevel(lv);
        us.setNotes(notes);
        return userSkills.save(us);
    }

    /**
     * Keahlian bisa dipilih dari katalog (skillId) atau ditulis langsung (skillName).
     * Nama baru yang belum ada di katalog dibuat di kategori "Lainnya" supaya pengguna
     * tidak perlu menunggu admin; admin tetap yang menentukan kategori akhirnya.
     */
    private Skill resolveSkill(UUID skillId, String skillName) {
        if (skillId != null) {
            return skills.findById(skillId).orElseThrow(() -> new NotFoundException("Keahlian tidak ditemukan"));
        }
        if (skillName == null || skillName.isBlank()) {
            throw new ValidationException("Pilih keahlian dari katalog atau tulis namanya");
        }
        String nama = skillName.trim();
        return skills.findByNameIgnoreCase(nama).orElseGet(() -> skills.save(buatSkillBaru(nama)));
    }

    private Skill buatSkillBaru(String nama) {
        SkillCategory lain = categories.findByNameIgnoreCase("Lainnya").orElseGet(() -> {
            SkillCategory c = new SkillCategory();
            c.setName("Lainnya");
            c.setDescription("Keahlian yang diketik sendiri oleh pengguna; kategorinya belum dirapikan admin");
            return categories.save(c);
        });
        Skill s = new Skill();
        s.setName(nama);
        s.setCategory(lain);
        return s;
    }

    @Transactional
    public void removeSkill(UUID userId, UUID userSkillId) {
        UserSkill us = userSkills.findById(userSkillId)
            .orElseThrow(() -> new NotFoundException("Keahlian pengguna tidak ditemukan"));
        if (!us.getUser().getId().equals(userId)) {
            throw new ForbiddenException("Keahlian itu bukan milikmu");
        }
        userSkills.delete(us);
    }

    @Transactional
    public UserSkill updateSkill(UUID userId, UUID userSkillId, SkillLevel level, String notes) {
        UserSkill us = userSkills.findById(userSkillId)
            .orElseThrow(() -> new NotFoundException("Keahlian pengguna tidak ditemukan"));
        if (!us.getUser().getId().equals(userId)) throw new ForbiddenException("Keahlian itu bukan milikmu");
        if (level != null) us.setLevel(level);
        us.setNotes(notes == null ? null : notes.trim());
        return userSkills.save(us);
    }

    /** Ringkasan reputasi untuk profil: rating rata-rata, jumlah ulasan yang diterima, jumlah portofolio. */
    @Transactional(readOnly = true)
    public ReputationDto reputation(UUID userId) {
        User user = require(userId);
        Double avg = reviews.averageRatingFor(userId);
        return new ReputationDto(
            avg == null ? null : Math.round(avg * 10) / 10.0,
            reviews.countByRevieweeId(userId),
            portfolios.countByUserId(userId),
            user.getStrikeCount()
        );
    }

    public record ReputationDto(Double averageRating, long reviewCount, long portfolioCount, int strikeCount) {}

    /** Kartu profil untuk katalog publik: identitas + reputasi + apa yang dia ajarkan. */
    public record PublicProfile(UUID id, String fullName, String campus, String studyProgram, String interests, String avatarPath, boolean verified, Double averageRating,
                                long reviewCount, long portfolioCount, long completedSessionCount, List<String> offers,
                                int strikeCount) {}

    @Transactional(readOnly = true)
    public PublicProfile publicProfile(UUID userId) {
        User u = require(userId);
        if (u.getStatus() != com.gakbisa.backend.domain.AccountStatus.ACTIVE) {
            throw new NotFoundException("Profil tidak tersedia");
        }
        ReputationDto r = reputation(userId);
        List<String> diajarkan = listSkills(userId, SkillType.OFFER).stream()
            .map(us -> us.getSkill().getName() + " · " + us.getLevel().name())
            .toList();
        return new PublicProfile(u.getId(), u.getFullName(),
            u.getCampus() == null ? "" : u.getCampus(),
            u.getStudyProgram() == null ? "" : u.getStudyProgram(),
            u.getInterests() == null ? "" : u.getInterests(),
            u.getAvatarPath(),
            u.isVerified(), r.averageRating(), r.reviewCount(), r.portfolioCount(),
            sessions == null ? 0 : sessions.countCompletedForUser(userId), diajarkan, r.strikeCount());
    }
}
