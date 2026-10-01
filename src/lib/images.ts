import { db } from "./db";

/** Réduit une photo (max 1280 px, JPEG) et la renvoie en data URL. */
export async function compressImage(file: File, max = 1280, quality = 0.8): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponible");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/jpeg", quality);
}

/** Enregistre une photo et renvoie le jeton à insérer dans le texte d'une carte. */
export async function storeImage(file: File): Promise<string> {
  const id = await db.images.add({ data: await compressImage(file) } as never);
  return `[[img:${id}]]`;
}
