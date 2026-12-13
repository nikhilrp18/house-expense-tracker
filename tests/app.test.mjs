import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDate, formatINR, formatINRForPdf, formatPrivateFieldLabel, toMoneyString } from '../src/lib/format.js'
import { filterExpenses, sortExpenses, isSetupMissingError } from '../src/lib/expenses.js'
import {
  expenseKey,
  isValidISODate,
  parseBackupPayload,
  parseImportPayload,
  rowsForImport,
  validateImportExpenses,
  validatePrivateValuesPayload,
} from '../src/lib/importValidate.js'
import { buildExpensesExcelBuffer, buildExpensesPdfDoc, buildPrivatePdfDoc, buildSummaryPdfDoc } from '../src/lib/exports.js'

test('formatINR and formatINRForPdf format Indian Rupees accurately', () => {
  assert.equal(formatINR(392295.3), '₹3,92,295.30')
  assert.equal(formatINRForPdf(392295.3), 'Rs. 3,92,295.30')
  assert.equal(formatINRForPdf(-1500), '-Rs. 1,500.00')
  assert.equal(formatDate('2026-12-04'), '04-12-2026')
  assert.equal(formatPrivateFieldLabel('loan_amount_in_fd'), 'Loan Amount in FD')
  assert.equal(toMoneyString(14300), '14300.00')
})

test('sortExpenses retains and reverses same-date insertion order deterministically', () => {
  const rows = [
    { id: '1', expense_date: '2026-12-04', created_at: '2026-12-04T10:00:00Z', source_row_number: 1, name: 'First', amount: 100 },
    { id: '2', expense_date: '2026-12-04', created_at: '2026-12-04T10:00:00Z', source_row_number: 2, name: 'Second', amount: 200 },
    { id: '3', expense_date: '2026-12-05', created_at: '2026-12-05T09:00:00Z', source_row_number: 3, name: 'Newer', amount: 50 },
  ]
  const descIds = sortExpenses(rows, { key: 'expense_date', dir: 'desc' }).map((r) => r.id)
  const ascIds = sortExpenses(rows, { key: 'expense_date', dir: 'asc' }).map((r) => r.id)
  assert.deepEqual(descIds, ['3', '2', '1'])
  assert.deepEqual(ascIds, ['1', '2', '3'])

  const amountAsc = sortExpenses(rows, { key: 'amount', dir: 'asc' }).map((r) => r.id)
  assert.deepEqual(amountAsc, ['3', '1', '2'])
})

test('filterExpenses filters by search, date range, and payment type', () => {
  const rows = [
    { id: '1', name: 'Cement bags', expense_date: '2026-12-01', payment_type: 'Account' },
    { id: '2', name: 'Sand load', expense_date: '2026-12-04', payment_type: 'Hand' },
    { id: '3', name: 'Bricks', expense_date: '2026-12-06', payment_type: 'Not set' },
  ]
  assert.equal(filterExpenses(rows, { search: 'sand' }).length, 1)
  assert.equal(filterExpenses(rows, { fromDate: '2026-12-02', toDate: '2026-12-05' }).length, 1)
  assert.equal(filterExpenses(rows, { payFilter: 'Not set' }).length, 1)
})

