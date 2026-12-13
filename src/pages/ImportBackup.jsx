import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { supabase, rpc } from '../lib/supabaseClient'
import { formatDateTime, formatINR, downloadBlob } from '../lib/format'
import { isSetupMissingError } from '../lib/expenses'
import {
  parseBackupPayload,
  parseImportPayload,
  rowsForImport,
  validateImportExpenses,
} from '../lib/importValidate'
import { downloadSummaryPdf } from '../lib/exports'
import { Dialog, ConfirmDialog } from '../components/Dialog'

export function ImportBackup() {
  const [loading, setLoading] = useState(true)
  const [setupError, setSetupError] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [jsonText, setJsonText] = useState('')
  const [draftExpenses, setDraftExpenses] = useState(null)
  const [meta, setMeta] = useState(null)
  const [existing, setExisting] = useState([])
  const [history, setHistory] = useState([])
  const [totals, setTotals] = useState(null)
  const [mode, setMode] = useState('add_missing_only')
  const [replaceConfirm, setReplaceConfirm] = useState(false)
  const [importing, setImporting] = useState(false)
  const [restoreData, setRestoreData] = useState(null)
  const [restoreConfirm, setRestoreConfirm] = useState(false)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function fetchAll() {
      try {
        const [exp, hist, t] = await Promise.all([
          supabase.from('expenses').select('expense_date, name, amount, payment_type, description'),
          supabase.from('import_history').select('*').order('created_at', { ascending: false }),
          rpc('get_dashboard_totals'),
        ])
        if (cancelled) return
        if (exp.error) throw exp.error
        if (hist.error) throw hist.error
        setExisting((exp.data || []).map((e) => ({
          date: e.expense_date,
          name: e.name,
          amount: e.amount,
          paymentType: e.payment_type,
          description: e.description || '',
        })))
        setHistory(hist.data || [])
        setTotals(t)
        setSetupError(false)
      } catch (err) {
        if (cancelled) return
        if (isSetupMissingError(err)) setSetupError(true)
        toast.error(err.message || 'Could not load import & backup data')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchAll()
    return () => { cancelled = true }
  }, [reloadTick])

  function reload() {
    setLoading(true)
    setReloadTick((n) => n + 1)
  }

  const preview = useMemo(
    () => (draftExpenses ? validateImportExpenses(draftExpenses, existing) : null),
    [draftExpenses, existing],
  )

  function runPreview(raw, extraMeta) {
    const parsed = parseImportPayload(raw)
    if (!parsed.ok) {
      toast.error(parsed.error)
      return
    }
    setDraftExpenses(
      parsed.data.expenses.map((item, index) => ({
        ...item,
        sourceRowNumber: item?.sourceRowNumber ?? index + 1,
      })),
    )
    setMeta({
      file: extraMeta?.file || parsed.data.source?.file || 'pasted-json',
      snapshot: parsed.data.reportSnapshot || null,
      source: parsed.data.source || null,
      importInstructions: parsed.data.importInstructions || null,
    })
  }

  function updateDraftRow(rowIndex, patch) {
    setDraftExpenses((prev) => prev.map((item, idx) => (idx === rowIndex ? { ...item, ...patch } : item)))
  }

  function onUpload(e) {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      runPreview(String(reader.result), { file: file.name })
      input.value = ''
    }
    reader.readAsText(file)
  }

  function onUploadBackup(e) {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const parsed = parseBackupPayload(String(reader.result))
      input.value = ''
      if (!parsed.ok) {
        toast.error(parsed.error)
        setRestoreData(null)
        return
      }
      setRestoreData({ fileName: file.name, ...parsed })
      toast.success('Backup file validated. Review the preview below before restoring.')
    }
    reader.readAsText(file)
  }

  async function doImport() {
    if (!preview) return
    const rows = rowsForImport(preview.rows, mode)
    if (rows.length === 0) {
      toast.error('No eligible valid, non-duplicate expenses to import.')
      setReplaceConfirm(false)
      return
    }
    setImporting(true)
    try {
      const result = await rpc('import_expenses', {
        p_mode: mode,
        p_source_file: meta?.file || null,
        p_expenses: rows,
        p_report_snapshot: meta?.snapshot || null,
        p_source_metadata: { source: meta?.source, importInstructions: meta?.importInstructions },
      })
      toast.success(`Imported ${result.imported_records} expenses. Balances were not changed.`)
      setReplaceConfirm(false)
      setDraftExpenses(null)
      setMeta(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  async function downloadBackup() {
    try {
      const data = await rpc('export_full_backup')
      downloadBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        `house-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`,
      )
      toast.success('Full backup downloaded')
    } catch (err) {
      toast.error(err.message || 'Backup failed')
    }
  }

  async function restore() {
    if (!restoreData?.data) return
    setRestoring(true)
    try {
      await rpc('restore_full_backup', { p_backup: restoreData.data })
      toast.success('Backup restored')
      setRestoreConfirm(false)
      setRestoreData(null)
      reload()
    } catch (err) {
      toast.error(err.message || 'Restore failed')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div>
      <div className="topbar">
        <h2>Import & Backup</h2>
      </div>

      {setupError && (
        <div className="warn" role="alert">
          Database functions or open-access permissions are not yet applied in Supabase. Run{' '}
          <code>sql/open_access_and_functions.sql</code> in the Supabase SQL Editor to enable imports and backups.
        </div>
      )}

      <div className="panel">
        <h3>Financial summary</h3>
        {loading ? (
          <div className="cards">{[1, 2, 3, 4].map((i) => <div className="skeleton" key={i} />)}</div>
        ) : totals && (
          <div className="cards">
            <div className="card expense"><div className="label">Total expenses</div><div className="value">{formatINR(totals.total_expenses)}</div></div>
            <div className="card positive"><div className="label">Hand</div><div className="value">{formatINR(totals.hand)}</div></div>
            <div className="card positive"><div className="label">Account</div><div className="value">{formatINR(totals.account)}</div></div>
            <div className="card neutral"><div className="label">Actual total</div><div className="value">{formatINR(totals.actual)}</div></div>
          </div>
        )}
        <div className="row">
          <button
            className="btn secondary"
            type="button"
            disabled={!totals}
            onClick={() => downloadSummaryPdf({ totals, filename: 'financial-summary.pdf' })}
          >
            Download summary PDF
          </button>
          <button className="btn secondary" type="button" onClick={() => window.print()}>
            Print summary
          </button>
        </div>
      </div>

      <div className="panel">
        <h3>Import expenses from JSON</h3>
        <p className="muted">Historical imports never change Hand or Account balances.</p>
        <label>
          Upload JSON file
          <input type="file" accept="application/json,.json" onChange={onUpload} />
        </label>
        <label>
          Or paste JSON
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            placeholder='{"format":"house-construction-expense-import","expenses":[...]}'
          />
        </label>
        <button className="btn" type="button" onClick={() => runPreview(jsonText, { file: 'pasted-json' })}>
          Validate and preview
        </button>
      </div>

      {preview && (
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Import preview ({meta?.file})</h3>
            <button className="btn secondary" type="button" onClick={() => { setDraftExpenses(null); setMeta(null) }}>
              Discard preview
            </button>
          </div>
          <div className="row">
            <span className="badge">Total {preview.total}</span>
            <span className="badge">Valid {preview.validCount}</span>
            <span className="badge invalid">Invalid {preview.invalidCount}</span>
            <span className="badge review">Needs review {preview.reviewCount}</span>
            <span className="badge dup">Duplicates {preview.duplicateCount}</span>
            <span className="badge">Amount {formatINR(preview.totalAmount)}</span>
          </div>
          {meta?.snapshot && (
            <div className="warn" style={{ marginTop: 12 }}>
              <strong>Report Snapshot (reference only — balances will NOT be changed):</strong>{' '}
              Expenses {formatINR(meta.snapshot.totalExpenses)} · Hand {formatINR(meta.snapshot.balanceInHand)} · Account{' '}
              {formatINR(meta.snapshot.balanceInAccount)} · Actual {formatINR(meta.snapshot.actualTotalBalance)}
            </div>
          )}
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Date</th>
                  <th>Name</th>
                  <th>Amount</th>
                  <th>Payment</th>
                  <th>Description</th>
                  <th>Status / Review</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr
                    key={row.rowIndex}
                    className={row.invalid ? 'row-invalid' : row.needsReview ? 'row-review' : ''}
                  >
                    <td>{row.sourceRowNumber}</td>
                    <td>
                      <input
                        type="date"
                        aria-label={`Date for row ${row.sourceRowNumber}`}
                        value={row.date || ''}
                        onChange={(e) => updateDraftRow(row.rowIndex, { date: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Name for row ${row.sourceRowNumber}`}
                        value={row.name}
                        onChange={(e) => updateDraftRow(row.rowIndex, { name: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        aria-label={`Amount for row ${row.sourceRowNumber}`}
                        value={row.amount ?? ''}
                        onChange={(e) => updateDraftRow(row.rowIndex, { amount: e.target.value })}
                        style={{ minWidth: 110 }}
                      />
                    </td>
                    <td>
                      <select
                        aria-label={`Payment type for row ${row.sourceRowNumber}`}
                        value={row.paymentType === 'Hand' || row.paymentType === 'Account' ? row.paymentType : 'Not set'}
                        onChange={(e) => updateDraftRow(row.rowIndex, {
                          paymentType: e.target.value === 'Not set' ? '' : e.target.value,
                        })}
                      >
                        <option value="Hand">Hand</option>
                        <option value="Account">Account</option>
                        <option value="Not set">Not set</option>
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Description for row ${row.sourceRowNumber}`}
                        value={row.description}
                        onChange={(e) => updateDraftRow(row.rowIndex, { description: e.target.value })}
                      />
                    </td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        {row.invalid && <span className="badge invalid">{row.issues.join(', ')}</span>}
                        {row.needsReview && (
                          <button
                            type="button"
                            className="badge review"
                            style={{ border: 0, cursor: 'pointer' }}
                            title="Click to mark reviewed"
                            onClick={() => updateDraftRow(row.rowIndex, { needsReview: false })}
                          >
                            Needs Review{row.reviewNote ? `: ${row.reviewNote}` : ''} ✓
                          </button>
                        )}
                        {row.duplicate && (
                          <span className="badge dup">
                            {row.duplicateExisting ? 'Duplicate (existing)' : 'Duplicate (in file)'}
                          </span>
                        )}
                        {!row.invalid && !row.needsReview && !row.duplicate && (
                          <span className="badge">Ready</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label style={{ marginTop: 12 }}>
            Import mode
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="add_missing_only">Add Missing Only (Recommended)</option>
              <option value="replace_everything">Replace Everything</option>
            </select>
          </label>
          <button
            className="btn"
            type="button"
            disabled={importing}
            onClick={() => (mode === 'replace_everything' ? setReplaceConfirm(true) : doImport())}
          >
            {importing ? 'Importing…' : 'Import valid records'}
          </button>
        </div>
      )}

      <div className="panel">
        <h3>Import history</h3>
        {loading ? (
          <div className="skeleton" style={{ height: 120 }} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Source</th><th>Mode</th><th>Total</th><th>Imported</th>
                  <th>Skipped</th><th>Invalid</th><th>Review</th><th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.created_at)}</td>
                    <td>{h.source_file || '—'}</td>
                    <td>{h.import_mode}</td>
                    <td>{h.total_records}</td>
                    <td>{h.imported_records}</td>
                    <td>{h.skipped_duplicates}</td>
                    <td>{h.invalid_records}</td>
                    <td>{h.review_records}</td>
                    <td>{formatINR(h.total_imported_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {history.length === 0 && <div className="empty">No imports recorded yet</div>}
          </div>
        )}
      </div>

      <div className="panel">
        <h3>Backup and restore</h3>
        <div className="warn">
          This backup contains private financial data. Store it securely and do not share it with unauthorized people.
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn" type="button" onClick={downloadBackup}>Download Full Backup</button>
        </div>
        <label>
          Restore backup JSON
          <input type="file" accept="application/json,.json" onChange={onUploadBackup} />
        </label>
        {restoreData && (
          <div className="panel" style={{ marginTop: 12, marginBottom: 0 }}>
            <h4 style={{ marginTop: 0 }}>Backup preview: {restoreData.fileName}</h4>
            <p className="muted">
              Exported at: {restoreData.preview.exportedAtUtc ? formatDateTime(restoreData.preview.exportedAtUtc) : '—'}
              {' · '}Total expense amount: {formatINR(restoreData.preview.totalExpenses)}
            </p>
            <div className="row" style={{ marginBottom: 12 }}>
              <span className="badge">Expenses: {restoreData.preview.counts.expenses}</span>
              <span className="badge">Balance accounts: {restoreData.preview.counts.balance_accounts}</span>
              <span className="badge">Balance history: {restoreData.preview.counts.balance_history}</span>
              <span className="badge">Private values: {restoreData.preview.counts.private_financial_values}</span>
              <span className="badge">Loan withdrawals: {restoreData.preview.counts.loan_withdrawals}</span>
              <span className="badge">Private history: {restoreData.preview.counts.private_change_history}</span>
              <span className="badge">Import history: {restoreData.preview.counts.import_history}</span>
              <span className="badge">Settings: {restoreData.preview.counts.app_settings}</span>
            </div>
            <div className="row">
              <button className="btn danger" type="button" onClick={() => setRestoreConfirm(true)}>
                Restore this backup
              </button>
              <button className="btn secondary" type="button" onClick={() => setRestoreData(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {replaceConfirm && (
        <ConfirmDialog
          title="Replace all expenses?"
          message="Existing expenses will be replaced with the valid imported records. Current Hand and Account balances will be preserved and imported amounts will not be deducted."
          confirmLabel="Replace everything"
          danger
          onClose={() => setReplaceConfirm(false)}
          onConfirm={doImport}
        />
      )}

      {restoreConfirm && restoreData && (
        <Dialog title="Restore backup?" onClose={() => setRestoreConfirm(false)}>
          <p>
            This replaces current expenses ({restoreData.preview.counts.expenses} in backup), balance history,
            private figures, loan withdrawals, import history, and settings. Authorized users are not replaced.
          </p>
          <div className="warn">
            This backup contains private financial data. Store it securely and do not share it with unauthorized people.
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn secondary" type="button" onClick={() => setRestoreConfirm(false)}>Cancel</button>
            <button className="btn danger" type="button" disabled={restoring} onClick={restore}>
              {restoring ? 'Restoring…' : 'Restore'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
