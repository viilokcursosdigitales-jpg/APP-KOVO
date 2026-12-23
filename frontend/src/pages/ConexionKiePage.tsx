/** Integraciones → KIE.ai: la llave de la empresa para crear imágenes y videos, y su tope mensual. */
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
import { usd } from '../marketing/ia';
import type { EstadoKie } from '../marketing/kie';

const API = '/api/kie';
const card: CSSProperties = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 20, display: 'grid', gap: 12 };
const muted: CSSProperties = { fontSize: 13, color: ds.textSecondary, margin: 0, lineHeight: 1.5 };
const h: CSSProperties = { fontSize: 15, fontWeight: 700, color: ds.textPrimary, margin: 0 };
const primary: CSSProperties = { ...buttonSt(true), cursor: 'pointer' };
const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer' };

export default function ConexionKiePage() {
  const canEdit = useCanEdit();
  const [e, setE] = useState<EstadoKie | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [llave, setLlave] = useState('');
  const [cambiando, setCambiando] = useState(false);
  const [tope, setTope] = useState('');

  useEffect(() => {
    getJson<EstadoKie>(`${API}?t=${Date.now()}`, 'No se pudo leer KIE.ai').then(
      (d) => {
        setE(d);
        setTope(String(d.tope_usd));
      },
      (x: Error) => setError(x.message),
    );
  }, []);

  const correr = async (fn: () => Promise<EstadoKie>, ok: string) => {
    setError('');
    setAviso('');
    setOcupado(true);
    try {
      const d = await fn();
      setE(d);
      setTope(String(d.tope_usd));
      setAviso(ok);
      setLlave('');
      setCambiando(false);
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Page>
      <CreativeHeader
        kicker="Integraciones · KIE.ai"
        line1="Imágenes y videos,"
        line2="con tu propia llave"
        sub="El gasto queda en tu cuenta de KIE.ai, con un tope que KOVO respeta."
        chips={e ? [{ n: e.conectada ? 'Conectada' : 'Sin llave', label: 'estado' }, { n: usd(e.gasto_mes_usd), label: 'este mes' }, { n: usd(e.tope_usd), label: 'tope' }] : []}
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {aviso ? <Notice>{aviso}</Notice> : null}
      {!e && !error ? <p style={muted}>Cargando…</p> : null}
      {e ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, alignItems: 'start' }}>
          <section style={card}>
            <h3 style={h}>Llave de KIE.ai</h3>
            {e.conectada && !cambiando ? (
              <>
                <code style={{ background: ds.bgSubtle, borderRadius: 10, padding: '10px 12px', fontSize: 13, color: ds.textPrimary }}>••••••••••••{e.ultimos4}</code>
                <p style={muted}>Saldo en KIE.ai: <b>{e.saldo_creditos == null ? 'no se pudo leer' : `${e.saldo_creditos} créditos`}</b></p>
                {canEdit ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" style={soft} onClick={() => setCambiando(true)}>Cambiar llave</button>
                    <button type="button" style={{ ...soft, color: ds.dangerText }} disabled={ocupado} onClick={() => { if (window.confirm('¿Quitar la llave de KIE.ai?')) void correr(() => sendJson<EstadoKie>(`${API}/llave`, 'DELETE'), 'Llave quitada.'); }}>Desconectar</button>
                  </div>
                ) : null}
              </>
            ) : canEdit ? (
              <>
                <input type="password" autoComplete="off" spellCheck={false} aria-label="Llave de KIE.ai" placeholder="Pega tu llave" style={input} value={llave} onChange={(ev) => setLlave(ev.target.value)} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" style={primary} disabled={ocupado || !llave.trim() || !e.cifrado_listo} onClick={() => void correr(() => sendJson<EstadoKie>(`${API}/llave`, 'PUT', { llave }), 'Llave probada y guardada.')}>
                    {ocupado ? 'Probando…' : 'Guardar y comprobar'}
                  </button>
                  {cambiando ? <button type="button" style={soft} onClick={() => { setCambiando(false); setLlave(''); }}>Cancelar</button> : null}
                </div>
                <p style={muted}>Créala en kie.ai y recarga créditos allí. Se guarda cifrada y no se vuelve a mostrar.</p>
              </>
            ) : (
              <p style={muted}>La pone el dueño o un administrador de la empresa.</p>
            )}
          </section>
          <section style={card}>
            <h3 style={h}>Tope de gasto del mes (USD)</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input style={{ ...input, flex: 1 }} inputMode="decimal" aria-label="Tope mensual en dólares" value={tope} disabled={!canEdit} onChange={(ev) => setTope(ev.target.value)} />
              {canEdit ? <button type="button" style={primary} disabled={ocupado} onClick={() => void correr(() => sendJson<EstadoKie>(`${API}/tope`, 'PUT', { usd: tope }), 'Tope guardado.')}>Guardar</button> : null}
            </div>
            <p style={muted}>Imagen: aprox. 0,04 USD. Video de 5 segundos sin audio: aprox. 0,38 USD. El gasto se calcula con esos precios.</p>
          </section>
        </div>
      ) : null}
    </Page>
  );
}
