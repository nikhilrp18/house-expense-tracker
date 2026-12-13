import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import ExcelJS from 'exceljs'
import { downloadBlob, formatDate, formatINR } from './format'

function money(n) {
  return Number(n || 0)
}

export async function downloadExpensesPdf({
  title,
  expenses,
  totals,
  filename,
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  doc.setFontSize(16)
  doc.text(title || 'Construction Expenses', 40, 36)
  doc.setFontSize(10)
  const summary = [
    ['Total Construction Expense', formatINR(totals.total_expenses)],
    ['Total Balance in Hand', formatINR(totals.hand)],
    ['Total Balance in Account', formatINR(totals.account)],
    ['Actual Total Balance', formatINR(totals.actual)],
  ]
  autoTable(doc, {
    startY: 48,
    theme: 'plain',
    styles: { fontSize: 10, cellPadding: 3 },
    body: summary,
    columnStyles: { 0: { fontStyle: 'bold' } },
  })
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 12,
    head: [['#', 'Date', 'Name', 'Amount', 'Payment Type', 'Description']],
    body: expenses.map((e, i) => [
      i + 1,
      formatDate(e.expense_date),
      e.name,
      formatINR(e.amount),
      e.payment_type,
      e.description || '',
    ]),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [30, 64, 88] },
  })
  doc.save(filename || 'construction-expenses.pdf')
}

export async function downloadExpensesExcel({ expenses, filename }) {
  const wb = new ExcelJS.Workbook()
  const sheet = wb.addWorksheet('Expenses')
  sheet.columns = [
    { header: 'Number', key: 'n', width: 10 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Name', key: 'name', width: 36 },
    { header: 'Amount', key: 'amount', width: 16 },
    { header: 'Payment Type', key: 'payment', width: 16 },
    { header: 'Description', key: 'description', width: 40 },
  ]
  expenses.forEach((e, i) => {
    const row = sheet.addRow({
      n: i + 1,
      date: e.expense_date ? new Date(`${e.expense_date}T00:00:00`) : null,
      name: e.name,
      amount: money(e.amount),
      payment: e.payment_type,
      description: e.description || '',
    })
    row.getCell('date').numFmt = 'dd-mm-yyyy'
    row.getCell('amount').numFmt = '#,##0.00'
  })
  const buf = await wb.xlsx.writeBuffer()
  downloadBlob(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename || 'construction-expenses.xlsx',
  )
}

export async function downloadPrivatePdf({ overview, filename }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.setFontSize(16)
  doc.text('Private Financial Overview', 40, 40)
  autoTable(doc, {
    startY: 56,
    head: [['Card', 'Amount']],
    body: [
      ['Total Loan Credited', formatINR(overview.loan)],
      ['Total FD', formatINR(overview.totalFd)],
      ['My Amount in FD', formatINR(overview.myFd)],
      ['Loan Amount in FD', formatINR(overview.loanFd)],
      ['Total Expenses', formatINR(overview.totalExpenses)],
      ['Amount in Hand', formatINR(overview.hand)],
      ['Amount in Bank', formatINR(overview.bank)],
      ['Total Bank Balance + Hand Balance', formatINR(overview.bankPlusHand)],
    ],
    headStyles: { fillColor: [30, 64, 88] },
  })
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 16,
    head: [['#', 'Date', 'Amount', 'Note']],
    body: (overview.withdrawals || []).map((w, i) => [
      i + 1,
      formatDate(w.withdrawal_date),
      formatINR(w.amount),
      w.note || '',
    ]),
  })
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 16,
    head: [['Date', 'Field', 'Previous', 'New', 'Note']],
    body: (overview.history || []).map((h) => [
      formatDate(h.change_date),
      h.field_key,
      formatINR(h.previous_value),
      formatINR(h.new_value),
      h.note || '',
    ]),
    styles: { fontSize: 8 },
  })
  doc.save(filename || 'private-overview.pdf')
}

export async function downloadSummaryPdf({ totals, filename }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.setFontSize(16)
  doc.text('Financial Summary', 40, 40)
  autoTable(doc, {
    startY: 56,
    body: [
      ['Total Construction Expense', formatINR(totals.total_expenses)],
      ['Total Balance in Hand', formatINR(totals.hand)],
      ['Total Balance in Account', formatINR(totals.account)],
      ['Actual Total Balance', formatINR(totals.actual)],
    ],
    columnStyles: { 0: { fontStyle: 'bold' } },
  })
  doc.save(filename || 'financial-summary.pdf')
}
