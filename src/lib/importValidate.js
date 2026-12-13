import { EDITABLE_PRIVATE_KEYS, PRIVATE_FIELD_LABELS } from './constants.js'
import { toMoneyString } from './format.js'

export const IMPORT_FORMAT = 'house-construction-expense-import'
export const BACKUP_FORMAT = 'house-construction-expense-backup'

export function normalizePaymentType(value) {
  if (value === 'Hand' || value === 'Account') return value
  if (value === '' || value == null || value === 'Not set') return 'Not set'
  return null
}

export function isValidISODate(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const d = new Date(Date.UTC(year, month - 1, day))
  return (
    d.getUTCFullYear() === year
    && d.getUTCMonth() + 1 === month
    && d.getUTCDate() === day
  )
}

export function expenseKey(row) {
  const payment = row.paymentType === '' || row.paymentType == null ? 'Not set' : row.paymentType
  return [
    String(row.date || '').trim(),
    String(row.name || '').trim(),
    toMoneyString(row.amount),
    payment,
    String(row.description || '').trim(),
  ].join('\u001f')
}

export function parseImportPayload(raw) {
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'The JSON could not be parsed.' }
    }
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Invalid JSON structure.' }
  }
  if (data.format && data.format !== IMPORT_FORMAT) {
    return { ok: false, error: `Unsupported format: ${data.format}` }
  }
  if (!Array.isArray(data.expenses)) {
    return { ok: false, error: 'JSON must include an expenses array.' }
  }
  return { ok: true, data }
}

export function validateImportExpenses(expenses, existingExpenses = []) {
  const existingKeys = new Set(existingExpenses.map(expenseKey))
  const seen = new Set()
  const rows = expenses.map((item, index) => {
    const issues = []
    const name = item?.name == null ? '' : String(item.name)
    const dateRaw = item?.date == null ? '' : String(item.date).trim()
    const paymentType = normalizePaymentType(item?.paymentType)
    const description = item?.description == null ? '' : String(item.description)
    const amountRaw = item?.amount
    const amountNum = amountRaw === '' || amountRaw == null ? Number.NaN : Number(amountRaw)
    const needsReviewFlag = Boolean(item?.needsReview)
    const reviewNote = item?.reviewNote ? String(item.reviewNote) : ''
    const sourceRowNumber = item?.sourceRowNumber ?? index + 1

    if (!name.trim()) issues.push('Name is required')
    if (!Number.isFinite(amountNum) || amountNum <= 0) issues.push('Amount must be a positive number')
    if (!dateRaw) issues.push('Date is missing')
    else if (!isValidISODate(dateRaw)) issues.push('Date is invalid (expected YYYY-MM-DD)')
    if (paymentType == null) issues.push('Payment type must be Hand, Account, or empty')

    const dateMissing = !dateRaw
    const needsReview = needsReviewFlag || dateMissing
    const normalizedPayment = paymentType ?? String(item?.paymentType ?? '')
    const row = {
      rowIndex: index,
      sourceRowNumber,
      date: dateRaw,
      name,
      amount: Number.isFinite(amountNum) ? amountNum : (amountRaw ?? ''),
      paymentType: normalizedPayment,
      description,
      needsReview,
      reviewNote,
      issues,
      invalid: issues.length > 0,
    }
    const key = expenseKey({
      date: row.date,
      name: row.name,
      amount: Number.isFinite(amountNum) ? amountNum : 0,
      paymentType: row.paymentType === '' ? 'Not set' : row.paymentType,
      description: row.description,
    })
    const duplicateExisting = !row.invalid && existingKeys.has(key)
    const duplicateInFile = !row.invalid && seen.has(key)
    if (!row.invalid) seen.add(key)
    row.duplicate = duplicateExisting || duplicateInFile
    row.duplicateExisting = duplicateExisting
    row.duplicateInFile = duplicateInFile
    return row
  })

  const valid = rows.filter((r) => !r.invalid)
  const invalid = rows.filter((r) => r.invalid)
  const review = rows.filter((r) => r.needsReview)
  const duplicates = rows.filter((r) => r.duplicate)
  const totalAmount = valid.reduce((sum, r) => sum + Number(r.amount || 0), 0)

  return {
    rows,
    total: rows.length,
    validCount: valid.length,
    invalidCount: invalid.length,
    reviewCount: review.length,
    duplicateCount: duplicates.length,
    totalAmount,
  }
}

