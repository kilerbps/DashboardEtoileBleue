-- Trigger : protéger les champs "admin-only" sur health_structures
-- Les hôpitaux liés peuvent UPDATE leur fiche mais pas modifier l'identité/localisation
CREATE OR REPLACE FUNCTION public.protect_structure_admin_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := public.get_user_role(auth.uid());

  -- Service role et opérateurs : aucune restriction
  IF v_role IN ('admin', 'superviseur', 'call_center') OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Hôpital lié : interdire la modif des champs sensibles
  IF v_role = 'hopital' AND public.is_linked_structure(NEW.id, auth.uid()) THEN
    IF NEW.name IS DISTINCT FROM OLD.name THEN
      RAISE EXCEPTION 'Les hôpitaux ne peuvent pas modifier le nom de la structure (admin uniquement)';
    END IF;
    IF NEW.official_name IS DISTINCT FROM OLD.official_name THEN
      RAISE EXCEPTION 'Les hôpitaux ne peuvent pas modifier le nom officiel (admin uniquement)';
    END IF;
    IF NEW.address IS DISTINCT FROM OLD.address THEN
      RAISE EXCEPTION 'Les hôpitaux ne peuvent pas modifier l''adresse (admin uniquement)';
    END IF;
    IF NEW.lat IS DISTINCT FROM OLD.lat OR NEW.lng IS DISTINCT FROM OLD.lng THEN
      RAISE EXCEPTION 'Les hôpitaux ne peuvent pas modifier la localisation GPS (admin uniquement)';
    END IF;
    IF NEW.type IS DISTINCT FROM OLD.type THEN
      RAISE EXCEPTION 'Les hôpitaux ne peuvent pas modifier le type/catégorie (admin uniquement)';
    END IF;
    IF NEW.linked_user_id IS DISTINCT FROM OLD.linked_user_id THEN
      RAISE EXCEPTION 'Les hôpitaux ne peuvent pas modifier le compte lié (admin uniquement)';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_structure_admin_fields ON public.health_structures;
CREATE TRIGGER trg_protect_structure_admin_fields
  BEFORE UPDATE ON public.health_structures
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_structure_admin_fields();