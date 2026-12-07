package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.config.StorageProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;

/**
 * Klien Supabase Storage (REST API) untuk bucket portofolio.
 * Service key hanya hidup di backend — tidak pernah dikirim ke browser (proposal §4.6).
 */
@Service
public class SupabaseStorageService {

    private static final Logger log = LoggerFactory.getLogger(SupabaseStorageService.class);

    public record UploadResult(String publicUrl) {}
    public record FileContent(byte[] bytes, String contentType) {}

    private final StorageProperties props;
    private final HttpClient http = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(10))
        .followRedirects(HttpClient.Redirect.NORMAL)
        .build();

    /** Bucket terpisah untuk lampiran chat (isinya blob terenkripsi, tipe application/octet-stream). */
    private final String chatBucket;

    public SupabaseStorageService(StorageProperties props,
                                  @Value("${STORAGE_CHAT_BUCKET:chat-files}") String chatBucket) {
        this.props = props;
        this.chatBucket = chatBucket;
    }

    /** Path "chat/..." disimpan di bucket chat; portofolio tetap di bucket portofolio. */
    private String bucketFor(String path) {
        return path.startsWith("chat/") ? chatBucket : props.bucket();
    }

    private void requireConfig() {
        if (!props.configured()) {
            // Pesan yang dapat dipahami, tanpa menghentikan data barter (kebutuhan nonfungsional §4.6)
            throw new ValidationException("Ruang penyimpanan berkas belum aktif di server ini.");
        }
    }

    private HttpRequest.Builder withStorageKey(URI uri) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri)
            .header("apikey", props.serviceKey());
        // New Supabase sb_secret keys are API keys, not JWT bearer tokens.
        if (!props.serviceKey().startsWith("sb_secret_")) {
            builder.header("Authorization", "Bearer " + props.serviceKey());
        }
        return builder;
    }

    /** Unggah file ke path {userId}/{portfolioId}/{namaAman}. */
    public void upload(UUID userId, UUID portfolioId, String safeFileName, byte[] content, String contentType) {
        requireConfig();
        String path = userId + "/" + portfolioId + "/" + safeFileName;
        uploadObject(path, safeFileName, content, contentType);
    }

    /** Simpan blob yang sudah dienkripsi browser; server tidak mengetahui nama maupun tipe aslinya. */
    public String uploadChatAttachment(UUID roomId, byte[] encryptedContent) {
        requireConfig();
        if (encryptedContent == null || encryptedContent.length == 0 || encryptedContent.length > 10 * 1024 * 1024 + 16) {
            throw new ValidationException("Lampiran terenkripsi harus berukuran maksimal 10 MB");
        }
        String fileName = UUID.randomUUID() + ".enc";
        String path = "chat/" + roomId + "/" + fileName;
        uploadObject(path, fileName, encryptedContent, "application/octet-stream");
        return path;
    }

    public FileContent downloadChatAttachment(UUID roomId, String path) {
        requireConfig();
        if (path == null || !path.matches("chat/" + roomId + "/[0-9a-fA-F-]{36}\\.enc")) {
            throw new ValidationException("Path lampiran chat tidak valid");
        }
        return downloadPath(path);
    }

    private void uploadObject(String path, String fileName, byte[] content, String contentType) {
        String boundary = "----gakbisa" + UUID.randomUUID();
        byte[] body = multipartBody(boundary, fileName, contentType, content);

        HttpRequest req = withStorageKey(URI.create(apiUrl("/object/" + bucketFor(path) + "/" + path)))
            .timeout(Duration.ofSeconds(60))
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArray(body))
            .build();
        send(req, 200, "Upload ke penyimpanan gagal");
    }

    public FileContent download(UUID userId, UUID portfolioId, String safeFileName) {
        requireConfig();
        String path = userId + "/" + portfolioId + "/" + safeFileName;
        return downloadPath(path);
    }

    private FileContent downloadPath(String path) {
        HttpRequest req = withStorageKey(URI.create(apiUrl("/object/" + bucketFor(path) + "/" + path)))
            .timeout(Duration.ofSeconds(60))
            .GET()
            .build();
        try {
            HttpResponse<byte[]> res = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
            if (res.statusCode() != 200) {
                throw new ValidationException("File tidak dapat diambil dari penyimpanan");
            }
            String ct = res.headers().firstValue("content-type").orElse("application/octet-stream");
            return new FileContent(res.body(), ct);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ValidationException("Pengambilan file terganggu");
        } catch (IOException e) {
            log.warn("Gagal mengambil file {}: {}", path, e.toString());
            throw new ValidationException("Layanan penyimpanan sedang tidak tersedia");
        }
    }

    public void delete(String path) {
        requireConfig();
        HttpRequest req = withStorageKey(URI.create(apiUrl("/object/" + bucketFor(path) + "/" + path)))
            .timeout(Duration.ofSeconds(30))
            .DELETE()
            .build();
        try {
            HttpResponse<Void> response = http.send(req, HttpResponse.BodyHandlers.discarding());
            if (!((response.statusCode() >= 200 && response.statusCode() < 300) || response.statusCode() == 404)) {
                log.warn("Supabase Storage DELETE {} -> {}", req.uri(), response.statusCode());
                throw new ValidationException("File gagal dihapus dari penyimpanan; metadata tetap dipertahankan");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ValidationException("Penghapusan file terganggu; metadata tetap dipertahankan");
        } catch (IOException e) {
            log.warn("Gagal menghapus objek {}: {}", path, e.toString());
            throw new ValidationException("Layanan penyimpanan tidak tersedia; metadata tetap dipertahankan");
        }
    }

    /** Signed URL berumur terbatas untuk file privat (proposal §6.5). */
    public String createSignedUrl(String path, int expiresInSec) {
        requireConfig();
        String json = "{\"expiresIn\":" + expiresInSec + "}";
        HttpRequest req = withStorageKey(
                URI.create(apiUrl("/object/sign/" + bucketFor(path) + "/" + URLEncoder.encode(path, StandardCharsets.UTF_8).replace("+", "%20"))))
            .timeout(Duration.ofSeconds(30))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json))
            .build();
        HttpResponse<String> res = send(req, 200, "Gagal membuat tautan sementara");
        // Respons: {"signedURL":"object/..."} — ekstrak sederhana tanpa dependensi JSON.
        int idx = res.body().indexOf("\"signedURL\"");
        if (idx < 0) throw new ValidationException("Respons penyimpanan tidak dapat dibaca");
        int start = res.body().indexOf(':', idx) + 2;
        int end = res.body().indexOf('"', start);
        String relative = res.body().substring(start, end).replace("\\/", "/");
        String base = props.baseUrl().replaceAll("/+$", "");
        return relative.startsWith("http") ? relative : base + "/" + relative;
    }

    private String apiUrl(String suffix) {
        return props.baseUrl().replaceAll("/+$", "") + "/storage/v1" + suffix;
    }

    private HttpResponse<String> send(HttpRequest req, int expected, String failMessage) {
        try {
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != expected) {
                // Sertakan isi respons Supabase (mis. "Bucket not found", "mime type ... not supported")
                // supaya penyebab pastinya terlihat di log, bukan hanya kode status.
                String detail = res.body() == null ? "" : res.body();
                if (detail.length() > 300) detail = detail.substring(0, 300) + "...";
                log.warn("Supabase Storage {} {} -> {} {}", req.method(), req.uri(), res.statusCode(), detail);
                throw new ValidationException(failMessage);
            }
            return res;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ValidationException(failMessage);
        } catch (IOException e) {
            log.warn("Koneksi penyimpanan gagal: {}", e.toString());
            throw new ValidationException("Layanan penyimpanan sedang tidak tersedia");
        }
    }

    private static byte[] multipartBody(String boundary, String fileName, String contentType, byte[] content) {
        String head = "--" + boundary + "\r\n"
            + "Content-Disposition: form-data; name=\"file\"; filename=\"" + fileName + "\"\r\n"
            + "Content-Type: " + contentType + "\r\n\r\n";
        String tail = "\r\n--" + boundary + "--\r\n";
        byte[] headB = head.getBytes(StandardCharsets.UTF_8);
        byte[] tailB = tail.getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[headB.length + content.length + tailB.length];
        System.arraycopy(headB, 0, out, 0, headB.length);
        System.arraycopy(content, 0, out, headB.length, content.length);
        System.arraycopy(tailB, 0, out, headB.length + content.length, tailB.length);
        return out;
    }
}
