import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { rpc } from '../lib/supabaseClient'
import { PRIVATE_FIELDS } from '../lib/constants'
import { formatDate, formatINR, todayISO } from '../lib/format'
import { downloadPrivatePdf } from '../lib/exports'
import { Dialog, ConfirmDialog } from '../components/Dialog'

function n(v) {
  return Number(v || 0)
}

export function PrivateOverview() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState(null)
  const [wd, setWd] = useState(null)
  const [deleteWd, setDeleteWd] = useState(null)

  async function load() {
    setLoading(true)
    try {
      const overview = await rpc('get_private_overview')
      setData(overview)
    } catch (err) {
      toast.error(err.message || 'Private overview is not available')
      setData(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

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
    try {
      await rpc('upsert_private_value', {
        p_field_key: edit.key,
        p_amount: edit.amount,
        p_change_date: edit.date,
        p_note: edit.note || null,
      })
      toast.success('Private value saved')
      setEdit(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not save')
    }
  }

  async function saveWithdrawal(e) {
    e.preventDefault()
    try {
      const payload = { p_date: wd.date, p_amount: wd.amount, p_note: wd.note || null }
      if (wd.id) await rpc('update_loan_withdrawal', { p_id: wd.id, ...payload })
      else await rpc('add_loan_withdrawal', payload)
      toast.success(wd.id ? 'Withdrawal updated' : 'Withdrawal added')
      setWd(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not save withdrawal')
    }
  }

  async function confirmDeleteWd() {
    try {
      await rpc('delete_loan_withdrawal', { p_id: deleteWd })
      toast.success('Withdrawal deleted')
      setDeleteWd(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Could not delete withdrawal')
    }
  }

  function onImportValues(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result))
        const values = Array.isArray(parsed) ? parsed : parsed.values
        if (!Array.isArray(values)) throw new Error('JSON must include a values array')
        const preview = values.map((v) => `${v.field_key}: ${v.amount}`).join('\n')
        if (!window.confirm(`Apply these private values?\n\n${preview}`)) return
        await rpc('import_private_values', { p_values: values })
        toast.success('Private values imported. Dashboard balances were not changed.')
        await load()
      } catch (err) {
        toast.error(err.message || 'Import failed')
      }
    }
    reader.readAsText(file)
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
          <label className="btn secondary" style={{ margin: 0 }}>
            Import Values
            <input type="file" accept="application/json,.json" hidden onChange={onImportValues} />
          </label>
          <button className="btn" type="button" onClick={() => downloadPrivatePdf({ overview: overviewPdf })}>
            Download private PDF
          </button>
        </div>
      </div>

      {loading ? (
        <div className="cards">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <div className="skeleton" key={i} />)}</div>
      ) : (
        <div className="cards">
          {PRIVATE_FIELDS.map((field) => {
            const expense = field.key === 'total_expenses'
            const configured = field.computed || cards.configured[field.key]
            return (
              <div className={`card ${expense ? 'expense' : 'positive'}`} key={field.key}>
                <div className="label">{field.label}</div>
                <div className="value">{formatINR(cards[field.key])}</div>
                {field.editable && (
                  <button
                    className="btn secondary"
                    type="button"
                    style={{ marginTop: 10 }}
                    onClick={() => setEdit({
                      key: field.key,
                      label: field.label,
                      amount: cards[field.key] || '',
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
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>Loan withdrawals from FD</h3>
          <button className="btn" type="button" onClick={() => setWd({ date: todayISO(), amount: '', note: '' })}>
            Add withdrawal
          </button>
        </div>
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
                  <td>{w.note || '—'}</td>
                  <td>
                    <button className="icon-btn" type="button" onClick={() => setWd({ id: w.id, date: w.withdrawal_date, amount: w.amount, note: w.note || '' })}>Edit</button>
                    {' '}
                    <button className="icon-btn" type="button" onClick={() => setDeleteWd(w.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h3>Private change history</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Date</th><th>Field</th><th>Previous Value</th><th>New Value</th><th>Note</th></tr>
            </thead>
            <tbody>
              {(data?.history || []).map((h) => (
                <tr key={h.id}>
                  <td>{formatDate(h.change_date)}</td>
                  <td>{h.field_key}</td>
                  <td>{formatINR(h.previous_value)}</td>
                  <td>{formatINR(h.new_value)}</td>
                  <td>{h.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {edit && (
        <Dialog title={edit.configured ? `Edit ${edit.label}` : `Enter ${edit.label}`} onClose={() => setEdit(null)}>
          <form onSubmit={saveValue}>
            <label>Value<input required type="number" min="0" step="0.01" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></label>
            <label>Date<input required type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
            <label>Note<textarea value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
            <p className="muted">Private adjustments never change dashboard balances.</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn" type="submit">Save</button>
            </div>
          </form>
        </Dialog>
      )}

      {wd && (
        <Dialog title={wd.id ? 'Edit withdrawal' : 'Add withdrawal'} onClose={() => setWd(null)}>
          <form onSubmit={saveWithdrawal}>
            <label>Date<input required type="date" value={wd.date} onChange={(e) => setWd({ ...wd, date: e.target.value })} /></label>
            <label>Amount<input required type="number" min="0.01" step="0.01" value={wd.amount} onChange={(e) => setWd({ ...wd, amount: e.target.value })} /></label>
            <label>Note<textarea value={wd.note} onChange={(e) => setWd({ ...wd, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn secondary" type="button" onClick={() => setWd(null)}>Cancel</button>
              <button className="btn" type="submit">Save</button>
            </div>
          </form>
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
