
CREATE TABLE expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_date DATE NOT NULL,
    name TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payment_type TEXT NOT NULL
        CHECK (payment_type IN ('Hand', 'Account', 'Not set')),
    description TEXT,
    source_row_number INTEGER,
    needs_review BOOLEAN DEFAULT FALSE,
    review_note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;



CREATE TABLE balance_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_type TEXT UNIQUE NOT NULL
        CHECK (account_type IN ('Hand', 'Account')),
    current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE balance_accounts ENABLE ROW LEVEL SECURITY;

INSERT INTO balance_accounts (account_type, current_balance)
VALUES
    ('Hand', 0),
    ('Account', 0);


-- 1. Authorized users (Owner and Helpers)
CREATE TABLE authorized_users (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'helper')),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO authorized_users (email, name, role)
VALUES ('nikhilrp15@gmail.com', 'Owner', 'owner')
ON CONFLICT (email) DO NOTHING;


-- 2. Balance history
CREATE TABLE balance_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_type TEXT NOT NULL
        CHECK (account_type IN ('Hand', 'Account')),
    change_type TEXT NOT NULL,
    amount NUMERIC(14,2) NOT NULL,
    balance_after NUMERIC(14,2) NOT NULL,
    title TEXT,
    note TEXT,
    related_expense_id UUID REFERENCES expenses(id) ON DELETE SET NULL,
    transfer_group_id UUID,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);


-- 3. Private financial values
CREATE TABLE private_financial_values (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    field_key TEXT UNIQUE NOT NULL,
    amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    effective_date DATE,
    note TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);


-- 4. Loan withdrawals
CREATE TABLE loan_withdrawals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    withdrawal_date DATE NOT NULL,
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    note TEXT,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);


-- 5. Private financial change history
CREATE TABLE private_change_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    field_key TEXT NOT NULL,
    previous_value NUMERIC(14,2),
    new_value NUMERIC(14,2) NOT NULL,
    change_date DATE NOT NULL,
    note TEXT,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);


-- 6. Import history
CREATE TABLE import_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_file TEXT,
    import_mode TEXT NOT NULL
        CHECK (import_mode IN ('add_missing_only', 'replace_everything')),
    total_records INTEGER DEFAULT 0,
    imported_records INTEGER DEFAULT 0,
    skipped_duplicates INTEGER DEFAULT 0,
    invalid_records INTEGER DEFAULT 0,
    review_records INTEGER DEFAULT 0,
    total_imported_amount NUMERIC(14,2) DEFAULT 0,
    report_snapshot JSONB,
    source_metadata JSONB,
    imported_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);


-- 7. Link expenses with import history
ALTER TABLE expenses
ADD COLUMN IF NOT EXISTS import_batch_id UUID
REFERENCES import_history(id) ON DELETE SET NULL;

ALTER TABLE expenses
ADD COLUMN IF NOT EXISTS source_fingerprint TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS
idx_expenses_source_fingerprint
ON expenses(source_fingerprint)
WHERE source_fingerprint IS NOT NULL;


-- 8. Application settings
CREATE TABLE app_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    setting_key TEXT UNIQUE NOT NULL,
    setting_value JSONB,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);


-- 9. Enable Row Level Security on all tables
ALTER TABLE authorized_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE balance_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_financial_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_change_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;


-- 10. Useful indexes
CREATE INDEX idx_expenses_date ON expenses(expense_date);
CREATE INDEX idx_expenses_name ON expenses(name);
CREATE INDEX idx_balance_history_date ON balance_history(created_at);
CREATE INDEX idx_private_history_date ON private_change_history(change_date);
CREATE INDEX idx_loan_withdrawals_date ON loan_withdrawals(withdrawal_date);
