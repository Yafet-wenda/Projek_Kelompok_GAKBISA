-- Penanda eksplisit agar pesan lama (yang hanya di-Base64 oleh server) tetap kompatibel.
ALTER TABLE chat_messages
    ADD COLUMN IF NOT EXISTS encrypted BOOLEAN NOT NULL DEFAULT FALSE;

-- Kutipan laporan hanya disimpan jika pelapor secara sadar menyertakannya.
ALTER TABLE chat_message_reports
    ADD COLUMN IF NOT EXISTS quoted_text TEXT;
