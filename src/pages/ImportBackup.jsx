import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { supabase, rpc } from '../lib/supabaseClient'
import { formatDateTime, formatINR, downloadBlob } from '../lib/format'
import { parseImportPayload, validateImportExpenses, rowsForImport } from '../lib/importValidate'
import { downloadSummaryPdf } from '../lib/exports'
import { Dialog, ConfirmDialog } from '../components/Dialog'

export function ImportBackup() {
  const [jsonText, setJsonText] = useState('')
  const [preview, setPreview] = useState(null)
  const [meta, setMeta] = useState(null)
  const [existing, setExisting] = useState([])
  const [history, setHistory] = useState([])
  const [totals, setTotals] = useState(null)
  const [mode, setMode] = useState('add_missing_only')
  const [replaceConfirm, setReplaceConfirm] = useState(false)
  const [restoreFile, setRestoreFile] = useState(null)
  const [restoreConfirm, setRestoreConfirm] = useState(false)
  const [edits, setEdits] = useState({})

  async function load() {
    const [exp, hist, t] = await Promise.all([
      supabase.from('expenses').select('expense_date, name, amount, payment_type, description'),
      supabase.from('import_history').select('*').order('created_at', { ascending: false }),
      rpc('get_dashboard_totals'),
    ])
    if (!exp.error) {
      setExisting((exp.data || []).map((e) => ({
        date: e.expense_date,
        name: e.name,
        amount: e.amount,
        paymentType: e.payment_type,
        description: e.description || '',
      })))
    }
    if (!hist.error) setHistory(hist.data || [])
    setTotals(t)
  }

  useEffect(() => { load().catch((e) => toast.error(e.message)) }, [])

  function runPreview(raw, extraMeta) {
    const parsed = parseImportPayload(raw)
    if (!parsed.ok) {
      toast.error(parsed.error)
      return
    }
    const result = validateImportExpenses(parsed.data.expenses, existing)
    setPreview(result)
    setMeta({
      file: extraMeta?.file || parsed.data.source?.file || 'pasted-json',
      snapshot: parsed.data.reportSnapshot || null,
      source: parsed.data.source || null,
      importInstructions: parsed.data.importInstructions || null,
    })
    setEdits({})
  }

  function onUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => runPreview(String(reader.result), { file: file.name })
    reader.readAsText(file)
  }

  const previewRows = preview?.rows.map((row) => ({ ...row, ...(edits[row.sourceRowNumber] || {}) }))

  async function doImport() {
    const rows = rowsForImport(
      (previewRows || []).map((r) => ({
        ...r,
        invalid: r.invalid,
        duplicateExisting: r.duplicateExisting,
      })),
      mode,
    )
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
      await load()
    } catch (err) {
      toast.error(err.message || 'Import failed')
    }
  }

  async function downloadBackup() {
    try {
      const data = await rpc('export_full_backup')
      downloadBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        `house-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`,
      )
    } catch (err) {
      toast.error(err.message || 'Backup failed')
    }
  }

  async function restore() {
    try {
      const parsed = JSON.parse(restoreFile)
      await rpc('restore_full_backup', { p_backup: parsed })
      toast.success('Backup restored')
      setRestoreConfirm(false)
      setRestoreFile(null)
      await load()
    } catch (err) {
      toast.error(err.message || 'Restore failed')
    }
  }

  return (
    <div>
      <div className="topbar">
        <h2>Import & Backup</h2>
      </div>

      <div className="panel">
        <h3>Financial summary</h3>
        {totals && (
          <div className="cards">
            <div className="card expense"><div className="label">Total expenses</div><div className="value">{formatINR(totals.total_expenses)}</div></div>
            <div className="card positive"><div className="label">Hand</div><div className="value">{formatINR(totals.hand)}</div></div>
            <div className="card positive"><div className="label">Account</div><div className="value">{formatINR(totals.account)}</div></div>
            <div className="card neutral"><div className="label">Actual total</div><div className="value">{formatINR(totals.actual)}</div></div>
          </div>
        )}
        <button className="btn secondary" type="button" onClick={() => downloadSummaryPdf({ totals, filename: 'financial-summary.pdf' })}>
          Download / print summary PDF
        </button>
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
          <textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
        </label>
        <button className="btn" type="button" onClick={() => runPreview(jsonText, { file: 'pasted-json' })}>Validate and preview</button>
      </div>

      {preview && (
        <div className="panel">
          <h3>Import preview</h3>
          <div className="row">
            <span className="badge">Total {preview.total}</span>
            <span className="badge">Valid {preview.validCount}</span>
            <span className="badge invalid">Invalid {preview.invalidCount}</span>
            <span className="badge review">Needs review {preview.reviewCount}</span>
            <span className="badge dup">Duplicates {preview.duplicateCount}</span>
            <span className="badge">Amount {formatINR(preview.totalAmount)}</span>
          </div>
          {meta?.snapshot && (
            <p className="muted">Report snapshot is informational only and will not overwrite balances.</p>
          )}
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Date</th><th>Name</th><th>Amount</th><th>Payment</th><th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {(previewRows || []).map((row) => (
                  <tr key={row.sourceRowNumber}>
                    <td>{row.sourceRowNumber}</td>
                    <td>
                      <input
                        type="date"
                        value={row.date || ''}
                        onChange={(e) => setEdits((s) => ({ ...s, [row.sourceRowNumber]: { ...row, date: e.target.value, issues: [] } }))}
                      />
                    </td>
                    <td>
                      <input
                        value={row.name}
                        onChange={(e) => setEdits((s) => ({ ...s, [row.sourceRowNumber]: { ...row, name: e.target.value } }))}
                      />
                    </td>
                    <td>{formatINR(row.amount)}</td>
                    <td>{row.paymentType || 'Not set'}</td>
                    <td>
                      {row.invalid && <span className="badge invalid">{row.issues.join(', ')}</span>}
                      {row.needsReview && <span className="badge review">Needs Review {row.reviewNote}</span>}
                      {row.duplicate && <span className="badge dup">Duplicate</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label>
            Import mode
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="add_missing_only">Add Missing Only (Recommended)</option>
              <option value="replace_everything">Replace Everything</option>
            </select>
          </label>
          <button
            className="btn"
            type="button"
            onClick={() => (mode === 'replace_everything' ? setReplaceConfirm(true) : doImport())}
          >
            Import
          </button>
        </div>
      )}

      <div className="panel">
        <h3>Import history</h3>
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
        </div>
      </div>

      <div className="panel">
        <h3>Backup and restore</h3>
        <div className="warn">This backup contains private financial data. Store it securely and do not share it with unauthorized people.</div>
        <div className="row">
          <button className="btn" type="button" onClick={downloadBackup}>Download Full Backup</button>
        </div>
        <label>
          Restore backup JSON
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const reader = new FileReader()
              reader.onload = () => setRestoreFile(String(reader.result))
              reader.readAsText(file)
            }}
          />
        </label>
        {restoreFile && (
          <button className="btn danger" type="button" onClick={() => setRestoreConfirm(true)}>
            Review and restore
          </button>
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

      {restoreConfirm && (
        <Dialog title="Restore backup?" onClose={() => setRestoreConfirm(false)}>
          <p>This replaces current expenses, history, private figures, withdrawals, import history and settings with the backup. Authorized users are not replaced.</p>
          <div className="warn">This backup contains private financial data. Store it securely and do not share it with unauthorized people.</div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn secondary" type="button" onClick={() => setRestoreConfirm(false)}>Cancel</button>
            <button className="btn danger" type="button" onClick={restore}>Restore</button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
