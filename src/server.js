const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const pool = require('../config/db');
const authRoutes = require('./routes/authRoutes');
const poliRoutes = require('./routes/poliRoutes');
const pendaftaranRoutes = require('./routes/pendaftaranRoutes');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.json({ success: true, message: 'MediQueue REST API is running', data: null });
});

app.use('/api', authRoutes);
app.use('/api/poli', poliRoutes);
app.use('/api/pendaftaran', pendaftaranRoutes);

async function ensureAdminSeeded() {
  const adminEmail = 'admin@mediqueue.com';
  const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [adminEmail]);
  if (rows.length === 0) {
    const hash = await bcrypt.hash('Admin12345', 10);
    await pool.query(
      `INSERT INTO users (nik, nama_lengkap, email, password_hash, no_telepon, alamat, role)
       VALUES (?, ?, ?, ?, ?, ?, 'ADMIN')`,
      ['0000000000000001', 'Admin Klinik MediQueue', adminEmail, hash, '081200000001', 'Klinik MediQueue']
    );
    console.log('Akun ADMIN default dibuat: admin@mediqueue.com / Admin12345');
  }
}

const PORT = Number(process.env.PORT) || 3000;

ensureAdminSeeded()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server MediQueue berjalan di http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Gagal koneksi ke database MySQL:', err.message);
    process.exit(1);
  });
  