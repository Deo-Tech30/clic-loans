import { useState, useEffect, type FormEvent } from 'react';
import { toast } from 'react-toastify';

export default function AgentGroups() {
  const [groups, setGroups] = useState<any[]>([]);
  const [traders, setTraders] = useState<any[]>([]);
  const [groupName, setGroupName] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<any>(null);
  const [selectedTrader, setSelectedTrader] = useState('');
  const [members, setMembers] = useState<any[]>([]);
  const token = localStorage.getItem('token');

  const fetchData = async () => {
    const resG = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/groups`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (resG.ok) setGroups(await resG.json());

    const resT = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/traders`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (resT.ok) setTraders(await resT.json());
  };

  const fetchMembers = async (groupId: number) => {
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/groups/${groupId}/members`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (res.ok) setMembers(await res.json());
  };

  useEffect(() => { fetchData(); }, []);

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    const toastId = toast.loading("Creating group...");
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ name: groupName })
    });
    if (res.ok) {
      toast.update(toastId, { render: "Group created!", type: "success", isLoading: false, autoClose: 3000 });
      setGroupName('');
      fetchData();
    } else {
      toast.update(toastId, { render: "Failed to create group", type: "error", isLoading: false, autoClose: 3000 });
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !selectedTrader) return;
    
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/agent/groups/${selectedGroup.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ trader_id: Number(selectedTrader) })
    });
    if (res.ok) {
      toast.success("Trader added to group");
      setSelectedTrader('');
      fetchMembers(selectedGroup.id);
    } else {
      const err = await res.json();
      toast.error(err.error || "Failed to add member");
    }
  };

  const openGroup = (group: any) => {
    setSelectedGroup(group);
    fetchMembers(group.id);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '24px' }}>
      
      {/* LEFT: CREATE & LIST GROUPS */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <div style={{ background: 'white', padding: '24px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
          <h3 style={{ margin: '0 0 15px 0' }}>Create SACCO Group</h3>
          <form onSubmit={handleCreateGroup} style={{ display: 'flex', gap: '10px' }}>
            <input type="text" placeholder="Group Name (e.g. Vendors A)" value={groupName} onChange={e => setGroupName(e.target.value)} required style={{ flex: 1, padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }} />
            <button type="submit" style={{ padding: '10px 20px', background: '#1e3c72', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Create</button>
          </form>
        </div>

        <div style={{ background: 'white', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
          <div style={{ padding: '20px', borderBottom: '1px solid #e5e7eb' }}><h3 style={{ margin: 0 }}>My Groups</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {groups.map(g => (
              <div key={g.id} onClick={() => openGroup(g)} style={{ padding: '15px 20px', borderBottom: '1px solid #e5e7eb', cursor: 'pointer', backgroundColor: selectedGroup?.id === g.id ? '#f0fdf4' : 'white' }}>
                <div style={{ fontWeight: 'bold' }}>{g.name}</div>
                <div style={{ fontSize: '12px', color: '#6b7280' }}>{g.member_count} Members</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* RIGHT: GROUP DETAILS & MEMBERS */}
      <div style={{ background: 'white', padding: '24px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
        {selectedGroup ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0 }}>{selectedGroup.name} - Members</h3>
            </div>

            <form onSubmit={handleAddMember} style={{ display: 'flex', gap: '10px', marginBottom: '20px', padding: '15px', backgroundColor: '#f9fafb', borderRadius: '8px' }}>
              <select value={selectedTrader} onChange={e => setSelectedTrader(e.target.value)} required style={{ flex: 1, padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}>
                <option value="">Select a Trader to add...</option>
                {traders.map(t => <option key={t.id} value={t.id}>{t.name} ({t.phone})</option>)}
              </select>
              <button type="submit" style={{ padding: '10px 20px', background: '#10b981', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Add Member</button>
            </form>

            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: '#f9fafb', color: '#6b7280', fontSize: '12px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '12px' }}>Name</th>
                  <th style={{ padding: '12px' }}>Phone</th>
                </tr>
              </thead>
              <tbody>
                {members.length === 0 ? (
                  <tr><td colSpan={2} style={{ padding: '24px', textAlign: 'center', color: '#6b7280' }}>No members in this group yet.</td></tr>
                ) : members.map(m => (
                  <tr key={m.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '12px', fontWeight: '500' }}>{m.name}</td>
                    <td style={{ padding: '12px', color: '#6b7280' }}>{m.phone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p style={{ color: '#6b7280' }}>Select a group from the left to view and add members.</p>
        )}
      </div>

    </div>
  );
}