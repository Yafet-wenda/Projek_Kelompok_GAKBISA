package com.gakbisa.backend.service.image;

import org.springframework.stereotype.Component;

/** PBO: overriding metode matches() dari abstract class. */
@Component
public class WebpImageFormat extends SignatureImageFormat {

    public WebpImageFormat() {
        super("webp", "WEBP");
    }

    @Override
    public boolean matches(byte[] content) {
        return bytesAt(content, 0, 'R', 'I', 'F', 'F')
            && bytesAt(content, 8, 'W', 'E', 'B', 'P');
    }
}