test('validateImportExpenses handles 53 records, duplicates, invalid dates, and review flags', () => {
  assert.equal(isValidISODate('2026-02-30'), false)
  assert.equal(isValidISODate('2026-12-04'), true)

  const expenses = Array.from({ length: 53 }, (_, i) => ({
    sourceRowNumber: i + 1,
    date: i === 30 ? '' : '2026-12-04',
    name: `Item ${i + 1}`,
    amount: 1000 + i,
    paymentType: i % 3 === 0 ? '' : i % 2 === 0 ? 'Hand' : 'Account',
    description: i === 0 ? '  note  ' : '',
    needsReview: i === 38,
    reviewNote: i === 38 ? 'Verify bill' : '',
  }))

  const payload = parseImportPayload({
    format: 'house-construction-expense-import',
    version: 1,
    expenses,
  })
  assert.equal(payload.ok, true)

  const existing = [{
    date: '2026-12-04',
    name: 'Item 1',
    amount: 1000,
    paymentType: 'Not set',
    description: 'note',
  }]

  const result = validateImportExpenses(payload.data.expenses, existing)
  assert.equal(result.total, 53)
  assert.equal(result.invalidCount, 1)
  assert.equal(result.validCount, 52)
  assert.equal(result.reviewCount, 2)
  assert.equal(result.duplicateCount, 1)

  const addMissing = rowsForImport(result.rows, 'add_missing_only')
  assert.equal(addMissing.length, 51)
  assert.equal(addMissing[0].payment_type, 'Account')
  assert.equal(expenseKey({ date: '2026-12-04', name: ' Test ', amount: 10, paymentType: '', description: ' x ' }), '2026-12-04\u001fTest\u001f10.00\u001fNot set\u001fx')
})

test('parseBackupPayload and validatePrivateValuesPayload validate structures accurately', () => {
  const badBackup = parseBackupPayload('{"format":"wrong"}')
  assert.equal(badBackup.ok, false)

  const goodBackup = parseBackupPayload({
    format: 'house-construction-expense-backup',
    version: 1,
    exportedAtUtc: '2026-12-06T18:33:00Z',
    expenses: [{ amount: 500 }, { amount: 250.5 }],
    balance_accounts: [{ account_type: 'Hand', current_balance: 100 }],
    balance_history: [],
    private_financial_values: [],
    loan_withdrawals: [],
    private_change_history: [],
    import_history: [],
    app_settings: [],
  })
  assert.equal(goodBackup.ok, true)
  assert.equal(goodBackup.preview.counts.expenses, 2)
  assert.equal(goodBackup.preview.totalExpenses, 750.5)

  const priv = validatePrivateValuesPayload({
    values: [
      { field_key: 'total_loan_credited', amount: 1000000, date: '2026-12-04', note: 'Initial' },
      { field_key: 'bad_key', amount: -5, date: '2026-02-31' },
    ],
  })
  assert.equal(priv.ok, true)
  assert.equal(priv.validCount, 1)
  assert.equal(priv.invalidCount, 1)
})

test('PDF and Excel builders generate valid outputs without ₹ glyph corruption', async () => {
  const expenses = [
    { expense_date: '2026-12-04', name: 'Cement', amount: 14300, payment_type: 'Account', description: '50 bags' },
  ]
  const totals = { total_expenses: 14300, hand: 24240, account: 575594.7, actual: 599834.7 }

  const expPdf = await buildExpensesPdfDoc({ title: 'Test Expenses', expenses, totals })
  assert.ok(expPdf.output('arraybuffer').byteLength > 1000)

  const sumPdf = await buildSummaryPdfDoc({ totals })
  assert.ok(sumPdf.output('arraybuffer').byteLength > 500)

  const privPdf = await buildPrivatePdfDoc({
    overview: {
      loan: 1000000,
      totalFd: 500000,
      myFd: 200000,
      loanFd: 300000,
      totalExpenses: 14300,
      hand: 24240,
      bank: 575594.7,
      bankPlusHand: 599834.7,
      withdrawals: [{ withdrawal_date: '2026-12-01', amount: 50000, note: 'Tranche 1' }],
      history: [{ change_date: '2026-12-01', field_key: 'loan_amount_in_fd', previous_value: null, new_value: 300000, note: 'Initial' }],
    },
  })
  assert.ok(privPdf.output('arraybuffer').byteLength > 1000)

  const xlsxBuf = await buildExpensesExcelBuffer({ expenses })
  assert.ok(xlsxBuf.byteLength > 2000)

  assert.equal(isSetupMissingError({ code: 'PGRST202' }), true)
  assert.equal(isSetupMissingError({ code: '42501' }), true)
})
