package com.gakbisa.backend.controller;

import com.gakbisa.backend.config.MailProperties;
import com.gakbisa.backend.security.JsonSecurityErrors;
import com.gakbisa.backend.security.JwtUserAuthenticationConverter;
import com.gakbisa.backend.security.SecurityConfig;
import com.gakbisa.backend.service.AdminService;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;

import java.util.Map;
import java.util.List;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SecurityAuthorizationMvcTest {
    private static AnnotationConfigWebApplicationContext context;
    private static MockMvc mvc;
    private static AdminService adminService;

    @BeforeAll
    static void setup() {
        context = new AnnotationConfigWebApplicationContext();
        context.register(SecurityConfig.class, SecurityTestBeans.class);
        context.refresh();
        adminService = mock(AdminService.class);
        mvc = MockMvcBuilders.standaloneSetup(new SecurityProbeController(),
                new ReportAdminController(adminService),
                new CampusVerificationController(context.getBean(JdbcTemplate.class), "ac.id",
                    new MailProperties("", "GAKBISA <noreply@example.test>", "https://mail.example.test")))
            .addFilters(context.getBean(FilterChainProxy.class))
            .build();
    }

    @AfterAll
    static void cleanup() { context.close(); }

    @Test
    void endpointTerlindungiMengembalikan401TanpaToken() throws Exception {
        mvc.perform(get("/api/secure/probe"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void endpointAdminMengembalikan403UntukRoleStudent() throws Exception {
        JwtDecoder decoder = context.getBean(JwtDecoder.class);
        JwtUserAuthenticationConverter converter = context.getBean(JwtUserAuthenticationConverter.class);
        Jwt jwt = Jwt.withTokenValue("valid-test-token").header("alg", "none")
            .subject("11111111-1111-4111-8111-111111111111").build();
        when(decoder.decode("valid-test-token")).thenReturn(jwt);
        when(converter.convert(any(Jwt.class))).thenReturn(
            UsernamePasswordAuthenticationToken.authenticated("uji", null,
                List.of(new SimpleGrantedAuthority("ROLE_STUDENT"))));

        mvc.perform(get("/api/admin/integrations/status").header("Authorization", "Bearer valid-test-token"))
            .andExpect(status().isForbidden());
    }

    @Test
    void reviewVerifikasiKampusDitolakUntukRoleStudent() throws Exception {
        JwtDecoder decoder = context.getBean(JwtDecoder.class);
        JwtUserAuthenticationConverter converter = context.getBean(JwtUserAuthenticationConverter.class);
        Jwt jwt = Jwt.withTokenValue("valid-campus-review-token").header("alg", "none")
            .subject("11111111-1111-4111-8111-111111111111").build();
        when(decoder.decode("valid-campus-review-token")).thenReturn(jwt);
        when(converter.convert(any(Jwt.class))).thenReturn(
            UsernamePasswordAuthenticationToken.authenticated("uji", null,
                List.of(new SimpleGrantedAuthority("ROLE_STUDENT"))));

        JdbcTemplate jdbc = context.getBean(JdbcTemplate.class);
        clearInvocations(jdbc);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .post("/api/admin/campus-verifications/{id}/review", UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"))
                .header("Authorization", "Bearer valid-campus-review-token")
                .contentType("application/json").content("{\"approved\":false}"))
            .andExpect(status().isForbidden());
        verifyNoInteractions(jdbc);
    }

    @Test
    void penyesuaianStrikeDitolakUntukRoleStudent() throws Exception {
        JwtDecoder decoder = context.getBean(JwtDecoder.class);
        JwtUserAuthenticationConverter converter = context.getBean(JwtUserAuthenticationConverter.class);
        Jwt jwt = Jwt.withTokenValue("valid-strike-review-token").header("alg", "none")
            .subject("11111111-1111-4111-8111-111111111111").build();
        when(decoder.decode("valid-strike-review-token")).thenReturn(jwt);
        when(converter.convert(any(Jwt.class))).thenReturn(
            UsernamePasswordAuthenticationToken.authenticated("uji", null,
                List.of(new SimpleGrantedAuthority("ROLE_STUDENT"))));

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .patch("/api/admin/users/{id}/strikes", UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"))
                .header("Authorization", "Bearer valid-strike-review-token")
                .contentType("application/json").content("{\"strikeCount\":0,\"note\":\"Tinjauan admin yang valid\"}"))
            .andExpect(status().isForbidden());
        verifyNoInteractions(adminService);
    }

    @Configuration(proxyBeanMethods = false)
    static class SecurityTestBeans {
        @Bean JwtUserAuthenticationConverter jwtConverter() { return mock(JwtUserAuthenticationConverter.class); }
        @Bean JsonSecurityErrors jsonSecurityErrors() { return new JsonSecurityErrors(); }
        @Bean JwtDecoder jwtDecoder() { return mock(JwtDecoder.class); }
        @Bean JdbcTemplate jdbcTemplate() { return mock(JdbcTemplate.class); }
    }

    @RestController
    static class SecurityProbeController {
        @GetMapping("/api/secure/probe") Map<String, String> secure() { return Map.of("ok", "true"); }
        @GetMapping("/api/admin/probe") Map<String, String> admin() { return Map.of("ok", "true"); }
        @GetMapping("/api/admin/integrations/status") Map<String, String> integrationStatus() { return Map.of("ok", "true"); }
    }
}
