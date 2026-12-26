CREATE DATABASE IF NOT EXISTS mediqueue_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE mediqueue_db;

-- 1. Tabel users (SRS Bab 6.1)
CREATE TABLE IF NOT EXISTS users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    nik VARCHAR(16) NOT NULL UNIQUE,
    nama_lengkap VARCHAR(50) NOT NULL,
    email VARCHAR(50) NOT NULL UNIQUE,
    -- Menggunakan VARCHAR(255) agar hash bcrypt (60 karakter) tidak terpotong
    password_hash VARCHAR(255) NOT NULL,
    no_telepon VARCHAR(15) NOT NULL,
    alamat TEXT NOT NULL,
    role ENUM('ADMIN', 'PASIEN') NOT NULL DEFAULT 'PASIEN',
    refresh_token TEXT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Tabel poli (SRS Bab 6.2)
CREATE TABLE IF NOT EXISTS poli (
    id INT PRIMARY KEY AUTO_INCREMENT,
    kode_poli VARCHAR(10) NOT NULL UNIQUE,
    nama_poli VARCHAR(50) NOT NULL,
    nama_dokter_jaga VARCHAR(50) NOT NULL,
    jam_operasional VARCHAR(50) NOT NULL,
    kuota_harian INT NOT NULL,
    sisa_kuota INT NOT NULL
);

-- 3. Tabel pendaftaran (SRS Bab 6.3)
CREATE TABLE IF NOT EXISTS pendaftaran (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    poli_id INT NOT NULL,
    tanggal_kunjungan DATE NOT NULL,
    keluhan TEXT NULL,
    nomor_antrean VARCHAR(10) NOT NULL,
    status_antrean ENUM('MENUNGGU', 'DIPANGGIL', 'SELESAI', 'DIBATALKAN') NOT NULL DEFAULT 'MENUNGGU',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pendaftaran_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_pendaftaran_poli FOREIGN KEY (poli_id) REFERENCES poli(id) ON DELETE CASCADE,
    CONSTRAINT uq_antrean_poli_tanggal UNIQUE (poli_id, tanggal_kunjungan, nomor_antrean)
);

-- Data awal layanan poli untuk pengujian
INSERT IGNORE INTO poli (kode_poli, nama_poli, nama_dokter_jaga, jam_operasional, kuota_harian, sisa_kuota) VALUES
('POL-01', 'Poli Umum', 'dr. Andi Pratama', '08:00 - 14:00', 20, 20),
('POL-02', 'Poli Gigi', 'drg. Siti Rahma', '09:00 - 15:00', 15, 15),
('POL-03', 'Poli Anak', 'dr. Budi Santoso, Sp.A', '08:00 - 12:00', 12, 12);