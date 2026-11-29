package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.AppExceptions.UnauthorizedException;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.dto.UserDto;
import com.gakbisa.backend.security.JwtService;
import com.gakbisa.backend.service.AuthService;
import com.gakbisa.backend.service.LoginService;
import com.gakbisa.backend.service.SupabaseAuthService;
import com.gakbisa.backend.service.UserService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;

import static com.gakbisa.backend.controller.ControllerMvcTestSupport.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AuthControllersMvcTest extends ControllerMvcTestSupport {
    @AfterEach void cleanup() { clearAuthentication(); }

    @Test
    void healthPublikMengembalikanStatusOk() throws Exception {
        MockMvc mvc = mvc(new AuthTokenController(mock(LoginService.class)));
        mvc.perform(get("/api/health"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void loginGagalMengembalikan401DenganPesanUmum() throws Exception {
        LoginService login = mock(LoginService.class);
        when(login.login("uji@example.test", "salah")).thenThrow(new UnauthorizedException("Email atau password salah"));
        mvc(new AuthTokenController(login)).perform(post("/api/auth/login")
                .contentType("application/json").content("{\"email\":\"uji@example.test\",\"password\":\"salah\"}"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail").value("Email atau password salah"));
    }

    @Test
    void loginBerhasilMengembalikanTokenDanProfil() throws Exception {
        LoginService login = mock(LoginService.class);
        when(login.login("uji@example.test", "benar")).thenReturn(
            new LoginService.LoginResult(user(UserRole.STUDENT), new JwtService.IssuedToken("jwt-test", 600)));
        mvc(new AuthTokenController(login)).perform(post("/api/auth/login")
                .contentType("application/json").content("{\"email\":\"uji@example.test\",\"password\":\"benar\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.accessToken").value("jwt-test"))
            .andExpect(jsonPath("$.user.fullName").value("Mahasiswa Uji"));
    }

    @Test
    void authControllerMengembalikanProfilUntukPenggunaAktif() throws Exception {
        authenticate(UserRole.STUDENT);
        UserService users = mock(UserService.class);
        when(users.require(USER_ID)).thenReturn(user(UserRole.STUDENT));
        AuthController controller = new AuthController(mock(AuthService.class), users, mock(SupabaseAuthService.class));
        mvc(controller).perform(get("/api/me"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(USER_ID.toString()))
            .andExpect(jsonPath("$.email").value("uji@example.test"));
    }

    @Test
    void meControllerMeneruskanPerubahanProfilPenggunaLogin() throws Exception {
        authenticate(UserRole.STUDENT);
        UserService users = mock(UserService.class);
        when(users.updateProfile(eq(USER_ID), eq(USER_ID), eq("Nama Baru"), eq("Bio"), isNull(), isNull(), isNull(), isNull()))
            .thenReturn(user(UserRole.STUDENT));
        mvc(new MeController(users)).perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/me")
                .contentType("application/json").content("{\"fullName\":\"Nama Baru\",\"bio\":\"Bio\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.fullName").value("Mahasiswa Uji"));
    }
}
