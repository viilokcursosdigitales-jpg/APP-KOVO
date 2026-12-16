import { AreaIcon } from './AreaIcon';
import { AREA_ICONS, iconKey } from './areaIcons';
import { useState, type CSSProperties } from 'react';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { Avatar } from '../../marketing/CardBits';
import { initials } from '../../marketing/cards';
import { area as areaSt, input } from '../../marketing/shared';
import type { TeamMember } from '../../marketing/api';
import type { OgArea, OgRole } from '../../organigrama/api';
import { AREA_COLORS, areaVars } from '../../organigrama/calc';

const label: CSSProperties = { display: 'block', fontSize: 10.5, fontWeight: 800, color: ds.textMuted, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 4 };
const fl: CSSProperties = { marginBottom: 12 };

/** Lista de textos editables (las funciones del puesto). */
function ListEditor({ items, onChange, disabled, color }: { items: string[]; onChange: (v: string[]) => void; disabled: boolean; color: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim();
    if (!t) return;
    onChange([...items, t]);
    setText('');
  };
  return (
    <div>
      {items.map((it, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '6px 8px', borderRadius: 8, background: ds.bgSubtle, marginBottom: 5 }}>
          <span aria-hidden style={{ width: 17, height: 17, borderRadius: 5, background: color, color: '#fff', fontSize: 11, display: 'grid', placeItems: 'center', flex: 'none', fontWeight: 900, marginTop: 2 }}>
            ✓
          </span>
          <textarea
            value={it}
            disabled={disabled}
            rows={1}
            onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))}
            style={{ flex: 1, border: 0, background: 'transparent', font: 'inherit', fontSize: 12, lineHeight: 1.35, resize: 'none', padding: 0, color: ds.textPrimary, fieldSizing: 'content' } as CSSProperties}
          />
          {!disabled ? (
            <button type="button" aria-label="Quitar función" onClick={() => onChange(items.filter((_, k) => k !== i))} style={{ all: 'unset', cursor: 'pointer', color: ds.textMuted, fontSize: 14 }}>
              ×
            </button>
          ) : null}
        </div>
      ))}
      {!disabled ? (
        <input
          style={{ ...input, borderStyle: 'dashed' }}
          placeholder="+ Agregar función"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          onBlur={add}
        />
      ) : null}
    </div>
  );
}

/** Etiquetas editables (indicadores y herramientas). */
function Chips({ items, onChange, disabled, placeholder, color }: { items: string[]; onChange: (v: string[]) => void; disabled: boolean; placeholder: string; color: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim();
    if (t && !items.includes(t)) onChange([...items, t]);
    setText('');
  };
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
      {items.map((it) => (
        <span key={it} style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 9, background: `${color}1a`, color }}>
          {it}
          {!disabled ? (
            <button type="button" aria-label={`Quitar ${it}`} onClick={() => onChange(items.filter((x) => x !== it))} style={{ all: 'unset', cursor: 'pointer', marginLeft: 5 }}>
              ×
            </button>
          ) : null}
        </span>
      ))}
      {!disabled ? (
        <input
          style={{ ...input, width: 120, padding: '3px 8px', fontSize: 11.5, borderStyle: 'dashed' }}
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          onBlur={add}
        />
      ) : null}
    </div>
  );
}

function PanelShell({ color, head, children, footer }: { color: string; head: React.ReactNode; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div style={{ ...areaVars(color) as CSSProperties, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 18, boxShadow: '0 12px 30px rgba(20,30,60,.12)', overflow: 'hidden' }}>
      <div style={{ padding: '16px 18px', color: '#fff', background: `linear-gradient(135deg, ${color}, ${areaVars(color)['--c2']})`, display: 'flex', gap: 12, alignItems: 'center' }}>{head}</div>
      <div style={{ padding: '14px 18px 6px' }}>{children}</div>
      <div style={{ display: 'flex', gap: 8, padding: '4px 18px 18px', flexWrap: 'wrap', alignItems: 'center' }}>{footer}</div>
    </div>
  );
}

