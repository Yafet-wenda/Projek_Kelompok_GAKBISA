-- Verifikasi email + token sekali pakai untuk reset kata sandi.
-- Akun lama dianggap terverifikasi; akun baru dibuat dengan email_verified = false.

ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE auth_tokens (
    id         UUID PRIMARY KEY,
    user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    purpose    VARCHAR(32) NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_auth_tokens_hash UNIQUE (token_hash)
);

CREATE INDEX idx_auth_tokens_user_purpose ON auth_tokens (user_id, purpose);