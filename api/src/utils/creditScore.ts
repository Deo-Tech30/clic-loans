import { pool } from '../db';

export async function recalculateCreditScore(traderId: number) {
  const loans = await pool.query(`
    SELECT l.id, l.status, l.due_date, l.total_repayment
    FROM loans l
    JOIN loan_applications la ON l.application_id = la.id
    WHERE la.trader_id = $1
  `, [traderId]);

  let score = 500;

  for (const loan of loans.rows) {
    if (loan.status === 'fully_paid') score += 50;
    else if (loan.status === 'defaulted') score -= 150;

    const reps = await pool.query(`
      SELECT r.created_at, l.due_date FROM repayments r
      JOIN loans l ON r.loan_id = l.id WHERE r.loan_id = $1
    `, [loan.id]);

    for (const p of reps.rows) {
      const paymentDate = new Date(p.created_at);
      const dueDate = new Date(p.due_date);
      if (paymentDate <= dueDate) score += 20;
      else score -= 30;
    }
  }

  score = Math.max(300, Math.min(850, score));
  await pool.query('UPDATE traders SET credit_score = $1 WHERE id = $2', [score, traderId]);
  return score;
}