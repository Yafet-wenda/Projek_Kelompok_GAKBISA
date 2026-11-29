package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.service.AccountSecurityService;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

@Controller
public class AccountSecurityController {

    private final AccountSecurityService accountSecurity;

    public AccountSecurityController(AccountSecurityService accountSecurity) {
        this.accountSecurity = accountSecurity;
    }

    @GetMapping("/lupa-sandi")
    public String forgotForm() {
        return "auth/forgot-password";
    }

    @PostMapping("/lupa-sandi")
    public String forgot(@RequestParam(value = "email", required = false) String email, Model model) {
        accountSecurity.requestPasswordReset(email);
        // Pesan sama untuk email terdaftar maupun tidak, agar tidak bisa dipakai menebak akun.
        model.addAttribute("sent", true);
        return "auth/forgot-password";
    }

    @GetMapping("/reset-sandi")
    public String resetForm(@RequestParam(value = "token", required = false) String token, Model model) {
        model.addAttribute("token", token == null ? "" : token);
        return "auth/reset-password";
    }

    @PostMapping("/reset-sandi")
    public String reset(@RequestParam(value = "token", required = false) String token,
                        @RequestParam(value = "password", required = false) String password,
                        @RequestParam(value = "passwordConfirm", required = false) String passwordConfirm,
                        Model model, RedirectAttributes ra) {
        if (password == null || !password.equals(passwordConfirm)) {
            model.addAttribute("token", token == null ? "" : token);
            model.addAttribute("error", "Kedua kolom kata sandi harus sama.");
            return "auth/reset-password";
        }
        try {
            accountSecurity.resetPassword(token, password);
        } catch (ValidationException e) {
            model.addAttribute("token", token == null ? "" : token);
            model.addAttribute("error", e.getMessage());
            return "auth/reset-password";
        }
        ra.addFlashAttribute("success", "Kata sandi baru tersimpan. Silakan masuk kembali.");
        return "redirect:/login";
    }

    @GetMapping("/verifikasi-email")
    public String verify(@RequestParam(value = "token", required = false) String token,
                         Authentication authentication, RedirectAttributes ra) {
        boolean ok = accountSecurity.verifyEmail(token);
        ra.addFlashAttribute(ok ? "success" : "error",
            ok ? "Email berhasil diverifikasi." : "Tautan verifikasi tidak valid atau sudah kedaluwarsa.");
        // Pengguna yang sedang masuk melihat flash di dasbor; /login akan memantul ke dasbor
        // dan flash-nya hilang di tengah jalan.
        boolean loggedIn = authentication != null && authentication.isAuthenticated()
            && !(authentication instanceof AnonymousAuthenticationToken);
        return loggedIn ? "redirect:/dashboard" : "redirect:/login";
    }

    @PostMapping("/verifikasi-email/kirim-ulang")
    public String resend(RedirectAttributes ra) {
        accountSecurity.resendVerification(CurrentUser.id());
        ra.addFlashAttribute("success", "Tautan verifikasi baru sudah dikirim ke emailmu.");
        return "redirect:/dashboard";
    }
}