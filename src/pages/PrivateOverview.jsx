import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { rpc } from '../lib/supabaseClient'
import { PRIVATE_FIELDS } from '../lib/constants'
import { formatDate, formatINR, formatPrivateFieldLabel, todayISO } from '../lib/format'
import { isSetupMissingError } from '../lib/expenses'
import { validatePrivateValuesPayload } from '../lib/importValidate'
import { downloadPrivatePdf } from '../lib/exports'
import { Dialog, ConfirmDialog } from '../components/Dialog'

function n(v) {
  return Number(v || 0)
}

export function PrivateOverview() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [setupError, setSetupError] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [edit, setEdit] = useState(null)
  const [wd, setWd] = useState(null)
  const [deleteWd, setDeleteWd] = useState(null)
  const [importPreview, setImportPreview] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function fetchAll() {
      try {
        const overview = await rpc('get_private_overview')
        if (cancelled) return
        setData(overview)
        setSetupError(false)
      } catch (err) {
        if (cancelled) return
        if (isSetupMissingError(err)) setSetupError(true)
        toast.error(err.message || 'Private overview is not available')
        setData(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchAll()
    return () => { cancelled = true }
  }, [reloadTick])

  function reload() {
    setLoading(true)
    setReloadTick((tick) => tick + 1)
  }

  const cards = useMemo(() => {
    const values = data?.values || {}
    const myFd = n(values.my_amount_in_fd?.amount)
    const loanFd = n(values.loan_amount_in_fd?.amount)
    const hand = n(values.amount_in_hand?.amount)
    const bank = n(values.amount_in_bank?.amount)
    return {
      total_loan_credited: n(values.total_loan_credited?.amount),
      total_fd: myFd + loanFd,
      my_amount_in_fd: myFd,
      loan_amount_in_fd: loanFd,
      total_expenses: n(data?.total_expenses),
      amount_in_hand: hand,
      amount_in_bank: bank,
      bank_plus_hand: bank + hand,
      configured: Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, Boolean(v?.configured)]),
      ),
    }
  }, [data])

  async function saveValue(e) {
    e.preventDefault()
    const num = Number(edit.amount)
    if (!Number.isFinite(num) || num < 0) {
      toast.error('Value cannot be negative')
      return
    }
    setSaving(true)
    try {
      await rpc('upsert_private_value', {
        p_field_key: edit.key,
        p_amount: num,
        p_change_date: edit.date,
        p_note: edit.note?.trim() || null,
      })
      toast.success('Private value saved')
      setEdit(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  async function saveWithdrawal(e) {
    e.preventDefault()
    const amountNum = Number(wd.amount)
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error('Withdrawal amount must be positive')
      return
    }
    if (!cards.configured.loan_amount_in_fd) {
      toast.error('Configure Loan Amount in FD first')
      return
    }
    const maxAllowed = cards.loan_amount_in_fd + Number(wd.originalAmount || 0)
    if (amountNum > maxAllowed) {
      toast.error(`Withdrawal exceeds Loan Amount in FD (${formatINR(maxAllowed)})`)
      return
    }
    setSaving(true)
    try {
      const payload = { p_date: wd.date, p_amount: amountNum, p_note: wd.note?.trim() || null }
      if (wd.id) await rpc('update_loan_withdrawal', { p_id: wd.id, ...payload })
      else await rpc('add_loan_withdrawal', payload)
      toast.success(wd.id ? 'Withdrawal updated' : 'Withdrawal added')
      setWd(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not save withdrawal')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDeleteWd() {
    setSaving(true)
    try {
      await rpc('delete_loan_withdrawal', { p_id: deleteWd })
      toast.success('Withdrawal deleted')
      setDeleteWd(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Could not delete withdrawal')
    } finally {
      setSaving(false)
    }
  }

  function onImportValues(e) {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const validated = validatePrivateValuesPayload(String(reader.result))
      input.value = ''
      if (!validated.ok) {
        toast.error(validated.error)
        return
      }
      setImportPreview({ fileName: file.name, ...validated })
    }
    reader.readAsText(file)
  }

  async function applyImportValues() {
    if (!importPreview || importPreview.invalidCount > 0) return
    setSaving(true)
    try {
      const payload = importPreview.rows.map((r) => ({
        field_key: r.field_key,
        amount: r.amount,
        date: r.date || todayISO(),
        note: r.note || null,
      }))
      await rpc('import_private_values', { p_values: payload })
      toast.success('Private values imported. Dashboard balances were not changed.')
      setImportPreview(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Import failed')
    } finally {
      setSaving(false)
    }
  }

  const overviewPdf = {
    loan: cards.total_loan_credited,
    totalFd: cards.total_fd,
    myFd: cards.my_amount_in_fd,
    loanFd: cards.loan_amount_in_fd,
    totalExpenses: cards.total_expenses,
    hand: cards.amount_in_hand,
    bank: cards.amount_in_bank,
    bankPlusHand: cards.bank_plus_hand,
    withdrawals: data?.withdrawals || [],
    history: data?.history || [],
  }

  return (
    <div>
      <div className="topbar">
        <h2>Private Overview</h2>
        <div className="row">
          <label className="btn secondary" style={{ margin: 0, cursor: 'pointer' }}>
            Import Values
            <input type="file" accept="application/json,.json" hidden onChange={onImportValues} />
          </label>
          <button
            className="btn"
            type="button"
            onClick={() => downloadPrivatePdf({ overview: overviewPdf })}
          >
            Download private PDF
          </button>
        </div>
      </div>

      {setupError && (
        <div className="warn" role="alert">
          Database functions or open-access permissions are not yet applied in Supabase. Run{' '}
          <code>sql/open_access_and_functions.sql</code> in the Supabase SQL Editor to enable Private Overview.
        </div>
      )}

      {loading ? (
        <div className="cards">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <div className="skeleton" key={i} />)}</div>
      ) : (
        <div className="cards">
          {PRIVATE_FIELDS.map((field) => {
            const expense = field.key === 'total_expenses'
            const neutral = field.key === 'bank_plus_hand'
            const configured = field.computed || cards.configured[field.key]
            const cardType = expense ? 'expense' : neutral ? 'neutral' : 'positive'
            return (
              <div className={`card ${cardType}`} key={field.key}>
                <div className="label">{field.label}</div>
                <div className="value">{formatINR(cards[field.key])}</div>
                {!configured && (
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Not configured</div>
                )}
                {field.editable && (
                  <button
                    className="btn secondary"
                    type="button"
                    style={{ marginTop: 10 }}
                    onClick={() => setEdit({
                      key: field.key,
                      label: field.label,
                      amount: configured ? String(cards[field.key]) : '',
                      date: todayISO(),
                      note: '',
                      configured,
                    })}
                  >
                    {configured ? 'Edit' : 'Enter Value'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Loan withdrawals from FD</h3>
          <button
            className="btn"
            type="button"
            onClick={() => setWd({ date: todayISO(), amount: '', note: '', originalAmount: 0 })}
          >
            Add withdrawal
          </button>
        </div>
        {loading ? (
          <div className="skeleton" style={{ height: 120 }} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Number</th><th>Date</th><th>Amount</th><th>Note</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {(data?.withdrawals || []).map((w, i) => (
                  <tr key={w.id}>
                    <td>{i + 1}</td>
                    <td>{formatDate(w.withdrawal_date)}</td>
                    <td>{formatINR(w.amount)}</td>
                    <td className="wrap-cell">{w.note || '—'}</td>
                    <td>
                      <button
                        className="icon-btn"
                        type="button"
                        onClick={() => setWd({
                          id: w.id,
                          date: w.withdrawal_date,
                          amount: w.amount,
                          note: w.note || '',
                          originalAmount: Number(w.amount || 0),
                        })}
                      >
                        Edit
                      </button>
                      {' '}
                      <button className="icon-btn" type="button" onClick={() => setDeleteWd(w.id)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(data?.withdrawals || []).length === 0 && (
              <div className="empty">No loan withdrawals recorded yet</div>
            )}
          </div>
        )}
      </div>

      <div className="panel">
        <h3>Private change history</h3>
        {loading ? (
          <div className="skeleton" style={{ height: 120 }} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Field</th><th>Previous Value</th><th>New Value</th><th>Note</th></tr>
              </thead>
              <tbody>
                {(data?.history || []).map((h) => (
                  <tr key={h.id}>
                    <td>{formatDate(h.change_date)}</td>
                    <td>{formatPrivateFieldLabel(h.field_key)}</td>
                    <td>{h.previous_value == null ? '—' : formatINR(h.previous_value)}</td>
                    <td>{formatINR(h.new_value)}</td>
                    <td className="wrap-cell">{h.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(data?.history || []).length === 0 && (
              <div className="empty">No private changes recorded yet</div>
            )}
          </div>
        )}
      </div>

      {edit && (
        <Dialog title={edit.configured ? `Edit ${edit.label}` : `Enter ${edit.label}`} onClose={() => setEdit(null)}>
          <form onSubmit={saveValue}>
            <label>Value<input required autoFocus type="number" min="0" step="0.01" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></label>
            <label>Date<input required type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
            <label>Note<textarea value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
            <p className="muted">Private adjustments never change dashboard balances.</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Dialog>
      )}

      {wd && (
        <Dialog title={wd.id ? 'Edit withdrawal' : 'Add withdrawal'} onClose={() => setWd(null)}>
          <form onSubmit={saveWithdrawal}>
            <p className="muted" style={{ marginTop: 0 }}>
              Available Loan Amount in FD: <strong>{formatINR(cards.loan_amount_in_fd + Number(wd.originalAmount || 0))}</strong>
            </p>
            <label>Date<input required type="date" value={wd.date} onChange={(e) => setWd({ ...wd, date: e.target.value })} /></label>
            <label>Amount<input required autoFocus type="number" min="0.01" step="0.01" value={wd.amount} onChange={(e) => setWd({ ...wd, amount: e.target.value })} /></label>
            <label>Note<textarea value={wd.note} onChange={(e) => setWd({ ...wd, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setWd(null)}>Cancel</button>
              <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Dialog>
      )}

      {importPreview && (
        <Dialog title={`Import private values (${importPreview.fileName})`} wide onClose={() => setImportPreview(null)}>
          <p className="muted" style={{ marginTop: 0 }}>
            Valid: {importPreview.validCount} · Invalid: {importPreview.invalidCount}. Private figures remain separate from dashboard balances.
          </p>
          <div className="table-wrap" style={{ maxHeight: 320, marginBottom: 12 }}>
            <table>
              <thead>
                <tr><th>#</th><th>Field</th><th>Amount</th><th>Date</th><th>Note</th><th>Status</th></tr>
              </thead>
              <tbody>
                {importPreview.rows.map((r) => (
                  <tr key={r.index} className={r.invalid ? 'row-invalid' : ''}>
                    <td>{r.index}</td>
                    <td>{r.label}</td>
                    <td>{formatINR(r.amount)}</td>
                    <td>{r.date ? formatDate(r.date) : formatDate(todayISO())}</td>
                    <td>{r.note || '—'}</td>
                    <td>
                      {r.invalid
                        ? <span className="badge invalid">{r.issues.join(', ')}</span>
                        : <span className="badge">Valid</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn secondary" type="button" onClick={() => setImportPreview(null)}>Cancel</button>
            <button
              className="btn"
              type="button"
              disabled={saving || importPreview.invalidCount > 0}
              onClick={applyImportValues}
            >
              {saving ? 'Applying…' : 'Apply private values'}
            </button>
          </div>
        </Dialog>
      )}

      {deleteWd && (
        <ConfirmDialog
          title="Delete withdrawal?"
          message="The amount will be returned to Loan Amount in FD. This cannot be undone."
          confirmLabel="Delete"
          danger
          onClose={() => setDeleteWd(null)}
          onConfirm={confirmDeleteWd}
        />
      )}
    </div>
  )
}
