const express = require('express');
const pool = require('../../config/db');
const { authenticateToken, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

// REQ-7, REQ-8, REQ-10, REQ-13: Read & Search Poli (Pasien & Admin)
router.get('/', authenticateToken, async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    let rows;
    if (search) {
      const keyword = `%${search}%`;
      [rows] = await pool.query(
        'SELECT * FROM poli WHERE nama_poli LIKE ? OR kode_poli LIKE ? ORDER BY id ASC',
        [keyword, keyword]
      );
    } else {
      [rows] = await pool.query('SELECT * FROM poli ORDER BY id ASC');
    }

    return res.json({
      success: true,
      message: 'Daftar layanan poli berhasil diambil',
      data: rows
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil data poli',
      data: null
    });
  }
});

// REQ-9: Create Poli (Admin Only)
router.post('/', authenticateToken, requireRole('ADMIN'), async (req, res) => {
  try {
    const { kode_poli, nama_poli, nama_dokter_jaga, jam_operasional, kuota_harian } = req.body;

    if (!kode_poli || !nama_poli || !nama_dokter_jaga || !jam_operasional || kuota_harian == null) {
      return res.status(400).json({
        success: false,
        message: 'Semua data poli wajib diisi',
        data: null
      });
    }

    if (Number(kuota_harian) < 0) {
      return res.status(400).json({
        success: false,
        message: 'Kuota harian tidak boleh negatif',
        data: null
      });
    }

    const [dup] = await pool.query('SELECT id FROM poli WHERE kode_poli = ?', [kode_poli.trim()]);
    if (dup.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Kode poli sudah digunakan',
        data: null
      });
    }

    const kuota = Number(kuota_harian);
    const [result] = await pool.query(
      `INSERT INTO poli (kode_poli, nama_poli, nama_dokter_jaga, jam_operasional, kuota_harian, sisa_kuota)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [kode_poli.trim(), nama_poli.trim(), nama_dokter_jaga.trim(), jam_operasional.trim(), kuota, kuota]
    );

    const [rows] = await pool.query('SELECT * FROM poli WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Layanan poli berhasil ditambahkan',
      data: rows[0]
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal menambahkan layanan poli',
      data: null
    });
  }
});

// REQ-11: Update Poli (Admin Only)
router.put('/:id', authenticateToken, requireRole('ADMIN'), async (req, res) => {
  try {
    const poliId = req.params.id;
    const { kode_poli, nama_poli, nama_dokter_jaga, jam_operasional, kuota_harian } = req.body;

    if (!kode_poli || !nama_poli || !nama_dokter_jaga || !jam_operasional || kuota_harian == null) {
      return res.status(400).json({
        success: false,
        message: 'Semua data poli wajib diisi',
        data: null
      });
    }

    const [existingRows] = await pool.query('SELECT * FROM poli WHERE id = ?', [poliId]);
    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Data poli tidak ditemukan',
        data: null
      });
    }

    const existing = existingRows[0];
    const newKuota = Number(kuota_harian);
    if (newKuota < 0) {
      return res.status(400).json({
        success: false,
        message: 'Kuota harian tidak boleh negatif',
        data: null
      });
    }

    const diff = newKuota - existing.kuota_harian;
    const newSisaKuota = Math.min(newKuota, Math.max(0, existing.sisa_kuota + diff));

    await pool.query(
      `UPDATE poli
       SET kode_poli = ?, nama_poli = ?, nama_dokter_jaga = ?, jam_operasional = ?, kuota_harian = ?, sisa_kuota = ?
       WHERE id = ?`,
      [kode_poli.trim(), nama_poli.trim(), nama_dokter_jaga.trim(), jam_operasional.trim(), newKuota, newSisaKuota, poliId]
    );

    const [updated] = await pool.query('SELECT * FROM poli WHERE id = ?', [poliId]);
    return res.json({
      success: true,
      message: 'Layanan poli berhasil diperbarui',
      data: updated[0]
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui layanan poli',
      data: null
    });
  }
});

// REQ-12: Delete Poli (Admin Only)
router.delete('/:id', authenticateToken, requireRole('ADMIN'), async (req, res) => {
  try {
    const [result] = await pool.query('DELETE FROM poli WHERE id = ?', [req.params.id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Data poli tidak ditemukan',
        data: null
      });
    }

    return res.json({
      success: true,
      message: 'Layanan poli berhasil dihapus',
      data: null
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal menghapus layanan poli',
      data: null
    });
  }
});

module.exports = router;
