import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

const CONTACT = 'shopfypartners@outlook.com';

function LegalPage({ title, sections }: { title: string; sections: [string, ReactNode][] }) {
  return (
    <main style={{ minHeight: '100vh', background: '#f8fafc', color: '#0f172a', padding: '40px 16px' }}>
      <article style={{ maxWidth: 860, margin: '0 auto', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: '28px 24px', boxSizing: 'border-box', lineHeight: 1.65 }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <img src="/favicon.png" alt="KOVO" width={34} height={34} style={{ borderRadius: 8, objectFit: 'cover' }} />
          <div>
            <h1 style={{ margin: 0, fontSize: 26 }}>{title}</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#475569' }}>KOVO</p>
          </div>
        </header>
        {sections.map(([heading, body]) => (
          <section key={heading} style={{ marginBottom: 18 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>{heading}</h2>
            <p style={{ margin: 0 }}>{body}</p>
          </section>
        ))}
        <footer style={{ borderTop: '1px solid #e2e8f0', paddingTop: 14, fontSize: 13, color: '#475569' }}>
          Versión 1.0 · <Link to="/terminos">Términos</Link> · <Link to="/reembolsos">Reembolsos</Link> · <Link to="/privacy">Privacidad</Link>
        </footer>
      </article>
    </main>
  );
}

const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

export function TermsPage() {
  return (
    <LegalPage
      title="Términos del servicio"
      sections={[
        ['Qué es KOVO', 'KOVO es un software en línea, por suscripción, que conecta las plataformas de tu negocio (como Shopify, Meta Ads, Pancake y Dropi) y te muestra tus datos en un panel. Es un servicio digital: no se envían productos físicos.'],
        ['Tu cuenta', 'Eres responsable de la información que registras, de cuidar tu contraseña y de tener permiso para conectar las cuentas y tiendas que agregues a KOVO.'],
        ['Acceso', 'El acceso se activa en línea cuando la pasarela de pagos confirma tu suscripción y se mantiene mientras esta esté vigente.'],
        ['Precio y renovación', 'Ves el precio y el periodo antes de pagar. La suscripción se renueva automáticamente al final de cada periodo hasta que la canceles. Los cobros se procesan a través de Whop.'],
        ['Cancelación', 'Puedes cancelar cuando quieras. La cancelación detiene los cobros siguientes y conservas el acceso hasta el final del periodo ya pagado.'],
        ['Reembolsos', <>Se rigen por nuestra <Link to="/reembolsos">política de reembolsos</Link>.</>],
        ['Los datos y los resultados', 'KOVO muestra información a partir de lo que entregan las plataformas conectadas. Puede haber retrasos o diferencias con esas plataformas, y no garantizamos ventas ni resultados comerciales.'],
        ['Plataformas que conectas', 'KOVO lee datos de Pancake, Dropi, Shopify y Meta con el permiso que tú le das. Debes cumplir los términos de cada plataforma. Si una de ellas cambia, limita o suspende su servicio o su acceso, algunas funciones de KOVO pueden dejar de operar.'],
        ['Datos de tus compradores', <>Tú eres responsable de esos datos y de tener la autorización para tratarlos. KOVO los trata por cuenta tuya y solo para prestarte el servicio: no los vende ni los mezcla con los de otras tiendas. El detalle está en la <Link to="/privacy">política de privacidad</Link>.</>],
        ['Conservación y borrado', <>Si cancelas o termina tu prueba, a los 30 días borramos lo importado de tus integraciones, después de avisarte por correo con al menos 7 días de anticipación. Lo que escribiste tú en KOVO se conserva mientras tu cuenta exista. Puedes pedir que los borremos escribiendo a {mail}; lo hacemos en un máximo de 15 días hábiles, salvo lo que la ley nos obligue a conservar.</>],
        ['Sin afiliación', 'KOVO es un servicio independiente. No está afiliado, patrocinado ni avalado por Pancake, Dropi, Shopify, Meta ni WhatsApp.'],
        ['Registro de uso', 'Guardamos la fecha en que aceptas estos términos, la activación de tu acceso, tus días de uso y la dirección IP, para dar soporte, proteger la cuenta y acreditar la prestación del servicio ante la pasarela de pagos o tu banco en caso de revisión o disputa.'],
        ['Contacto', <>Para cualquier duda escribe a {mail}.</>],
      ]}
    />
  );
}

export function RefundsPage() {
  return (
    <LegalPage
      title="Política de reembolsos"
      sections={[
        ['Primer pago', <>Si KOVO no es para ti, puedes pedir el reembolso de tu primer pago dentro de los 7 días siguientes al cobro escribiendo a {mail} desde el correo de tu cuenta.</>],
        ['Renovaciones', 'Las renovaciones no se reembolsan. Puedes cancelar antes de la fecha de renovación para que no se haga el siguiente cobro.'],
        ['Cobros duplicados o fallas', 'Devolvemos los cobros duplicados o hechos por error, y el periodo pagado si una falla nuestra te impide usar KOVO y no la resolvemos.'],
        ['Cómo se devuelve', 'El dinero vuelve al mismo medio de pago, a través de Whop. El tiempo en que lo ves reflejado depende de tu banco.'],
        ['Tus derechos', 'Esta política no limita los derechos que te reconozca la ley de protección al consumidor de tu país.'],
      ]}
    />
  );
}
