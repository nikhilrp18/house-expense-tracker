export function filterExpenses(expenses, { search = '', fromDate = '', toDate = '', payFilter = '' } = {}) {
  const q = search.trim().toLowerCase()
  return expenses.filter((e) => {
    if (q && !(e.name || '').toLowerCase().includes(q)) return false
    if (fromDate && e.expense_date < fromDate) return false
    if (toDate && e.expense_date > toDate) return false
    if (payFilter && e.payment_type !== payFilter) return false
    return true
  })
}

function compareInsertionOrder(a, b, idxA, idxB) {
  const ca = a.created_at || ''
  const cb = b.created_at || ''
  if (ca !== cb) return ca < cb ? -1 : 1

  const sa = a.source_row_number ?? idxA
  const sb = b.source_row_number ?? idxB
  if (sa !== sb) return sa - sb

  return idxA - idxB
}

export function sortExpenses(expenses, { key = 'expense_date', dir = 'desc' } = {}) {
  const factor = dir === 'asc' ? 1 : -1
  return expenses
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      if (key === 'amount') {
        const diff = Number(a.item.amount) - Number(b.item.amount)
        if (diff !== 0) return diff * factor
      }
      if (a.item.expense_date !== b.item.expense_date) {
        return (a.item.expense_date < b.item.expense_date ? -1 : 1) * factor
      }
      return compareInsertionOrder(a.item, b.item, a.idx, b.idx) * factor
    })
    .map((entry) => entry.item)
}

export function isSetupMissingError(err) {
  const code = err?.code || ''
  const msg = (err?.message || '').toLowerCase()
  return (
    code === 'PGRST202'
    || code === '42501'
    || msg.includes('could not find the function')
    || msg.includes('permission denied')
  )
}
