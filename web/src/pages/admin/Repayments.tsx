import { useState, useEffect } from 'react';

export default function AdminRepayments() {
  const [repayments, setRepayments] = useState<any[]>([]);
  const token = localStorage.getItem('token');

  useEffect(() => {
    const fetchRepayments = async () => {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/repayments`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (res.ok) setRepayments(await res.json());
    };
    fetchRepayments();
  }, [token]);

  return (
    <div style={{ background: 'white', padding: '20px', borderRadius: '8px' }}>
      <h3 style={{ marginTop: 0 }}>Platform Revenue Ledger</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr style={{ background: '#f8f9fa', textAlign: 'left' }}>
          <th style={{ padding: '10px' }}>Trader</th>
          <th style={{ padding: '10px' }}>Agent</th>
          <th style={{ padding: '10px' }}>Total Paid</th>
          <th style={{ padding: '10px' }}>Agent Share</th>
          <th style={{ padding: '10px', color: 'green' }}>System Revenue (20%)</th>
          <th style={{ padding: '10px' }}>Date</th>
        </tr></thead>
        <tbody>
          {repayments.length === 0 ? <tr><td colSpan={6} style={{ padding: '10px' }}>No repayments yet.</td></tr> : repayments.map(r => (
            <tr key={r.id} style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '10px' }}>{r.trader_name}</td>
              <td style={{ padding: '10px' }}>{r.agent_name}</td>
              <td style={{ padding: '10px' }}>{r.amount_paid} UGX</td>
              <td style={{ padding: '10px', color: '#888' }}>{r.agent_share} UGX</td>
              <td style={{ padding: '10px', color: 'green', fontWeight: 'bold' }}>+{r.system_share} UGX</td>
              <td style={{ padding: '10px' }}>{new Date(r.created_at).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}