import { Router } from 'express';
import dotenv from 'dotenv';
import { requireAuth } from '../middleware/authGuard';
import { pool } from '../db';
import { recalculateCreditScore } from '../utils/creditScore';
import { calculatePenalty } from '../utils/penaltyCalculator';

dotenv.config();
const router = Router();

// 1. MY MARKET
router.get('/my-market', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT m.name, m.location FROM markets m
      JOIN traders t ON m.id = t.market_id WHERE t.user_id = $1
    `, [req.user.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Market not found' });
    res.json(r.rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 2. OFFERS
router.get('/offers', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const tr = await pool.query('SELECT market_id FROM traders WHERE user_id = $1', [req.user.id]);
    if (tr.rows.length === 0) return res.status(404).json({ error: 'Trader not found' });
    const marketId = tr.rows[0].market_id;
    const offers = await pool.query(`
      SELECT lo.id, lo.amount, lo.interest_rate, lo.duration_days, u.name as agent_name
      FROM loan_offers lo
      JOIN agents a ON lo.agent_id = a.id
      JOIN users u ON a.user_id = u.id
      WHERE a.market_id = $1 AND lo.status = 'active'
    `, [marketId]);
    res.json(offers.rows.map(o => ({
      ...o,
      amount: Number(o.amount),
      interest_rate: Number(o.interest_rate),
      duration_days: Number(o.duration_days)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 3. APPLY
router.post('/apply', requireAuth(['trader']), async (req: any, res: any) => {
  const { offer_id, purpose } = req.body;
  try {
    const tr = await pool.query('SELECT id FROM traders WHERE user_id = $1', [req.user.id]);
    if (tr.rows.length === 0) return res.status(404).json({ error: 'Trader not found' });
    const traderId = tr.rows[0].id;
    const existing = await pool.query(
      "SELECT id FROM loan_applications WHERE trader_id = $1 AND status IN ('pending','approved')",
      [traderId]
    );
    if (existing.rows.length > 0) return res.status(400).json({ error: 'You already have an active or pending loan.' });
    await pool.query(
      'INSERT INTO loan_applications (offer_id, trader_id, status, purpose) VALUES ($1, $2, $3, $4)',
      [offer_id, traderId, 'pending', purpose || 'Not specified']
    );
    res.status(201).json({ message: 'Application submitted' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 4. MY APPLICATIONS
router.get('/applications', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT la.id, la.status, la.purpose, lo.amount, lo.interest_rate, u.name as agent_name
      FROM loan_applications la
      JOIN loan_offers lo ON la.offer_id = lo.id
      JOIN traders t ON la.trader_id = t.id
      JOIN agents a ON lo.agent_id = a.id
      JOIN users u ON a.user_id = u.id
      WHERE t.user_id = $1 ORDER BY la.applied_at DESC
    `, [req.user.id]);
    res.json(r.rows.map(a => ({
      ...a,
      amount: Number(a.amount),
      interest_rate: Number(a.interest_rate)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 5. ACTIVE LOAN (with penalty recalc)
router.get('/active-loan', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT l.id, l.principal, l.total_repayment, l.status, l.due_date, l.penalty_accrued,
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as total_paid
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      WHERE t.user_id = $1 AND l.status = 'active' LIMIT 1
    `, [req.user.id]);
    if (r.rows.length === 0) return res.json(null);
    const loan = r.rows[0];
    await calculatePenalty(loan.id);
    const updated = await pool.query(`
      SELECT l.id, l.principal, l.total_repayment, l.status, l.due_date, l.penalty_accrued,
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as total_paid
      FROM loans l WHERE l.id = $1
    `, [loan.id]);
    const row = updated.rows[0];
    res.json({
      ...row,
      principal: Number(row.principal),
      total_repayment: Number(row.total_repayment),
      total_paid: Number(row.total_paid),
      penalty_accrued: Number(row.penalty_accrued) || 0
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 6. REPAY (transaction + early discount + credit score)
router.post('/repay', requireAuth(['trader']), async (req: any, res: any) => {
  const { amount_paid } = req.body;
  const client = await pool.connect();
  try {
    const loanRes = await client.query(`
      SELECT l.id, l.principal, l.interest_amount, l.total_repayment,
             a.id as agent_id, u.id as agent_user_id,
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as already_paid
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      JOIN users u ON a.user_id = u.id
      WHERE t.user_id = $1 AND l.status = 'active' LIMIT 1
    `, [req.user.id]);

    if (loanRes.rows.length === 0) return res.status(404).json({ error: 'No active loan found' });
    const loan = loanRes.rows[0];
    const agentUserId = loan.agent_user_id;

    const totalRepayment = Number(loan.total_repayment);
    const interestAmount = Number(loan.interest_amount);
    const alreadyPaid = Number(loan.already_paid);
    const remainingBalance = totalRepayment - alreadyPaid;

    let finalAmount = Number(amount_paid);
    let discountApplied = 0;

    if (finalAmount >= remainingBalance) {
      const ratio = remainingBalance / totalRepayment;
      const remainingInterest = interestAmount * ratio;
      discountApplied = remainingInterest * 0.10;
      finalAmount = remainingBalance - discountApplied;
    }

    const paymentRatio = finalAmount / totalRepayment;
    const agentShare = (interestAmount * 0.8) * paymentRatio;
    const systemShare = (interestAmount * 0.2) * paymentRatio;

    await client.query('BEGIN');
    try {
      await client.query(
        'INSERT INTO repayments (loan_id, amount_paid, agent_share, system_share) VALUES ($1, $2, $3, $4)',
        [loan.id, finalAmount, agentShare, systemShare]
      );
      await client.query(
        'UPDATE agents SET wallet_balance = wallet_balance + $1 WHERE user_id = $2',
        [agentShare, agentUserId]
      );

      const newTotalPaid = alreadyPaid + finalAmount;
      if (newTotalPaid >= (totalRepayment - discountApplied)) {
        await client.query('UPDATE loans SET status = $1 WHERE id = $2', ['fully_paid', loan.id]);
      }
      await client.query('COMMIT');
    } catch (err: any) {
      await client.query('ROLLBACK');
      throw err;
    }

    // Credit score recalc after commit (uses its own pool connection)
    try {
      const tr = await pool.query(
        'SELECT t.id FROM traders t JOIN loan_applications la ON t.id = la.trader_id JOIN loans l ON l.application_id = la.id WHERE l.id = $1',
        [loan.id]
      );
      if (tr.rows.length > 0) await recalculateCreditScore(tr.rows[0].id);
    } catch { /* non-blocking */ }

    res.status(201).json({
      message: 'Repayment recorded',
      discount_applied: discountApplied,
      final_amount_paid: finalAmount
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// 7. TRANSACTIONS
router.get('/transactions', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT r.id as receipt_id, r.amount_paid, r.created_at,
             l.principal, l.interest_amount, l.total_repayment,
             ag_u.name as agent_name,
             (SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id) as total_paid_on_loan
      FROM repayments r
      JOIN loans l ON r.loan_id = l.id
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      LEFT JOIN agents a ON t.registered_by_agent_id = a.id
      LEFT JOIN users ag_u ON a.user_id = ag_u.id
      WHERE t.user_id = $1
      ORDER BY r.created_at DESC
    `, [req.user.id]);
    res.json(r.rows.map(t => ({
      ...t,
      amount_paid: Number(t.amount_paid),
      principal: Number(t.principal),
      interest_amount: Number(t.interest_amount),
      total_repayment: Number(t.total_repayment),
      total_paid_on_loan: Number(t.total_paid_on_loan)
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 8. GET PROFILE
router.get('/profile', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const tr = await pool.query('SELECT id FROM traders WHERE user_id = $1', [req.user.id]);
    if (tr.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const traderId = tr.rows[0].id;
    const p = await pool.query(`
      SELECT p.*, u.name, u.phone FROM trader_profiles p
      JOIN traders t ON p.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      WHERE p.trader_id = $1
    `, [traderId]);
    if (p.rows.length === 0) {
      const u = await pool.query('SELECT name, phone FROM users WHERE id = $1', [req.user.id]);
      return res.json({ name: u.rows[0].name, phone: u.rows[0].phone });
    }
    res.json(p.rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 9. UPDATE PROFILE
router.post('/profile', requireAuth(['trader']), async (req: any, res: any) => {
  const { business_name, business_type, emergency_contact_name, emergency_contact_phone } = req.body;
  try {
    const tr = await pool.query('SELECT id FROM traders WHERE user_id = $1', [req.user.id]);
    if (tr.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const traderId = tr.rows[0].id;
    await pool.query(`
      INSERT INTO trader_profiles (trader_id, business_name, business_type, emergency_contact_name, emergency_contact_phone)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (trader_id) DO UPDATE SET
        business_name = EXCLUDED.business_name,
        business_type = EXCLUDED.business_type,
        emergency_contact_name = EXCLUDED.emergency_contact_name,
        emergency_contact_phone = EXCLUDED.emergency_contact_phone
    `, [traderId, business_name, business_type, emergency_contact_name, emergency_contact_phone]);
    res.json({ message: 'Profile updated successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 10. LOAN AGREEMENT
router.get('/loan-agreement', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT l.id as loan_id, l.principal, l.interest_amount, l.total_repayment, l.due_date,
             l.is_signed, l.signed_at, l.signature_data,
             la.purpose, la.applied_at,
             u.name as trader_name, u.phone as trader_phone,
             ag_u.name as agent_name, m.name as market_name
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      JOIN users u ON t.user_id = u.id
      JOIN agents a ON t.registered_by_agent_id = a.id
      JOIN users ag_u ON a.user_id = ag_u.id
      JOIN markets m ON t.market_id = m.id
      WHERE t.user_id = $1
      ORDER BY l.id DESC LIMIT 1
    `, [req.user.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'No loan agreement found' });
    const row = r.rows[0];
    res.json({
      ...row,
      principal: Number(row.principal),
      interest_amount: Number(row.interest_amount),
      total_repayment: Number(row.total_repayment)
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 11. SIGN AGREEMENT
router.post('/sign-agreement', requireAuth(['trader']), async (req: any, res: any) => {
  const { loan_id, signature_data } = req.body;
  try {
    const v = await pool.query(`
      SELECT l.id FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      WHERE l.id = $1 AND t.user_id = $2
    `, [loan_id, req.user.id]);
    if (v.rows.length === 0) return res.status(403).json({ error: 'Unauthorized or loan not found' });
    await pool.query(
      'UPDATE loans SET is_signed = TRUE, signed_at = CURRENT_TIMESTAMP, signature_data = $1 WHERE id = $2',
      [signature_data, loan_id]
    );
    res.json({ message: 'Agreement signed successfully' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// 12. LOAN STATEMENT
router.get('/loan-statement', requireAuth(['trader']), async (req: any, res: any) => {
  try {
    const r = await pool.query(`
      SELECT l.id as loan_id, l.principal, l.interest_amount, l.total_repayment, l.status, l.due_date,
             l.penalty_accrued, la.purpose, la.applied_at,
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as total_paid
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      JOIN traders t ON la.trader_id = t.id
      WHERE t.user_id = $1
      ORDER BY l.id DESC LIMIT 1
    `, [req.user.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'No loan found' });
    const loan = r.rows[0];
    const totalDue = Number(loan.total_repayment);
    const principal = Number(loan.principal);
    const interest = Number(loan.interest_amount);
    const totalPaid = Number(loan.total_paid);
    const ratio = totalPaid / totalDue;
    const principalPaid = principal * ratio;
    const interestPaid = interest * ratio;

    res.json({
      loan_id: loan.loan_id,
      status: loan.status,
      due_date: loan.due_date,
      purpose: loan.purpose,
      applied_at: loan.applied_at,
      principal,
      interest,
      total_due: totalDue,
      total_paid: totalPaid,
      principal_paid: principalPaid,
      interest_paid: interestPaid,
      principal_remaining: principal - principalPaid,
      interest_remaining: interest - interestPaid,
      balance: (principal - principalPaid) + (interest - interestPaid),
      penalty_accrued: Number(loan.penalty_accrued) || 0
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;