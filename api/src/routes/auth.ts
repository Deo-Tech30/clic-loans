import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { pool } from '../db';

dotenv.config();
const router = Router();

router.post('/register', async (req: any, res: any) => {
  const { name, phone, password, role } = req.body;
  try {
    const existing = await pool.query('SELECT id FROM users WHERE phone = $1', [phone]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Phone number already registered' });
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    const result = await pool.query(
      'INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [name, phone, passwordHash, role]
    );
    res.status(201).json({ message: 'User registered successfully', userId: result.rows[0].id });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

router.post('/login', async (req: any, res: any) => {
  const { phone, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE phone = $1', [phone]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'Invalid phone or password' });
    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid phone or password' });
    const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET as string, { expiresIn: '1d' });
    res.json({ message: 'Login successful', token, user: { id: user.id, name: user.name, role: user.role } });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

router.post('/register-trader', async (req: any, res: any) => {
  const { name, phone, password, market_id } = req.body;
  try {
    const existing = await pool.query('SELECT id FROM users WHERE phone = $1', [phone]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Phone number already registered' });
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    const userResult = await pool.query(
      'INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [name, phone, passwordHash, 'trader']
    );
    await pool.query(
      'INSERT INTO traders (user_id, market_id, registered_by_agent_id) VALUES ($1, $2, NULL)',
      [userResult.rows[0].id, market_id]
    );
    res.status(201).json({ message: 'Trader registered successfully' });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

export default router;