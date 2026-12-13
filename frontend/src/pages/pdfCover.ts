/**
 * Portada de un PDF: su primera página dibujada como imagen.
 * La librería se carga solo cuando hace falta y se dibujan dos a la vez, para no frenar la pantalla.
 */
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

const COVER_WIDTH = 480;
const MAX_AT_ONCE = 2;

const cache = new Map<string, Promise<string>>();
const waiting: (() => void)[] = [];
let running = 0;

async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= MAX_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

async function draw(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: await blob.arrayBuffer() });
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: COVER_WIDTH / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    await page.render({ canvasContext: context, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    await task.destroy();
  }
}

/** `key` cambia cuando cambia el archivo; si falla, se vuelve a intentar la próxima vez. */
export function pdfCover(key: string, load: () => Promise<Blob>): Promise<string> {
  let cover = cache.get(key);
  if (!cover) {
    cover = inTurn(async () => draw(await load()));
    cover.catch(() => cache.delete(key));
    cache.set(key, cover);
  }
  return cover;
}
