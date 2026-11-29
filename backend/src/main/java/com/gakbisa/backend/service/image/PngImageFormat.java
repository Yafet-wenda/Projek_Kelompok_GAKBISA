package com.gakbisa.backend.service.image;

import org.springframework.stereotype.Component;

/** PBO: overriding metode matches() dari abstract class. */
@Component
public class PngImageFormat extends SignatureImageFormat {

    public PngImageFormat() {
        super("png", "PNG");
    }

    @Override
    public boolean matches(byte[] content) {
        return bytesAt(content, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    }
}