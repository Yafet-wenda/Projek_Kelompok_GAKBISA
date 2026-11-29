package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.GlobalExceptionHandler;
import com.gakbisa.backend.domain.AccountStatus;
import com.gakbisa.backend.domain.User;
import com.gakbisa.backend.domain.UserRole;
import com.gakbisa.backend.security.GakbisaUserDetails;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.UUID;

abstract class ControllerMvcTestSupport {
    static final UUID USER_ID = UUID.fromString("11111111-1111-4111-8111-111111111111");

    static MockMvc mvc(Object controller) {
        return MockMvcBuilders.standaloneSetup(controller)
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();
    }

    static User user(UserRole role) {
        User user = new User();
        user.setId(USER_ID);
        user.setFullName("Mahasiswa Uji");
        user.setEmail("uji@example.test");
        user.setPasswordHash("hash");
        user.setRole(role);
        user.setStatus(AccountStatus.ACTIVE);
        return user;
    }

    static void authenticate(UserRole role) {
        GakbisaUserDetails principal = new GakbisaUserDetails(user(role));
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(principal, "test", principal.getAuthorities()));
    }

    static void clearAuthentication() {
        SecurityContextHolder.clearContext();
    }
}
