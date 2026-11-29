package com.gakbisa.backend.service.image;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ImageFormatRegistryTest {

    private final ImageFormatRegistry registry = new ImageFormatRegistry(
        List.of(new JpegImageFormat(), new PngImageFormat(), new WebpImageFormat()));

    @Test
    void mendeteksiJpeg() {
        byte[] jpeg = {(byte) 0xff, (byte) 0xd8, (byte) 0xff, (byte) 0xe0, 0, 0};
        assertEquals("jpg", registry.detect(jpeg).orElseThrow().extension());
    }

    @Test
    void mendeteksiPng() {
        byte[] png = {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0};
        assertEquals("png", registry.detect(png).orElseThrow().extension());
    }

    @Test
    void mendeteksiWebp() {
        byte[] webp = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P'};
        assertEquals("webp", registry.detect(webp).orElseThrow().extension());
    }

    @Test
    void menolakBerkasBukanGambar() {
        assertTrue(registry.detect("GIF89a".getBytes()).isEmpty());
        assertTrue(registry.detect(new byte[0]).isEmpty());
        assertTrue(registry.detect(null).isEmpty());
    }

    @Test
    void setiapFormatPunyaEkstensiUnik() {
        List<String> extensions = registry.supportedExtensions();
        assertEquals(extensions.size(), extensions.stream().distinct().count());
    }
}