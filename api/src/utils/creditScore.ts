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

export async function recalculateCreditScore(traderId: number) {
  const connection = await mysql.createConnection(dbConfig);
  
  try {
    const [loans]: any = await connection.execute(`
      SELECT l.id, l.status, l.due_date, l.total_repayment,
             COALESCE((SELECT SUM(amount_paid) FROM repayments WHERE loan_id = l.id), 0) as total_paid
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      WHERE la.trader_id = ?
    `, [traderId]);

    let score = 500;

    for (const loan of loans) {
      if (loan.status === 'fully_paid') {
        score += 50;
      } else if (loan.status === 'defaulted') {
        score -= 150;
      }

      const [repayments]: any = await connection.execute(`
        SELECT r.created_at, l.due_date 
        FROM repayments r 
        JOIN loans l ON r.loan_id = l.id 
        WHERE r.loan_id = ?
      `, [loan.id]);

      for (const payment of repayments) {
        const paymentDate = new Date(payment.created_at);
        const dueDate = new Date(payment.due_date);
        
        if (paymentDate <= dueDate) {
          score += 20;
        } else {
          score -= 30;
        }
      }
    }

    score = Math.max(300, Math.min(850, score));

    await connection.execute(
      'UPDATE traders SET credit_score = ? WHERE id = ?',
      [score, traderId]
    );

    return score;
  } finally {
    await connection.end();
  }
}