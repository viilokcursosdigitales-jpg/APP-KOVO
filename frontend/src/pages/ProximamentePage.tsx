import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BUSINESS_MODELS, normalizeBusinessModel, UPCOMING_MODULES } from '../businessModels';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';

/** Pantalla de un módulo que aún no existe: explica qué va a mostrar. */
export default function ProximamentePage() {
  const { slug = '' } = useParams();
  const { organization } = useAuth();
  const mod = UPCOMING_MODULES[slug];
  const model = BUSINESS_MODELS[normalizeBusinessModel(organization?.business_model)];

  if (!mod) {
    return (
      <div>
        <PageHeader title="Módulo no encontrado" />
        <Link to="/inicio" style={{ color: ds.brand, fontSize: 14 }}>
          Volver al inicio
        </Link>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={mod.label} subtitle={mod.description} />
      <section
        style={{
          background: ds.bgCard,
          border: `1px solid ${ds.borderCard}`,
          borderRadius: 14,
          padding: '20px 22px',
          maxWidth: 640,
        }}
      >
        <span
          style={{
            display: 'inline-block',
            fontSize: 11,
            fontWeight: 600,
            color: ds.brand,
            background: ds.brandBg,
            borderRadius: 999,
            padding: '3px 10px',
            marginBottom: 14,
          }}
        >
          Pronto
        </span>
        <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>
          Lo que vas a ver aquí
        </h2>
        <ul style={{ margin: '0 0 16px', paddingLeft: 18, color: ds.textSecondary, fontSize: 14, lineHeight: 1.7 }}>
          {mod.shows.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <p style={{ margin: 0, fontSize: 13, color: ds.textMuted, lineHeight: 1.5 }}>
          Este módulo forma parte de la plantilla «{model.label}». Métrica principal del modelo:{' '}
          {model.starMetric.toLowerCase()}.
        </p>
      </section>
    </div>
  );
}
