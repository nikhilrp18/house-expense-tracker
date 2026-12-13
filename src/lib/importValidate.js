import { toMoneyString } from './format'

export const IMPORT_FORMAT = 'house-construction-expense-import'

export function normalizePaymentType(value) {
  if (value === 'Hand' || value === 'Account') return value
  if (value === '' || value == null || value === 'Not set') return 'Not set'
  return null
}

export function expenseKey(row) {
  return [
    row.date || '',
    row.name || '',
    toMoneyString(row.amount),
    row.paymentType || 'Not set',
    row.description || '',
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
    const amountNum = Number(item?.amount)
    const needsReviewFlag = Boolean(item?.needsReview)
    const reviewNote = item?.reviewNote ? String(item.reviewNote) : ''
    const sourceRowNumber = item?.sourceRowNumber ?? index + 1

    if (!name.trim()) issues.push('Name is required')
    if (!Number.isFinite(amountNum) || amountNum <= 0) issues.push('Amount must be a positive number')
    if (!dateRaw) issues.push('Date is missing')
    else if (Number.isNaN(Date.parse(`${dateRaw}T00:00:00`))) issues.push('Date is invalid')
    if (paymentType == null) issues.push('Payment type must be Hand, Account, or empty')

    const dateMissing = !dateRaw
    const needsReview = needsReviewFlag || dateMissing
    const row = {
      sourceRowNumber,
      date: dateRaw,
      name,
      amount: Number.isFinite(amountNum) ? amountNum : null,
      paymentType: paymentType ?? String(item?.paymentType ?? ''),
      description,
      needsReview,
      reviewNote,
      issues,
      invalid: issues.length > 0,
    }
    const key = expenseKey({
      date: row.date,
      name: row.name,
      amount: row.amount,
      paymentType: row.paymentType === '' ? 'Not set' : row.paymentType,
      description: row.description,
    })
    const duplicateExisting = existingKeys.has(key)
    const duplicateInFile = seen.has(key)
    seen.add(key)
    row.duplicate = duplicateExisting || duplicateInFile
    row.duplicateExisting = duplicateExisting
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
    .filter((r) => (mode === 'add_missing_only' ? !r.duplicateExisting : true))
    .map((r) => ({
      date: r.date,
      name: r.name,
      amount: toMoneyString(r.amount),
      payment_type: r.paymentType === '' ? 'Not set' : r.paymentType,
      description: r.description || '',
      source_row_number: r.sourceRowNumber,
      needs_review: r.needsReview,
      review_note: r.reviewNote || '',
    }))
}
