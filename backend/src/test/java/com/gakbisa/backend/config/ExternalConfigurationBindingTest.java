package com.gakbisa.backend.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;

import static org.junit.jupiter.api.Assertions.*;

class ExternalConfigurationBindingTest {
    @Test
    void applicationYamlValidDanMemuatPemetaanJaasMultipartEmailDanStorage() throws Exception {
        var sources = new YamlPropertySourceLoader().load("gakbisa-application", new ClassPathResource("application.yml"));
        var properties = sources.getFirst();

        assertNotNull(properties.getProperty("gakbisa.jaas.app-id"));
        assertNotNull(properties.getProperty("gakbisa.mail.api-key"));
        assertNotNull(properties.getProperty("gakbisa.storage.max-file-size-bytes"));
        assertNotNull(properties.getProperty("spring.servlet.multipart.max-file-size"));
        assertNotNull(properties.getProperty("spring.servlet.multipart.max-request-size"));
    }

    @Test
    void propertiMailStorageDanJaasTerikatKePrefixYamlYangBenar() {
        new ApplicationContextRunner()
            .withUserConfiguration(MailConfig.class, StorageConfig.class, JaasConfig.class)
            .withPropertyValues(
                "gakbisa.mail.api-key=test-mail-key",
                "gakbisa.mail.from=GAKBISA <sender@example.edu>",
                "gakbisa.mail.api-url=https://mail.example.edu/emails",
                "gakbisa.storage.base-url=https://project.supabase.co",
                "gakbisa.storage.service-key=test-storage-key",
                "gakbisa.storage.bucket=portfolio-files",
                "gakbisa.storage.max-file-size-bytes=10485760",
                "gakbisa.storage.allowed-mime-types[0]=image/jpeg",
                "gakbisa.storage.allowed-mime-types[1]=image/png",
                "gakbisa.jaas.app-id=vpaas-magic-cookie-test",
                "gakbisa.jaas.key-id=test-key-id",
                "gakbisa.jaas.private-key-file=./keys/test.pem")
            .run(context -> {
                assertNull(context.getStartupFailure());
                assertTrue(context.getBean(MailProperties.class).configured());
                assertEquals("portfolio-files", context.getBean(StorageProperties.class).bucket());
                JaasProperties jaas = context.getBean(JaasProperties.class);
                assertTrue(jaas.configured());
                assertEquals("vpaas-magic-cookie-test", jaas.appId());
                assertFalse(jaas.toString().contains("test.pem"));
            });
    }
}
