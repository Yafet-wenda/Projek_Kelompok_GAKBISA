package com.gakbisa.backend.service.image;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Optional;

/**
 * PBO: polimorfisme — semua format diperlakukan lewat tipe ProfileImageFormat,
 * sehingga menambah format baru cukup dengan menambah satu subclass.
 */
@Component
public class ImageFormatRegistry {

    private final List<ProfileImageFormat> formats;

    public ImageFormatRegistry(List<ProfileImageFormat> formats) {
        this.formats = List.copyOf(formats);
    }

    public Optional<ProfileImageFormat> detect(byte[] content) {
        return formats.stream().filter(format -> format.matches(content)).findFirst();
    }

    public List<String> supportedExtensions() {
        return formats.stream().map(ProfileImageFormat::extension).toList();
    }
}