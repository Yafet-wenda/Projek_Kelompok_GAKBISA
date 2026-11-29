package com.gakbisa.backend.service.image;

/** PBO: interface kontrak format foto profil yang didukung. */
public interface ProfileImageFormat {

    String extension();

    String label();

    boolean matches(byte[] content);
}