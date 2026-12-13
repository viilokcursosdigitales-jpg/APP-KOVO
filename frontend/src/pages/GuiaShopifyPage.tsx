import { useState } from 'react';
import { ds } from '../design-system/ds';

/** Instructivo público para conectar una tienda Shopify con la app propia del cliente. */

const REDIRECT_URL = 'https://kovo.services/api/shopify-v2/callback';
// Deben coincidir con SHOPIFY_V2_SCOPES del servidor (routes/shopifyV2.js).
const SCOPES =
  'read_orders,write_orders,read_products,write_products,read_inventory,write_inventory,read_customers,read_analytics,read_reports,read_fulfillments,write_fulfillments,read_shipping,read_locations';

const STEPS: { title: string; text: string; copy?: string }[] = [
  {
    title: 'Abre el panel de desarrollo',
    text: 'En tu Shopify: Configuración → Apps → botón «Desarrollar apps» (arriba a la derecha) y entra al Dev Dashboard.',
  },
  { title: 'Crea la app', text: 'Toca «Crear una app» y en «Nombre de la app» escribe KOVO.' },
  {
    title: 'Llena la URL de la app',
    text: 'Pega esto en «URL de la app» y desmarca «Incrustar app en el panel de control de Shopify».',
    copy: 'https://kovo.services',
  },
  { title: 'Pega la dirección de redirección', text: 'En «URL de redireccionamiento permitidas»:', copy: REDIRECT_URL },
  { title: 'Pega los permisos', text: 'En «Alcances»:', copy: SCOPES },
  {
    title: 'Lanza la versión',
    text: 'Deja la versión de webhooks como está, toca «Crear app» y confirma con «Lanzar».',
  },
  {
    title: 'Pide acceso a los datos de clientes',
    text: 'En tu app: Configuración → «Solicitudes de acceso» → Datos protegidos del cliente → Gestionar. Marca los datos de cliente, nombre, dirección, teléfono y correo, y toca «Solicitar acceso». Sin este paso no llegan los pedidos.',
  },
  { title: 'Copia tus credenciales', text: 'En «Configuración» de la app, copia el «ID de cliente» y el «Secreto del cliente».' },
  {
    title: 'Conecta en KOVO',
    text: 'En KOVO, pega la URL de tu tienda (termina en .myshopify.com), el ID de cliente en «Client ID» y el secreto en «Client Secret», y toca «Conectar con Shopify». Cuando Shopify lo pida, toca «Instalar». Usa el mismo navegador donde tienes abierta tu tienda.',
  },
];

function CopyBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 8, background: ds.bgSubtle, borderRadius: 8, padding: '8px 10px' }}>
      <code style={{ flex: 1, minWidth: 0, fontSize: 12, color: ds.textPrimary, wordBreak: 'break-all', lineHeight: 1.5 }}>{value}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          });
        }}
        style={{ border: 'none', background: 'transparent', color: ds.brand, fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}
      >
        {copied ? 'Copiado' : 'Copiar'}
      </button>
    </div>
  );
}

export default function GuiaShopifyPage() {
  return (
    <div style={{ minHeight: '100vh', background: ds.bgSubtle, padding: '24px 14px', boxSizing: 'border-box' }}>
      <main style={{ maxWidth: 640, margin: '0 auto', background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: '26px 24px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: ds.brand }}>KOVO</div>
        <h1 style={{ fontSize: 21, fontWeight: 700, color: ds.textPrimary, margin: '4px 0 22px' }}>Conecta tu tienda Shopify en {STEPS.length} pasos</h1>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {STEPS.map((step, i) => (
            <li key={step.title} style={{ display: 'flex', gap: 14, marginBottom: 18 }}>
              <span style={{ flex: 'none', width: 26, height: 26, borderRadius: '50%', border: `1px solid ${ds.brand}`, color: ds.brand, fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {i + 1}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary }}>{step.title}</div>
                <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 3, lineHeight: 1.5 }}>{step.text}</div>
                {step.copy ? <CopyBox value={step.copy} /> : null}
              </div>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
