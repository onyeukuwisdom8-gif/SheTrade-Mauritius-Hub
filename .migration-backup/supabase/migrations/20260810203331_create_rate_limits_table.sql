/*
# Create rate_limits table for API rate limiting

1. New Tables
- `rate_limits`
  - `id` (uuid, primary key)
  - `identifier` (text, not null) — e.g. "signup:192.168.1.1", "resend:user@email.com"
  - `created_at` (timestamptz, default now())

2. Indexes
- Index on `identifier` + `created_at` for fast rate-limit queries

3. Security
- Enable RLS
- No policies needed — this table is only accessed via the service role key in edge functions
- Deny all access from anon and authenticated roles
*/

CREATE TABLE IF NOT EXISTS rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier text NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_identifier_created ON rate_limits (identifier, created_at);

ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
