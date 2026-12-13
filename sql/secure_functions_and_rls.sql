-- Additive security layer for House Construction Expense & Fund Tracker.
-- Does NOT drop tables or reset existing financial rows.
-- Apply in the Supabase SQL Editor after review.

BEGIN;

-- ---------------------------------------------------------------------------
-- Columns / indexes (safe IF NOT EXISTS)
-- ---------------------------------------------------------------------------
ALTER TABLE public.balance_history
  ADD COLUMN IF NOT EXISTS change_date DATE;

UPDATE public.balance_history
SET change_date = (created_at AT TIME ZONE 'Asia/Kolkata')::date
WHERE change_date IS NULL;

ALTER TABLE public.balance_history
  ALTER COLUMN change_date SET DEFAULT CURRENT_DATE;

ALTER TABLE public.balance_history
  ALTER COLUMN change_date SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_date_created
  ON public.expenses (expense_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_balance_history_change_date
  ON public.balance_history (change_date DESC, created_at DESC);

-- ---------------------------------------------------------------------------
-- Auth helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_email() = 'nikhilrp15@gmail.com';
$$;

CREATE OR REPLACE FUNCTION public.is_authorized()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.authorized_users
    WHERE lower(email) = public.current_user_email()
      AND coalesce(is_active, true) = true
  );
$$;

CREATE OR REPLACE FUNCTION public.assert_authorized()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_authorized() THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_owner()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_authorized();
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_unauthorized_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.authorized_users
    WHERE lower(email) = lower(NEW.email)
      AND coalesce(is_active, true) = true
  ) THEN
    RAISE EXCEPTION 'This email is not authorized to sign in';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  BEFORE INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_unauthorized_signup();

-- ---------------------------------------------------------------------------
-- Money helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expense_fingerprint(
  p_date date,
  p_name text,
  p_amount numeric,
  p_payment_type text,
  p_description text
) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT md5(
    coalesce(p_date::text, '') || chr(31) ||
    coalesce(p_name, '') || chr(31) ||
    coalesce(round(p_amount, 2)::text, '') || chr(31) ||
    coalesce(p_payment_type, '') || chr(31) ||
    coalesce(p_description, '')
  );
$$;