export function RolePanel({
  role, area, areas, team, canEdit, onSave, onDelete, onClose,
}: {
  role: OgRole;
  area: OgArea | null;
  areas: OgArea[];
  team: TeamMember[];
  canEdit: boolean;
  onSave: (body: Partial<OgRole>, areaId: number | null) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [d, setD] = useState({ title: role.title, user_id: role.user_id, person_name: role.person_name, mission: role.mission, summary: role.summary, functions: role.functions, kpis: role.kpis, tools: role.tools });
  const [areaId, setAreaId] = useState<number | null>(role.area_id);
  const [custom, setCustom] = useState(!role.user_id && Boolean(role.person_name));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const color = area?.color || '#22d3ee';
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((cur) => ({ ...cur, [k]: v }));
    setMsg(null);
  };
  const who = role.user_id ? team.find((m) => m.id === role.user_id) : undefined;
  const personValue = custom ? 'n' : d.user_id ? `u${d.user_id}` : '';
  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const dis = !canEdit;

  return (
    <PanelShell
      color={color}
      head={
        <>
          {who ? <Avatar id={who.id} name={who.name} photo={who.photo} size={50} /> : <span style={{ width: 50, height: 50, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,.25)', fontWeight: 900 }}>{initials(d.person_name || d.title) || '+'}</span>}
          <div style={{ minWidth: 0 }}>
            <b style={{ fontSize: 15.5, display: 'block', lineHeight: 1.15 }}>{role.title}</b>
            <small style={{ fontSize: 11.5, opacity: 0.9 }}>{area ? area.name : 'Cabeza del organigrama'}</small>
          </div>
        </>
      }
      footer={
        <>
          {canEdit ? (
            <button type="button" style={buttonSt()} disabled={busy} onClick={() => void run(async () => onSave({ ...d, user_id: custom ? null : d.user_id, person_name: custom ? d.person_name : '' }, areaId), '✓ Guardado')}>
              Guardar
            </button>
          ) : null}
          <button type="button" style={buttonSt(false)} onClick={onClose}>
            Cerrar
          </button>
          {canEdit && role.area_id !== null ? (
            <button
              type="button"
              style={{ ...buttonSt(false), color: ds.dangerText }}
              disabled={busy}
              onClick={() => {
                if (window.confirm(`¿Borrar el puesto «${role.title}»?`)) void run(onDelete);
              }}
            >
              Borrar
            </button>
          ) : null}
          {msg ? (
            <span role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 12, fontWeight: 600, color: msg.ok ? ds.successText : ds.dangerText }}>
              {msg.text}
            </span>
          ) : null}
        </>
      }
    >
      <div style={fl}>
        <span style={label}>Nombre del puesto</span>
        <input style={input} value={d.title} disabled={dis} onChange={(e) => set('title', e.target.value)} />
      </div>
      <div style={fl}>
        <span style={label}>Persona</span>
        <select
          style={input}
          value={personValue}
          disabled={dis}
          onChange={(e) => {
            const v = e.target.value;
            setMsg(null);
            if (v === 'n') {
              setCustom(true);
              setD((c) => ({ ...c, user_id: null }));
            } else {
              setCustom(false);
              setD((c) => ({ ...c, user_id: v ? Number(v.slice(1)) : null, person_name: '' }));
            }
          }}
        >
          <option value="">Vacante (sin asignar)</option>
          {team.map((m) => (
            <option key={m.id} value={`u${m.id}`}>
              {m.name}
              {m.job_title ? ` · ${m.job_title}` : ''}
            </option>
          ))}
          <option value="n">Otra persona (escribir el nombre)</option>
        </select>
        {custom ? <input style={{ ...input, marginTop: 6 }} placeholder="Nombre de la persona" value={d.person_name} disabled={dis} onChange={(e) => set('person_name', e.target.value)} /> : null}
      </div>
      {role.area_id !== null ? (
        <div style={fl}>
          <span style={label}>Área</span>
          <select
            style={input}
            value={areaId ?? ''}
            disabled={dis}
            onChange={(e) => {
              setAreaId(Number(e.target.value));
              setMsg(null);
            }}
          >
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div style={fl}>
        <span style={label}>Qué se ve en la tarjeta</span>
        <textarea style={{ ...areaSt, minHeight: 60 }} value={d.summary} disabled={dis} onChange={(e) => set('summary', e.target.value)} />
      </div>
      <div style={fl}>
        <span style={label}>Misión del puesto</span>
        <textarea style={{ ...areaSt, minHeight: 60 }} value={d.mission} disabled={dis} placeholder="Para qué existe este puesto" onChange={(e) => set('mission', e.target.value)} />
      </div>
      <div style={fl}>
        <span style={label}>Funciones</span>
        <ListEditor items={d.functions} disabled={dis} color={color} onChange={(v) => set('functions', v)} />
      </div>
      <div style={fl}>
        <span style={label}>Indicadores (KPI)</span>
        <Chips items={d.kpis} disabled={dis} color={color} placeholder="+ KPI" onChange={(v) => set('kpis', v)} />
      </div>
      <div style={fl}>
        <span style={label}>Herramientas</span>
        <Chips items={d.tools} disabled={dis} color="#556070" placeholder="+ Herramienta" onChange={(v) => set('tools', v)} />
      </div>
    </PanelShell>
  );
}

export function AreaPanel({
  area, count, canEdit, onSave, onDelete, onClose,
}: {
  area: OgArea;
  count: number;
  canEdit: boolean;
  onSave: (body: Partial<OgArea>) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [d, setD] = useState({ name: area.name, icon: area.icon, color: area.color, objective: area.objective });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((c) => ({ ...c, [k]: v }));
    setMsg(null);
  };
  return (
    <PanelShell
      color={d.color}
      head={
        <>
          <AreaIcon value={d.icon} size={42} />
          <div>
            <b style={{ fontSize: 15.5, display: 'block' }}>{area.name}</b>
            <small style={{ fontSize: 11.5, opacity: 0.9 }}>Área · {count} {count === 1 ? 'puesto' : 'puestos'}</small>
          </div>
        </>
      }
      footer={
        <>
          {canEdit ? (
            <button type="button" style={buttonSt()} disabled={busy} onClick={() => void run(() => onSave(d), '✓ Guardado')}>
              Guardar
            </button>
          ) : null}
          <button type="button" style={buttonSt(false)} onClick={onClose}>
            Cerrar
          </button>
          {canEdit ? (
            <button
              type="button"
              style={{ ...buttonSt(false), color: ds.dangerText }}
              disabled={busy}
              onClick={() => {
                if (window.confirm(count ? `¿Borrar el área «${area.name}» y sus ${count} puestos?` : `¿Borrar el área «${area.name}»?`)) void run(onDelete);
              }}
            >
              Borrar
            </button>
          ) : null}
          {msg ? (
            <span role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 12, fontWeight: 600, color: msg.ok ? ds.successText : ds.dangerText }}>
              {msg.text}
            </span>
          ) : null}
        </>
      }
    >
      <div style={fl}>
        <span style={label}>Nombre del área</span>
        <input style={input} value={d.name} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} />
      </div>
      <div style={fl}>
        <span style={label}>Icono</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {AREA_ICONS.map((i) => (
            <button
              key={i.key}
              type="button"
              title={i.label}
              aria-label={i.label}
              aria-pressed={iconKey(d.icon) === i.key}
              disabled={!canEdit}
              onClick={() => set('icon', i.key)}
              style={{ padding: 0, border: 0, borderRadius: 12, background: d.color, boxShadow: iconKey(d.icon) === i.key ? '0 0 0 2.5px #17202f' : 'none', opacity: iconKey(d.icon) === i.key ? 1 : 0.55, cursor: canEdit ? 'pointer' : 'default' }}
            >
              <AreaIcon value={i.key} size={36} />
            </button>
          ))}
        </div>
      </div>
      <div style={fl}>
        <span style={label}>Color</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {AREA_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              aria-pressed={d.color === c}
              disabled={!canEdit}
              onClick={() => set('color', c)}
              style={{ width: 26, height: 26, borderRadius: '50%', background: c, border: '3px solid #fff', boxShadow: d.color === c ? '0 0 0 2.5px #17202f' : '0 0 0 1.5px #d4dae5', cursor: canEdit ? 'pointer' : 'default' }}
            />
          ))}
        </div>
      </div>
      <div style={fl}>
        <span style={label}>Objetivo del área</span>
        <textarea style={{ ...areaSt, minHeight: 70 }} value={d.objective} disabled={!canEdit} onChange={(e) => set('objective', e.target.value)} />
      </div>
      {!canEdit ? <Notice tone="info">Solo el dueño y los administradores editan el organigrama.</Notice> : null}
    </PanelShell>
  );
}
