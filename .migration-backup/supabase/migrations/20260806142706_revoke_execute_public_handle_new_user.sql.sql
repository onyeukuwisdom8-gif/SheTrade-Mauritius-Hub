/*
# Revoke EXECUTE on handle_new_user from PUBLIC role

## Purpose
Postgres grants EXECUTE on functions to PUBLIC by default. The previous
migration revoked from anon and authenticated explicitly, but both inherit
from PUBLIC, so the grant persisted. This revokes from PUBLIC to fully
close direct API access to the trigger function.

## Security Changes
- REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC.
*/

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC;
