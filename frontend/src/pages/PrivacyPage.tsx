export default function PrivacyPage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        background: '#f8fafc',
        color: '#0f172a',
        padding: '40px 16px',
      }}
    >
      <article
        style={{
          maxWidth: 860,
          margin: '0 auto',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 16,
          padding: '28px 24px',
          boxSizing: 'border-box',
          lineHeight: 1.65,
        }}
      >
        <header style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <img
            src="/favicon.png"
            alt="KOVO"
            width={34}
            height={34}
            style={{ borderRadius: 8, objectFit: 'cover' }}
          />
          <div>
            <h1 style={{ margin: 0, fontSize: 26 }}>Política de Privacidad</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#475569' }}>KOVO</p>
          </div>
        </header>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Qué datos recopila KOVO</h2>
          <p style={{ margin: 0 }}>
            KOVO recopila los datos necesarios para operar la plataforma: nombre, correo, teléfono y, si la subes,
            foto del usuario, datos de la tienda Shopify conectada, y datos operativos de comercio como pedidos, productos e
            inventario.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Cómo se usan los datos</h2>
          <p style={{ margin: 0 }}>
            Los datos se usan exclusivamente para mostrar información y funcionalidades dentro del panel de
            KOVO, permitir análisis y apoyar la gestión diaria de la tienda. KOVO no vende los datos a terceros.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Registro de uso y dirección IP</h2>
          <p style={{ margin: 0 }}>
            KOVO registra la fecha en que aceptas los términos, los días y las sesiones en que usas la plataforma y la
            dirección IP desde la que entras. Se usa para dar soporte, proteger la cuenta y acreditar la prestación del
            servicio: en caso de revisión o disputa de un pago, este registro puede entregarse a la pasarela de pagos o
            al banco.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Correos que envía KOVO</h2>
          <p style={{ margin: 0 }}>
            Al crear tu cuenta, KOVO te envía correos sobre ella, como la bienvenida o el cambio de contraseña. Solo te
            envía novedades, consejos y ofertas si marcas la casilla de consentimiento. Puedes retirar ese permiso cuando
            quieras desde el enlace de baja de esos correos o pidiéndolo a KOVO.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Integración con Shopify</h2>
          <p style={{ margin: 0 }}>
            KOVO se integra con Shopify mediante OAuth para acceder a datos autorizados de la tienda y
            sincronizar información relevante para la operación del panel.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Integración con Meta</h2>
          <p style={{ margin: 0 }}>
            KOVO puede conectarse con Meta para la gestión de anuncios y visualización de métricas de campañas
            publicitarias dentro de la plataforma.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Integración con Pancake</h2>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li><b>Conversaciones:</b> nombre y teléfono del comprador, canal, fechas, número de mensajes, etiquetas y el anuncio del que llegó.</li>
            <li><b>Mensajes:</b> KOVO los lee de forma automática para detectar en qué etapa va la venta (por ejemplo, si se envió un precio o un link de pago). Guarda la etapa, las fechas y los conteos, no el texto de los mensajes.</li>
            <li><b>Pedidos:</b> nombre y teléfono del comprador, valor, estado, fechas y número de guía.</li>
            <li><b>CRM:</b> estado, canal y etiquetas de cada prospecto.</li>
            <li>KOVO no le escribe mensajes a tus compradores. En Pancake solo puede poner o quitar etiquetas de etapa y adelantar el estado de un prospecto, si tú activas esas funciones.</li>
          </ul>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Integración con Dropi</h2>
          <p style={{ margin: 0 }}>
            Autorizas la conexión desde tu propia cuenta de Dropi: KOVO no te pide tu contraseña de Dropi. KOVO solo lee tus pedidos: nombre y teléfono del comprador, ciudad, valor, forma de pago, productos, estado, transportadora y número de guía. No crea ni modifica pedidos.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Datos de tus compradores</h2>
          <p style={{ margin: 0 }}>
            La tienda es la responsable de los datos personales de sus compradores y debe contar con su autorización para tratarlos, conforme a la Ley 1581 de 2012 en Colombia o la norma que aplique en su país. KOVO actúa como encargado: trata esos datos por cuenta de la tienda y únicamente para prestarle el servicio. No los vende, no los usa para contactar a los compradores ni los mezcla con los de otras tiendas.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Cuánto se guardan y cómo se borran</h2>
          <p style={{ margin: 0 }}>
            Los datos se guardan mientras tu suscripción esté activa. Si cancelas o termina tu prueba, a los 30 días borramos lo importado de tus integraciones (conversaciones, pedidos, métricas y conexiones), después de avisarte por correo con al menos 7 días de anticipación. Lo que escribiste tú en KOVO, como tus costos y gastos, se conserva mientras tu cuenta exista. Puedes desconectar una integración cuando quieras y KOVO deja de leerla: al desconectar Dropi se borran los pedidos importados de Dropi; lo importado de Pancake se conserva hasta que pidas borrarlo. Para eliminar tus datos o tu cuenta escribe a{' '}
            <a href="mailto:shopfypartners@outlook.com">shopfypartners@outlook.com</a> desde el correo de tu cuenta y lo hacemos en un máximo de 15 días hábiles, salvo lo que la ley nos obligue a conservar.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Relación con otras plataformas</h2>
          <p style={{ margin: 0 }}>
            KOVO es un servicio independiente. No está afiliado, patrocinado ni avalado por Pancake, Dropi, Shopify, Meta ni WhatsApp. Sus nombres y marcas pertenecen a sus titulares.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Seguridad de los datos</h2>
          <p style={{ margin: 0 }}>
            KOVO aplica medidas técnicas y organizativas razonables para proteger la confidencialidad e
            integridad de los datos. El acceso está limitado a usuarios autenticados y autorizados.
          </p>
        </section>

        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Contacto</h2>
          <p style={{ margin: 0 }}>
            Para consultas sobre privacidad o tratamiento de datos, escribe a{' '}
            <a href="mailto:shopfypartners@outlook.com">shopfypartners@outlook.com</a>.
          </p>
        </section>

        <footer style={{ borderTop: '1px solid #e2e8f0', paddingTop: 14, fontSize: 13, color: '#475569' }}>
          Fecha de última actualización: 17 de diciembre de 2026
        </footer>
      </article>
    </main>
  );
}
