package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.PortfolioVisibility;
import com.gakbisa.backend.domain.Report;
import com.gakbisa.backend.domain.ReportStatus;
import com.gakbisa.backend.domain.ReportTargetType;
import com.gakbisa.backend.domain.SessionStatus;
import com.gakbisa.backend.domain.Skill;
import com.gakbisa.backend.domain.SkillCategory;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.dto.CategoryRow;
import com.gakbisa.backend.dto.SkillRow;
import com.gakbisa.backend.repository.BarterRequestRepository;
import com.gakbisa.backend.repository.LearningSessionRepository;
import com.gakbisa.backend.repository.NotificationRepository;
import com.gakbisa.backend.repository.PortfolioRepository;
import com.gakbisa.backend.repository.ReportRepository;
import com.gakbisa.backend.repository.ReviewRepository;
import com.gakbisa.backend.repository.SkillCategoryRepository;
import com.gakbisa.backend.repository.SkillRepository;
import com.gakbisa.backend.repository.UserRepository;
import com.gakbisa.backend.repository.UserSkillRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/** Fungsi panel admin (proposal §4.2): kategori, moderasi, laporan, ringkasan sistem. */
@Service
public class AdminService {

    private final SkillCategoryRepository categories;
    private final SkillRepository skills;
    private final UserRepository users;
    private final UserSkillRepository userSkills;
    private final ReportRepository reports;
    private final PortfolioRepository portfolios;
    private final BarterRequestRepository barter;
    private final LearningSessionRepository sessions;
    private final ReviewRepository reviews;
    private final NotificationRepository notifications;
    private final PasswordEncoder encoder;
    private final NotificationService notificationsService;

    public AdminService(SkillCategoryRepository categories, SkillRepository skills, UserRepository users,
                        UserSkillRepository userSkills, ReportRepository reports, PortfolioRepository portfolios,
                        BarterRequestRepository barter, LearningSessionRepository sessions,
                        ReviewRepository reviews, NotificationRepository notifications,
                        PasswordEncoder encoder, NotificationService notificationsService) {
        this.categories = categories;
        this.skills = skills;
        this.users = users;
        this.userSkills = userSkills;
        this.reports = reports;
        this.portfolios = portfolios;
        this.barter = barter;
        this.sessions = sessions;
        this.reviews = reviews;
        this.notifications = notifications;
        this.encoder = encoder;
        this.notificationsService = notificationsService;
    }

    // ---- Kategori & keahlian ----

    @Transactional
    public SkillCategory upsertCategory(String name, String description) {
        if (name == null || name.isBlank()) throw new ValidationException("Nama kategori wajib diisi");
        SkillCategory c = categories.findByNameIgnoreCase(name.trim())
            .orElseGet(SkillCategory::new);
        c.setName(name.trim());
        c.setDescription(description);
        return categories.save(c);
    }

    @Transactional
    public Skill upsertSkill(String name, UUID categoryId, String description) {
        if (name == null || name.isBlank()) throw new ValidationException("Nama keahlian wajib diisi");
        SkillCategory cat = categories.findById(categoryId)
            .orElseThrow(() -> new NotFoundException("Kategori tidak ditemukan"));
        Skill s = skills.findByNameIgnoreCase(name.trim()).orElseGet(Skill::new);
        s.setName(name.trim());
        s.setCategory(cat);
        s.setDescription(description);
        return skills.save(s);
    }

    @Transactional
    public SkillCategory updateCategory(UUID id, String name, String description) {
        SkillCategory c = categories.findById(id)
            .orElseThrow(() -> new NotFoundException("Kategori tidak ditemukan"));
        if (name == null || name.isBlank()) throw new ValidationException("Nama kategori wajib diisi");
        String clean = name.trim();
        if (clean.length() > 80) throw new ValidationException("Nama kategori maksimal 80 karakter");
        categories.findByNameIgnoreCase(clean)
            .filter(other -> !other.getId().equals(id))
            .ifPresent(other -> { throw new ValidationException("Nama kategori itu sudah dipakai"); });
        c.setName(clean);
        c.setDescription(description == null || description.isBlank() ? null : description.trim());
        return categories.save(c);
    }

