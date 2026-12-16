import { Router } from 'express';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { requireAuth } from '../middleware/authGuard';
import { pool } from '../db';

dotenv.config();
const router = Router();

// 1. MY MARKET
router.get('/my-market', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT m.name, m.location, a.wallet_balance
      FROM markets m
      JOIN agents a ON m.id = a.market_id
      WHERE a.user_id = $1
    `, [req.user.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Market not found' });
    const row = r.rows[0];
    res.json({ ...row, wallet_balance: Number(row.wallet_balance) || 0 });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 2. REGISTER TRADER (with GPS)
router.post('/traders', requireAuth(['agent']), async (req: any, res: any) => {
  const { name, phone, password, latitude, longitude } = req.body;
  try {
    const ar = await pool.query('SELECT id, market_id FROM agents WHERE user_id = $1', [req.user.id]);
    if (ar.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
    const agentId = ar.rows[0].id;
    const marketId = ar.rows[0].market_id;

    const ex = await pool.query('SELECT id FROM users WHERE phone = $1', [phone]);
    if (ex.rows.length > 0) return res.status(400).json({ error: 'Phone already registered' });

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(password, salt);

    const ur = await pool.query(
      'INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [name, phone, hash, 'trader']
    );
    await pool.query(
      'INSERT INTO traders (user_id, market_id, registered_by_agent_id, latitude, longitude) VALUES ($1, $2, $3, $4, $5)',
      [ur.rows[0].id, marketId, agentId, latitude || null, longitude || null]
    );
    res.status(201).json({ message: 'Trader registered successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 3. GET MY TRADERS (simple list)
router.get('/traders', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT t.id, u.name, u.phone
      FROM traders t
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      WHERE a.user_id = $1
    `, [req.user.id]);
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 4. CREATE LOAN OFFER
router.post('/offers', requireAuth(['agent']), async (req: any, res: any) => {
  const { amount, interest_rate, duration_days } = req.body;
  try {
    const ar = await pool.query('SELECT id FROM agents WHERE user_id = $1', [req.user.id]);
    await pool.query(
      'INSERT INTO loan_offers (agent_id, amount, interest_rate, duration_days, status) VALUES ($1, $2, $3, $4, $5)',
      [ar.rows[0].id, amount, interest_rate, duration_days, 'active']
    );
    res.status(201).json({ message: 'Offer created' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 5. GET MY OFFERS
router.get('/offers', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT lo.id, lo.amount, lo.interest_rate, lo.duration_days, lo.status
      FROM loan_offers lo
      JOIN agents a ON lo.agent_id = a.id
      WHERE a.user_id = $1
    `, [req.user.id]);
    res.json(r.rows.map(o => ({
      ...o,
      amount: Number(o.amount),
      interest_rate: Number(o.interest_rate),
      duration_days: Number(o.duration_days)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 6. EDIT OFFER
router.put('/offers/:id', requireAuth(['agent']), async (req: any, res: any) => {
  const { amount, interest_rate, duration_days } = req.body;
  try {
    await pool.query(
      'UPDATE loan_offers SET amount = $1, interest_rate = $2, duration_days = $3 WHERE id = $4',
      [amount, interest_rate, duration_days, req.params.id]
    );
    res.json({ message: 'Offer updated' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 7. DELETE OFFER
router.delete('/offers/:id', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    await pool.query('DELETE FROM loan_offers WHERE id = $1', [req.params.id]);
    res.json({ message: 'Offer deleted' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 8. PENDING APPLICATIONS (with credit score)
router.get('/applications', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT la.id, la.status, la.purpose, u.name as trader_name, u.phone, lo.amount,
             COALESCE(t.credit_score, 500) as credit_score
      FROM loan_applications la
      JOIN loan_offers lo ON la.offer_id = lo.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON lo.agent_id = a.id
      WHERE a.user_id = $1 AND la.status = 'pending'
    `, [req.user.id]);
    res.json(r.rows.map(a => ({ ...a, amount: Number(a.amount), credit_score: Number(a.credit_score) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 9. APPROVE APPLICATION (transaction)
router.post('/approve/:appId', requireAuth(['agent']), async (req: any, res: any) => {
  const { appId } = req.params;
  const client = await pool.connect();
  try {
    const appData = await client.query(`
      SELECT la.id, lo.amount, lo.interest_rate, lo.duration_days
      FROM loan_applications la
      JOIN loan_offers lo ON la.offer_id = lo.id
      WHERE la.id = $1
    `, [appId]);
    if (appData.rows.length === 0) return res.status(404).json({ error: 'App not found' });

    const { amount, interest_rate, duration_days } = appData.rows[0];
    const principal = Number(amount);
    const interest = principal * (Number(interest_rate) / 100);
    const total = principal + interest;
    const due = new Date();
    due.setDate(due.getDate() + Number(duration_days));
    const dueStr = due.toISOString().split('T')[0];

    await client.query('BEGIN');
    try {
      await client.query('UPDATE loan_applications SET status = $1 WHERE id = $2', ['approved', appId]);
      await client.query(`
        INSERT INTO loans (application_id, principal, interest_amount, total_repayment, status, due_date)
        VALUES ($1, $2, $3, $4, 'active', $5)
      `, [appId, principal, interest, total, dueStr]);
      await client.query('COMMIT');
    } catch (err: any) {
      await client.query('ROLLBACK');
      throw err;
    }
    res.status(200).json({ message: 'Loan approved' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// 10. REPAYMENT HISTORY
router.get('/repayments', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT r.id, r.amount_paid, r.agent_share, r.system_share, r.created_at,
             u.name as trader_name, l.total_repayment
      FROM repayments r
      JOIN loans l ON r.loan_id = l.id
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      WHERE a.user_id = $1
      ORDER BY r.created_at DESC
    `, [req.user.id]);
    res.json(r.rows.map(rp => ({
      ...rp,
      amount_paid: Number(rp.amount_paid),
      agent_share: Number(rp.agent_share),
      system_share: Number(rp.system_share),
      total_repayment: Number(rp.total_repayment)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 11. ANALYTICS
router.get('/analytics', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const ar = await pool.query('SELECT id, wallet_balance FROM agents WHERE user_id = $1', [req.user.id]);
    if (ar.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
    const agentId = ar.rows[0].id;
    const wallet = Number(ar.rows[0].wallet_balance) || 0;

    const dis = await pool.query(`
      SELECT COALESCE(SUM(l.principal),0) as total_disbursed
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN loan_offers lo ON la.offer_id = lo.id
      WHERE lo.agent_id = $1
    `, [agentId]);

    const col = await pool.query(`
      SELECT COALESCE(SUM(r.amount_paid),0) as total_collected
      FROM repayments r
      JOIN loans l ON r.loan_id = l.id
      JOIN loan_applications la ON l.application_id = la.id
      JOIN loan_offers lo ON la.offer_id = lo.id
      WHERE lo.agent_id = $1
    `, [agentId]);

    const stats = await pool.query(`
      SELECT
        COUNT(CASE WHEN l.status = 'active' THEN 1 END) as active_loans,
        COUNT(CASE WHEN l.status = 'fully_paid' THEN 1 END) as completed_loans
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN loan_offers lo ON la.offer_id = lo.id
      WHERE lo.agent_id = $1
    `, [agentId]);

    res.json({
      wallet_balance: wallet,
      total_disbursed: Number(dis.rows[0].total_disbursed) || 0,
      total_collected: Number(col.rows[0].total_collected) || 0,
      active_loans: Number(stats.rows[0].active_loans) || 0,
      completed_loans: Number(stats.rows[0].completed_loans) || 0
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 12. TRADERS CRM (with credit score + GPS)
router.get('/traders-crm', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT
        u.id as trader_user_id, u.name, u.phone, u.created_at as joined_date,
        COUNT(DISTINCT l.id) as total_loans_taken,
        COALESCE(SUM(l.principal), 0) as total_borrowed,
        COUNT(CASE WHEN l.status = 'active' THEN 1 END) as active_loans,
        COALESCE(t.credit_score, 500) as credit_score,
        t.latitude, t.longitude
      FROM users u
      JOIN traders t ON u.id = t.user_id
      LEFT JOIN loan_applications la ON t.id = la.trader_id
      LEFT JOIN loans l ON la.id = l.application_id
      JOIN agents a ON t.registered_by_agent_id = a.id
      WHERE a.user_id = $1
      GROUP BY u.id, u.name, u.phone, u.created_at, t.credit_score, t.latitude, t.longitude
      ORDER BY u.created_at DESC
    `, [req.user.id]);
    res.json(r.rows.map(t => ({
      ...t,
      total_borrowed: Number(t.total_borrowed),
      credit_score: Number(t.credit_score)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 13. REMINDERS LIST
router.get('/reminders', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT u.name as trader_name, u.phone as trader_phone,
             l.total_repayment, l.due_date,
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as paid_amount
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN loan_offers lo ON la.offer_id = lo.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON lo.agent_id = a.id
      WHERE a.user_id = $1 AND l.status = 'active'
    `, [req.user.id]);
    res.json(r.rows.map(rw => ({
      ...rw,
      total_repayment: Number(rw.total_repayment),
      paid_amount: Number(rw.paid_amount)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 14. BROADCAST REMINDERS (SMS log)
router.post('/reminders', requireAuth(['agent']), async (req: any, res: any) => {
  const { message } = req.body;
  try {
    const ar = await pool.query('SELECT id FROM agents WHERE user_id = $1', [req.user.id]);
    const agentId = ar.rows[0].id;
    const traders = await pool.query(`
      SELECT u.phone FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN loan_offers lo ON la.offer_id = lo.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON lo.agent_id = a.id
      WHERE a.user_id = $1 AND l.status = 'active'
    `, [req.user.id]);
    if (traders.rows.length === 0) return res.status(400).json({ error: 'No active traders to remind.' });
    for (const tr of traders.rows) {
      await pool.query(
        "INSERT INTO notification_logs (agent_id, trader_phone, message, status) VALUES ($1, $2, $3, 'sent')",
        [agentId, tr.phone, message]
      );
    }
    res.json({ message: `Successfully sent ${traders.rows.length} SMS reminders.` });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 15. NOTIFICATION HISTORY
router.get('/notifications', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT nl.*, u.name as trader_name
      FROM notification_logs nl
      JOIN agents a ON nl.agent_id = a.id
      LEFT JOIN users u ON nl.trader_phone = u.phone
      WHERE a.user_id = $1
      ORDER BY nl.sent_at DESC LIMIT 50
    `, [req.user.id]);
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 16. ACTIVE LOANS LIST (for restructure)
router.get('/active-loans-list', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT l.id, l.due_date, l.total_repayment, u.name as trader_name
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      WHERE a.user_id = $1 AND l.status = 'active'
    `, [req.user.id]);
    res.json(r.rows.map(l => ({ ...l, total_repayment: Number(l.total_repayment) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 17. EXTEND DUE DATE
router.put('/extend-loan/:id', requireAuth(['agent']), async (req: any, res: any) => {
  const { extra_days } = req.body;
  try {
    await pool.query(
      "UPDATE loans SET due_date = due_date + ($1 * INTERVAL '1 day') WHERE id = $2",
      [extra_days, req.params.id]
    );
    res.json({ message: `Due date extended by ${extra_days} days.` });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 18. GET PROFILE
router.get('/profile', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const ar = await pool.query('SELECT id FROM agents WHERE user_id = $1', [req.user.id]);
    if (ar.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
    const agentId = ar.rows[0].id;
    const p = await pool.query(`
      SELECT p.*, u.name, u.phone FROM agent_profiles p
      JOIN agents a ON p.agent_id = a.id
      JOIN users u ON a.user_id = u.id
      WHERE p.agent_id = $1
    `, [agentId]);
    if (p.rows.length === 0) {
      const u = await pool.query('SELECT name, phone FROM users WHERE id = $1', [req.user.id]);
      return res.json({ name: u.rows[0].name, phone: u.rows[0].phone });
    }
    res.json(p.rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 19. UPDATE PROFILE
router.post('/profile', requireAuth(['agent']), async (req: any, res: any) => {
  const { business_name, momo_number, business_location } = req.body;
  try {
    const ar = await pool.query('SELECT id FROM agents WHERE user_id = $1', [req.user.id]);
    if (ar.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
    const agentId = ar.rows[0].id;
    await pool.query(`
      INSERT INTO agent_profiles (agent_id, business_name, momo_number, business_location)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (agent_id) DO UPDATE SET
        business_name = EXCLUDED.business_name,
        momo_number = EXCLUDED.momo_number,
        business_location = EXCLUDED.business_location
    `, [agentId, business_name, momo_number, business_location]);
    res.json({ message: 'Profile updated successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 20. GET CAPITAL LEDGER
router.get('/capital', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const ar = await pool.query('SELECT id FROM agents WHERE user_id = $1', [req.user.id]);
    if (ar.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
    const r = await pool.query('SELECT * FROM agent_capital WHERE agent_id = $1 ORDER BY created_at DESC',
      [ar.rows[0].id]);
    res.json(r.rows.map(l => ({ ...l, amount: Number(l.amount) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 21. ADD CAPITAL TRANSACTION
router.post('/capital', requireAuth(['agent']), async (req: any, res: any) => {
  const { transaction_type, amount, description } = req.body;
  try {
    const ar = await pool.query('SELECT id FROM agents WHERE user_id = $1', [req.user.id]);
    if (ar.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
    await pool.query(
      'INSERT INTO agent_capital (agent_id, transaction_type, amount, description) VALUES ($1, $2, $3, $4)',
      [ar.rows[0].id, transaction_type, amount, description]
    );
    res.status(201).json({ message: 'Capital transaction recorded' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 22. UPDATE LOAN PENALTY RULES
router.put('/loans/:id/penalty-rules', requireAuth(['agent']), async (req: any, res: any) => {
  const { grace_period_days, penalty_rate } = req.body;
  try {
    await pool.query(
      'UPDATE loans SET grace_period_days = $1, penalty_rate = $2 WHERE id = $3',
      [grace_period_days, penalty_rate, req.params.id]
    );
    res.json({ message: 'Penalty rules updated' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 23. GROUPS - CREATE
router.post('/groups', requireAuth(['agent']), async (req: any, res: any) => {
  const { name } = req.body;
  try {
    const ar = await pool.query('SELECT market_id FROM agents WHERE user_id = $1', [req.user.id]);
    const marketId = ar.rows[0].market_id;
    await pool.query('INSERT INTO "groups" (name, market_id) VALUES ($1, $2)', [name, marketId]);
    res.status(201).json({ message: 'Group created successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 24. GROUPS - LIST
router.get('/groups', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const ar = await pool.query('SELECT market_id FROM agents WHERE user_id = $1', [req.user.id]);
    const marketId = ar.rows[0].market_id;
    const r = await pool.query(`
      SELECT g.id, g.name, COUNT(gm.trader_id) as member_count
      FROM "groups" g
      LEFT JOIN group_members gm ON g.id = gm.group_id
      WHERE g.market_id = $1
      GROUP BY g.id, g.name
    `, [marketId]);
    res.json(r.rows.map(g => ({ ...g, member_count: Number(g.member_count) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 25. GROUP MEMBERS - ADD
router.post('/groups/:groupId/members', requireAuth(['agent']), async (req: any, res: any) => {
  const { trader_id } = req.body;
  try {
    await pool.query(
      'INSERT INTO group_members (group_id, trader_id) VALUES ($1, $2) ON CONFLICT (group_id, trader_id) DO NOTHING',
      [req.params.groupId, trader_id]
    );
    res.json({ message: 'Trader added to group' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 26. GROUP MEMBERS - LIST
router.get('/groups/:groupId/members', requireAuth(['agent']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT t.id, u.name, u.phone
      FROM group_members gm
      JOIN traders t ON gm.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      WHERE gm.group_id = $1
    `, [req.params.groupId]);
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;