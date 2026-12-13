import { downloadBlob, formatDate, formatINRForPdf, formatPrivateFieldLabel } from './format.js'

function money(n) {
  return Number(n || 0)
}

async function loadPdfTools() {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  return { jsPDF, autoTable }
}

export async function buildExpensesPdfDoc({ title, expenses, totals }) {
  const { jsPDF, autoTable } = await loadPdfTools()
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  doc.setFontSize(16)
  doc.text(title || 'Construction Expenses', 40, 36)
  doc.setFontSize(10)
  const summary = [
    ['Total Construction Expense', formatINRForPdf(totals?.total_expenses)],
    ['Total Balance in Hand', formatINRForPdf(totals?.hand)],
    ['Total Balance in Account', formatINRForPdf(totals?.account)],
    ['Actual Total Balance', formatINRForPdf(totals?.actual)],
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
      formatINRForPdf(e.amount),
      e.payment_type,
      e.description || '',
    ]),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [30, 64, 88] },
  })
  return doc
}

export async function downloadExpensesPdf({
  title,
  expenses,
  totals,
  filename,
}) {
  const doc = await buildExpensesPdfDoc({ title, expenses, totals })
  doc.save(filename || 'construction-expenses.pdf')
}

export async function buildExpensesExcelBuffer({ expenses }) {
  const { default: ExcelJS } = await import('exceljs')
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
  return wb.xlsx.writeBuffer()
}

export async function downloadExpensesExcel({ expenses, filename }) {
  const buf = await buildExpensesExcelBuffer({ expenses })
  downloadBlob(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename || 'construction-expenses.xlsx',
  )
}

export async function buildPrivatePdfDoc({ overview }) {
  const { jsPDF, autoTable } = await loadPdfTools()
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.setFontSize(16)
  doc.text('Private Financial Overview', 40, 40)
  autoTable(doc, {
    startY: 56,
    head: [['Card', 'Amount']],
    body: [
      ['Total Loan Credited', formatINRForPdf(overview.loan)],
      ['Total FD', formatINRForPdf(overview.totalFd)],
      ['My Amount in FD', formatINRForPdf(overview.myFd)],
      ['Loan Amount in FD', formatINRForPdf(overview.loanFd)],
      ['Total Expenses', formatINRForPdf(overview.totalExpenses)],
      ['Amount in Hand', formatINRForPdf(overview.hand)],
      ['Amount in Bank', formatINRForPdf(overview.bank)],
      ['Total Bank Balance + Hand Balance', formatINRForPdf(overview.bankPlusHand)],
    ],
    headStyles: { fillColor: [30, 64, 88] },
  })
  const afterCardsY = doc.lastAutoTable.finalY + 18
  doc.setFontSize(12)
  doc.text('Loan Withdrawals from FD', 40, afterCardsY)
  autoTable(doc, {
    startY: afterCardsY + 8,
    head: [['#', 'Date', 'Amount', 'Note']],
    body: (overview.withdrawals || []).length
      ? overview.withdrawals.map((w, i) => [
        i + 1,
        formatDate(w.withdrawal_date),
        formatINRForPdf(w.amount),
        w.note || '',
      ])
      : [['—', 'No withdrawals recorded', '—', '']],
    headStyles: { fillColor: [30, 64, 88] },
  })
  const afterWdY = doc.lastAutoTable.finalY + 18
  doc.setFontSize(12)
  doc.text('Private Change History', 40, afterWdY)
  autoTable(doc, {
    startY: afterWdY + 8,
    head: [['Date', 'Field', 'Previous', 'New', 'Note']],
    body: (overview.history || []).length
      ? overview.history.map((h) => [
        formatDate(h.change_date),
        formatPrivateFieldLabel(h.field_key),
        h.previous_value == null ? '—' : formatINRForPdf(h.previous_value),
        formatINRForPdf(h.new_value),
        h.note || '',
      ])
      : [['—', 'No private changes recorded', '—', '—', '']],
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 64, 88] },
  })
  return doc
}

export async function downloadPrivatePdf({ overview, filename }) {
  const doc = await buildPrivatePdfDoc({ overview })
  doc.save(filename || 'private-overview.pdf')
}

export async function buildSummaryPdfDoc({ totals }) {
  const { jsPDF, autoTable } = await loadPdfTools()
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.setFontSize(16)
  doc.text('Financial Summary', 40, 40)
  autoTable(doc, {
    startY: 56,
    body: [
      ['Total Construction Expense', formatINRForPdf(totals?.total_expenses)],
      ['Total Balance in Hand', formatINRForPdf(totals?.hand)],
      ['Total Balance in Account', formatINRForPdf(totals?.account)],
      ['Actual Total Balance', formatINRForPdf(totals?.actual)],
    ],
    columnStyles: { 0: { fontStyle: 'bold' } },
  })
  return doc
}

export async function downloadSummaryPdf({ totals, filename }) {
  const doc = await buildSummaryPdfDoc({ totals })
  doc.save(filename || 'financial-summary.pdf')
}
