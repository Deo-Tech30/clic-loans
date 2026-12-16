import bcrypt from 'bcryptjs';
import { Router } from 'express';
import dotenv from 'dotenv';
import { requireAuth } from '../middleware/authGuard';
import { pool } from '../db';

dotenv.config();
const router = Router();

// ========== MARKETS ==========
router.post('/markets', requireAuth(['admin']), async (req: any, res: any) => {
  const { name, location } = req.body;
  try {
    const r = await pool.query('INSERT INTO markets (name, location) VALUES ($1, $2) RETURNING id', [name, location]);
    res.status(201).json({ message: 'Market created successfully', marketId: r.rows[0].id });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get('/markets', async (req: any, res: any) => {
  try {
    const r = await pool.query('SELECT * FROM markets');
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put('/markets/:id', requireAuth(['admin']), async (req: any, res: any) => {
  const { name, location } = req.body;
  try {
    await pool.query('UPDATE markets SET name = $1, location = $2 WHERE id = $3', [name, location, req.params.id]);
    res.json({ message: 'Market updated' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete('/markets/:id', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    await pool.query('DELETE FROM markets WHERE id = $1', [req.params.id]);
    res.json({ message: 'Market deleted' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== AGENTS ==========
router.post('/agents', requireAuth(['admin']), async (req: any, res: any) => {
  const { name, phone, password, market_id } = req.body;
  try {
    const existing = await pool.query('SELECT id FROM users WHERE phone = $1', [phone]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Phone number already registered' });

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const userResult = await pool.query(
      'INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [name, phone, passwordHash, 'agent']
    );
    await pool.query('INSERT INTO agents (user_id, market_id) VALUES ($1, $2)',
      [userResult.rows[0].id, market_id]);
    res.status(201).json({ message: 'Agent created successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get('/agents', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT a.id, u.name, u.phone, m.name as market_name, m.id as market_id
      FROM agents a
      JOIN users u ON a.user_id = u.id
      JOIN markets m ON a.market_id = m.id
    `);
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete('/agents/:id', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query('SELECT user_id FROM agents WHERE id = $1', [req.params.id]);
    if (r.rows.length > 0) {
      await pool.query('DELETE FROM agents WHERE id = $1', [req.params.id]);
      await pool.query('DELETE FROM users WHERE id = $1', [r.rows[0].user_id]);
    }
    res.json({ message: 'Agent removed' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== STATS ==========
router.get('/stats', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const traders = await pool.query('SELECT COUNT(*) as count FROM traders');
    const agents = await pool.query('SELECT COUNT(*) as count FROM agents');
    const activeLoans = await pool.query("SELECT COUNT(*) as count, COALESCE(SUM(principal),0) as total_amount FROM loans WHERE status = 'active'");
    const completedLoans = await pool.query("SELECT COUNT(*) as count FROM loans WHERE status = 'fully_paid'");
    const pendingApps = await pool.query("SELECT COUNT(*) as count FROM loan_applications WHERE status = 'pending'");
    const revenue = await pool.query('SELECT COALESCE(SUM(system_share),0) as total FROM repayments');
    const payouts = await pool.query('SELECT COALESCE(SUM(agent_share),0) as total FROM repayments');
    const recentApps = await pool.query(`
      SELECT u.name as trader_name, lo.amount, la.status, la.applied_at
      FROM loan_applications la
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN loan_offers lo ON la.offer_id = lo.id
      ORDER BY la.applied_at DESC LIMIT 5
    `);

    res.json({
      totalTraders: Number(traders.rows[0].count),
      totalAgents: Number(agents.rows[0].count),
      activeLoans: Number(activeLoans.rows[0].count),
      activeLoanValue: Number(activeLoans.rows[0].total_amount) || 0,
      completedLoans: Number(completedLoans.rows[0].count),
      pendingApps: Number(pendingApps.rows[0].count),
      totalRevenue: Number(revenue.rows[0].total) || 0,
      totalAgentPayouts: Number(payouts.rows[0].total) || 0,
      recentApps: recentApps.rows.map(a => ({ ...a, amount: Number(a.amount) }))
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== AUDIT: USERS ==========
router.get('/users', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT u.id, u.name, u.phone, u.role, u.created_at,
             COALESCE(m.name, 'N/A') as market_name
      FROM users u
      LEFT JOIN traders t ON u.id = t.user_id
      LEFT JOIN agents a ON u.id = a.user_id
      LEFT JOIN markets m ON t.market_id = m.id OR a.market_id = m.id
      WHERE u.role IN ('trader','agent')
      ORDER BY u.created_at DESC
    `);
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== AUDIT: LOANS ==========
router.get('/loans', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT l.id, l.principal, l.total_repayment, l.status, l.due_date,
             trader_u.name as trader_name, agent_u.name as agent_name
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users trader_u ON t.user_id = trader_u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      JOIN users agent_u ON a.user_id = agent_u.id
      ORDER BY l.id DESC
    `);
    res.json(r.rows.map(l => ({
      ...l,
      principal: Number(l.principal),
      total_repayment: Number(l.total_repayment)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== REPAYMENTS LEDGER ==========
router.get('/repayments', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT r.id, r.amount_paid, r.agent_share, r.system_share, r.created_at,
             u.name as trader_name, ag_u.name as agent_name
      FROM repayments r
      JOIN loans l ON r.loan_id = l.id
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      JOIN users ag_u ON a.user_id = ag_u.id
      ORDER BY r.created_at DESC
    `);
    res.json(r.rows.map(r => ({
      ...r,
      amount_paid: Number(r.amount_paid),
      agent_share: Number(r.agent_share),
      system_share: Number(r.system_share)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== REPORTS ==========
router.get('/reports', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const activeLoans = await pool.query(`
      SELECT COALESCE(SUM(principal),0) as total_principal,
             COALESCE(SUM(interest_amount),0) as total_expected_interest
      FROM loans WHERE status = 'active'
    `);
    const repayments = await pool.query(`
      SELECT COALESCE(SUM(amount_paid),0) as total_collected,
             COALESCE(SUM(agent_share),0) as total_agent_payout,
             COALESCE(SUM(system_share),0) as total_system_revenue
      FROM repayments
    `);
    const users = await pool.query('SELECT COUNT(*) as total_users FROM users');
    const markets = await pool.query('SELECT COUNT(*) as total_markets FROM markets');
    const recent = await pool.query(`
      SELECT r.amount_paid, r.system_share, r.created_at,
             u.name as trader_name, ag_u.name as agent_name
      FROM repayments r
      JOIN loans l ON r.loan_id = l.id
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      JOIN users ag_u ON a.user_id = ag_u.id
      ORDER BY r.created_at DESC LIMIT 10
    `);

    const expected = Number(activeLoans.rows[0].total_expected_interest) || 0;
    const collected = Number(repayments.rows[0].total_system_revenue) || 0;

    res.json({
      activeLoans: {
        principal: Number(activeLoans.rows[0].total_principal) || 0,
        expectedInterest: expected
      },
      repayments: {
        totalCollected: Number(repayments.rows[0].total_collected) || 0,
        agentPayout: Number(repayments.rows[0].total_agent_payout) || 0,
        systemRevenue: collected,
        outstandingInterest: expected - collected
      },
      platform: {
        totalUsers: Number(users.rows[0].total_users),
        totalMarkets: Number(markets.rows[0].total_markets)
      },
      recentTransactions: recent.rows.map(t => ({
        ...t,
        amount_paid: Number(t.amount_paid),
        system_share: Number(t.system_share)
      }))
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== ALL APPLICATIONS ==========
router.get('/all-applications', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT
        la.id as app_id, la.status, la.applied_at, la.purpose,
        lo.amount, lo.interest_rate, lo.duration_days,
        (lo.amount + (lo.amount * (lo.interest_rate / 100))) as total_repayment,
        COALESCE((SELECT SUM(amount_paid) FROM repayments r JOIN loans l ON r.loan_id = l.id WHERE l.application_id = la.id), 0) as total_paid,
        u.name as trader_name, u.phone as trader_phone, ag_u.name as agent_name
      FROM loan_applications la
      JOIN loan_offers lo ON la.offer_id = lo.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON lo.agent_id = a.id
      JOIN users ag_u ON a.user_id = ag_u.id
      ORDER BY la.applied_at DESC
    `);
    res.json(r.rows.map(a => ({
      ...a,
      amount: Number(a.amount),
      interest_rate: Number(a.interest_rate),
      duration_days: Number(a.duration_days),
      total_repayment: Number(a.total_repayment),
      total_paid: Number(a.total_paid)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== APPROVE / REJECT APPLICATION ==========
router.put('/applications/:id/status', requireAuth(['admin']), async (req: any, res: any) => {
  const { status } = req.body;
  const appId = req.params.id;
  const client = await pool.connect();
  try {
    if (status === 'approved') {
      const appData = await client.query(`
        SELECT la.id, lo.amount, lo.interest_rate, lo.duration_days
        FROM loan_applications la
        JOIN loan_offers lo ON la.offer_id = lo.id
        WHERE la.id = $1
      `, [appId]);
      if (appData.rows.length === 0) return res.status(404).json({ error: 'App not found' });
      const { amount, interest_rate, duration_days } = appData.rows[0];
      const principal = Number(amount);
      const interest_amount = principal * (Number(interest_rate) / 100);
      const total_repayment = principal + interest_amount;
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + Number(duration_days));
      const dueDateStr = dueDate.toISOString().split('T')[0];

      await client.query('BEGIN');
      try {
        await client.query('UPDATE loan_applications SET status = $1 WHERE id = $2', ['approved', appId]);
        const existingLoan = await client.query('SELECT id FROM loans WHERE application_id = $1', [appId]);
        if (existingLoan.rows.length === 0) {
          await client.query(`
            INSERT INTO loans (application_id, principal, interest_amount, total_repayment, status, due_date)
            VALUES ($1, $2, $3, $4, 'active', $5)
          `, [appId, principal, interest_amount, total_repayment, dueDateStr]);
        }
        await client.query('COMMIT');
      } catch (err: any) {
        await client.query('ROLLBACK');
        throw err;
      }
    } else if (status === 'rejected') {
      await client.query('UPDATE loan_applications SET status = $1 WHERE id = $2', ['rejected', appId]);
    } else {
      await client.query('UPDATE loan_applications SET status = $1 WHERE id = $2', [status, appId]);
    }
    res.json({ message: `Application ${status}` });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ========== SETTINGS ==========
router.get('/settings', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query('SELECT * FROM platform_settings WHERE id = 1');
    const s = r.rows[0];
    if (!s) return res.json({});
    res.json({
      ...s,
      platform_fee_percentage: Number(s.platform_fee_percentage),
      early_payment_discount: Number(s.early_payment_discount)
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put('/settings', requireAuth(['admin']), async (req: any, res: any) => {
  const { platform_fee_percentage, early_payment_discount, sms_sender_id } = req.body;
  try {
    await pool.query(
      'UPDATE platform_settings SET platform_fee_percentage = $1, early_payment_discount = $2, sms_sender_id = $3 WHERE id = 1',
      [platform_fee_percentage, early_payment_discount, sms_sender_id]
    );
    res.json({ message: 'Settings updated successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== AUDIT LOGS ==========
router.get('/audit-logs', requireAuth(['admin']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT al.*, u.name as user_name
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
      ORDER BY al.created_at DESC LIMIT 100
    `);
    res.json(r.rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post('/audit-log', requireAuth(['admin','agent','trader']), async (req: any, res: any) => {
  const { action, details } = req.body;
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id, user_role, action, details) VALUES ($1, $2, $3, $4)',
      [req.user.id, req.user.role, action, details]
    );
    res.json({ message: 'Logged' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ========== ADMIN LOAN OVERRIDE ==========
router.put('/loans/:id/override', requireAuth(['admin']), async (req: any, res: any) => {
  const { status } = req.body;
  const loanId = req.params.id;
  try {
    await pool.query('UPDATE loans SET status = $1 WHERE id = $2', [status, loanId]);
    await pool.query(
      'INSERT INTO audit_logs (user_id, user_role, action, details) VALUES ($1, $2, $3, $4)',
      [req.user.id, req.user.role, 'ADMIN_OVERRIDE', `Admin manually set Loan #${loanId} to ${status}`]
    );
    res.json({ message: `Loan ${status === 'fully_paid' ? 'marked as PAID' : 'marked as DEFAULTED'}` });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;