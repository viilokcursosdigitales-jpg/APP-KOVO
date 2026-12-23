/** El estado de WhatsApp tal como se descarga: 1080×1920, la foto entera y el texto en un recuadro blanco. */
export const ANCHO = 1080;
export const ALTO = 1920;

/** Parte el texto en renglones que quepan; respeta los saltos de línea que escriba la persona. */
export function partirTexto(texto: string, cabe: (renglon: string) => boolean): string[] {
  const out: string[] = [];
  for (const parrafo of texto.split('\n')) {
    let renglon = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = renglon ? `${renglon} ${palabra}` : palabra;
      if (renglon && !cabe(prueba)) {
        out.push(renglon);
        renglon = palabra;
      } else renglon = prueba;
    }
    if (renglon) out.push(renglon);
  }
  return out;
}

const cargar = (url: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('No se pudo abrir la imagen'));
    i.src = url;
  });

export async function pintarEstado(canvas: HTMLCanvasElement, url: string, texto: string): Promise<void> {
  const img = url ? await cargar(url) : null;
  canvas.width = ANCHO;
  canvas.height = ALTO;
  const c = canvas.getContext('2d');
  if (!c) return;
  c.fillStyle = '#11151f';
  c.fillRect(0, 0, ANCHO, ALTO);
  if (img) {
    const dibujar = (escala: number) => c.drawImage(img, (ANCHO - img.width * escala) / 2, (ALTO - img.height * escala) / 2, img.width * escala, img.height * escala);
    // Detrás, la misma foto desenfocada para que no queden franjas negras.
    c.filter = 'blur(40px) brightness(0.6)';
    dibujar(Math.max(ANCHO / img.width, ALTO / img.height) * 1.1);
    c.filter = 'none';
    dibujar(Math.min(ANCHO / img.width, ALTO / img.height));
  }
  c.font = "60px 'Times New Roman', Times, serif";
  const renglones = partirTexto(texto, (r) => c.measureText(r).width <= ANCHO - 180);
  if (!renglones.length) return;
  const alto = 78;
  const caja = Math.min(ANCHO - 100, Math.max(...renglones.map((r) => c.measureText(r).width)) + 72);
  const total = renglones.length * alto + 48;
  const y = Math.min(ALTO * 0.62, ALTO - total - 220);
  c.fillStyle = '#fff';
  c.fillRect((ANCHO - caja) / 2, y, caja, total);
  c.fillStyle = '#111';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  renglones.forEach((r, i) => c.fillText(r, ANCHO / 2, y + 24 + alto * i + alto / 2, ANCHO - 140));
}

/** Las fotos del celular pesan de más: se reducen antes de subirlas. */
export async function reducirFoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await cargar(url);
    const escala = Math.min(1, 1920 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala);
    c.height = Math.round(img.height * escala);
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}
