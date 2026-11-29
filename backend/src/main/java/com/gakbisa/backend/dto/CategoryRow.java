package com.gakbisa.backend.dto;

import java.util.List;
import java.util.UUID;

/**
 * Baris kategori beserta daftar keahlian di bawahnya, untuk halaman kelola admin.
 * Getter biasa (bukan record) karena Thymeleaf membaca properti lewat getter.
 * {@code skills} tetap berisi nama saja agar kontrak REST lama tidak berubah;
 * {@code skillRows} dipakai halaman admin untuk edit/hapus dan hitungan pemakai.
 */
public class CategoryRow {

    private final UUID id;
    private final String name;
    private final String description;
    private final List<String> skills;
    private final List<SkillRow> skillRows;

    public CategoryRow(UUID id, String name, String description, List<String> skills, List<SkillRow> skillRows) {
        this.id = id;
        this.name = name;
        this.description = description;
        this.skills = skills;
        this.skillRows = skillRows;
    }

    public UUID getId() { return id; }

    public String getName() { return name; }

    public String getDescription() { return description; }

    public List<String> getSkills() { return skills; }

    public List<SkillRow> getSkillRows() { return skillRows; }
}