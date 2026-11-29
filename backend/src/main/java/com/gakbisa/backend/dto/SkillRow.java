package com.gakbisa.backend.dto;

import java.util.UUID;

/** Baris keahlian di halaman kelola admin, lengkap dengan jumlah pengguna yang memakainya. */
public class SkillRow {

    private final UUID id;
    private final String name;
    private final String description;
    private final long users;

    public SkillRow(UUID id, String name, String description, long users) {
        this.id = id;
        this.name = name;
        this.description = description;
        this.users = users;
    }

    public UUID getId() { return id; }

    public String getName() { return name; }

    public String getDescription() { return description; }

    public long getUsers() { return users; }
}