    @Transactional
    public void deleteCategory(UUID id) {
        SkillCategory c = categories.findById(id)
            .orElseThrow(() -> new NotFoundException("Kategori tidak ditemukan"));
        if (!skills.findByCategory_Id(id).isEmpty()) {
            throw new ValidationException("Kategori masih punya keahlian. Pindahkan atau hapus keahliannya lebih dulu.");
        }
        categories.delete(c);
    }

    @Transactional
    public Skill updateSkill(UUID id, String name, UUID categoryId, String description) {
        Skill s = skills.findById(id).orElseThrow(() -> new NotFoundException("Keahlian tidak ditemukan"));
        if (name == null || name.isBlank()) throw new ValidationException("Nama keahlian wajib diisi");
        String clean = name.trim();
        if (clean.length() > 100) throw new ValidationException("Nama keahlian maksimal 100 karakter");
        skills.findByNameIgnoreCase(clean)
            .filter(other -> !other.getId().equals(id))
            .ifPresent(other -> { throw new ValidationException("Nama keahlian itu sudah dipakai"); });
        SkillCategory cat = categories.findById(categoryId)
            .orElseThrow(() -> new NotFoundException("Kategori tidak ditemukan"));
        s.setName(clean);
        s.setCategory(cat);
        s.setDescription(description == null || description.isBlank() ? null : description.trim());
        return skills.save(s);
    }

    @Transactional
    public void deleteSkill(UUID id) {
        Skill s = skills.findById(id).orElseThrow(() -> new NotFoundException("Keahlian tidak ditemukan"));
        if (userSkills.existsBySkill_Id(id)) {
            throw new ValidationException("Keahlian ini masih dipakai di profil pengguna, jadi belum bisa dihapus.");
        }
        skills.delete(s);
    }

    /** Kategori beserta keahliannya; keyword menyaring nama kategori, deskripsi, atau nama keahlian. */
    @Transactional(readOnly = true)
    public List<CategoryRow> categoriesWithSkills(String keyword) {
        String q = keyword == null ? "" : keyword.trim().toLowerCase(Locale.ROOT);
        List<SkillCategory> all = categories.findAll().stream()
            .sorted(Comparator.comparing(SkillCategory::getName, String.CASE_INSENSITIVE_ORDER))
            .toList();

        Map<UUID, Long> usage = new LinkedHashMap<>();
        List<UUID> skillIds = all.stream()
            .flatMap(c -> skills.findByCategory_Id(c.getId()).stream())
            .map(Skill::getId)
            .toList();
        if (!skillIds.isEmpty()) {
            for (UserSkillRepository.SkillUsage row : userSkills.countUsageBySkillIds(skillIds)) {
                usage.put(row.getSkillId(), row.getTotal());
            }
        }

        List<CategoryRow> rows = new ArrayList<>();
        for (SkillCategory c : all) {
            List<Skill> categorySkills = skills.findByCategory_Id(c.getId()).stream()
                .sorted(Comparator.comparing(Skill::getName, String.CASE_INSENSITIVE_ORDER))
                .toList();
            List<SkillRow> skillRows = categorySkills.stream()
                .map(s -> new SkillRow(s.getId(), s.getName(), s.getDescription(),
                    usage.getOrDefault(s.getId(), 0L)))
                .toList();
            boolean matches = q.isEmpty()
                || containsIgnoreCase(c.getName(), q)
                || containsIgnoreCase(c.getDescription(), q)
                || skillRows.stream().anyMatch(s -> containsIgnoreCase(s.getName(), q));
            if (!matches) continue;
            rows.add(new CategoryRow(c.getId(), c.getName(), c.getDescription(),
                skillRows.stream().map(SkillRow::getName).toList(), skillRows));
        }
        return rows;
    }

    @Transactional(readOnly = true)
    public List<CategoryRow> categoriesWithSkills() {
        return categoriesWithSkills(null);
    }

    private static boolean containsIgnoreCase(String value, String needle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(needle);
    }

    // ---- Laporan ----

