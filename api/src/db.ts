import { Pool } from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const isExternal = process.env.DATABASE_URL?.includes('.render.com') ?? false;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  ...(isExternal ? { ssl: { rejectUnauthorized: false } } : {})
});