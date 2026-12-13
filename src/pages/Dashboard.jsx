import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { supabase, rpc } from '../lib/supabaseClient'
import { PAGE_SIZE } from '../lib/constants'
import { formatDate, formatINR, todayISO } from '../lib/format'
import { filterExpenses, isSetupMissingError, sortExpenses } from '../lib/expenses'
import { downloadExpensesExcel, downloadExpensesPdf } from '../lib/exports'
import { Dialog, Drawer, ConfirmDialog } from '../components/Dialog'

const HISTORY_PAGE_SIZE = 10

const emptyExpense = {
  name: '',
  amount: '',
  expense_date: todayISO(),
  payment_type: 'Account',
  description: '',
}

export function Dashboard() {
  const [params, setParams] = useSearchParams()
  const [loading, setLoading] = useState(true)
  const [setupError, setSetupError] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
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
  const [historyPage, setHistoryPage] = useState(1)
  const [expenseForm, setExpenseForm] = useState(null)
  const [drawerExpense, setDrawerExpense] = useState(null)
  const [balanceForm, setBalanceForm] = useState(null)
  const [transferForm, setTransferForm] = useState(null)
  const [menuId, setMenuId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [helperForm, setHelperForm] = useState({ name: '', email: '' })
  const [downloadChoice, setDownloadChoice] = useState(false)
  const [saving, setSaving] = useState(false)

  const expenseParam = params.get('expense')

  useEffect(() => {
    let cancelled = false
    async function fetchAll() {
      try {
        const [t, exp, hist, users] = await Promise.all([
          rpc('get_dashboard_totals'),
          supabase
            .from('expenses')
            .select('*')
            .order('expense_date', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('balance_history')
            .select('*')
            .order('change_date', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase.from('authorized_users').select('*').order('created_at'),
        ])
        if (cancelled) return
        if (exp.error) throw exp.error
        if (hist.error) throw hist.error
        const expRows = exp.data || []
        setTotals(t || { hand: 0, account: 0, actual: 0, total_expenses: 0 })
        setExpenses(expRows)
        setHistory(hist.data || [])
        if (!users.error) setHelpers(users.data || [])
        setSetupError(false)

        if (expenseParam) {
          const found = expRows.find((e) => e.id === expenseParam)
          if (found) setDrawerExpense(found)
        }
      } catch (err) {
        if (cancelled) return
        if (isSetupMissingError(err)) {
          setSetupError(true)
        }
        toast.error(err.message || 'Could not load dashboard')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchAll()
    return () => { cancelled = true }
  }, [reloadTick, expenseParam])

  useEffect(() => {
    if (!menuId) return undefined
    function handleOutside(e) {
      if (!e.target.closest?.('.menu')) {
        setMenuId(null)
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') setMenuId(null)
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [menuId])

  function reload() {
    setLoading(true)
    setReloadTick((n) => n + 1)
  }

  const filtered = useMemo(() => {
    const matching = filterExpenses(expenses, { search, fromDate, toDate, payFilter })
    return sortExpenses(matching, sort)
  }, [expenses, search, fromDate, toDate, payFilter, sort])

  const filtersActive = Boolean(search || fromDate || toDate || payFilter)
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pages)
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const historyPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE))
  const safeHistoryPage = Math.min(historyPage, historyPages)
  const historyRows = history.slice(
    (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE,
  )

  function toggleSort(key) {
    setPage(1)
    setSort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc',
    }))
  }

  function sortIndicator(key) {
    if (sort.key !== key) return ' ↕'
    return sort.dir === 'desc' ? ' ↓' : ' ↑'
  }

  function closeDrawer() {
    setDrawerExpense(null)
    if (params.has('expense')) {
      const next = new URLSearchParams(params)
      next.delete('expense')
      setParams(next, { replace: true })
    }
  }

  async function saveExpense(e) {
    e.preventDefault()
    if (!expenseForm.name.trim()) {
      toast.error('Expense name is required')
      return
    }
    if (!Number.isFinite(Number(expenseForm.amount)) || Number(expenseForm.amount) <= 0) {
      toast.error('Amount must be a positive number')
      return
    }
    setSaving(true)
    try {
      const payload = {
        p_name: expenseForm.name.trim(),
        p_amount: Number(expenseForm.amount),
        p_date: expenseForm.expense_date,
        p_payment_type: expenseForm.payment_type,
        p_description: expenseForm.description?.trim() || null,
      }
      if (expenseForm.id) {
        await rpc('update_expense', { p_id: expenseForm.id, ...payload })
        toast.success('Expense updated')
      } else {
        await rpc('add_expense', payload)
        toast.success('Expense added')
      }
      setExpenseForm(null)
      closeDrawer()
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not save expense')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    setSaving(true)
    try {
      await rpc('delete_expense', { p_id: deleteId })
      toast.success('Expense deleted')
      setDeleteId(null)
      closeDrawer()
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not delete expense')
    } finally {
      setSaving(false)
    }
  }

  async function saveBalance(e) {
    e.preventDefault()
    const num = Number(balanceForm.amount)
    if (!Number.isFinite(num) || num < 0) {
      toast.error('Balance cannot be negative')
      return
    }
    setSaving(true)
    try {
      await rpc('adjust_dashboard_balance', {
        p_account_type: balanceForm.account_type,
        p_new_balance: num,
        p_change_date: balanceForm.date,
        p_note: balanceForm.note?.trim() || null,
      })
      toast.success('Balance updated')
      setBalanceForm(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not update balance')
    } finally {
      setSaving(false)
    }
  }

  async function saveTransfer(e) {
    e.preventDefault()
    const amountNum = Number(transferForm.amount)
    const available = transferForm.direction === 'bank_to_hand'
      ? Number(totals.account || 0)
      : Number(totals.hand || 0)
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error('Transfer amount must be positive')
      return
    }
    if (amountNum > available) {
      toast.error(`Cannot transfer more than available ${transferForm.direction === 'bank_to_hand' ? 'Account' : 'Hand'} balance (${formatINR(available)})`)
      return
    }
    setSaving(true)
    try {
      await rpc('transfer_balances', {
        p_direction: transferForm.direction,
        p_amount: amountNum,
        p_note: transferForm.note?.trim() || null,
        p_change_date: transferForm.date || todayISO(),
      })
      toast.success('Transfer saved')
      setTransferForm(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not transfer')
    } finally {
      setSaving(false)
    }
  }

  async function addHelper(e) {
    e.preventDefault()
    setSaving(true)
    try {
      await rpc('add_helper', { p_email: helperForm.email.trim(), p_name: helperForm.name.trim() })
      toast.success('Helper added')
      setHelperForm({ name: '', email: '' })
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not add helper')
    } finally {
      setSaving(false)
    }
  }

  async function toggleHelperActive(helper) {
    try {
      await rpc('set_helper_active', { p_email: helper.email, p_is_active: !helper.is_active })
      toast.success(helper.is_active ? 'Helper deactivated' : 'Helper activated')
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not update helper status')
    }
  }

  async function exportPdf(scope) {
    const rows = scope === 'filtered' ? filtered : sortExpenses(expenses, sort)
    await downloadExpensesPdf({
      title: scope === 'filtered' ? 'Filtered Construction Expenses' : 'All Construction Expenses',
      expenses: rows,
      totals,
      filename: scope === 'filtered' ? 'construction-expenses-filtered.pdf' : 'construction-expenses.pdf',
    })
    toast.success('PDF downloaded')
    setDownloadChoice(false)
  }

  async function exportExcel(scope) {
    const rows = scope === 'filtered' ? filtered : sortExpenses(expenses, sort)
    await downloadExpensesExcel({
      expenses: rows,
      filename: scope === 'filtered' ? 'construction-expenses-filtered.xlsx' : 'construction-expenses.xlsx',
    })
    toast.success('Excel downloaded')
    setDownloadChoice(false)
  }

  async function copyLink(id) {
    const url = `${window.location.origin}/?expense=${id}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Expense link copied')
    } catch {
      toast.error('Could not copy link to clipboard')
    }
    setMenuId(null)
  }

  return (
    <div>
      <div className="topbar">
        <h2>Construction Dashboard</h2>
        <div className="row">
          <button
            className="btn"
            type="button"
            onClick={() => setExpenseForm({ ...emptyExpense, expense_date: todayISO() })}
          >
            Add Expense
          </button>
          <button
            className="btn secondary"
            type="button"
            onClick={() => setTransferForm({ direction: 'bank_to_hand', amount: '', date: todayISO(), note: '' })}
          >
            Transfer
          </button>
          <button className="btn secondary" type="button" onClick={() => setDownloadChoice(true)}>
            Download expenses
          </button>
          <Link className="btn secondary" to="/import-backup">Import Data</Link>
        </div>
      </div>

      {setupError && (
        <div className="warn" role="alert">
          Database functions or open-access permissions are not yet applied in Supabase. Run{' '}
          <code>sql/open_access_and_functions.sql</code> in the Supabase SQL Editor to enable live reads and writes.
        </div>
      )}

      {loading ? (
        <div className="cards">{[1, 2, 3, 4].map((i) => <div className="skeleton" key={i} />)}</div>
      ) : (
        <div className="cards">
          <div className="card positive">
            <div className="label">Total Balance in Hand</div>
            <div className="value">{formatINR(totals.hand)}</div>
            <button
              className="btn secondary"
              type="button"
              style={{ marginTop: 10 }}
              onClick={() => setBalanceForm({ account_type: 'Hand', amount: totals.hand, date: todayISO(), note: '' })}
            >
              Edit Balance
            </button>
          </div>
          <div className="card positive">
            <div className="label">Total Balance in Account</div>
            <div className="value">{formatINR(totals.account)}</div>
            <button
              className="btn secondary"
              type="button"
              style={{ marginTop: 10 }}
              onClick={() => setBalanceForm({ account_type: 'Account', amount: totals.account, date: todayISO(), note: '' })}
            >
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
          <label className="filter-field">
            <span>Search</span>
            <input
              placeholder="Search by expense name"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            />
          </label>
          <label className="filter-field">
            <span>From Date</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setPage(1) }}
            />
          </label>
          <label className="filter-field">
            <span>To Date</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setPage(1) }}
            />
          </label>
          <label className="filter-field">
            <span>Payment Type</span>
            <select
              value={payFilter}
              onChange={(e) => { setPayFilter(e.target.value); setPage(1) }}
            >
              <option value="">All payment types</option>
              <option>Hand</option>
              <option>Account</option>
              <option>Not set</option>
            </select>
          </label>
          {filtersActive && (
            <div className="filter-clear">
              <button
                className="btn secondary"
                type="button"
                onClick={() => { setSearch(''); setFromDate(''); setToDate(''); setPayFilter(''); setPage(1) }}
              >
                Clear Filters
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="skeleton" style={{ height: 220 }} />
        ) : (
          <div className={`table-wrap ${pageRows.length <= 2 && menuId ? 'menu-open-pad' : ''}`}>
            <table>
              <thead>
                <tr>
                  <th>Number</th>
                  <th className="sortable">
                    <button className="sort-btn" type="button" onClick={() => toggleSort('expense_date')}>
                      Date{sortIndicator('expense_date')}
                    </button>
                  </th>
                  <th>Name</th>
                  <th className="sortable">
                    <button className="sort-btn" type="button" onClick={() => toggleSort('amount')}>
                      Amount{sortIndicator('amount')}
                    </button>
                  </th>
                  <th>Payment Type</th>
                  <th>Description</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, i) => {
                  const openUp = pageRows.length > 2 && i >= pageRows.length - 2
                  return (
                    <tr key={row.id}>
                      <td>{(safePage - 1) * PAGE_SIZE + i + 1}</td>
                      <td>{formatDate(row.expense_date)}</td>
                      <td>
                        <button
                          className="link-btn"
                          type="button"
                          onClick={() => setDrawerExpense(row)}
                        >
                          {row.name}
                        </button>
                        {row.needs_review && (
                          <span className="badge review" style={{ marginLeft: 6 }} title={row.review_note || 'Needs review'}>
                            Review
                          </span>
                        )}
                      </td>
                      <td className="amount-expense">{formatINR(row.amount)}</td>
                      <td>{row.payment_type}</td>
                      <td className="wrap-cell">{row.description || '—'}</td>
                      <td>
                        <div className="menu">
                          <button
                            className="icon-btn"
                            type="button"
                            onClick={() => setMenuId(menuId === row.id ? null : row.id)}
                            aria-label={`Actions for ${row.name}`}
                            aria-expanded={menuId === row.id}
                          >
                            ⋯
                          </button>
                          {menuId === row.id && (
                            <div className={`menu-pop ${openUp ? 'up' : ''}`}>
                              <button type="button" onClick={() => { setExpenseForm({ ...row }); setMenuId(null) }}>
                                Edit
                              </button>
                              <button type="button" onClick={() => copyLink(row.id)}>
                                Copy expense link
                              </button>
                              <button type="button" className="danger-text" onClick={() => { setDeleteId(row.id); setMenuId(null) }}>
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && expenses.length === 0 && (
          <div className="empty">
            <p>No expenses yet</p>
            <button
              className="btn"
              type="button"
              onClick={() => setExpenseForm({ ...emptyExpense, expense_date: todayISO() })}
            >
              Add the first expense
            </button>
          </div>
        )}
        {!loading && expenses.length > 0 && filtered.length === 0 && (
          <div className="empty">No expenses match these filters</div>
        )}
        {filtered.length > 0 && (
          <div className="pagination">
            <span className="muted">{filtered.length} expenses</span>
            <div className="row">
              <button className="btn secondary" type="button" disabled={safePage === 1} onClick={() => setPage(safePage - 1)}>
                Previous
              </button>
              <span>Page {safePage} of {pages}</span>
              <button className="btn secondary" type="button" disabled={safePage === pages} onClick={() => setPage(safePage + 1)}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h3>Balance history</h3>
        {loading ? (
          <div className="skeleton" style={{ height: 140 }} />
        ) : (
          <>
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
                  {historyRows.map((h) => {
                    const numAmt = Number(h.amount || 0)
                    const amtClass = numAmt > 0 ? 'amount-positive' : numAmt < 0 ? 'amount-expense' : ''
                    return (
                      <tr key={h.id}>
                        <td>{formatDate(h.change_date || h.created_at)}</td>
                        <td>{h.title || h.change_type}</td>
                        <td>{h.account_type}</td>
                        <td className={amtClass}>
                          {numAmt > 0 ? `+${formatINR(numAmt)}` : formatINR(numAmt)}
                        </td>
                        <td>{formatINR(h.balance_after)}</td>
                        <td className="wrap-cell">{h.note || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {history.length === 0 && <div className="empty">No balance changes yet</div>}
            {history.length > HISTORY_PAGE_SIZE && (
              <div className="pagination">
                <span className="muted">{history.length} entries</span>
                <div className="row">
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={safeHistoryPage === 1}
                    onClick={() => setHistoryPage(safeHistoryPage - 1)}
                  >
                    Previous
                  </button>
                  <span>Page {safeHistoryPage} of {historyPages}</span>
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={safeHistoryPage === historyPages}
                    onClick={() => setHistoryPage(safeHistoryPage + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="panel">
        <h3>Helpers</h3>
        <form className="grid-2" onSubmit={addHelper}>
          <label>Name<input required value={helperForm.name} onChange={(e) => setHelperForm({ ...helperForm, name: e.target.value })} /></label>
          <label>Email<input type="email" required value={helperForm.email} onChange={(e) => setHelperForm({ ...helperForm, email: e.target.value })} /></label>
          <div><button className="btn" type="submit" disabled={saving}>Add helper</button></div>
        </form>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {helpers.map((h) => (
                <tr key={h.email}>
                  <td>{h.name}</td>
                  <td>{h.email}</td>
                  <td>{h.role}</td>
                  <td>
                    <span className={`badge ${h.is_active ? '' : 'invalid'}`}>
                      {h.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    {h.role === 'helper' ? (
                      <button
                        className="icon-btn"
                        type="button"
                        onClick={() => toggleHelperActive(h)}
                      >
                        {h.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && helpers.length === 0 && <div className="empty">No users loaded yet</div>}
        </div>
      </div>

      {drawerExpense && (
        <Drawer title="Expense details" onClose={closeDrawer}>
          <dl className="detail-list">
            <div><dt>Name</dt><dd>{drawerExpense.name}</dd></div>
            <div><dt>Amount</dt><dd className="amount-expense">{formatINR(drawerExpense.amount)}</dd></div>
            <div><dt>Date</dt><dd>{formatDate(drawerExpense.expense_date)}</dd></div>
            <div><dt>Payment Type</dt><dd>{drawerExpense.payment_type}</dd></div>
            <div><dt>Description</dt><dd>{drawerExpense.description || '—'}</dd></div>
            {drawerExpense.needs_review && (
              <div>
                <dt>Review Note</dt>
                <dd><span className="badge review">{drawerExpense.review_note || 'Marked for review'}</span></dd>
              </div>
            )}
          </dl>
          <div className="row" style={{ marginTop: 20 }}>
            <button
              className="btn"
              type="button"
              onClick={() => { setExpenseForm({ ...drawerExpense }); closeDrawer() }}
            >
              Edit
            </button>
            <button className="btn secondary" type="button" onClick={() => copyLink(drawerExpense.id)}>
              Copy expense link
            </button>
            <button
              className="btn danger"
              type="button"
              onClick={() => { setDeleteId(drawerExpense.id); closeDrawer() }}
            >
              Delete
            </button>
          </div>
        </Drawer>
      )}

      {expenseForm && (
        <Dialog title={expenseForm.id ? 'Edit expense' : 'Add expense'} onClose={() => setExpenseForm(null)}>
          <form onSubmit={saveExpense}>
            <label>Name<input required autoFocus value={expenseForm.name} onChange={(e) => setExpenseForm({ ...expenseForm, name: e.target.value })} /></label>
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
              <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Dialog>
      )}

      {balanceForm && (
        <Dialog title={`Edit ${balanceForm.account_type} balance`} onClose={() => setBalanceForm(null)}>
          <form onSubmit={saveBalance}>
            <label>New balance<input required autoFocus type="number" min="0" step="0.01" value={balanceForm.amount} onChange={(e) => setBalanceForm({ ...balanceForm, amount: e.target.value })} /></label>
            <label>Adjustment date<input required type="date" value={balanceForm.date} onChange={(e) => setBalanceForm({ ...balanceForm, date: e.target.value })} /></label>
            <label>Note<textarea value={balanceForm.note} onChange={(e) => setBalanceForm({ ...balanceForm, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setBalanceForm(null)}>Cancel</button>
              <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Dialog>
      )}

      {transferForm && (
        <Dialog title="Transfer between Bank and Hand" onClose={() => setTransferForm(null)}>
          <form onSubmit={saveTransfer}>
            <p className="muted" style={{ marginTop: 0 }}>
              Available Account: <strong>{formatINR(totals.account)}</strong> · Available Hand: <strong>{formatINR(totals.hand)}</strong>
            </p>
            <label>Direction
              <select value={transferForm.direction} onChange={(e) => setTransferForm({ ...transferForm, direction: e.target.value })}>
                <option value="bank_to_hand">Bank to Hand</option>
                <option value="hand_to_bank">Hand to Bank</option>
              </select>
            </label>
            <label>Amount<input required autoFocus type="number" min="0.01" step="0.01" value={transferForm.amount} onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })} /></label>
            <label>Date<input required type="date" value={transferForm.date} onChange={(e) => setTransferForm({ ...transferForm, date: e.target.value })} /></label>
            <label>Note<textarea value={transferForm.note} onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setTransferForm(null)}>Cancel</button>
              <button className="btn" type="submit" disabled={saving}>{saving ? 'Transferring…' : 'Transfer'}</button>
            </div>
          </form>
        </Dialog>
      )}

      {downloadChoice && (
        <Dialog title="Download expenses" onClose={() => setDownloadChoice(false)}>
          <p className="muted" style={{ marginTop: 0 }}>
            Choose a format and scope ({expenses.length} total, {filtered.length} filtered).
          </p>
          <div className="grid-2">
            <button className="btn" type="button" onClick={() => exportPdf('all')}>PDF · All Expenses</button>
            <button className="btn secondary" type="button" onClick={() => exportPdf('filtered')}>PDF · Filtered Expenses</button>
            <button className="btn secondary" type="button" onClick={() => exportExcel('all')}>Excel · All Expenses</button>
            <button className="btn secondary" type="button" onClick={() => exportExcel('filtered')}>Excel · Filtered Expenses</button>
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
