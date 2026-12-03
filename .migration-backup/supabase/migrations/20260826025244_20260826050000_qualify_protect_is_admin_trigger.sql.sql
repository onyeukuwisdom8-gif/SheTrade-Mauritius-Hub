-- Qualify column references in protect_is_admin trigger for consistency.
-- No ambiguity bug here (variable is current_is_admin, not is_admin),
-- but qualifying makes it robust against future changes.

CREATE OR REPLACE FUNCTION public.protect_is_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  current_is_admin boolean;
  current_uid uuid;
BEGIN
  current_uid := auth.uid();
  IF current_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.is_admin = true AND (OLD.is_admin IS NOT TRUE) THEN
    SELECT p.is_admin INTO current_is_admin FROM profiles p WHERE p.id = current_uid;
    IF current_is_admin IS NOT TRUE THEN
      NEW.is_admin := OLD.is_admin;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
