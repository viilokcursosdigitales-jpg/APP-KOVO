/** Reduce el logo que sube la persona a un PNG pequeño (máximo 320 px de lado) para guardarlo con el ADN. */
export function achicarLogo(file: File, lado = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, lado / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const png = c.toDataURL('image/png');
      if (png.length > 200000) reject(new Error('Ese logo pesa demasiado. Sube una versión más sencilla.'));
      else resolve(png);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No pude abrir esa imagen. Usa PNG, JPG o WEBP.'));
    };
    img.src = url;
  });
}
