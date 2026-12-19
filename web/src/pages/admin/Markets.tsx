import { useState, useEffect, type FormEvent } from 'react';
import { toast } from 'react-toastify';

interface Market { id: number; name: string; location: string; }

export default function AdminMarkets() {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const token = localStorage.getItem('token');

  const fetchMarkets = async () => {
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/markets`);
    if (res.ok) setMarkets(await res.json());
  };

  useEffect(() => { fetchMarkets(); }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const toastId = toast.loading("Saving market...");
    const url = editingId
      ? `${import.meta.env.VITE_API_URL}/api/admin/markets/${editingId}`
      : `${import.meta.env.VITE_API_URL}/api/admin/markets`;
    const method = editingId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ name, location })
    });

    if (res.ok) {
      toast.update(toastId, { render: editingId ? 'Market updated!' : 'Market created!', type: 'success', isLoading: false, autoClose: 3000 });
      setName(''); setLocation(''); setEditingId(null);
      fetchMarkets();
    } else {
      const err = await res.json();
      toast.update(toastId, { render: err.error || 'Failed to save', type: 'error', isLoading: false, autoClose: 3000 });
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this market?')) return;
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/markets/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.ok) { toast.success('Market deleted'); fetchMarkets(); }
    else toast.error('Cannot delete market');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ background: 'white', padding: '24px', borderRadius: '12px', maxWidth: '500px' }}>
        <h3 style={{ marginTop: 0 }}>{editingId ? 'Edit Market' : 'Create Market'}</h3>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <input
            type="text"
            placeholder="Market Name (e.g. Nakasero)"
            value={name}
            onChange={e => setName(e.target.value)}
            required
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}
          />
          <input
            type="text"
            placeholder="Location (e.g. Kampala)"
            value={location}
            onChange={e => setLocation(e.target.value)}
            required
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}
          />
          <div>
            <button type="submit" style={{ padding: '10px 20px', background: '#28a745', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>
              {editingId ? 'Update Market' : 'Save Market'}
            </button>
            {editingId && (
              <button type="button" onClick={() => { setEditingId(null); setName(''); setLocation(''); }}
                style={{ marginLeft: '10px', padding: '10px' }}>Cancel</button>
            )}
          </div>
        </form>
      </div>

      <div style={{ background: 'white', padding: '24px', borderRadius: '12px' }}>
        <h3 style={{ marginTop: 0 }}>Registered Markets ({markets.length})</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f8f9fa', textAlign: 'left' }}>
              <th style={{ padding: '10px' }}>Name</th>
              <th style={{ padding: '10px' }}>Location</th>
              <th style={{ padding: '10px' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {markets.map(m => (
              <tr key={m.id} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '10px' }}>{m.name}</td>
                <td style={{ padding: '10px' }}>{m.location}</td>
                <td style={{ padding: '10px' }}>
                  <button onClick={() => { setEditingId(m.id); setName(m.name); setLocation(m.location); }}
                    style={{ marginRight: '8px', background: '#ffc107', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer' }}>Edit</button>
                  <button onClick={() => handleDelete(m.id)}
                    style={{ background: '#dc3545', color: 'white', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer' }}>Delete</button>
                </td>
              </tr>
            ))}
            {markets.length === 0 && (
              <tr><td colSpan={3} style={{ padding: '20px', textAlign: 'center', color: '#6b7280' }}>No markets yet. Create the first one above.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}