-- Opsi "Lupa Password" berupa kode pemulihan.
-- Kode dibuat acak, ditampilkan sekali, dan disimpan sebagai hash PBKDF2
-- (kolom recovery_hash). Worker juga menambahkan kolom ini otomatis bila
-- database lama belum memilikinya.

ALTER TABLE users ADD COLUMN recovery_hash TEXT;
ALTER TABLE users ADD COLUMN recovery_created_at TEXT;