CREATE OR REPLACE FUNCTION public.private_field_configured(p_field_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.private_financial_values
    WHERE field_key = p_field_key
      AND effective_date IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.apply_private_delta(
  p_field_key text,
  p_delta numeric,
  p_change_date date,
  p_note text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev numeric(14,2);
  v_new numeric(14,2);
BEGIN
  IF p_delta = 0 THEN
    RETURN;
  END IF;
  IF NOT public.private_field_configured(p_field_key) THEN
    RETURN;
  END IF;

  SELECT amount INTO v_prev
  FROM public.private_financial_values
  WHERE field_key = p_field_key
  FOR UPDATE;

  v_new := round(v_prev + p_delta, 2);

  UPDATE public.private_financial_values
  SET amount = v_new,
      effective_date = p_change_date,
      note = p_note,
      updated_at = now()
  WHERE field_key = p_field_key;

  INSERT INTO public.private_change_history (
    field_key, previous_value, new_value, change_date, note, created_by
  ) VALUES (
    p_field_key, v_prev, v_new, p_change_date, p_note, auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_dashboard_delta(
  p_account_type text,
  p_delta numeric,
  p_change_type text,
  p_change_date date,
  p_title text,
  p_note text,
  p_expense_id uuid,
  p_transfer_group_id uuid
) RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new numeric(14,2);
BEGIN
  IF p_account_type NOT IN ('Hand', 'Account') THEN
    RAISE EXCEPTION 'invalid account type';
  END IF;
  IF p_delta = 0 THEN
    SELECT current_balance INTO v_new
    FROM public.balance_accounts
    WHERE account_type = p_account_type;
    RETURN v_new;
  END IF;

  UPDATE public.balance_accounts
  SET current_balance = round(current_balance + p_delta, 2),
      updated_at = now()
  WHERE account_type = p_account_type
  RETURNING current_balance INTO v_new;

  IF v_new IS NULL THEN
    RAISE EXCEPTION 'balance account missing: %', p_account_type;
  END IF;

  INSERT INTO public.balance_history (
    account_type, change_type, amount, balance_after, title, note,
    related_expense_id, transfer_group_id, created_by, change_date
  ) VALUES (
    p_account_type, p_change_type, p_delta, v_new, p_title, p_note,
    p_expense_id, p_transfer_group_id, auth.uid(), p_change_date
  );

  IF p_account_type = 'Hand' THEN
    PERFORM public.apply_private_delta('amount_in_hand', p_delta, p_change_date, coalesce(nullif(trim(p_note), ''), p_title));
  ELSE
    PERFORM public.apply_private_delta('amount_in_bank', p_delta, p_change_date, coalesce(nullif(trim(p_note), ''), p_title));
  END IF;

  RETURN v_new;
END;
$$;

-- ---------------------------------------------------------------------------
-- Dashboard RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_dashboard_totals()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hand numeric(14,2);
  v_account numeric(14,2);
  v_expenses numeric(14,2);
BEGIN
  PERFORM public.assert_authorized();

  SELECT current_balance INTO v_hand
  FROM public.balance_accounts WHERE account_type = 'Hand';
  SELECT current_balance INTO v_account
  FROM public.balance_accounts WHERE account_type = 'Account';
  SELECT coalesce(sum(amount), 0) INTO v_expenses
  FROM public.expenses;

  RETURN jsonb_build_object(
    'hand', coalesce(v_hand, 0),
    'account', coalesce(v_account, 0),
    'actual', round(coalesce(v_hand, 0) + coalesce(v_account, 0), 2),
    'total_expenses', coalesce(v_expenses, 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_dashboard_balance(
  p_account_type text,
  p_new_balance numeric,
  p_change_date date,
  p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old numeric(14,2);
  v_new numeric(14,2);
  v_delta numeric(14,2);
BEGIN
  PERFORM public.assert_authorized();
  IF p_account_type NOT IN ('Hand', 'Account') THEN
    RAISE EXCEPTION 'invalid account type';
  END IF;
  IF p_new_balance IS NULL OR p_new_balance < 0 THEN
    RAISE EXCEPTION 'balance cannot be negative';
  END IF;

  SELECT current_balance INTO v_old
  FROM public.balance_accounts
  WHERE account_type = p_account_type
  FOR UPDATE;

  v_new := round(p_new_balance, 2);
  v_delta := round(v_new - v_old, 2);

  UPDATE public.balance_accounts
  SET current_balance = v_new, updated_at = now()
  WHERE account_type = p_account_type;

  INSERT INTO public.balance_history (
    account_type, change_type, amount, balance_after, title, note,
    created_by, change_date
  ) VALUES (
    p_account_type, 'Manual', v_delta, v_new,
    'Manual balance adjustment', p_note, auth.uid(), p_change_date
  );

  -- Manual dashboard edits do not change private cards.
  RETURN public.get_dashboard_totals();
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_balances(
  p_direction text,
  p_amount numeric,
  p_note text DEFAULT NULL,
  p_change_date date DEFAULT CURRENT_DATE
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hand numeric(14,2);
  v_account numeric(14,2);
  v_amount numeric(14,2);
  v_group uuid := gen_random_uuid();
  v_from text;
  v_to text;
  v_title text;
BEGIN
  PERFORM public.assert_authorized();
  v_amount := round(p_amount, 2);
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be positive';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'date is required';
  END IF;

  SELECT current_balance INTO v_hand
  FROM public.balance_accounts WHERE account_type = 'Hand' FOR UPDATE;
  SELECT current_balance INTO v_account
  FROM public.balance_accounts WHERE account_type = 'Account' FOR UPDATE;

  IF p_direction = 'bank_to_hand' THEN
    v_from := 'Account';
    v_to := 'Hand';
    v_title := 'Bank to Hand';
    IF v_account < v_amount THEN
      RAISE EXCEPTION 'cannot transfer more than the available account balance';
    END IF;
  ELSIF p_direction = 'hand_to_bank' THEN
    v_from := 'Hand';
    v_to := 'Account';
    v_title := 'Return from hand to bank';
    IF v_hand < v_amount THEN
      RAISE EXCEPTION 'cannot transfer more than the available hand balance';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid transfer direction';
  END IF;

  PERFORM public.apply_dashboard_delta(
    v_from, -v_amount, v_title, p_change_date, v_title, p_note, NULL, v_group
  );
  PERFORM public.apply_dashboard_delta(
    v_to, v_amount, v_title, p_change_date, v_title, p_note, NULL, v_group
  );

  RETURN public.get_dashboard_totals();
END;
$$;

CREATE OR REPLACE FUNCTION public.add_expense(
  p_name text,
  p_amount numeric,
  p_date date,
  p_payment_type text,
  p_description text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_amount numeric(12,2);
BEGIN
  PERFORM public.assert_authorized();
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'name is required';
  END IF;
  v_amount := round(p_amount, 2);
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be a positive number';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'date is required';
  END IF;
  IF p_payment_type NOT IN ('Hand', 'Account') THEN
    RAISE EXCEPTION 'payment type must be Hand or Account';
  END IF;

  INSERT INTO public.expenses (
    expense_date, name, amount, payment_type, description
  ) VALUES (
    p_date, trim(p_name), v_amount, p_payment_type, p_description
  ) RETURNING id INTO v_id;

  PERFORM public.apply_dashboard_delta(
    p_payment_type, -v_amount, 'Expense added', p_date,
    'Expense added', trim(p_name), v_id, NULL
  );

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_expense(
  p_id uuid,
  p_name text,
  p_amount numeric,
  p_date date,
  p_payment_type text,
  p_description text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.expenses%ROWTYPE;
  v_amount numeric(12,2);
  v_type text;
BEGIN
  PERFORM public.assert_authorized();

  SELECT * INTO v_old FROM public.expenses WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense not found';
  END IF;

  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'name is required';
  END IF;
  v_amount := round(p_amount, 2);
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be a positive number';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'date is required';
  END IF;
  IF p_payment_type NOT IN ('Hand', 'Account', 'Not set') THEN
    RAISE EXCEPTION 'invalid payment type';
  END IF;

  UPDATE public.expenses
  SET expense_date = p_date,
      name = trim(p_name),
      amount = v_amount,
      payment_type = p_payment_type,
      description = p_description,
      updated_at = now()
  WHERE id = p_id;

  IF v_old.payment_type = p_payment_type AND p_payment_type IN ('Hand', 'Account') THEN
    IF v_old.amount <> v_amount THEN
      PERFORM public.apply_dashboard_delta(
        p_payment_type, round(v_old.amount - v_amount, 2), 'Expense edited', p_date,
        'Expense edited', trim(p_name), p_id, NULL
      );
    END IF;
  ELSE
    v_type := CASE
      WHEN v_old.payment_type = 'Not set' OR p_payment_type = 'Not set' THEN 'Payment type assigned'
      ELSE 'Expense edited'
    END;
    IF v_old.payment_type IN ('Hand', 'Account') THEN
      PERFORM public.apply_dashboard_delta(
        v_old.payment_type, v_old.amount, v_type, p_date,
        v_type, trim(p_name), p_id, NULL
      );
    END IF;
    IF p_payment_type IN ('Hand', 'Account') THEN
      PERFORM public.apply_dashboard_delta(
        p_payment_type, -v_amount, v_type, p_date,
        v_type, trim(p_name), p_id, NULL
      );
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_expense(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.expenses%ROWTYPE;
BEGIN
  PERFORM public.assert_authorized();
  SELECT * INTO v_old FROM public.expenses WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense not found';
  END IF;

  IF v_old.payment_type IN ('Hand', 'Account') THEN
    PERFORM public.apply_dashboard_delta(
      v_old.payment_type, v_old.amount, 'Expense deleted', v_old.expense_date,
      'Expense deleted', v_old.name, p_id, NULL
    );
  END IF;

  DELETE FROM public.expenses WHERE id = p_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Helpers (owner only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_helper(p_email text, p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_owner();
  IF p_email IS NULL OR position('@' in p_email) = 0 THEN
    RAISE EXCEPTION 'valid email is required';
  END IF;
  IF lower(p_email) = 'nikhilrp15@gmail.com' THEN
    RAISE EXCEPTION 'owner account already exists';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'name is required';
  END IF;

  INSERT INTO public.authorized_users (email, name, role, is_active)
  VALUES (lower(trim(p_email)), trim(p_name), 'helper', true)
  ON CONFLICT (email) DO UPDATE
    SET name = excluded.name,
        role = 'helper',
        is_active = true;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_helper_active(p_email text, p_is_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_owner();
  IF lower(p_email) = 'nikhilrp15@gmail.com' THEN
    RAISE EXCEPTION 'cannot change the owner account';
  END IF;
  UPDATE public.authorized_users
  SET is_active = p_is_active
  WHERE lower(email) = lower(p_email)
    AND role = 'helper';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'helper not found';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Import (never touches dashboard balances)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.import_expenses(
  p_mode text,
  p_source_file text,
  p_expenses jsonb,
  p_report_snapshot jsonb DEFAULT NULL,
  p_source_metadata jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_import_id uuid;
  v_row jsonb;
  v_date date;
  v_name text;
  v_amount numeric(12,2);
  v_pay text;
  v_desc text;
  v_fp text;
  v_imported int := 0;
  v_skipped int := 0;
  v_invalid int := 0;
  v_review int := 0;
  v_total numeric(14,2) := 0;
  v_total_records int := 0;
  v_hand numeric(14,2);
  v_account numeric(14,2);
BEGIN
  PERFORM public.assert_owner();
  IF p_mode NOT IN ('add_missing_only', 'replace_everything') THEN
    RAISE EXCEPTION 'invalid import mode';
  END IF;

  IF p_mode = 'replace_everything' THEN
    DELETE FROM public.expenses WHERE id IS NOT NULL;
  END IF;

  INSERT INTO public.import_history (
    source_file, import_mode, report_snapshot, source_metadata, imported_by
  ) VALUES (
    p_source_file, p_mode, p_report_snapshot, p_source_metadata, auth.uid()
  ) RETURNING id INTO v_import_id;

  FOR v_row IN SELECT * FROM jsonb_array_elements(coalesce(p_expenses, '[]'::jsonb))
  LOOP
    v_total_records := v_total_records + 1;
    IF coalesce((v_row ->> 'needs_review')::boolean, false) OR nullif(trim(coalesce(v_row ->> 'date', '')), '') IS NULL THEN
      v_review := v_review + 1;
    END IF;

    BEGIN
      v_name := trim(v_row ->> 'name');
      v_desc := trim(coalesce(v_row ->> 'description', ''));
      v_pay := coalesce(nullif(trim(v_row ->> 'payment_type'), ''), 'Not set');
      IF v_pay NOT IN ('Hand', 'Account', 'Not set') THEN
        RAISE EXCEPTION 'bad payment';
      END IF;
      v_amount := round((v_row ->> 'amount')::numeric, 2);
      v_date := (v_row ->> 'date')::date;
      IF v_name IS NULL OR v_name = '' OR v_amount IS NULL OR v_amount <= 0 OR v_date IS NULL THEN
        RAISE EXCEPTION 'invalid';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_invalid := v_invalid + 1;
      CONTINUE;
    END;

    v_fp := public.expense_fingerprint(v_date, v_name, v_amount, v_pay, v_desc);

    IF EXISTS (
      SELECT 1 FROM public.expenses WHERE source_fingerprint = v_fp
    ) OR EXISTS (
      SELECT 1 FROM public.expenses
      WHERE expense_date = v_date
        AND trim(name) = v_name
        AND amount = v_amount
        AND payment_type = v_pay
        AND trim(coalesce(description, '')) = v_desc
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    INSERT INTO public.expenses (
      expense_date, name, amount, payment_type, description,
      source_row_number, needs_review, review_note,
      import_batch_id, source_fingerprint
    ) VALUES (
      v_date, v_name, v_amount, v_pay, v_desc,
      nullif(v_row ->> 'source_row_number', '')::int,
      coalesce((v_row ->> 'needs_review')::boolean, false),
      v_row ->> 'review_note',
      v_import_id, v_fp
    );

    v_imported := v_imported + 1;
    v_total := round(v_total + v_amount, 2);
  END LOOP;

  UPDATE public.import_history
  SET total_records = v_total_records,
      imported_records = v_imported,
      skipped_duplicates = v_skipped,
      invalid_records = v_invalid,
      review_records = v_review,
      total_imported_amount = v_total
  WHERE id = v_import_id;

  SELECT current_balance INTO v_hand FROM public.balance_accounts WHERE account_type = 'Hand';
  SELECT current_balance INTO v_account FROM public.balance_accounts WHERE account_type = 'Account';

  INSERT INTO public.balance_history (
    account_type, change_type, amount, balance_after, title, note, change_date, created_by
  ) VALUES
    ('Hand', 'Import snapshot', 0, v_hand, 'Import snapshot', p_source_file, CURRENT_DATE, auth.uid()),
    ('Account', 'Import snapshot', 0, v_account, 'Import snapshot', p_source_file, CURRENT_DATE, auth.uid());

  RETURN jsonb_build_object(
    'import_id', v_import_id,
    'total_records', v_total_records,
    'imported_records', v_imported,
    'skipped_duplicates', v_skipped,
    'invalid_records', v_invalid,
    'review_records', v_review,
    'total_imported_amount', v_total
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Backup / restore (owner only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.export_full_backup()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_owner();
  RETURN jsonb_build_object(
    'format', 'house-construction-expense-backup',
    'version', 1,
    'exportedAtUtc', now(),
    'expenses', coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.expense_date, e.created_at) FROM public.expenses e), '[]'::jsonb),
    'balance_accounts', coalesce((SELECT jsonb_agg(to_jsonb(b)) FROM public.balance_accounts b), '[]'::jsonb),
    'balance_history', coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at) FROM public.balance_history h), '[]'::jsonb),
    'private_financial_values', coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM public.private_financial_values p), '[]'::jsonb),
    'loan_withdrawals', coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.created_at) FROM public.loan_withdrawals l), '[]'::jsonb),
    'private_change_history', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at) FROM public.private_change_history c), '[]'::jsonb),
    'import_history', coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.created_at) FROM public.import_history i), '[]'::jsonb),
    'app_settings', coalesce((SELECT jsonb_agg(to_jsonb(s)) FROM public.app_settings s), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_full_backup(p_backup jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
BEGIN
  PERFORM public.assert_owner();
  IF p_backup ->> 'format' IS DISTINCT FROM 'house-construction-expense-backup' THEN
    RAISE EXCEPTION 'invalid backup format';
  END IF;

  DELETE FROM public.balance_history WHERE id IS NOT NULL;
  DELETE FROM public.expenses WHERE id IS NOT NULL;
  DELETE FROM public.loan_withdrawals WHERE id IS NOT NULL;
  DELETE FROM public.private_change_history WHERE id IS NOT NULL;
  DELETE FROM public.private_financial_values WHERE id IS NOT NULL;
  DELETE FROM public.import_history WHERE id IS NOT NULL;
  DELETE FROM public.app_settings WHERE id IS NOT NULL;

  INSERT INTO public.import_history
  SELECT * FROM jsonb_populate_recordset(NULL::public.import_history, coalesce(p_backup -> 'import_history', '[]'::jsonb));

  INSERT INTO public.expenses
  SELECT * FROM jsonb_populate_recordset(NULL::public.expenses, coalesce(p_backup -> 'expenses', '[]'::jsonb));

  UPDATE public.balance_accounts b
  SET current_balance = round((x ->> 'current_balance')::numeric, 2),
      updated_at = now()
  FROM jsonb_array_elements(coalesce(p_backup -> 'balance_accounts', '[]'::jsonb)) AS x
  WHERE b.account_type = x ->> 'account_type';

  INSERT INTO public.balance_history (
    id, account_type, change_type, amount, balance_after, title, note,
    related_expense_id, transfer_group_id, created_by, created_at, change_date
  )
  SELECT
    id, account_type, change_type, amount, balance_after, title, note,
    related_expense_id, transfer_group_id, created_by, created_at,
    coalesce(change_date, (created_at AT TIME ZONE 'Asia/Kolkata')::date, CURRENT_DATE)
  FROM jsonb_populate_recordset(NULL::public.balance_history, coalesce(p_backup -> 'balance_history', '[]'::jsonb));

  INSERT INTO public.private_financial_values
  SELECT * FROM jsonb_populate_recordset(NULL::public.private_financial_values, coalesce(p_backup -> 'private_financial_values', '[]'::jsonb));

  INSERT INTO public.loan_withdrawals
  SELECT * FROM jsonb_populate_recordset(NULL::public.loan_withdrawals, coalesce(p_backup -> 'loan_withdrawals', '[]'::jsonb));

  INSERT INTO public.private_change_history
  SELECT * FROM jsonb_populate_recordset(NULL::public.private_change_history, coalesce(p_backup -> 'private_change_history', '[]'::jsonb));

  INSERT INTO public.app_settings
  SELECT * FROM jsonb_populate_recordset(NULL::public.app_settings, coalesce(p_backup -> 'app_settings', '[]'::jsonb));
END;
$$;

-- ---------------------------------------------------------------------------
-- Private overview (owner only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_private_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_map jsonb := '{}'::jsonb;
  v_row record;
  v_expenses numeric(14,2);
  v_withdrawals jsonb;
  v_history jsonb;
BEGIN
  PERFORM public.assert_owner();

  FOR v_row IN SELECT field_key, amount, effective_date, note, updated_at
               FROM public.private_financial_values
  LOOP
    v_map := v_map || jsonb_build_object(
      v_row.field_key,
      jsonb_build_object(
        'amount', v_row.amount,
        'effective_date', v_row.effective_date,
        'note', v_row.note,
        'configured', v_row.effective_date IS NOT NULL
      )
    );
  END LOOP;

  SELECT coalesce(sum(amount), 0) INTO v_expenses FROM public.expenses;
  SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.withdrawal_date, l.created_at), '[]'::jsonb)
    INTO v_withdrawals FROM public.loan_withdrawals l;
  SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.change_date DESC, h.created_at DESC), '[]'::jsonb)
    INTO v_history FROM public.private_change_history h;

  RETURN jsonb_build_object(
    'values', v_map,
    'total_expenses', v_expenses,
    'withdrawals', v_withdrawals,
    'history', v_history
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_private_value(
  p_field_key text,
  p_amount numeric,
  p_change_date date,
  p_note text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev numeric(14,2);
  v_new numeric(14,2);
  v_existed boolean;
BEGIN
  PERFORM public.assert_owner();
  IF p_field_key NOT IN (
    'total_loan_credited', 'my_amount_in_fd', 'loan_amount_in_fd',
    'amount_in_hand', 'amount_in_bank'
  ) THEN
    RAISE EXCEPTION 'invalid private field';
  END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION 'amount cannot be negative';
  END IF;
  v_new := round(p_amount, 2);

  SELECT amount INTO v_prev
  FROM public.private_financial_values
  WHERE field_key = p_field_key
  FOR UPDATE;
  v_existed := FOUND;

  IF v_existed THEN
    UPDATE public.private_financial_values
    SET amount = v_new,
        effective_date = p_change_date,
        note = p_note,
        updated_at = now()
    WHERE field_key = p_field_key;
  ELSE
    INSERT INTO public.private_financial_values (field_key, amount, effective_date, note)
    VALUES (p_field_key, v_new, p_change_date, p_note);
  END IF;

  INSERT INTO public.private_change_history (
    field_key, previous_value, new_value, change_date, note, created_by
  ) VALUES (
    p_field_key, v_prev, v_new, p_change_date, p_note, auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.add_loan_withdrawal(
  p_date date,
  p_amount numeric,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_amount numeric(14,2);
  v_prev numeric(14,2);
  v_new numeric(14,2);
BEGIN
  PERFORM public.assert_owner();
  v_amount := round(p_amount, 2);
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be positive';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'date is required';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'date is required';
  END IF;
  IF NOT public.private_field_configured('loan_amount_in_fd') THEN
    RAISE EXCEPTION 'configure Loan Amount in FD first';
  END IF;

  SELECT amount INTO v_prev
  FROM public.private_financial_values
  WHERE field_key = 'loan_amount_in_fd'
  FOR UPDATE;

  IF v_prev < v_amount THEN
    RAISE EXCEPTION 'withdrawal exceeds loan amount in FD';
  END IF;
  v_new := round(v_prev - v_amount, 2);

  INSERT INTO public.loan_withdrawals (withdrawal_date, amount, note, created_by)
  VALUES (p_date, v_amount, p_note, auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.private_financial_values
  SET amount = v_new, updated_at = now()
  WHERE field_key = 'loan_amount_in_fd';

  INSERT INTO public.private_change_history (
    field_key, previous_value, new_value, change_date, note, created_by
  ) VALUES (
    'loan_amount_in_fd', v_prev, v_new, p_date,
    coalesce(p_note, 'Loan withdrawal'), auth.uid()
  );

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_loan_withdrawal(
  p_id uuid,
  p_date date,
  p_amount numeric,
  p_note text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.loan_withdrawals%ROWTYPE;
  v_amount numeric(14,2);
  v_prev numeric(14,2);
  v_new numeric(14,2);
BEGIN
  PERFORM public.assert_owner();
  SELECT * INTO v_old FROM public.loan_withdrawals WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'withdrawal not found';
  END IF;
  v_amount := round(p_amount, 2);
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be positive';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'date is required';
  END IF;

  SELECT amount INTO v_prev
  FROM public.private_financial_values
  WHERE field_key = 'loan_amount_in_fd'
  FOR UPDATE;

  v_new := round(v_prev + v_old.amount - v_amount, 2);
  IF v_new < 0 THEN
    RAISE EXCEPTION 'withdrawal exceeds loan amount in FD';
  END IF;

  UPDATE public.loan_withdrawals
  SET withdrawal_date = p_date,
      amount = v_amount,
      note = p_note,
      updated_at = now()
  WHERE id = p_id;

  UPDATE public.private_financial_values
  SET amount = v_new, updated_at = now()
  WHERE field_key = 'loan_amount_in_fd';

  INSERT INTO public.private_change_history (
    field_key, previous_value, new_value, change_date, note, created_by
  ) VALUES (
    'loan_amount_in_fd', v_prev, v_new, p_date,
    coalesce(p_note, 'Loan withdrawal edited'), auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_loan_withdrawal(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.loan_withdrawals%ROWTYPE;
  v_prev numeric(14,2);
  v_new numeric(14,2);
BEGIN
  PERFORM public.assert_owner();
  SELECT * INTO v_old FROM public.loan_withdrawals WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'withdrawal not found';
  END IF;

  SELECT amount INTO v_prev
  FROM public.private_financial_values
  WHERE field_key = 'loan_amount_in_fd'
  FOR UPDATE;

  v_new := round(coalesce(v_prev, 0) + v_old.amount, 2);

  DELETE FROM public.loan_withdrawals WHERE id = p_id;

  UPDATE public.private_financial_values
  SET amount = v_new, updated_at = now()
  WHERE field_key = 'loan_amount_in_fd';

  INSERT INTO public.private_change_history (
    field_key, previous_value, new_value, change_date, note, created_by
  ) VALUES (
    'loan_amount_in_fd', v_prev, v_new, v_old.withdrawal_date,
    coalesce(v_old.note, 'Loan withdrawal deleted'), auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.import_private_values(p_values jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
BEGIN
  PERFORM public.assert_owner();
  FOR v_row IN SELECT * FROM jsonb_array_elements(coalesce(p_values, '[]'::jsonb))
  LOOP
    PERFORM public.upsert_private_value(
      v_row ->> 'field_key',
      (v_row ->> 'amount')::numeric,
      coalesce((v_row ->> 'date')::date, CURRENT_DATE),
      v_row ->> 'note'
    );
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, public;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, public;

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT ON public.expenses TO authenticated;
GRANT SELECT ON public.balance_accounts TO authenticated;
GRANT SELECT ON public.balance_history TO authenticated;
GRANT SELECT ON public.authorized_users TO authenticated;
GRANT SELECT ON public.private_financial_values TO authenticated;
GRANT SELECT ON public.loan_withdrawals TO authenticated;
GRANT SELECT ON public.private_change_history TO authenticated;
GRANT SELECT ON public.import_history TO authenticated;
GRANT SELECT ON public.app_settings TO authenticated;

GRANT EXECUTE ON FUNCTION public.current_user_email() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_authorized() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_totals() TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_dashboard_balance(text, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_balances(text, numeric, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_expense(text, numeric, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_expense(uuid, text, numeric, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expense(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_helper(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_helper_active(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_expenses(text, text, jsonb, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.export_full_backup() TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_full_backup(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_private_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_private_value(text, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_loan_withdrawal(date, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_loan_withdrawal(uuid, date, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_loan_withdrawal(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_private_values(jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- RLS policies (replace if re-run)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses
  FOR SELECT TO authenticated USING (public.is_authorized());

DROP POLICY IF EXISTS balance_accounts_select ON public.balance_accounts;
CREATE POLICY balance_accounts_select ON public.balance_accounts
  FOR SELECT TO authenticated USING (public.is_authorized());

DROP POLICY IF EXISTS balance_history_select ON public.balance_history;
CREATE POLICY balance_history_select ON public.balance_history
  FOR SELECT TO authenticated USING (public.is_authorized());

DROP POLICY IF EXISTS authorized_users_select ON public.authorized_users;
CREATE POLICY authorized_users_select ON public.authorized_users
  FOR SELECT TO authenticated
  USING (
    public.is_owner()
    OR lower(email) = public.current_user_email()
  );

DROP POLICY IF EXISTS private_values_owner ON public.private_financial_values;
CREATE POLICY private_values_owner ON public.private_financial_values
  FOR SELECT TO authenticated USING (public.is_owner());

DROP POLICY IF EXISTS loan_withdrawals_owner ON public.loan_withdrawals;
CREATE POLICY loan_withdrawals_owner ON public.loan_withdrawals
  FOR SELECT TO authenticated USING (public.is_owner());

DROP POLICY IF EXISTS private_history_owner ON public.private_change_history;
CREATE POLICY private_history_owner ON public.private_change_history
  FOR SELECT TO authenticated USING (public.is_owner());

DROP POLICY IF EXISTS import_history_owner ON public.import_history;
CREATE POLICY import_history_owner ON public.import_history
  FOR SELECT TO authenticated USING (public.is_owner());

DROP POLICY IF EXISTS app_settings_owner ON public.app_settings;
CREATE POLICY app_settings_owner ON public.app_settings
  FOR SELECT TO authenticated USING (public.is_owner());

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.balance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.balance_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_financial_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_change_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.expenses FORCE ROW LEVEL SECURITY;
ALTER TABLE public.balance_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_users FORCE ROW LEVEL SECURITY;
ALTER TABLE public.balance_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.private_financial_values FORCE ROW LEVEL SECURITY;
ALTER TABLE public.loan_withdrawals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.private_change_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.import_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings FORCE ROW LEVEL SECURITY;

COMMIT;
