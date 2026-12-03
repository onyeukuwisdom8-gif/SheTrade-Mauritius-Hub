/*
# Revoke EXECUTE on handle_new_user trigger function

## Purpose
The `handle_new_user()` SECURITY DEFINER trigger function is meant to fire only
on auth.users INSERT (via the on_auth_user_created trigger). It must NOT be
callable directly by anon or authenticated roles via the REST API.

## Security Changes
- REVOKE EXECUTE on public.handle_new_user from anon and authenticated.
- The trigger still works because triggers run with the function's privileges,
  not the caller's.
*/

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated;
