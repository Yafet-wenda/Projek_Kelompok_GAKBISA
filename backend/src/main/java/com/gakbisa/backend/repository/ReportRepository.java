package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.Report;
import com.gakbisa.backend.domain.ReportStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface ReportRepository extends JpaRepository<Report, UUID> {

    /**
     * Laporan dengan nama pelapor ikut termuat. Join fetch diperlukan karena
     * open-in-view dimatikan: halaman admin membaca reporter di luar transaksi.
     */
    @Query("select r from Report r join fetch r.reporter where r.status = :status order by r.createdAt desc")
    List<Report> findByStatusWithReporter(@Param("status") ReportStatus status);

    @Query(value = "select r from Report r join fetch r.reporter where r.status = :status",
        countQuery = "select count(r) from Report r where r.status = :status")
    Page<Report> findByStatusWithReporter(@Param("status") ReportStatus status, Pageable pageable);

    long countByStatus(ReportStatus status);

    boolean existsByReporterId(UUID reporterId);

    /** Pencarian antrean moderasi: status, kata kunci alasan/pelapor, dan batas waktu masuk. */
    @Query(value = """
        select r from Report r join fetch r.reporter
        where r.status in :statuses
          and (:keyword = '' or lower(r.reason) like lower(concat('%', :keyword, '%'))
               or lower(r.reporter.fullName) like lower(concat('%', :keyword, '%')))
          and (:allTime = true or r.createdAt >= :from)
        order by r.createdAt desc
        """,
        countQuery = """
        select count(r) from Report r
        where r.status in :statuses
          and (:keyword = '' or lower(r.reason) like lower(concat('%', :keyword, '%'))
               or lower(r.reporter.fullName) like lower(concat('%', :keyword, '%')))
          and (:allTime = true or r.createdAt >= :from)
        """)
    Page<Report> search(@Param("statuses") Collection<ReportStatus> statuses,
                        @Param("keyword") String keyword,
                        @Param("allTime") boolean allTime, @Param("from") Instant from,
                        Pageable pageable);
}
