import { useState } from 'react';
import { ds } from '../../design-system/ds';
import { extractRows, guessColumns, readSpreadsheet, type ColumnGuess } from './personalImport';
import { BANK_LABEL, btn, btnPrimary, copSigned, input, pf, type Account } from './personalApi';
import { ErrorNote } from './personalShared';

/** Importar un extracto (CSV o Excel) a una cuenta: detecta las columnas y muestra una vista previa antes de guardar. */
export function ImportDialog({ accounts, accountId, onClose, onDone }: { accounts: Account[]; accountId?: number; onClose: () => void; onDone: () => void }) {
  const [account, setAccount] = useState<number>(accountId ?? accounts[0]?.id ?? 0);
  const [rows, setRows] = useState<unknown[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [cols, setCols] = useState<ColumnGuess | null>(null);
  const [invert, setInvert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    if (/\.pdf$/i.test(file.name)) {
      setError('Los PDF todavía no se pueden leer. Descarga el extracto en CSV o Excel desde tu banco.');
      return;
    }
    try {
      const data = await readSpreadsheet(file);
      if (!data.length) throw new Error('El archivo está vacío');
      setRows(data);
      setCols(guessColumns(data));
      setFileName(file.name);
    } catch (e) {
      setError((e as Error).message || 'No se pudo leer el archivo');
    }
  };

  const parsed = rows && cols ? extractRows(rows, cols, invert) : null;
  const headerCells = rows && cols ? (rows[Math.max(cols.header, 0)] || []).map((c, i) => ({ i, label: String(c ?? '').trim() || `Columna ${i + 1}` })) : [];
  const width = rows ? Math.max(...rows.slice(0, 30).map((r) => r.length), 0) : 0;
  const colOptions = Array.from({ length: width }, (_, i) => ({ i, label: headerCells.find((h) => h.i === i)?.label || `Columna ${i + 1}` }));

  const save = async () => {
    if (!parsed || !parsed.rows.length) return;
    setBusy(true);
    setError(null);
    try {
      const r = await pf<{ added: number; duplicates: number; invalid: number }>('/transactions/import', {
        method: 'POST',
        body: { account_id: account, rows: parsed.rows },
      });
      setResult(`Listo: ${r.added} movimientos nuevos${r.duplicates ? `, ${r.duplicates} ya estaban` : ''}${r.invalid ? `, ${r.invalid} no válidos` : ''}.`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const colSelect = (label: string, key: 'date' | 'description' | 'amount' | 'credit', optional = false) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: ds.textMuted, flex: '1 1 130px' }}>
      {label}
      <select
        value={cols ? cols[key] : -1}
        onChange={(e) => setCols((c) => (c ? { ...c, [key]: Number(e.target.value) } : c))}
        style={input}
      >
        <option value={-1}>{optional ? 'Ninguna' : 'Elige…'}</option>
        {colOptions.map((o) => (
          <option key={o.i} value={o.i}>{o.label}</option>
        ))}
      </select>
    </label>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importar extracto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div style={{ width: '100%', maxWidth: 720, maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', background: ds.bgCard, borderRadius: 16, border: `1px solid ${ds.borderCard}`, padding: 22, fontFamily: ds.font }}>
        <h2 style={{ margin: '0 0 4px', fontSize: 18, color: ds.textPrimary }}>Importar extracto</h2>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: ds.textSecondary }}>
          Sube el CSV o el Excel que descargas de tu banco. Revisa la vista previa antes de guardar. Si subes el mismo extracto dos veces, no se duplica nada.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: ds.textMuted, flex: '1 1 200px' }}>
            Cuenta
            <select value={account} onChange={(e) => setAccount(Number(e.target.value))} style={input}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} · {BANK_LABEL[a.bank] || a.bank}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: ds.textMuted, flex: '1 1 240px' }}>
            Archivo (CSV, XLS o XLSX)
            <input type="file" accept=".csv,.txt,.xls,.xlsx,.pdf" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} style={input} />
          </label>
        </div>

        {rows && cols ? (
          <>
            <p style={{ margin: '0 0 8px', fontSize: 12, color: ds.textMuted }}>Archivo: {fileName}. Comprueba que cada columna sea la correcta.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
              {colSelect('Fecha', 'date')}
              {colSelect('Detalle', 'description', true)}
              {colSelect('Valor (o débito)', 'amount')}
              {colSelect('Crédito (si hay columna aparte)', 'credit', true)}
            </div>
            {cols.credit < 0 ? (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: ds.textSecondary, marginBottom: 10 }}>
                <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
                En mi extracto los gastos aparecen como números positivos (invertir signos)
              </label>
            ) : null}
            {parsed ? (
              <>
                <p style={{ margin: '0 0 6px', fontSize: 13, color: ds.textPrimary }}>
                  <strong>{parsed.rows.length}</strong> movimientos leídos{parsed.skipped ? ` · ${parsed.skipped} filas ignoradas` : ''}. Los gastos deben salir en rojo y los ingresos en verde.
                </p>
                <div style={{ border: `1px solid ${ds.borderRow}`, borderRadius: 10, maxHeight: 240, overflowY: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {parsed.rows.slice(0, 12).map((r, i) => (
                        <tr key={i}>
                          <td style={{ padding: '6px 10px', fontSize: 12, color: ds.textMuted, whiteSpace: 'nowrap' }}>{r.date}</td>
                          <td style={{ padding: '6px 10px', fontSize: 13 }}>{r.description}</td>
                          <td style={{ padding: '6px 10px', fontSize: 13, textAlign: 'right', whiteSpace: 'nowrap', color: r.amount < 0 ? ds.dangerText : ds.successText }}>{copSigned(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </>
        ) : null}

        <div style={{ marginTop: 12 }}>
          <ErrorNote message={error} />
          {result ? <p style={{ margin: '0 0 12px', fontSize: 13, color: ds.successText, background: ds.successBg, padding: '8px 12px', borderRadius: 8 }}>{result}</p> : null}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={btn} onClick={onClose} disabled={busy}>{result ? 'Cerrar' : 'Cancelar'}</button>
          {!result ? (
            <button type="button" style={btnPrimary} disabled={busy || !parsed || !parsed.rows.length || !account} onClick={() => void save()}>
              {busy ? 'Guardando…' : `Guardar ${parsed ? parsed.rows.length : ''} movimientos`}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
