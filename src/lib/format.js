import { PRIVATE_FIELD_LABELS } from './constants.js'

export function formatINR(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '₹0.00'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)
}

// jsPDF's standard Helvetica font lacks the Unicode rupee glyph (₹), so PDFs use "Rs."
export function formatINRForPdf(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 'Rs. 0.00'
  const sign = n < 0 ? '-' : ''
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(n))
  return `${sign}Rs. ${formatted}`
}

export function formatPrivateFieldLabel(key) {
  return PRIVATE_FIELD_LABELS[key] || key
}

export function formatDate(value) {
  if (!value) return '—'
  const d = typeof value === 'string' && value.length <= 10
    ? new Date(`${value}T00:00:00`)
    : new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}-${mm}-${yyyy}`
}

export function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${formatDate(d.toISOString())} ${d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`
}

export function todayISO() {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function toMoneyString(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0.00'
  return n.toFixed(2)
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
