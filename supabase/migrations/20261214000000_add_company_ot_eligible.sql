ALTER TABLE public.company_master
  ADD COLUMN IF NOT EXISTS ot_eligible text NOT NULL DEFAULT 'No';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.company_master'::regclass
      AND conname = 'Company_Master_OT_Eligible_check'
  ) THEN
    ALTER TABLE public.company_master
      ADD CONSTRAINT "Company_Master_OT_Eligible_check"
      CHECK (ot_eligible IN ('Yes', 'No'));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_company_master(
  p_company_name text,
  p_alfa_code text,
  p_ot_eligible text DEFAULT 'No'
)
RETURNS public.company_master
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  next_code bigint;
  created_company public.company_master;
  normalized_name text := btrim(p_company_name);
  normalized_alfa_code text := upper(btrim(p_alfa_code));
  normalized_ot_eligible text := initcap(btrim(p_ot_eligible));
BEGIN
  IF normalized_name IS NULL OR normalized_name = '' THEN
    RAISE EXCEPTION 'Company name is required';
  END IF;

  IF normalized_alfa_code IS NULL OR normalized_alfa_code !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Alpha code must contain exactly two letters';
  END IF;

  IF normalized_ot_eligible NOT IN ('Yes', 'No') THEN
    RAISE EXCEPTION 'OT eligibility must be Yes or No';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('company_master_num_code'));

  SELECT COALESCE(MAX(num_code), 9) + 1
    INTO next_code
    FROM public.company_master
    WHERE num_code NOT IN (50, 99);

  WHILE next_code IN (50, 99)
     OR EXISTS (SELECT 1 FROM public.company_master WHERE num_code = next_code)
  LOOP
    next_code := next_code + 1;
  END LOOP;

  IF next_code > 99 THEN
    RAISE EXCEPTION 'No available two-digit company codes remain';
  END IF;

  INSERT INTO public.company_master (company_name, alfa_code, num_code, ot_eligible)
  VALUES (normalized_name, normalized_alfa_code, next_code, normalized_ot_eligible)
  RETURNING * INTO created_company;

  RETURN created_company;
END;
$$;

REVOKE ALL ON FUNCTION public.create_company_master(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_company_master(text, text, text) TO authenticated;