export function rowsForImport(rows, mode) {
  return rows
    .filter((r) => !r.invalid)
    .filter((r) => (mode === 'add_missing_only' ? !r.duplicateExisting && !r.duplicateInFile : !r.duplicateInFile))
    .map((r) => ({
      date: r.date.trim(),
      name: r.name.trim(),
      amount: toMoneyString(r.amount),
      payment_type: r.paymentType === '' ? 'Not set' : r.paymentType,
      description: (r.description || '').trim(),
      source_row_number: r.sourceRowNumber,
      needs_review: Boolean(r.needsReview),
      review_note: r.reviewNote || '',
    }))
}

export function parseBackupPayload(raw) {
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'Backup JSON could not be parsed.' }
    }
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Invalid backup JSON structure.' }
  }
  if (data.format !== BACKUP_FORMAT) {
    return { ok: false, error: `Unsupported backup format: ${data.format || 'missing'}` }
  }
  const arrayKeys = [
    'expenses',
    'balance_accounts',
    'balance_history',
    'private_financial_values',
    'loan_withdrawals',
    'private_change_history',
    'import_history',
    'app_settings',
  ]
  for (const k of arrayKeys) {
    if (data[k] !== undefined && !Array.isArray(data[k])) {
      return { ok: false, error: `Backup field "${k}" must be an array.` }
    }
  }
  const expenses = data.expenses || []
  const totalExpenses = expenses.reduce((sum, e) => sum + Number(e?.amount || 0), 0)
  return {
    ok: true,
    data,
    preview: {
      exportedAtUtc: data.exportedAtUtc || null,
      version: data.version ?? 1,
      counts: {
        expenses: expenses.length,
        balance_accounts: (data.balance_accounts || []).length,
        balance_history: (data.balance_history || []).length,
        private_financial_values: (data.private_financial_values || []).length,
        loan_withdrawals: (data.loan_withdrawals || []).length,
        private_change_history: (data.private_change_history || []).length,
        import_history: (data.import_history || []).length,
        app_settings: (data.app_settings || []).length,
      },
      totalExpenses,
    },
  }
}

export function validatePrivateValuesPayload(raw) {
  let parsed = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'The JSON could not be parsed.' }
    }
  }
  const list = Array.isArray(parsed) ? parsed : parsed?.values
  if (!Array.isArray(list) || list.length === 0) {
    return { ok: false, error: 'JSON must include a non-empty values array.' }
  }
  const rows = list.map((item, idx) => {
    const issues = []
    const fieldKey = item?.field_key == null ? '' : String(item.field_key).trim()
    const amountNum = item?.amount === '' || item?.amount == null ? Number.NaN : Number(item.amount)
    const dateRaw = item?.date == null ? '' : String(item.date).trim()
    const note = item?.note == null ? '' : String(item.note)

    if (!EDITABLE_PRIVATE_KEYS.includes(fieldKey)) {
      issues.push(`Unsupported field_key "${fieldKey}"`)
    }
    if (!Number.isFinite(amountNum) || amountNum < 0) {
      issues.push('Amount must be 0 or positive')
    }
    if (dateRaw && !isValidISODate(dateRaw)) {
      issues.push('Date must be YYYY-MM-DD')
    }
    return {
      index: idx + 1,
      field_key: fieldKey,
      label: PRIVATE_FIELD_LABELS[fieldKey] || fieldKey || 'Unknown',
      amount: Number.isFinite(amountNum) ? amountNum : 0,
      date: dateRaw || null,
      note,
      issues,
      invalid: issues.length > 0,
    }
  })
  const invalidCount = rows.filter((r) => r.invalid).length
  return {
    ok: true,
    rows,
    validCount: rows.length - invalidCount,
    invalidCount,
  }
}
