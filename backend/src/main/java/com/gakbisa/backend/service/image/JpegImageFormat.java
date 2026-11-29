package com.gakbisa.backend.service.image;

import org.springframework.stereotype.Component;

/** PBO: overriding metode matches() dari abstract class. */
@Component
public class JpegImageFormat extends SignatureImageFormat {

    public JpegImageFormat() {
        super("jpg", "JPG");
    }

    @Override
    public boolean matches(byte[] content) {
        return bytesAt(content, 0, 0xff, 0xd8, 0xff);
    }
}