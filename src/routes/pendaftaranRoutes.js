const express = require('express');
const pool = require('../../config/db');
const { authenticateToken } = require('../middleware/authMiddleware');

const router = express.Router();

const BASE_SELECT = `
  SELECT
    p.id,
    p.user_id,
    p.poli_id,
    po.nama_poli,
    po.nama_dokter_jaga,
    po.jam_operasional,
    u.nama_lengkap AS nama_pasien,
    DATE_FORMAT(p.tanggal_kunjungan, '%Y-%m-%d') AS tanggal_kunjungan,
    p.keluhan,
    p.nomor_antrean,
    p.status_antrean
  FROM pendaftaran p
  JOIN poli po ON p.poli_id = po.id
  JOIN users u ON p.user_id = u.id
`;

// REQ-14: Create Pendaftaran (Pasien) dengan Transaction & Row Lock anti-duplikat
router.post('/', authenticateToken, async (req, res) => {
  if (req.user.role !== 'PASIEN') {
    return res.status(403).json({
      success: false,
      message: 'Hanya akun pasien yang dapat mendaftar pemeriksaan',
      data: null
    });
  }

  const { poli_id, tanggal_kunjungan, keluhan } = req.body;
  if (!poli_id || !tanggal_kunjungan) {
    return res.status(400).json({
      success: false,
      message: 'Poli dan tanggal kunjungan wajib dipilih',
      data: null
    });
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(tanggal_kunjungan)) {
    return res.status(400).json({
      success: false,
      message: 'Format tanggal kunjungan harus YYYY-MM-DD',
      data: null
    });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Kunci baris poli agar aman saat banyak pasien mendaftar bersamaan
    const [poliRows] = await conn.query('SELECT * FROM poli WHERE id = ? FOR UPDATE', [poli_id]);
    if (poliRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({
        success: false,
        message: 'Layanan poli tidak ditemukan',
        data: null
      });
    }

    const poli = poliRows[0];
    if (poli.sisa_kuota <= 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: 'Kuota harian poli ini sudah habis',
        data: null
      });
    }

    // Hitung nomor urut berikutnya berdasarkan poli & tanggal kunjungan
    const [lastRows] = await conn.query(
      `SELECT nomor_antrean FROM pendaftaran
       WHERE poli_id = ? AND tanggal_kunjungan = ?
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [poli_id, tanggal_kunjungan]
    );

    let nextNum = 1;
    if (lastRows.length > 0) {
      const parts = lastRows[0].nomor_antrean.split('-');
      const parsed = parseInt(parts[1], 10);
      if (!isNaN(parsed)) nextNum = parsed + 1;
    }

    const prefix = String.fromCharCode(64 + (((poli.id - 1) % 26) + 1)); // Poli 1 -> A, Poli 2 -> B, dst.
    const nomorAntrean = `${prefix}-${String(nextNum).padStart(3, '0')}`;

    await conn.query(
      'UPDATE poli SET sisa_kuota = sisa_kuota - 1 WHERE id = ? AND sisa_kuota > 0',
      [poli_id]
    );

    const [insertResult] = await conn.query(
      `INSERT INTO pendaftaran (user_id, poli_id, tanggal_kunjungan, keluhan, nomor_antrean, status_antrean)
       VALUES (?, ?, ?, ?, ?, 'MENUNGGU')`,
      [req.user.id, poli_id, tanggal_kunjungan, keluhan || '', nomorAntrean]
    );

    await conn.commit();

    const [createdRows] = await pool.query(`${BASE_SELECT} WHERE p.id = ?`, [insertResult.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Pendaftaran pemeriksaan berhasil',
      data: createdRows[0]
    });
  } catch (err) {
    await conn.rollback();
    console.error('Create pendaftaran error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal membuat pendaftaran pemeriksaan',
      data: null
    });
  } finally {
    conn.release();
  }
});

// REQ-15, REQ-18 (Pasien) & REQ-19, REQ-22 (Admin): Read & Search Antrean
router.get('/', authenticateToken, async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    const conditions = [];
    const params = [];

    if (req.user.role === 'PASIEN') {
      conditions.push('p.user_id = ?');
      params.push(req.user.id);
    }

    if (search) {
      conditions.push('(p.nomor_antrean LIKE ? OR po.nama_poli LIKE ? OR p.status_antrean LIKE ?)');
      const kw = `%${search}%`;
      params.push(kw, kw, kw);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `${BASE_SELECT} ${whereClause} ORDER BY p.created_at DESC, p.id DESC`,
      params
    );

    return res.json({
      success: true,
      message: 'Data antrean berhasil diambil',
      data: rows
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil data antrean',
      data: null
    });
  }
});

// REQ-16 (Pasien ubah keluhan) & REQ-20 (Admin ubah status_antrean)
router.patch('/:id', authenticateToken, async (req, res) => {
  const pendaftaranId = req.params.id;
  const { keluhan, status_antrean } = req.body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query('SELECT * FROM pendaftaran WHERE id = ? FOR UPDATE', [pendaftaranId]);
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({
        success: false,
        message: 'Data pendaftaran tidak ditemukan',
        data: null
      });
    }

    const existing = rows[0];

    if (req.user.role === 'PASIEN') {
      if (existing.user_id !== req.user.id) {
        await conn.rollback();
        return res.status(403).json({
          success: false,
          message: 'Anda tidak berhak mengubah data pasien lain',
          data: null
        });
      }
      if (existing.status_antrean !== 'MENUNGGU') {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: 'Keluhan hanya dapat diubah selama status antrean MENUNGGU',
          data: null
        });
      }
      await conn.query('UPDATE pendaftaran SET keluhan = ? WHERE id = ?', [
        keluhan ?? existing.keluhan,
        pendaftaranId
      ]);
    } else if (req.user.role === 'ADMIN') {
      const validStatuses = ['MENUNGGU', 'DIPANGGIL', 'SELESAI', 'DIBATALKAN'];
      if (!status_antrean || !validStatuses.includes(status_antrean)) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: 'Status antrean tidak valid',
          data: null
        });
      }

      // Jika Admin membatalkan antrean yang sebelumnya MENUNGGU, kembalikan sisa kuota
      if (existing.status_antrean === 'MENUNGGU' && status_antrean === 'DIBATALKAN') {
        await conn.query(
          'UPDATE poli SET sisa_kuota = LEAST(kuota_harian, sisa_kuota + 1) WHERE id = ?',
          [existing.poli_id]
        );
      }

      await conn.query('UPDATE pendaftaran SET status_antrean = ? WHERE id = ?', [
        status_antrean,
        pendaftaranId
      ]);
    }

    await conn.commit();
    const [updated] = await pool.query(`${BASE_SELECT} WHERE p.id = ?`, [pendaftaranId]);
    return res.json({
      success: true,
      message: 'Data antrean berhasil diperbarui',
      data: updated[0]
    });
  } catch (err) {
    await conn.rollback();
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui data antrean',
      data: null
    });
  } finally {
    conn.release();
  }
});

// REQ-17 (Pasien batalkan antrean MENUNGGU) & REQ-21 (Admin hapus antrean tidak valid)
router.delete('/:id', authenticateToken, async (req, res) => {
  const pendaftaranId = req.params.id;
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query('SELECT * FROM pendaftaran WHERE id = ? FOR UPDATE', [pendaftaranId]);
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({
        success: false,
        message: 'Data pendaftaran tidak ditemukan',
        data: null
      });
    }

    const existing = rows[0];

    if (req.user.role === 'PASIEN') {
      if (existing.user_id !== req.user.id) {
        await conn.rollback();
        return res.status(403).json({
          success: false,
          message: 'Anda tidak berhak membatalkan antrean pasien lain',
          data: null
        });
      }
      if (existing.status_antrean !== 'MENUNGGU') {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: 'Hanya antrean berstatus MENUNGGU yang dapat dibatalkan',
          data: null
        });
      }
    }

    if (existing.status_antrean === 'MENUNGGU') {
      await conn.query(
        'UPDATE poli SET sisa_kuota = LEAST(kuota_harian, sisa_kuota + 1) WHERE id = ?',
        [existing.poli_id]
      );
    }

    await conn.query('DELETE FROM pendaftaran WHERE id = ?', [pendaftaranId]);
    await conn.commit();

    return res.json({
      success: true,
      message: 'Antrean berhasil dibatalkan/dihapus dan kuota disesuaikan',
      data: null
    });
  } catch (err) {
    await conn.rollback();
    return res.status(500).json({
      success: false,
      message: 'Gagal menghapus data antrean',
      data: null
    });
  } finally {
    conn.release();
  }
});

module.exports = router;
