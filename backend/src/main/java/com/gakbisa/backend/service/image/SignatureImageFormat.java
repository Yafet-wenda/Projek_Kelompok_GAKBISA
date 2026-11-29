package com.gakbisa.backend.service.image;

/** PBO: abstract class yang menyimpan perilaku bersama, deteksi tetap abstrak untuk tiap subclass. */
public abstract class SignatureImageFormat implements ProfileImageFormat {

    private final String extension;
    private final String label;

    protected SignatureImageFormat(String extension, String label) {
        this.extension = extension;
        this.label = label;
    }

    @Override
    public final String extension() {
        return extension;
    }

    @Override
    public final String label() {
        return label;
    }

    protected static boolean bytesAt(byte[] content, int offset, int... expected) {
        if (content == null || content.length < offset + expected.length) {
            return false;
        }
        for (int i = 0; i < expected.length; i++) {
            if ((content[offset + i] & 0xff) != (expected[i] & 0xff)) {
                return false;
            }
        }
        return true;
    }
}