    @Transactional
    public Report createReport(UUID reporterId, ReportTargetType targetType, UUID targetId, String reason) {
        User reporter = users.findById(reporterId).orElseThrow(() -> new NotFoundException("Pelapor tidak ditemukan"));
        if (reason == null || reason.isBlank()) throw new ValidationException("Alasan laporan wajib diisi");
        if (targetType == ReportTargetType.PORTFOLIO) {
            if (!portfolios.existsById(targetId)) throw new NotFoundException("Portofolio yang dilaporkan tidak ditemukan");
        } else {
            if (!users.existsById(targetId)) throw new NotFoundException("Pengguna yang dilaporkan tidak ditemukan");
            if (targetId.equals(reporterId)) throw new ValidationException("Tidak dapat melaporkan diri sendiri");
        }
        Report r = new Report();
        r.setReporter(reporter);
        r.setTargetType(targetType);
        r.setTargetId(targetId);
        r.setReason(reason.trim());
        r.setStatus(ReportStatus.OPEN);
        return reports.save(r);
    }

    @Transactional
    public Report reviewReport(UUID adminId, UUID reportId, ReportStatus decision, boolean hidePortfolio, boolean suspendUser) {
        Report r = reports.findById(reportId).orElseThrow(() -> new NotFoundException("Laporan tidak ditemukan"));
        if (decision == ReportStatus.OPEN) throw new ValidationException("Pilih keputusan REVIEWING/RESOLVED/DISMISSED");
        r.setStatus(decision);
        Report saved = reports.save(r);

        if (decision == ReportStatus.RESOLVED) {
            if (hidePortfolio && r.getTargetType() == ReportTargetType.PORTFOLIO) {
                portfolios.findById(r.getTargetId()).ifPresent(p -> {
                    p.setVisibility(PortfolioVisibility.PRIVATE);
                    portfolios.save(p);
                    notificationsService.push(p.getUser(), NotificationService.TYPE_MODERATION, "Karya disembunyikan",
                        "Portofolio '" + p.getTitle() + "' diubah menjadi privat oleh moderator.");
                });
            }
            if (suspendUser && r.getTargetType() == ReportTargetType.USER) {
                users.findById(r.getTargetId()).ifPresent(u -> {
                    u.setStatus(AccountStatus.SUSPENDED);
                    users.save(u);
                    notificationsService.push(u, NotificationService.TYPE_MODERATION, "Akun dibatasi",
                        "Akun kamu dibatasi berdasarkan keputusan moderasi.");
                });
            }
        }
        notificationsService.push(r.getReporter(), NotificationService.TYPE_MODERATION, "Laporan ditinjau",
            "Laporanmu berstatus " + decision + " (peninjau: admin " + adminId + ").");
        return saved;
    }

    @Transactional(readOnly = true)
    public List<Report> reportsByStatus(ReportStatus status) {
        return reports.findByStatusWithReporter(status);
    }

    @Transactional(readOnly = true)
    public Page<Report> reportsByStatus(ReportStatus status, Pageable pageable) {
        return reports.findByStatusWithReporter(status, pageable);
    }

    /**
     * Laporan yang masih menunggu keputusan (OPEN + REVIEWING), terbaru duluan.
     * Dua query lalu diurut di memori: daftar moderasi selalu kecil dan ini dipakai
     * di dashboard, bukan di jalur transaksi.
     */
    @Transactional(readOnly = true)
    public List<Report> pendingReports(int limit) {
        List<Report> waiting = new ArrayList<>(reports.findByStatusWithReporter(ReportStatus.OPEN));
        waiting.addAll(reports.findByStatusWithReporter(ReportStatus.REVIEWING));
        waiting.sort(Comparator.comparing((Report report) -> report.getCreatedAt()).reversed());
        return waiting.isEmpty() ? waiting : waiting.subList(0, Math.min(limit, waiting.size()));
    }

    /** Antrean moderasi berpaginasi: status (null = semua yang menunggu), kata kunci, dan umur laporan. */
    @Transactional(readOnly = true)
    public Page<Report> searchReports(ReportStatus status, String keyword, Integer days, Pageable pageable) {
        Collection<ReportStatus> statuses = status == null
            ? List.of(ReportStatus.OPEN, ReportStatus.REVIEWING)
            : List.of(status);
        String q = keyword == null ? "" : keyword.trim();
        Integer window = days == null ? 0 : days;
        boolean allTime = window <= 0;
        Instant from = allTime ? Instant.now() : Instant.now().minus(window, ChronoUnit.DAYS);
        return reports.search(statuses, q, allTime, from, pageable);
    }

