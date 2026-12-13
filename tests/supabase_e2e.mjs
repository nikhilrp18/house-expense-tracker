import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'

function loadEnvLocal() {
  const lines = fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
  const out = {}
  for (const line of lines) {
    if (!line || line.startsWith('#')) continue
    const idx = line.indexOf('=')
    if (idx > 0) {
      out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim()
    }
  }
  return out
}

const env = loadEnvLocal()
const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY)

async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error(`RPC ${fn} failed: ${error.code || ''} ${error.message}`)
  return data
}

async function run() {
  console.log('1. Checking SELECT access across all 9 tables...')
  const tables = [
    'expenses',
    'balance_accounts',
    'balance_history',
    'authorized_users',
    'private_financial_values',
    'loan_withdrawals',
    'private_change_history',
    'import_history',
    'app_settings',
  ]
  for (const t of tables) {
    const { error } = await sb.from(t).select('*', { count: 'exact', head: true })
    if (error) throw new Error(`SELECT ${t} failed: ${error.code || ''} ${error.message}`)
  }
  console.log('   All 9 tables readable via anon role.')

  // Snapshot backup before E2E mutations so we can verify backup and keep DB clean
  const initialBackup = await rpc('export_full_backup')
  assert.equal(initialBackup.format, 'house-construction-expense-backup')

  try {
    console.log('2. Testing dashboard balance adjustment...')
    const t1 = await rpc('adjust_dashboard_balance', {
      p_account_type: 'Account',
      p_new_balance: 50000,
      p_change_date: '2026-12-14',
      p_note: 'E2E initial account balance',
    })
    assert.equal(Number(t1.account), 50000)

    const t2 = await rpc('adjust_dashboard_balance', {
      p_account_type: 'Hand',
      p_new_balance: 10000,
      p_change_date: '2026-12-14',
      p_note: 'E2E initial hand balance',
    })
    assert.equal(Number(t2.hand), 10000)
    assert.equal(Number(t2.actual), 60000)

    console.log('3. Testing add_expense, update_expense, delete_expense...')
    const expId = await rpc('add_expense', {
      p_name: 'E2E Cement Test',
      p_amount: 2500.5,
      p_date: '2026-12-14',
      p_payment_type: 'Account',
      p_description: '10 bags',
    })
    assert.ok(expId)

    let totals = await rpc('get_dashboard_totals')
    assert.equal(Number(totals.account), 47499.5)

    await rpc('update_expense', {
      p_id: expId,
      p_name: 'E2E Cement Test Updated',
      p_amount: 3000.5,
      p_date: '2026-12-14',
      p_payment_type: 'Account',
      p_description: '12 bags',
    })
    totals = await rpc('get_dashboard_totals')
    assert.equal(Number(totals.account), 46999.5)

    await rpc('delete_expense', { p_id: expId })
    totals = await rpc('get_dashboard_totals')
    assert.equal(Number(totals.account), 50000)

    console.log('4. Testing transfer_balances (Bank to Hand & Hand to Bank)...')
    await rpc('transfer_balances', {
      p_direction: 'bank_to_hand',
      p_amount: 5000,
      p_note: 'ATM withdrawal',
      p_change_date: '2026-12-14',
    })
    totals = await rpc('get_dashboard_totals')
    assert.equal(Number(totals.account), 45000)
    assert.equal(Number(totals.hand), 15000)

    await rpc('transfer_balances', {
      p_direction: 'hand_to_bank',
      p_amount: 2000,
      p_note: 'Deposit back',
      p_change_date: '2026-12-14',
    })
    totals = await rpc('get_dashboard_totals')
    assert.equal(Number(totals.account), 47000)
    assert.equal(Number(totals.hand), 13000)

    console.log('5. Testing import_expenses (no balance side effects + duplicate skip)...')
    const importRes1 = await rpc('import_expenses', {
      p_mode: 'add_missing_only',
      p_source_file: 'e2e-test.json',
      p_expenses: [
        {
          date: '2026-12-04',
          name: 'E2E Historical Brick',
          amount: '1200.00',
          payment_type: 'Account',
          description: 'Historical row',
          source_row_number: 1,
          needs_review: false,
          review_note: '',
        },
      ],
      p_report_snapshot: { totalExpenses: 1200 },
      p_source_metadata: { test: true },
    })
    assert.equal(importRes1.imported_records, 1)

    const totalsAfterImport = await rpc('get_dashboard_totals')
    assert.equal(Number(totalsAfterImport.account), 47000)
    assert.equal(Number(totalsAfterImport.hand), 13000)

    const importRes2 = await rpc('import_expenses', {
      p_mode: 'add_missing_only',
      p_source_file: 'e2e-test.json',
      p_expenses: [
        {
          date: '2026-12-04',
          name: 'E2E Historical Brick',
          amount: '1200.00',
          payment_type: 'Account',
          description: 'Historical row',
          source_row_number: 1,
          needs_review: false,
          review_note: '',
        },
      ],
    })
    assert.equal(importRes2.imported_records, 0)
    assert.equal(importRes2.skipped_duplicates, 1)

    console.log('5b. Testing import_expenses replace_everything mode preserves balances...')
    const replaceRes = await rpc('import_expenses', {
      p_mode: 'replace_everything',
      p_source_file: 'e2e-replace.json',
      p_expenses: [
        {
          date: '2026-12-05',
          name: 'E2E Replaced Row',
          amount: '500.00',
          payment_type: 'Hand',
          description: '',
          source_row_number: 1,
          needs_review: false,
          review_note: '',
        },
      ],
    })
    assert.equal(replaceRes.imported_records, 1)
    const totalsAfterReplace = await rpc('get_dashboard_totals')
    assert.equal(Number(totalsAfterReplace.account), 47000)
    assert.equal(Number(totalsAfterReplace.hand), 13000)
    assert.equal(Number(totalsAfterReplace.total_expenses), 500)

    console.log('6. Testing Private Overview cards, loan withdrawals & import_private_values...')
    await rpc('upsert_private_value', {
      p_field_key: 'loan_amount_in_fd',
      p_amount: 100000,
      p_change_date: '2026-12-14',
      p_note: 'E2E FD loan',
    })
    const wdId = await rpc('add_loan_withdrawal', {
      p_date: '2026-12-14',
      p_amount: 25000,
      p_note: 'Tranche 1',
    })
    let priv = await rpc('get_private_overview')
    assert.equal(Number(priv.values.loan_amount_in_fd.amount), 75000)

    await rpc('update_loan_withdrawal', {
      p_id: wdId,
      p_date: '2026-12-14',
      p_amount: 30000,
      p_note: 'Tranche 1 adjusted',
    })
    priv = await rpc('get_private_overview')
    assert.equal(Number(priv.values.loan_amount_in_fd.amount), 70000)

    await rpc('delete_loan_withdrawal', { p_id: wdId })
    priv = await rpc('get_private_overview')
    assert.equal(Number(priv.values.loan_amount_in_fd.amount), 100000)

    await rpc('import_private_values', {
      p_values: [
        { field_key: 'my_amount_in_fd', amount: 50000, date: '2026-12-14', note: 'E2E import' },
      ],
    })
    priv = await rpc('get_private_overview')
    assert.equal(Number(priv.values.my_amount_in_fd.amount), 50000)

    console.log('7. Restoring pre-test backup snapshot to leave DB clean...')
    await rpc('restore_full_backup', { p_backup: initialBackup })
    console.log('ALL LIVE SUPABASE E2E CHECKS PASSED!')
  } catch (err) {
    console.error('E2E failed, attempting to restore pre-test snapshot...', err)
    await rpc('restore_full_backup', { p_backup: initialBackup }).catch(() => {})
    throw err
  }
}

run()
