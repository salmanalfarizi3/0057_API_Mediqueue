const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../../config/db');
const { authenticateToken } = require('../middleware/authMiddleware');

const router = express.Router();

function generateTokens(user) {
  const payload = { id: user.id, email: user.email, role: user.role };
  const accessToken = jwt.sign(payload, process.env.JWT_ACCESS_SECRET, {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m'
  });
  const refreshToken = jwt.sign(payload, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d'
  });
  return { accessToken, refreshToken };
}

// REQ-1: Register Pasien
router.post('/auth/register', async (req, res) => {
  try {
    const { nik, nama_lengkap, email, password, no_telepon, alamat } = req.body;

    if (!nik || !nama_lengkap || !email || !password || !no_telepon || !alamat) {
      return res.status(400).json({
        success: false,
        message: 'Semua kolom wajib diisi',
        data: null
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Format email tidak valid',
        data: null
      });
    }

    if (String(password).length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Kata sandi minimal 8 karakter',
        data: null
      });
    }

    if (String(nik).trim().length !== 16) {
      return res.status(400).json({
        success: false,
        message: 'NIK harus terdiri dari 16 karakter',
        data: null
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? OR nik = ?',
      [email.trim(), nik.trim()]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'NIK atau email sudah terdaftar',
        data: null
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      `INSERT INTO users (nik, nama_lengkap, email, password_hash, no_telepon, alamat, role)
       VALUES (?, ?, ?, ?, ?, ?, 'PASIEN')`,
      [nik.trim(), nama_lengkap.trim(), email.trim(), passwordHash, no_telepon.trim(), alamat.trim()]
    );

    const [rows] = await pool.query(
      'SELECT id, nik, nama_lengkap, email, no_telepon, alamat, role FROM users WHERE id = ?',
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: 'Registrasi akun pasien berhasil',
      data: rows[0]
    });
  } catch (err) {
    console.error('Register error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server',
      data: null
    });
  }
});

// REQ-2: Login
router.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email dan kata sandi wajib diisi',
        data: null
      });
    }

    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email.trim()]);
    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Email atau kata sandi salah',
        data: null
      });
    }

    const user = rows[0];
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Email atau kata sandi salah',
        data: null
      });
    }

    const { accessToken, refreshToken } = generateTokens(user);
    await pool.query('UPDATE users SET refresh_token = ? WHERE id = ?', [refreshToken, user.id]);

    return res.json({
      success: true,
      message: 'Login berhasil',
      data: {
        access_token: accessToken,
        refresh_token: refreshToken,
        user: {
          id: user.id,
          nik: user.nik,
          nama_lengkap: user.nama_lengkap,
          email: user.email,
          no_telepon: user.no_telepon,
          alamat: user.alamat,
          role: user.role
        }
      }
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server',
      data: null
    });
  }
});

// REQ-4: Refresh Token
router.post('/auth/refresh', async (req, res) => {
  try {
    const { refresh_token } = req.body;
    if (!refresh_token) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token wajib dikirim',
        data: null
      });
    }

    const decoded = jwt.verify(refresh_token, process.env.JWT_REFRESH_SECRET);
    const [rows] = await pool.query(
      'SELECT id, email, role, refresh_token FROM users WHERE id = ?',
      [decoded.id]
    );

    if (rows.length === 0 || rows[0].refresh_token !== refresh_token) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token tidak valid atau sesi telah berakhir',
        data: null
      });
    }

    const tokens = generateTokens(rows[0]);
    await pool.query('UPDATE users SET refresh_token = ? WHERE id = ?', [
      tokens.refreshToken,
      rows[0].id
    ]);

    return res.json({
      success: true,
      message: 'Token berhasil diperbarui',
      data: {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken
      }
    });
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Refresh token kedaluwarsa atau tidak valid',
      data: null
    });
  }
});

// REQ-4: Logout
router.post('/auth/logout', authenticateToken, async (req, res) => {
  try {
    await pool.query('UPDATE users SET refresh_token = NULL WHERE id = ?', [req.user.id]);
    return res.json({
      success: true,
      message: 'Logout berhasil',
      data: null
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal melakukan logout',
      data: null
    });
  }
});

// REQ-5: Read Profil Pribadi
router.get('/users/me', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, nik, nama_lengkap, email, no_telepon, alamat, role FROM users WHERE id = ?',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Pengguna tidak ditemukan',
        data: null
      });
    }

    return res.json({
      success: true,
      message: 'Profil berhasil diambil',
      data: rows[0]
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil profil pengguna',
      data: null
    });
  }
});

module.exports = router;
