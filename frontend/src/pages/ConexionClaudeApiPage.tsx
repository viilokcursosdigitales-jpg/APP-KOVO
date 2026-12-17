/** Integraciones → Claude API: la llave de la API de Anthropic de esta empresa y su tope de gasto mensual. */
import { useEffect, useState, type CSSProperties } from 'react';
import { Page } from '../control/ui';
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';
import { CreativeHeader } from '../design-system/CreativeHeader';
import { ds } from '../design-system/ds';
import { buttonSt } from '../fisico/format';
import { Notice } from '../fisico/ui';
import { useCanEdit } from '../marketing/useCanEdit';
import { input } from '../marketing/shared';
import { usd, type EstadoIa } from '../marketing/ia';

const API = '/api/ia';
const card = (color: string): CSSProperties => ({ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderLeft: `4px solid ${color}`, borderRadius: 14, padding: 20, display: 'grid', gap: 12 });
const h: CSSProperties = { fontSize: 15, fontWeight: 700, color: ds.textPrimary, margin: 0 };
const muted: CSSProperties = { fontSize: 13, color: ds.textSecondary, margin: 0, lineHeight: 1.5 };
const primary: CSSProperties = { ...buttonSt(true), cursor: 'pointer' };
const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer' };
const num: CSSProperties = { width: 26, height: 26, borderRadius: 999, background: ds.brandBg, color: ds.brand, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, flexShrink: 0 };
const fecha = (v: string) => new Date(v).toLocaleString('es', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export default function ConexionClaudeApiPage() {
  const canEdit = useCanEdit();
  const [e, setE] = useState<EstadoIa | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [llave, setLlave] = useState('');
  const [cambiando, setCambiando] = useState(false);
  const [tope, setTope] = useState('');
  const [quitar, setQuitar] = useState(false);

  useEffect(() => {
    let off = false;
    getJson<EstadoIa>(`${API}?t=${Date.now()}`, 'No se pudo leer la configuración de IA')
      .then((d) => {
        if (off) return;
        setE(d);
        setTope(String(d.tope_usd));
      })
      .catch((x: Error) => !off && setError(x.message));
    return () => {
      off = true;
    };
  }, []);

  const correr = async (fn: () => Promise<EstadoIa>, ok: string) => {
    setError('');
    setAviso('');
    setOcupado(true);
    try {
      const d = await fn();
      setE(d);
      setTope(String(d.tope_usd));
      setAviso(ok);
      return true;
    } catch (x) {
      setError(x instanceof Error ? x.message : 'No se pudo completar');
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const guardarLlave = async () => {
    if (await correr(() => sendJson<EstadoIa>(`${API}/llave`, 'PUT', { llave }), 'Llave probada y guardada.')) {
      setLlave('');
      setCambiando(false);
    }
  };

  const pct = e ? Math.min(100, Math.round((e.gasto_mes_usd / Math.max(e.tope_usd, 0.01)) * 100)) : 0;
  const mostrandoCampo = e && (!e.conectada || cambiando);
  const estado = !e ? 'Cargando…' : !e.conectada ? 'Sin llave' : e.estado === 'ok' ? 'Conectada' : 'Rechazada';
  const estadoColor = e?.conectada && e.estado === 'ok' ? ds.successText : ds.warningText;

  return (
    <Page>
      <CreativeHeader
        kicker="Integraciones · Claude API"
        line1="La IA de tu cliente,"
        line2="con su propia llave"
        sub="El gasto de IA queda en la cuenta de Anthropic de cada cliente, con un tope que KOVO respeta."
        chips={e ? [{ n: estado, label: 'estado' }, { n: usd(e.gasto_mes_usd), label: 'este mes' }, { n: usd(e.tope_usd), label: 'tope' }] : []}
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {aviso ? <Notice>{aviso}</Notice> : null}
      {e && !e.cifrado_listo ? <Notice tone="bad">El servidor no tiene configurada la clave de cifrado, así que todavía no puede guardar llaves. Hay que añadir AI_KEY_ENCRYPTION_KEY en Render.</Notice> : null}
      {!e && !error ? <p style={muted}>Cargando…</p> : null}
      {e ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 14 }}>
            <section style={card('#16a34a')}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h3 style={h}>Llave de API</h3>
                <span style={{ fontSize: 12, fontWeight: 700, color: estadoColor }}>{estado}</span>
              </div>
              {e.conectada && !cambiando ? (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <code style={{ flex: '1 1 220px', background: ds.bgSubtle, borderRadius: 10, padding: '10px 12px', fontSize: 13, color: ds.textPrimary }}>sk-ant-••••••••••••{e.ultimos4}</code>
                    {canEdit ? (
                      <>
                        <button type="button" style={soft} disabled={ocupado} onClick={() => setCambiando(true)}>Cambiar</button>
                        <button type="button" style={soft} disabled={ocupado} onClick={() => void correr(() => sendJson<EstadoIa>(`${API}/llave/probar`, 'POST'), 'Llave probada.')}>
                          {ocupado ? 'Probando…' : 'Probar llave'}
                        </button>
                      </>
                    ) : null}
                  </div>
                  <p style={muted}>
                    {e.estado === 'ok' ? (e.probada_en ? `Probada el ${fecha(e.probada_en)}. ` : '') : 'Anthropic ya no la acepta: pega una nueva. '}
                    Se guarda cifrada y nunca se vuelve a mostrar completa. Solo el dueño o un administrador ve esta pantalla.
                  </p>
                  {canEdit ? (
                    quitar ? (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={muted}>¿Quitar la llave? KOVO dejará de poder usar la IA de esta empresa.</span>
                        <button type="button" style={{ ...soft, color: ds.dangerText }} disabled={ocupado} onClick={() => void correr(() => sendJson<EstadoIa>(`${API}/llave`, 'DELETE'), 'Llave quitada.').then(() => setQuitar(false))}>Sí, quitarla</button>
                        <button type="button" style={soft} onClick={() => setQuitar(false)}>Cancelar</button>
                      </div>
                    ) : (
                      <div>
                        <button type="button" style={{ ...soft, color: ds.dangerText }} onClick={() => setQuitar(true)}>Quitar llave</button>
                      </div>
                    )
                  ) : null}
                </>
              ) : null}
              {mostrandoCampo ? (
                canEdit ? (
                  <>
                    <label style={{ fontSize: 12, fontWeight: 600, color: ds.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                      Pega la llave del cliente
                      <input
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        value={llave}
                        onChange={(ev) => setLlave(ev.target.value)}
                        placeholder="sk-ant-..."
                        style={{ ...input, marginTop: 6, fontFamily: 'ui-monospace, monospace' }}
                      />
                    </label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" style={primary} disabled={ocupado || !llave.trim() || !e.cifrado_listo} onClick={() => void guardarLlave()}>
                        {ocupado ? 'Probando…' : 'Guardar'}
                      </button>
                      {cambiando ? (
                        <button type="button" style={soft} onClick={() => { setCambiando(false); setLlave(''); }}>Cancelar</button>
                      ) : null}
                    </div>
                    <p style={muted}>Antes de guardarla, KOVO comprueba con Anthropic que funciona. Si no sirve, no se guarda.</p>
                  </>
                ) : (
                  <p style={muted}>Todavía no hay llave. La pone el dueño o un administrador de la empresa.</p>
                )
              ) : null}
            </section>

            <section style={card('#1d5bd8')}>
              <h3 style={h}>Tope de gasto del mes</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  style={{ ...input, flex: 1 }}
                  inputMode="decimal"
                  value={tope}
                  disabled={!canEdit}
                  onChange={(ev) => setTope(ev.target.value)}
                  aria-label="Tope de gasto mensual en dólares"
                />
                {canEdit ? (
                  <button type="button" style={primary} disabled={ocupado || Number(tope.replace(',', '.')) === e.tope_usd} onClick={() => void correr(() => sendJson<EstadoIa>(`${API}/tope`, 'PUT', { usd: tope }), 'Tope guardado.')}>
                    Guardar
                  </button>
                ) : null}
              </div>
              <div style={{ height: 8, borderRadius: 999, background: ds.bgSubtle, overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <div style={{ width: `${pct}%`, height: '100%', background: pct >= 90 ? ds.dangerText : '#16a34a' }} />
              </div>
              <p style={muted}>
                Van <b>{usd(e.gasto_mes_usd)}</b> de {usd(e.tope_usd)} este mes. Al llegar al tope, KOVO se detiene y te avisa. En USD.
              </p>
            </section>
          </div>

          <section style={card('#7c4ddb')}>
            <h3 style={h}>Cómo se instala (la haces tú con el cliente)</h3>
            {[
              ['Cuenta del cliente.', 'Crea su cuenta en la consola de Anthropic, con su tarjeta. Así el gasto queda a su nombre.'],
              ['Saldo y límite.', 'Compra algo de saldo y ponle ahí mismo un límite mensual. Es un segundo freno, aparte del de KOVO.'],
              ['Crea la llave y pégala aquí.', 'Usa «API keys» de la consola. Se prueba sola al guardar.'],
            ].map(([t, d], i) => (
              <div key={t} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 14, color: ds.textPrimary, lineHeight: 1.5 }}>
                <span style={num}>{i + 1}</span>
                <span><b>{t}</b> {d}</span>
              </div>
            ))}
            <p style={{ ...muted, background: ds.bgSubtle, borderRadius: 10, padding: 12 }}>Una llave por cliente, nunca la misma para dos. Así sabes cuánto gasta cada uno.</p>
            <p style={muted}>Hoy la llave queda guardada y probada. El botón «Investigar ahora» que la usa viene en el siguiente paso; mientras tanto puedes seguir usando tu propio Claude con el conector.</p>
          </section>
        </div>
      ) : null}
    </Page>
  );
}
