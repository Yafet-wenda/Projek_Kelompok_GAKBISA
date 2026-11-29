package com.gakbisa.backend.dto;

import com.gakbisa.backend.domain.User;
import lombok.Getter;
import lombok.Setter;

/** Isian formulir tambah/ubah pengguna di panel admin. Password kosong = tidak diubah. */
@Getter
@Setter
public class AdminUserForm {

    private String fullName;
    private String email;
    private String password;
    private String campus;
    private String role;
    private String status;

    public static AdminUserForm empty() {
        AdminUserForm f = new AdminUserForm();
        f.setRole("STUDENT");
        f.setStatus("ACTIVE");
        return f;
    }

    public static AdminUserForm from(User u) {
        AdminUserForm f = new AdminUserForm();
        f.setFullName(u.getFullName());
        f.setEmail(u.getEmail());
        f.setCampus(u.getCampus());
        f.setRole(u.getRole().name());
        f.setStatus(u.getStatus().name());
        return f;
    }
}