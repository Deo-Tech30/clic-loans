import { useState, useEffect } from 'react';
import { toast } from 'react-toastify';

export default function AgentReminders() {
  const [reminders, setReminders] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [message, setMessage] = useState('Hello! This is a friendly reminder that your Clic-Loans repayment is due soon. Please ensure you make your payment on time to avoid penalties. Thank you!');
  const token = localStorage.getItem('token');

  const fetchData = async () => {
    // 1. Fetch active loan traders
    const resR = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/reminders`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (resR.ok) setReminders(await resR.json());

    // 2. Fetch notification history
    const resH = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/notifications`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (resH.ok) setHistory(await resH.json());
  };

  useEffect(() => { fetchData(); }, []);

  const handleSendBroadcast = async () => {
    if (reminders.length === 0) return toast.error("No traders to remind.");
    
    const toastId = toast.loading("Sending SMS broadcast...");
    
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/reminders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ message })
    });

    if (res.ok) {
      const data = await res.json();
      toast.update(toastId, { render: data.message, type: "success", isLoading: false, autoClose: 3000 });
      fetchData(); // Refresh history
    } else {
      toast.update(toastId, { render: "Failed to send reminders", type: "error", isLoading: false, autoClose: 3000 });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* BROADCAST MESSAGE BOX */}
      <div style={{ background: '#111827', padding: '24px', borderRadius: '12px', color: 'white' }}>
        <h3 style={{ margin: '0 0 10px 0' }}>📢 Broadcast Reminder</h3>
        <p style={{ color: '#9ca3af', fontSize: '14px', marginBottom: '20px' }}>Send a reminder to all {reminders.length} traders with active loans.</p>
        
        <textarea 
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={4}
          style={{ width: '100%', padding: '15px', borderRadius: '8px', border: 'none', fontSize: '14px', resize: 'none', marginBottom: '15px' }}
        />
        
        <button 
          onClick={handleSendBroadcast}
          disabled={reminders.length === 0}
          style={{ padding: '12px 24px', background: reminders.length === 0 ? '#4b5563' : '#10b981', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 'bold', cursor: reminders.length === 0 ? 'not-allowed' : 'pointer' }}
        >
          Send SMS to All ({reminders.length})
        </button>
      </div>

      {/* LIST OF TRADERS TO REMIND */}
      <div style={{ background: 'white', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #e5e7eb' }}>
          <h3 style={{ margin: 0, fontSize: '18px', color: '#111827' }}>Traders with Active Loans</h3>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr style={{ backgroundColor: '#f9fafb', color: '#6b7280', fontSize: '12px', textTransform: 'uppercase' }}>
              <th style={{ padding: '12px 24px' }}>Trader</th>
              <th style={{ padding: '12px 24px' }}>Phone</th>
              <th style={{ padding: '12px 24px' }}>Balance Due</th>
              <th style={{ padding: '12px 24px' }}>Due Date</th>
            </tr>
          </thead>
          <tbody>
            {reminders.length === 0 ? (
              <tr><td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: '#6b7280' }}>No active loans to remind.</td></tr>
            ) : reminders.map((r, i) => {
              const balance = r.total_repayment - r.paid_amount;
              return (
                <tr key={i} style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td style={{ padding: '12px 24px', fontWeight: '500', color: '#111827' }}>{r.trader_name}</td>
                  <td style={{ padding: '12px 24px', color: '#6b7280' }}>{r.trader_phone}</td>
                  <td style={{ padding: '12px 24px', fontWeight: 'bold', color: '#ef4444' }}>{balance} UGX</td>
                  <td style={{ padding: '12px 24px', color: '#6b7280' }}>{new Date(r.due_date).toLocaleDateString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* NOTIFICATION HISTORY LOG */}
      <div style={{ background: 'white', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #e5e7eb' }}>
          <h3 style={{ margin: 0, fontSize: '18px', color: '#111827' }}>SMS Notification History</h3>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr style={{ backgroundColor: '#f9fafb', color: '#6b7280', fontSize: '12px', textTransform: 'uppercase' }}>
              <th style={{ padding: '12px 24px' }}>Date Sent</th>
              <th style={{ padding: '12px 24px' }}>Recipient</th>
              <th style={{ padding: '12px 24px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {history.length === 0 ? (
              <tr><td colSpan={3} style={{ padding: '24px', textAlign: 'center', color: '#6b7280' }}>No SMS history yet.</td></tr>
            ) : history.map((h, i) => (
              <tr key={i} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '12px 24px', color: '#6b7280' }}>{new Date(h.sent_at).toLocaleString()}</td>
                <td style={{ padding: '12px 24px', fontWeight: '500' }}>{h.trader_name || h.trader_phone}</td>
                <td style={{ padding: '12px 24px' }}>
                  <span style={{ padding: '4px 10px', borderRadius: '20px', fontSize: '12px', fontWeight: 'bold', backgroundColor: '#ecfdf5', color: '#065f46' }}>
                    ✅ DELIVERED
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </div>
  );
}