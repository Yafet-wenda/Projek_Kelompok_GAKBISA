package com.gakbisa.backend.security;

/**
 * Kebijakan CSP bersama untuk halaman SSR dan API. Sumber eksternal hanya
 * Google Fonts dan Jitsi 8x8 (video sesi belajar).
 */
public final class ContentSecurityPolicy {

    public static final String DIRECTIVES = String.join("; ",
        "default-src 'self'",
        "script-src 'self' https://8x8.vc",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://8x8.vc",
        "media-src 'self' blob:",
        "connect-src 'self' https://8x8.vc",
        "frame-src https://8x8.vc https://*.8x8.vc",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'");

    private ContentSecurityPolicy() {
    }
}