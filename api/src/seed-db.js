const { Client } = require('pg');
const bcrypt = require('bcryptjs');

const connectionString =  'postgresql://clic_loans_db_user:4q9VSsh8kPuzIfj9kIl025Xzw5iACjdF@dpg-dch7u0gm7kps73bt7i30-a.oregon-postgres.render.com/clic_loans_db';


(async () => {
  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // 1. Market
  const market = await client.query(
    "INSERT INTO markets (name, location) VALUES ($1, $2) RETURNING id",
    ['Wandegeya', 'Kampala']
  );
  const marketId = market.rows[0].id;

  // 2. Agent
  const agentHash = await bcrypt.hash('agent123', 10);
  const agentUser = await client.query(
    "INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, 'agent') RETURNING id",
    ['Agent One', '0751111111', agentHash]
  );
  const agent = await client.query(
    "INSERT INTO agents (user_id, market_id) VALUES ($1, $2) RETURNING id",
    [agentUser.rows[0].id, marketId]
  );
  const agentId = agent.rows[0].id;

  // 3. Trader
  const traderHash = await bcrypt.hash('trader123', 10);
  const traderUser = await client.query(
    "INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, 'trader') RETURNING id",
    ['Trader One', '0772222222', traderHash]
  );
  await client.query(
    "INSERT INTO traders (user_id, market_id, registered_by_agent_id) VALUES ($1, $2, $3)",
    [traderUser.rows[0].id, marketId, agentId]
  );

  // 4. Loan Offer
  await client.query(
    "INSERT INTO loan_offers (agent_id, amount, interest_rate, duration_days, status) VALUES ($1, $2, $3, $4, 'active')",
    [agentId, 50000, 10, 30]
  );

  console.log('✅ Seed complete');
  await client.end();
})().catch(e => console.error('❌', e.message));