    // ---- Pengguna ----

    @Transactional(readOnly = true)
    public List<User> listUsers() {
        return users.findAll();
    }

    @Transactional(readOnly = true)
    public Page<User> listUsers(Pageable pageable) {
        return users.findAll(pageable);
    }

    @Transactional(readOnly = true)
    public Page<User> searchUsers(String keyword, UserRole role, AccountStatus status, Pageable pageable) {
        String q = keyword == null ? "" : keyword.trim();
        return users.search(q, role == null, role, status == null, status, pageable);
    }

    @Transactional(readOnly = true)
    public User requireUser(UUID id) {
        return users.findById(id).orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
    }

    @Transactional
    public User createUser(UUID adminId, String fullName, String email, String password,
                           String campus, UserRole role, AccountStatus status) {
        requireAdmin(adminId);
        String name = requireText(fullName, "Nama wajib diisi", 120, "Nama maksimal 120 karakter");
        String mail = normalizeEmail(email);
        if (users.existsByEmail(mail)) throw new ValidationException("Email itu sudah terdaftar");
        validatePassword(password);
        User u = new User();
        u.setFullName(name);
        u.setEmail(mail);
        u.setPasswordHash(encoder.encode(password));
        u.setCampus(normalizeOptional(campus, 150, "Kampus maksimal 150 karakter"));
        u.setRole(role == null ? UserRole.STUDENT : role);
        u.setStatus(status == null ? AccountStatus.ACTIVE : status);
        return users.save(u);
    }

    @Transactional
    public User updateUser(UUID adminId, UUID targetId, String fullName, String email, String campus,
                           UserRole role, AccountStatus status, String newPassword) {
        User admin = requireAdmin(adminId);
        User target = requireUser(targetId);
        String name = requireText(fullName, "Nama wajib diisi", 120, "Nama maksimal 120 karakter");
        String mail = normalizeEmail(email);
        UserRole newRole = role == null ? target.getRole() : role;
        AccountStatus newStatus = status == null ? target.getStatus() : status;
        guardAdminInvariants(admin, target, newRole, newStatus);

        users.findByEmail(mail)
            .filter(other -> !other.getId().equals(targetId))
            .ifPresent(other -> { throw new ValidationException("Email itu sudah dipakai akun lain"); });

        target.setFullName(name);
        target.setEmail(mail);
        target.setCampus(normalizeOptional(campus, 150, "Kampus maksimal 150 karakter"));
        target.setRole(newRole);
        target.setStatus(newStatus);
        if (newPassword != null && !newPassword.isBlank()) {
            validatePassword(newPassword);
            target.setPasswordHash(encoder.encode(newPassword));
        }
        return users.save(target);
    }

    @Transactional
    public void deleteUser(UUID adminId, UUID targetId) {
        User admin = requireAdmin(adminId);
        if (adminId.equals(targetId)) throw new ValidationException("Tidak dapat menghapus akun sendiri");
        User target = requireUser(targetId);
        if (target.getRole() == UserRole.ADMIN && target.getStatus() == AccountStatus.ACTIVE
                && users.countByRoleAndStatus(UserRole.ADMIN, AccountStatus.ACTIVE) <= 1) {
            throw new ValidationException("Ini satu-satunya admin aktif. Angkat admin lain dulu.");
        }
        if (hasHistory(targetId)) {
            throw new ValidationException("Akun ini punya riwayat (barter, sesi, portofolio, ulasan, atau notifikasi). "
                + "Gunakan Suspend agar riwayat tetap utuh.");
        }
        try {
            users.delete(target);
            users.flush();
        } catch (DataIntegrityViolationException e) {
            // Relasi lain tanpa cascade (mis. kunci chat) tetap menahan penghapusan.
            throw new ValidationException("Akun ini masih terhubung ke data lain. Gunakan Suspend sebagai gantinya.");
        }
    }

