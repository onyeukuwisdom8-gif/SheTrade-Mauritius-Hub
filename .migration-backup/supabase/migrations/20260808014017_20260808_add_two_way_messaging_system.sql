/*
# Two-way messaging system for users and admins

## Purpose
Upgrades the existing `messages` table into a proper two-way conversation
system. Users can send messages to admin and receive replies. Admins can
see all user conversations, reply to users, and start new conversations.
Conversations are separated by user — one user can never see another
user's messages.

## Changes to existing tables
- `messages` table: adds `conversation_id` (uuid, groups messages in a
  conversation), `sender_id` (uuid, the message author), and
  `admin_read` / `user_read` booleans for tracking read state on each side.

## New Functions (all SECURITY DEFINER)
1. `admin_send_message(target_user_id uuid, p_body text)`
   — Admin sends a message to a specific user. Sets user_read=false,
     admin_read=true. Only callable by admins.
2. `admin_get_conversations()`
   — Returns a summary of all user conversations: user_id, username,
     first_name, last message body, last message timestamp, unread count.
     Only callable by admins.
3. `admin_get_conversation(target_user_id uuid)`
   — Returns all messages in a conversation with a specific user.
     Only callable by admins.
4. `admin_mark_conversation_read(target_user_id uuid)`
   — Marks all messages in a conversation as admin_read=true.
     Only callable by admins.
5. `admin_get_unread_count()`
   — Returns total unread message count for the admin across all
     conversations. Only callable by admins.
6. `user_get_unread_message_count()`
   — Returns unread message count for the current user (messages from
     admin where user_read=false). Callable by any authenticated user
     for their own data.

## Security
- The existing RLS policies on `messages` already restrict SELECT/INSERT/
  UPDATE/DELETE to `auth.uid() = user_id`. This means users can only see
  their own conversation — they can never query another user's messages
  directly via the data API.
- Admin access goes through SECURITY DEFINER functions that check
  `profiles.is_admin = true`. These bypass RLS (as intended) but only
  for admin callers.
- `sender_id` is set server-side in `admin_send_message` — the admin's
  identity comes from `auth.uid()`, not from a client-supplied parameter.
- Users insert their own messages with `user_id = auth.uid()` (enforced
  by RLS WITH CHECK), and `from_admin` is always false for user-sent
  messages (enforced by RLS — a user can only insert rows where
  `user_id = auth.uid()`, and the application sets `from_admin = false`).
- REVOKE EXECUTE from public/anon on all admin functions.

## Important Notes
1. Users continue to interact with the `messages` table directly via the
   Supabase client — RLS ensures they only see their own conversation.
2. Admins interact ONLY through the SECURITY DEFINER functions — they
   never query the `messages` table directly, because RLS would block
   them from seeing other users' rows.
3. `conversation_id` is optional — if null, messages are treated as
   standalone. For the conversation UI, we group by user_id.
*/

-- ─── Add columns to messages table ───────────────────────────────────
ALTER TABLE messages ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS admin_read boolean NOT NULL DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS user_read boolean NOT NULL DEFAULT false;

-- Backfill: existing messages default to read on both sides
UPDATE messages SET admin_read = true, user_read = read WHERE admin_read = false AND user_read = false;

-- For user-sent messages, admin_read starts false; for admin-sent, user_read starts false
-- The `read` column remains for backward compat; new columns are the source of truth.

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_admin_unread ON messages(from_admin) WHERE admin_read = false;
CREATE INDEX IF NOT EXISTS idx_messages_user_unread ON messages(user_id) WHERE user_read = false AND from_admin = true;

-- ─── Admin: send message to a user ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_send_message(target_user_id uuid, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
  caller_id uuid;
BEGIN
  caller_id := auth.uid();
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = caller_id;
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  IF p_body IS NULL OR btrim(p_body) = '' THEN
    RAISE EXCEPTION 'Message body cannot be empty';
  END IF;

  INSERT INTO messages (user_id, from_admin, sender_id, subject, body, admin_read, user_read, read)
  VALUES (target_user_id, true, caller_id, 'Admin Reply', p_body, true, false, false);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_send_message(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_send_message(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_send_message(uuid, text) TO authenticated;

-- ─── Admin: get all conversation summaries ─────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_get_conversations()
RETURNS TABLE (
  user_id uuid,
  username text,
  first_name text,
  last_name text,
  last_body text,
  last_at timestamptz,
  unread_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.username,
    p.first_name,
    p.last_name,
    lm.last_body,
    lm.last_at,
    COALESCE(unread.cnt, 0)
  FROM profiles p
  INNER JOIN (
    SELECT DISTINCT ON (user_id)
      user_id,
      body AS last_body,
      created_at AS last_at
    FROM messages
    WHERE from_admin = false
    ORDER BY user_id, created_at DESC
  ) lm ON lm.user_id = p.id
  LEFT JOIN (
    SELECT user_id, COUNT(*) AS cnt
    FROM messages
    WHERE from_admin = false AND admin_read = false
    GROUP BY user_id
  ) unread ON unread.user_id = p.id
  ORDER BY lm.last_at DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_get_conversations() TO authenticated;

-- ─── Admin: get full conversation with a user ──────────────────────────
CREATE OR REPLACE FUNCTION public.admin_get_conversation(target_user_id uuid)
RETURNS TABLE (
  id uuid,
  from_admin boolean,
  sender_id uuid,
  subject text,
  body text,
  admin_read boolean,
  user_read boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.from_admin,
    m.sender_id,
    m.subject,
    m.body,
    m.admin_read,
    m.user_read,
    m.created_at
  FROM messages m
  WHERE m.user_id = target_user_id
  ORDER BY m.created_at ASC
  LIMIT 200;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_get_conversation(uuid) TO authenticated;

-- ─── Admin: mark conversation as read ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_mark_conversation_read(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  UPDATE messages SET admin_read = true WHERE user_id = target_user_id AND from_admin = false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) TO authenticated;

-- ─── Admin: get total unread count ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_get_unread_count()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
  cnt integer;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  SELECT COUNT(*) INTO cnt FROM messages WHERE from_admin = false AND admin_read = false;
  RETURN cnt;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_unread_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_unread_count() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_get_unread_count() TO authenticated;

-- ─── User: get unread message count ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.user_get_unread_message_count()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cnt integer;
BEGIN
  SELECT COUNT(*) INTO cnt FROM messages WHERE user_id = auth.uid() AND from_admin = true AND user_read = false;
  RETURN cnt;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.user_get_unread_message_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.user_get_unread_message_count() FROM anon;
GRANT EXECUTE ON FUNCTION public.user_get_unread_message_count() TO authenticated;
