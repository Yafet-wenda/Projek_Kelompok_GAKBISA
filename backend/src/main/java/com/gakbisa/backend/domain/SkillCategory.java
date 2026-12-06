package com.gakbisa.backend.domain;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.UuidGenerator;

import java.util.UUID;

@Entity
@Table(name = "skill_categories")
@Getter
@Setter
public class SkillCategory {

    @Id
    @UuidGenerator
    @Column(name = "id", columnDefinition = "uuid")
    private UUID id;

    @Column(name = "name", nullable = false, unique = true, length = 80)
    private String name;

    @Column(name = "description", columnDefinition = "text")
    private String description;

    /** Grup besar tempat kategori ini dirangkum di katalog (mis. "Teknologi & IT"). */
    @Column(name = "group_name", nullable = false, length = 60)
    private String groupName = "Lainnya";

    /** Urutan tampil grup di katalog; makin kecil makin awal. */
    @Column(name = "group_order", nullable = false)
    private int groupOrder = 99;
}