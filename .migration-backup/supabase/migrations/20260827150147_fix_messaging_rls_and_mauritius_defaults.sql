/*
# Fix messaging RLS policies for two-way admin-user communication

## Problem
The `messages` table RLS policies only allowed `auth.uid() = user_id` for all CRUD operations.
This meant:
- Users could read and send their own messages (correct).
- But admin users could not directly query or insert into the messages table via RLS.
  Admin messaging relied entirely on SECURITY DEFINER RPC functions, which is correct for admin actions.
- However, the user-side MessagesTab marks messages as `user_read = true` after viewing,
  and the UPDATE policy `auth.uid() = user_id` correctly allows users to update their own messages.
  So user-side read marking works.

The actual issue is that the admin_get_conversations function has EXECUTE granted to PUBLIC
and anon, which is a security hole — any unauthenticated caller could invoke it. The function
itself checks is_admin internally, but the EXECUTE grant should be restricted to authenticated only.

## Changes
1. Revoke EXECUTE on admin_get_conversations from PUBLIC and anon (keep authenticated, service_role, postgres).
2. Ensure messages RLS policies allow:
   - Users: SELECT/INSERT/UPDATE their own messages (already works, no change needed).
   - Admins: SELECT all messages via is_admin_user() (for direct queries if needed).
   - Admins: INSERT messages via is_admin_user() (for direct inserts if needed).
   - Admins: UPDATE messages via is_admin_user() (for marking read status).
3. Add admin SELECT policy on messages so admins can query directly if needed.
4. Add admin INSERT policy on messages so admins can insert directly if needed.
5. Add admin UPDATE policy on messages so admins can update read status if needed.

## Security
- Messages table: add admin-scoped SELECT, INSERT, UPDATE policies using is_admin_user().
- Revoke excess EXECUTE grants on admin_get_conversations.
- All admin policies use is_admin_user() which checks the profiles table for is_admin flag.
*/

-- Revoke unsafe EXECUTE grants on admin_get_conversations
REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM anon;

-- Add admin SELECT policy on messages (admins can see all messages for support purposes)
DROP POLICY IF EXISTS "select_admin_messages" ON messages;
CREATE POLICY "select_admin_messages"
ON messages FOR SELECT
TO authenticated
USING (is_admin_user());

-- Add admin INSERT policy on messages (admins can send messages to any user)
DROP POLICY IF EXISTS "insert_admin_messages" ON messages;
CREATE POLICY "insert_admin_messages"
ON messages FOR INSERT
TO authenticated
WITH CHECK (is_admin_user());

-- Add admin UPDATE policy on messages (admins can update read status etc.)
DROP POLICY IF EXISTS "update_admin_messages" ON messages;
CREATE POLICY "update_admin_messages"
ON messages FOR UPDATE
TO authenticated
USING (is_admin_user())
WITH CHECK (is_admin_user());