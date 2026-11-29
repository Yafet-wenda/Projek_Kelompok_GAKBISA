package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserRole;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);

    long countByStatus(AccountStatus status);

    long countByRole(UserRole role);

    long countByRoleAndStatus(UserRole role, AccountStatus status);

    /**
     * Pencarian panel admin: nama/email/kampus, dengan filter role dan status opsional.
     * Boolean pengisi dipakai agar PostgreSQL tidak perlu menebak tipe parameter null.
     */
    @Query("""
        select u from User u
        where (:keyword = '' or lower(u.fullName) like lower(concat('%', :keyword, '%'))
               or lower(u.email) like lower(concat('%', :keyword, '%'))
               or lower(coalesce(u.campus, '')) like lower(concat('%', :keyword, '%')))
          and (:allRoles = true or u.role = :role)
          and (:allStatuses = true or u.status = :status)
        """)
    Page<User> search(@Param("keyword") String keyword,
                      @Param("allRoles") boolean allRoles, @Param("role") UserRole role,
                      @Param("allStatuses") boolean allStatuses, @Param("status") AccountStatus status,
                      Pageable pageable);
}
