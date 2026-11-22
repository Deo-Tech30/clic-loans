import { useState, useEffect, type FormEvent } from 'react';
import { toast } from 'react-toastify';

export default function AgentCapital() {
  const [ledger, setLedger] = useState<any[]>([]);
  const [type, setType] = useState('deposit');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const token = localStorage.getItem('token');

  const fetchLedger = async () => {
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/capital`, { 
      headers: { 'Authorization': `Bearer ${token}` } 
    });
    if (res.ok) setLedger(await res.json());
  };

  useEffect(() => { fetchLedger(); }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const toastId = toast.loading("Recording transaction...");
    
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/capital`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ transaction_type: type, amount: Number(amount), description })
    });

    if (res.ok) {
      toast.update(toastId, { render: "Transaction recorded!", type: "success", isLoading: false, autoClose: 3000 });
      setAmount(''); 
      setDescription('');
      fetchLedger();
    } else {
      toast.update(toastId, { render: "Failed to record", type: "error", isLoading: false, autoClose: 3000 });
    }
  };

  // Calculate totals
  const totalDeposits = ledger.filter(l => l.transaction_type === 'deposit').reduce((sum, l) => sum + Number(l.amount), 0);
  const totalWithdrawals = ledger.filter(l => l.transaction_type === 'withdrawal').reduce((sum, l) => sum + Number(l.amount), 0);
  const currentBalance = totalDeposits - totalWithdrawals;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* CAPITAL SUMMARY */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px' }}>
        <div style={{ background: '#10b981', padding: '24px', borderRadius: '12px', color: 'white' }}>
          <div style={{ fontSize: '12px', fontWeight: '600', textTransform: 'uppercase', opacity: 0.8 }}>Total Deposits</div>
          <div style={{ marginTop: '10px', fontSize: '24px', fontWeight: '700' }}>{totalDeposits} UGX</div>
        </div>
        <div style={{ background: '#ef4444', padding: '24px', borderRadius: '12px', color: 'white' }}>
          <div style={{ fontSize: '12px', fontWeight: '600', textTransform: 'uppercase', opacity: 0.8 }}>Total Withdrawals</div>
          <div style={{ marginTop: '10px', fontSize: '24px', fontWeight: '700' }}>{totalWithdrawals} UGX</div>
        </div>
        <div style={{ background: '#1e3c72', padding: '24px', borderRadius: '12px', color: 'white' }}>
          <div style={{ fontSize: '12px', fontWeight: '600', textTransform: 'uppercase', opacity: 0.8 }}>Liquid Capital</div>
          <div style={{ marginTop: '10px', fontSize: '24px', fontWeight: '700' }}>{currentBalance} UGX</div>
        </div>
      </div>

      {/* RECORD TRANSACTION FORM */}
      <div style={{ background: 'white', padding: '24px', borderRadius: '12px' }}>
        <h3 style={{ margin: '0 0 20px 0', fontSize: '18px' }}>Record Capital Transaction</h3>
        <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto', gap: '15px', alignItems: 'end' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: '600' }}>Type</label>
            <select value={type} onChange={e => setType(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}>
              <option value="deposit">Deposit</option>
              <option value="withdrawal">Withdrawal</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: '600' }}>Amount (UGX)</label>
            <input type="number" value={amount} onChange={e => setAmount(e.target.value)} required style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: '600' }}>Description</label>
            <input type="text" value={description} onChange={e => setDescription(e.target.value)} placeholder="e.g. Added float from bank" style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }} />
          </div>
          <button type="submit" style={{ padding: '10px 20px', background: '#1e3c72', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Record</button>
        </form>
      </div>

      {/* LEDGER TABLE */}
      <div style={{ background: 'white', borderRadius: '12px', overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr style={{ backgroundColor: '#f9fafb', color: '#6b7280', fontSize: '12px', textTransform: 'uppercase' }}>
              <th style={{ padding: '16px 24px' }}>Date</th>
              <th style={{ padding: '16px 24px' }}>Type</th>
              <th style={{ padding: '16px 24px' }}>Amount</th>
              <th style={{ padding: '16px 24px' }}>Description</th>
            </tr>
          </thead>
          <tbody>
            {ledger.length === 0 ? (
              <tr><td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: '#6b7280' }}>No capital transactions yet.</td></tr>
            ) : ledger.map(l => (
              <tr key={l.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '16px 24px', color: '#6b7280' }}>{new Date(l.created_at).toLocaleString()}</td>
                <td style={{ padding: '16px 24px' }}>
                  <span style={{ padding: '4px 10px', borderRadius: '20px', fontSize: '12px', fontWeight: 'bold', backgroundColor: l.transaction_type === 'deposit' ? '#ecfdf5' : '#fee2e2', color: l.transaction_type === 'deposit' ? '#065f46' : '#991b1b' }}>
                    {l.transaction_type.toUpperCase()}
                  </span>
                </td>
                <td style={{ padding: '16px 24px', fontWeight: 'bold', color: l.transaction_type === 'deposit' ? '#10b981' : '#ef4444' }}>
                  {l.transaction_type === 'deposit' ? '+' : '-'}{l.amount} UGX
                </td>
                <td style={{ padding: '16px 24px', color: '#6b7280' }}>{l.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </div>
  );
}