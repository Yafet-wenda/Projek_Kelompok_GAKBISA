package com.gakbisa.backend.repository;

import com.gakbisa.backend.domain.Skill;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface SkillRepository extends JpaRepository<Skill, UUID> {

    // open-in-view dimatikan, jadi kategori harus ikut diambil. Tanpa ini kategori berupa proxy
    // lazy, dan controller gagal membuat DTO (LazyInitializationException) padahal keahlian
    // sudah tersimpan: frontend menampilkan "Permintaan gagal" walau datanya masuk.
    @EntityGraph(attributePaths = "category")
    Optional<Skill> findByNameIgnoreCase(String name);

    @Override
    @EntityGraph(attributePaths = "category")
    Optional<Skill> findById(UUID id);

    // open-in-view dimatikan, jadi kategori harus ikut diambil atau proxy-nya
    // meledak saat controller mengubah entity menjadi JSON.
    @EntityGraph(attributePaths = "category")
    Page<Skill> findAllBy(Pageable pageable);

    /** Daftar lengkap untuk dropdown katalog: kategorinya ikut termuat. */
    @EntityGraph(attributePaths = "category")
    @Query("select s from Skill s order by s.name")
    List<Skill> findAllWithCategory();

    @EntityGraph(attributePaths = "category")
    Page<Skill> findByCategory_Id(UUID categoryId, Pageable pageable);

    @EntityGraph(attributePaths = "category")
    @Query("""
        select s from Skill s
        where lower(s.name) like lower(concat('%', :keyword, '%'))
           or lower(s.category.name) like lower(concat('%', :keyword, '%'))
        """)
    Page<Skill> search(@Param("keyword") String keyword, Pageable pageable);

    @EntityGraph(attributePaths = "category")
    @Query("""
        select s from Skill s
        where s.category.id = :categoryId
          and (lower(s.name) like lower(concat('%', :keyword, '%'))
            or lower(s.category.name) like lower(concat('%', :keyword, '%')))
        """)
    Page<Skill> searchByCategory(@Param("categoryId") UUID categoryId,
                                 @Param("keyword") String keyword,
                                 Pageable pageable);

    List<Skill> findByCategory_Id(UUID categoryId);

    @EntityGraph(attributePaths = "category")
    Page<Skill> findByCategory_GroupName(String groupName, Pageable pageable);

    @EntityGraph(attributePaths = "category")
    @Query("""
        select s from Skill s
        where s.category.groupName = :groupName
          and (lower(s.name) like lower(concat('%', :keyword, '%'))
            or lower(s.category.name) like lower(concat('%', :keyword, '%')))
        """)
    Page<Skill> searchByGroup(@Param("groupName") String groupName,
                              @Param("keyword") String keyword,
                              Pageable pageable);
}