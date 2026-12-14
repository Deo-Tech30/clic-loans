import { useState, useEffect } from 'react';

export default function TraderLoanStatement() {
  const [statement, setStatement] = useState<any>(null);
  const token = localStorage.getItem('token');

  useEffect(() => {
    const fetchStatement = async () => {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/trader/loan-statement`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) setStatement(await res.json());
    };
    fetchStatement();
  }, [token]);

  if (!statement) {
    return (
      <div style={{ background: 'white', padding: '40px', borderRadius: '12px', textAlign: 'center' }}>
        <h3 style={{ color: '#6b7280' }}>No loan statement available yet.</h3>
      </div>
    );
  }

  const isFullyPaid = statement.balance <= 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* STATUS CARD */}
      <div style={{ background: isFullyPaid ? '#10b981' : '#1e3c72', padding: '24px', borderRadius: '12px', color: 'white' }}>
        <div style={{ fontSize: '14px', textTransform: 'uppercase', opacity: 0.8 }}>Current Status</div>
        <div style={{ fontSize: '28px', fontWeight: '700', marginTop: '10px' }}>
          {isFullyPaid ? 'FULLY PAID' : 'ACTIVE LOAN'}
        </div>
        <div style={{ marginTop: '8px', fontSize: '14px', opacity: 0.9 }}>
          Loan ID: #L-{statement.loan_id.toString().padStart(5, '0')} | Due: {new Date(statement.due_date).toLocaleDateString()}
        </div>
      </div>

      {/* SUMMARY CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px' }}>
        <div style={{ background: 'white', padding: '24px', borderRadius: '12px' }}>
          <div style={{ fontSize: '12px', textTransform: 'uppercase', color: '#6b7280' }}>Total Borrowed</div>
          <div style={{ fontSize: '24px', fontWeight: '700', color: '#111827', marginTop: '10px' }}>{statement.principal} UGX</div>
          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>Principal Amount</div>
        </div>
        <div style={{ background: 'white', padding: '24px', borderRadius: '12px' }}>
          <div style={{ fontSize: '12px', textTransform: 'uppercase', color: '#6b7280' }}>Interest Charged</div>
          <div style={{ fontSize: '24px', fontWeight: '700', color: '#f59e0b', marginTop: '10px' }}>{statement.interest} UGX</div>
          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>Total Interest</div>
        </div>
        <div style={{ background: 'white', padding: '24px', borderRadius: '12px' }}>
          <div style={{ fontSize: '12px', textTransform: 'uppercase', color: '#6b7280' }}>Total Due</div>
          <div style={{ fontSize: '24px', fontWeight: '700', color: '#111827', marginTop: '10px' }}>{statement.total_due} UGX</div>
          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>Principal + Interest</div>
        </div>
      </div>

      {/* BREAKDOWN TABLE */}
      <div style={{ background: 'white', borderRadius: '12px', overflow: 'hidden' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #e5e7eb' }}>
          <h3 style={{ margin: 0, fontSize: '18px', color: '#111827' }}>Loan Breakdown</h3>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr style={{ backgroundColor: '#f9fafb', color: '#6b7280', fontSize: '12px', textTransform: 'uppercase' }}>
              <th style={{ padding: '16px 24px' }}>Description</th>
              <th style={{ padding: '16px 24px' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
              <td style={{ padding: '16px 24px' }}>Principal Borrowed</td>
              <td style={{ padding: '16px 24px', fontWeight: '600' }}>{statement.principal} UGX</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
              <td style={{ padding: '16px 24px' }}>Interest Charged</td>
              <td style={{ padding: '16px 24px', fontWeight: '600' }}>{statement.interest} UGX</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
              <td style={{ padding: '16px 24px', fontWeight: 'bold' }}>Total Due</td>
              <td style={{ padding: '16px 24px', fontWeight: 'bold' }}>{statement.total_due} UGX</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #e5e7eb', backgroundColor: '#f0fdf4' }}>
              <td style={{ padding: '16px 24px', color: '#065f46' }}>Amount Paid So Far</td>
              <td style={{ padding: '16px 24px', fontWeight: '600', color: '#065f46' }}>{statement.total_paid} UGX</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
              <td style={{ padding: '16px 24px' }}>Principal Remaining</td>
              <td style={{ padding: '16px 24px', fontWeight: '600', color: '#ef4444' }}>{statement.principal_remaining.toFixed(0)} UGX</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
              <td style={{ padding: '16px 24px' }}>Interest Remaining</td>
              <td style={{ padding: '16px 24px', fontWeight: '600', color: '#ef4444' }}>{statement.interest_remaining.toFixed(0)} UGX</td>
            </tr>
            {statement.penalty_accrued > 0 && (
              <tr style={{ backgroundColor: '#fef2f2', borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '16px 24px', fontWeight: 'bold', color: '#991b1b' }}>Penalty Accrued (Late)</td>
                <td style={{ padding: '16px 24px', fontWeight: 'bold', color: '#991b1b' }}>+{statement.penalty_accrued.toFixed(0)} UGX</td>
              </tr>
            )}
            <tr style={{ backgroundColor: '#fef2f2' }}>
              <td style={{ padding: '16px 24px', fontWeight: 'bold', color: '#991b1b' }}>Outstanding Balance</td>
              <td style={{ padding: '16px 24px', fontWeight: 'bold', color: '#991b1b' }}>
                {/* Add the penalty to the balance */}
                {(statement.balance + (statement.penalty_accrued || 0)).toFixed(0)} UGX
              </td>
            </tr>
            
          </tbody>
        </table>
      </div>
    </div>
  );
}