    private boolean hasHistory(UUID userId) {
        return userSkills.existsByUserId(userId)
            || portfolios.countByUserId(userId) > 0
            || barter.existsByRequesterIdOrTargetUserId(userId, userId)
            || reviews.existsByReviewerIdOrRevieweeId(userId, userId)
            || notifications.existsByUserId(userId)
            || reports.existsByReporterId(userId);
    }

    @Transactional
    public User setAccountStatus(UUID adminId, UUID targetUserId, AccountStatus status) {
        User admin = requireAdmin(adminId);
        User target = requireUser(targetUserId);
        guardAdminInvariants(admin, target, target.getRole(), status);
        target.setStatus(status);
        return users.save(target);
    }

    /** Aksi massal: akun yang dilindungi atau tidak ditemukan dilewati, bukan menggagalkan semuanya. */
    @Transactional
    public int[] setAccountStatusBulk(UUID adminId, Collection<UUID> ids, AccountStatus status) {
        if (ids == null || ids.isEmpty()) throw new ValidationException("Pilih minimal satu pengguna.");
        int updated = 0;
        int skipped = 0;
        for (UUID id : ids) {
            try {
                setAccountStatus(adminId, id, status);
                updated++;
            } catch (ValidationException | NotFoundException e) {
                skipped++;
            }
        }
        return new int[]{updated, skipped};
    }

    private User requireAdmin(UUID adminId) {
        User admin = users.findById(adminId).orElseThrow(() -> new NotFoundException("Admin tidak ditemukan"));
        if (admin.getRole() != UserRole.ADMIN) throw new ForbiddenException("Akses admin diperlukan");
        return admin;
    }

    private void guardAdminInvariants(User admin, User target, UserRole newRole, AccountStatus newStatus) {
        boolean self = target.getId().equals(admin.getId());
        if (self && newRole != UserRole.ADMIN) {
            throw new ValidationException("Tidak dapat menurunkan role akun sendiri.");
        }
        if (self && newStatus != AccountStatus.ACTIVE) {
            throw new ValidationException("Tidak dapat menonaktifkan akun sendiri.");
        }
        boolean losesAdmin = target.getRole() == UserRole.ADMIN
            && (newRole != UserRole.ADMIN || newStatus != AccountStatus.ACTIVE);
        if (losesAdmin && target.getStatus() == AccountStatus.ACTIVE
                && users.countByRoleAndStatus(UserRole.ADMIN, AccountStatus.ACTIVE) <= 1) {
            throw new ValidationException("Harus tersisa minimal satu admin aktif.");
        }
    }

    private String requireText(String value, String emptyMessage, int max, String tooLongMessage) {
        if (value == null || value.isBlank()) throw new ValidationException(emptyMessage);
        String clean = value.trim();
        if (clean.length() > max) throw new ValidationException(tooLongMessage);
        return clean;
    }

    private String normalizeEmail(String email) {
        String clean = requireText(email, "Email wajib diisi", 254, "Email maksimal 254 karakter");
        String normalized = clean.toLowerCase(Locale.ROOT);
        if (!normalized.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new ValidationException("Format email tidak valid");
        }
        return normalized;
    }

    private String normalizeOptional(String value, int max, String tooLongMessage) {
        if (value == null || value.isBlank()) return null;
        String clean = value.trim();
        if (clean.length() > max) throw new ValidationException(tooLongMessage);
        return clean;
    }

    private void validatePassword(String password) {
        if (password == null || password.length() < 8 || password.length() > 72) {
            throw new ValidationException("Password 8-72 karakter");
        }
    }

    // ---- Ringkasan dashboard ----

    @Transactional(readOnly = true)
    public Map<String, Long> dashboardSummary() {
        Map<String, Long> m = new LinkedHashMap<>();
        m.put("users", users.count());
        m.put("students", users.countByRole(UserRole.STUDENT));
        m.put("portfolios", portfolios.count());
        m.put("barterRequests", barter.count());
        m.put("sessionsCompleted", sessions.countByStatus(SessionStatus.COMPLETED));
        m.put("openReports", reports.countByStatus(ReportStatus.OPEN) + reports.countByStatus(ReportStatus.REVIEWING));
        return m;
    }
}