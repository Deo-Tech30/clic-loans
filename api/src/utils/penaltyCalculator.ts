import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const isLocal = process.env.DB_HOST === '127.0.0.1' || process.env.DB_HOST === 'localhost';

const dbConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || (isLocal ? 3306 : 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ...(isLocal ? {} : { ssl: { rejectUnauthorized: true } })
};
export async function calculatePenalty(loanId: number) {
  const connection = await mysql.createConnection(dbConfig);
  
  try {
    const [loanRec]: any = await connection.execute(`
      SELECT l.id, l.due_date, l.grace_period_days, l.penalty_rate, l.total_repayment, 
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as total_paid
      FROM loans l
      WHERE l.id = ?
    `, [loanId]);

    if (loanRec.length === 0) return 0;
    
    const loan = loanRec[0];
    const dueDate = new Date(loan.due_date);
    const graceEndDate = new Date(dueDate);
    graceEndDate.setDate(graceEndDate.getDate() + Number(loan.grace_period_days || 7));
    
    const today = new Date();
    const outstandingBalance = Number(loan.total_repayment) - Number(loan.total_paid);

    if (outstandingBalance <= 0) {
      await connection.execute('UPDATE loans SET penalty_accrued = 0 WHERE id = ?', [loanId]);
      return 0;
    }

    if (today <= graceEndDate) {
      await connection.execute('UPDATE loans SET penalty_accrued = 0 WHERE id = ?', [loanId]);
      return 0;
    }

    const daysOverdue = Math.ceil((today.getTime() - graceEndDate.getTime()) / (1000 * 60 * 60 * 24));
    const penaltyRate = Number(loan.penalty_rate || 2) / 100;
    const penalty = outstandingBalance * penaltyRate * daysOverdue;

    await connection.execute('UPDATE loans SET penalty_accrued = ? WHERE id = ?', [penalty, loanId]);
    
    return penalty;
  } finally {
    await connection.end();
  }
}