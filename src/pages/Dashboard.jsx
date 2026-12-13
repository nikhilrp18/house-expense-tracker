import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { supabase, rpc } from '../lib/supabaseClient'
import { PAGE_SIZE } from '../lib/constants'
import { formatDate, formatINR, todayISO } from '../lib/format'
import { downloadExpensesExcel, downloadExpensesPdf } from '../lib/exports'
import { Dialog, ConfirmDialog } from '../components/Dialog'
import { useAuth } from '../context/AuthContext'

const emptyExpense = {
  name: '',
  amount: '',
  expense_date: todayISO(),
  payment_type: 'Account',
  description: '',
}

export function Dashboard() {
  const { isOwner } = useAuth()
  const [params] = useSearchParams()
  const [loading, setLoading] = useState(true)
  const [totals, setTotals] = useState({ hand: 0, account: 0, actual: 0, total_expenses: 0 })
  const [expenses, setExpenses] = useState([])
  const [history, setHistory] = useState([])
  const [helpers, setHelpers] = useState([])
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [payFilter, setPayFilter] = useState('')
  const [sort, setSort] = useState({ key: 'expense_date', dir: 'desc' })
  const [page, setPage] = useState(1)
  const [expenseForm, setExpenseForm] = useState(null)
  const [balanceForm, setBalanceForm] = useState(null)
  const [transferForm, setTransferForm] = useState(null)
  const [menuId, setMenuId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [helperForm, setHelperForm] = useState({ name: '', email: '' })
  const [downloadChoice, setDownloadChoice] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const [t, exp, hist] = await Promise.all([
        rpc('get_dashboard_totals'),
        supabase.from('expenses').select('*').order('expense_date', { ascending: false }).order('created_at', { ascending: false }),
        supabase.from('balance_history').select('*').order('change_date', { ascending: false }).order('created_at', { ascending: false }),
      ])
      setTotals(t)
      if (exp.error) throw exp.error
      if (hist.error) throw hist.error
      setExpenses(exp.data || [])
      setHistory(hist.data || [])
      if (isOwner) {
        const users = await supabase.from('authorized_users').select('*').order('created_at')
        if (!users.error) setHelpers(users.data || [])
      }
    } catch (err) {
      toast.error(err.message || 'Could not load dashboard')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [isOwner])

  useEffect(() => {
    const id = params.get('expense')
    if (id && expenses.length) {
      const found = expenses.find((e) => e.id === id)
      if (found) setExpenseForm(found)
    }
  }, [params, expenses])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let rows = expenses.filter((e) => {
      if (q && !e.name.toLowerCase().includes(q)) return false
      if (fromDate && e.expense_date < fromDate) return false
      if (toDate && e.expense_date > toDate) return false
      if (payFilter && e.payment_type !== payFilter) return false
      return true
    })
    const dir = sort.dir === 'asc' ? 1 : -1
    rows = [...rows].sort((a, b) => {
      if (sort.key === 'amount') {
        return (Number(a.amount) - Number(b.amount)) * dir
      }
      if (a.expense_date !== b.expense_date) {
        return a.expense_date < b.expense_date ? -1 * dir : 1 * dir
      }
      if (a.created_at === b.created_at) return 0
      return a.created_at < b.created_at ? -1 * dir : 1 * dir
    })
    return rows
  }, [expenses, search, fromDate, toDate, payFilter, sort])

  const filtersActive = Boolean(search || fromDate || toDate || payFilter)
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  useEffect(() => { setPage(1) }, [search, fromDate, toDate, payFilter, sort])

  async function saveExpense(e) {
    e.preventDefault()
    try {
      const payload = {
        p_name: expenseForm.name,
        p_amount: expenseForm.amount,
        p_date: expenseForm.expense_date,
        p_payment_type: expenseForm.payment_type,
        p_description: expenseForm.description || null,
      }
      if (expenseForm.id) {
        await rpc('update_expense', { p_id: expenseForm.id, ...payload })
        toast.success('Expense updated')
      } else {
        await rpc('add_expense', payload)
        toast.success('Expense added')
      }
      setExpenseForm(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not save expense')
    }
  }

  async function confirmDelete() {
    try {
      await rpc('delete_expense', { p_id: deleteId })
      toast.success('Expense deleted')
      setDeleteId(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not delete expense')
    }
  }

  async function saveBalance(e) {
    e.preventDefault()
    try {
      await rpc('adjust_dashboard_balance', {
        p_account_type: balanceForm.account_type,
        p_new_balance: balanceForm.amount,
        p_change_date: balanceForm.date,
        p_note: balanceForm.note || null,
      })
      toast.success('Balance updated')
      setBalanceForm(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not update balance')
    }
  }

  async function saveTransfer(e) {
    e.preventDefault()
    try {
      await rpc('transfer_balances', {
        p_direction: transferForm.direction,
        p_amount: transferForm.amount,
        p_note: transferForm.note || null,
        p_change_date: todayISO(),
      })
      toast.success('Transfer saved')
      setTransferForm(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not transfer')
    }
  }

  async function addHelper(e) {
    e.preventDefault()
    try {
      await rpc('add_helper', { p_email: helperForm.email, p_name: helperForm.name })
      toast.success('Helper added')
      setHelperForm({ name: '', email: '' })
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not add helper')
    }
  }

  async function exportPdf(scope) {
    const rows = scope === 'filtered' ? filtered : expenses
    await downloadExpensesPdf({
      title: scope === 'filtered' ? 'Filtered construction expenses' : 'All construction expenses',
      expenses: rows,
      totals,
      filename: 'construction-expenses.pdf',
    })
    setDownloadChoice(false)
  }

  function copyLink(id) {
    const url = `${window.location.origin}/?expense=${id}`
    navigator.clipboard.writeText(url)
    toast.success('Expense link copied')
    setMenuId(null)
  }

  return (
    <div>
      <div className="topbar">
        <h2>Construction Dashboard</h2>
        <div className="row">
          <button className="btn" type="button" onClick={() => setExpenseForm({ ...emptyExpense })}>
            Add Expense
          </button>
          <button className="btn secondary" type="button" onClick={() => setTransferForm({ direction: 'bank_to_hand', amount: '', note: '' })}>
            Transfer
          </button>
          <button className="btn secondary" type="button" onClick={() => setDownloadChoice(true)}>
            Download expenses
          </button>
          {isOwner && (
            <Link className="btn secondary" to="/import-backup">Import Data</Link>
          )}
        </div>
      </div>

      {loading ? (
        <div className="cards">{[1, 2, 3, 4].map((i) => <div className="skeleton" key={i} />)}</div>
      ) : (
        <div className="cards">
          <div className="card positive">
            <div className="label">Total Balance in Hand</div>
            <div className="value">{formatINR(totals.hand)}</div>
            <button className="btn secondary" type="button" style={{ marginTop: 10 }} onClick={() => setBalanceForm({ account_type: 'Hand', amount: totals.hand, date: todayISO(), note: '' })}>
              Edit Balance
            </button>
          </div>
          <div className="card positive">
            <div className="label">Total Balance in Account</div>
            <div className="value">{formatINR(totals.account)}</div>
            <button className="btn secondary" type="button" style={{ marginTop: 10 }} onClick={() => setBalanceForm({ account_type: 'Account', amount: totals.account, date: todayISO(), note: '' })}>
              Edit Balance
            </button>
          </div>
          <div className="card neutral">
            <div className="label">Actual Total Balance</div>
            <div className="value">{formatINR(totals.actual)}</div>
          </div>
          <div className="card expense">
            <div className="label">Total Construction Expenses</div>
            <div className="value">{formatINR(totals.total_expenses)}</div>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="filters">
          <input placeholder="Search by expense name" value={search} onChange={(e) => setSearch(e.target.value)} />
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          <select value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
            <option value="">All payment types</option>
            <option>Hand</option>
            <option>Account</option>
            <option>Not set</option>
          </select>
          {filtersActive && (
            <button className="btn secondary" type="button" onClick={() => { setSearch(''); setFromDate(''); setToDate(''); setPayFilter('') }}>
              Clear Filters
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Number</th>
                <th className="sortable" onClick={() => setSort({ key: 'expense_date', dir: sort.key === 'expense_date' && sort.dir === 'desc' ? 'asc' : 'desc' })}>Date</th>
                <th>Name</th>
                <th className="sortable" onClick={() => setSort({ key: 'amount', dir: sort.key === 'amount' && sort.dir === 'desc' ? 'asc' : 'desc' })}>Amount</th>
                <th>Payment Type</th>
                <th>Description</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row, i) => (
                <tr key={row.id}>
                  <td>{(page - 1) * PAGE_SIZE + i + 1}</td>
                  <td>{formatDate(row.expense_date)}</td>
                  <td>{row.name}</td>
                  <td>{formatINR(row.amount)}</td>
                  <td>{row.payment_type}</td>
                  <td>{row.description || '—'}</td>
                  <td>
                    <div className="menu">
                      <button className="icon-btn" type="button" onClick={() => setMenuId(menuId === row.id ? null : row.id)} aria-label="Actions">⋯</button>
                      {menuId === row.id && (
                        <div className="menu-pop">
                          <button type="button" onClick={() => { setExpenseForm(row); setMenuId(null) }}>Edit</button>
                          <button type="button" onClick={() => copyLink(row.id)}>Copy expense link</button>
                          <button type="button" onClick={() => { setDeleteId(row.id); setMenuId(null) }}>Delete</button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && expenses.length === 0 && (
          <div className="empty">
            <p>No expenses yet</p>
            <button className="btn" type="button" onClick={() => setExpenseForm({ ...emptyExpense })}>Add the first expense</button>
          </div>
        )}
        {!loading && expenses.length > 0 && filtered.length === 0 && (
          <div className="empty">No expenses match these filters</div>
        )}
        {filtered.length > 0 && (
          <div className="pagination">
            <span className="muted">{filtered.length} expenses</span>
            <div className="row">
              <button className="btn secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button className="btn secondary" type="button" disabled={page === pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h3>Balance history</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Account</th>
                <th>Amount</th>
                <th>Balance After</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>{formatDate(h.change_date || h.created_at)}</td>
                  <td>{h.title || h.change_type}</td>
                  <td>{h.account_type}</td>
                  <td>{formatINR(h.amount)}</td>
                  <td>{formatINR(h.balance_after)}</td>
                  <td>{h.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {history.length === 0 && <div className="empty">No balance changes yet</div>}
      </div>

      {isOwner && (
        <div className="panel">
          <h3>Helpers</h3>
          <form className="grid-2" onSubmit={addHelper}>
            <label>Name<input required value={helperForm.name} onChange={(e) => setHelperForm({ ...helperForm, name: e.target.value })} /></label>
            <label>Email<input type="email" required value={helperForm.email} onChange={(e) => setHelperForm({ ...helperForm, email: e.target.value })} /></label>
            <div><button className="btn" type="submit">Add helper</button></div>
          </form>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>
                {helpers.map((h) => (
                  <tr key={h.email}>
                    <td>{h.name}</td>
                    <td>{h.email}</td>
                    <td>{h.role}</td>
                    <td>{h.is_active ? 'Active' : 'Inactive'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {expenseForm && (
        <Dialog title={expenseForm.id ? 'Edit expense' : 'Add expense'} onClose={() => setExpenseForm(null)}>
          <form onSubmit={saveExpense}>
            <label>Name<input required value={expenseForm.name} onChange={(e) => setExpenseForm({ ...expenseForm, name: e.target.value })} /></label>
            <label>Amount<input required type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} /></label>
            <label>Date<input required type="date" value={expenseForm.expense_date} onChange={(e) => setExpenseForm({ ...expenseForm, expense_date: e.target.value })} /></label>
            <label>Payment Type
              <select required value={expenseForm.payment_type} onChange={(e) => setExpenseForm({ ...expenseForm, payment_type: e.target.value })}>
                <option>Hand</option>
                <option>Account</option>
                {expenseForm.id && <option>Not set</option>}
              </select>
            </label>
            <label>Description<textarea value={expenseForm.description || ''} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setExpenseForm(null)}>Cancel</button>
              <button className="btn" type="submit">Save</button>
            </div>
          </form>
        </Dialog>
      )}

      {balanceForm && (
        <Dialog title={`Edit ${balanceForm.account_type} balance`} onClose={() => setBalanceForm(null)}>
          <form onSubmit={saveBalance}>
            <label>New balance<input required type="number" min="0" step="0.01" value={balanceForm.amount} onChange={(e) => setBalanceForm({ ...balanceForm, amount: e.target.value })} /></label>
            <label>Adjustment date<input required type="date" value={balanceForm.date} onChange={(e) => setBalanceForm({ ...balanceForm, date: e.target.value })} /></label>
            <label>Note<textarea value={balanceForm.note} onChange={(e) => setBalanceForm({ ...balanceForm, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setBalanceForm(null)}>Cancel</button>
              <button className="btn" type="submit">Save</button>
            </div>
          </form>
        </Dialog>
      )}

      {transferForm && (
        <Dialog title="Transfer" onClose={() => setTransferForm(null)}>
          <form onSubmit={saveTransfer}>
            <label>Direction
              <select value={transferForm.direction} onChange={(e) => setTransferForm({ ...transferForm, direction: e.target.value })}>
                <option value="bank_to_hand">Bank to Hand</option>
                <option value="hand_to_bank">Hand to Bank</option>
              </select>
            </label>
            <label>Amount<input required type="number" min="0.01" step="0.01" value={transferForm.amount} onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })} /></label>
            <label>Note<textarea value={transferForm.note} onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setTransferForm(null)}>Cancel</button>
              <button className="btn" type="submit">Transfer</button>
            </div>
          </form>
        </Dialog>
      )}

      {downloadChoice && (
        <Dialog title="Download expenses" onClose={() => setDownloadChoice(false)}>
          <div className="row">
            <button className="btn" type="button" onClick={() => exportPdf('all')}>PDF · All Expenses</button>
            <button className="btn secondary" type="button" onClick={() => exportPdf('filtered')}>PDF · Filtered Expenses</button>
            <button className="btn secondary" type="button" onClick={() => downloadExpensesExcel({ expenses: filtered, filename: 'construction-expenses.xlsx' })}>
              Excel
            </button>
          </div>
        </Dialog>
      )}

      {deleteId && (
        <ConfirmDialog
          title="Delete expense?"
          message="Its amount goes back to the account it was paid from. This cannot be undone."
          confirmLabel="Delete"
          danger
          onClose={() => setDeleteId(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  )
}
