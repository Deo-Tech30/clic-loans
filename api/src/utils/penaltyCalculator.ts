import { pool } from '../db';

export async function calculatePenalty(loanId: number) {
  const result = await pool.query(`
    SELECT l.id, l.due_date, l.grace_period_days, l.penalty_rate, l.total_repayment,
           COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as total_paid
    FROM loans l WHERE l.id = $1
  `, [loanId]);

  if (result.rows.length === 0) return 0;
  const loan = result.rows[0];

  const dueDate = new Date(loan.due_date);
  const graceEnd = new Date(dueDate);
  graceEnd.setDate(graceEnd.getDate() + Number(loan.grace_period_days || 7));

  const today = new Date();
  const outstanding = Number(loan.total_repayment) - Number(loan.total_paid);

  if (outstanding <= 0 || today <= graceEnd) {
    await pool.query('UPDATE loans SET penalty_accrued = 0 WHERE id = $1', [loanId]);
    return 0;
  }

  const daysOverdue = Math.ceil((today.getTime() - graceEnd.getTime()) / (1000 * 60 * 60 * 24));
  const penalty = outstanding * (Number(loan.penalty_rate || 2) / 100) * daysOverdue;

  await pool.query('UPDATE loans SET penalty_accrued = $1 WHERE id = $2', [penalty, loanId]);
  return penalty;
}