import type { Picture } from '../catalog'

let renderer: Promise<import('./picture-renderer').PictureRenderer> | null = null

/** A picture of the game as a file the page can show. */
export async function drawnPicture(picture: Picture): Promise<Blob | null> {
  // It comes with three.js, which most visitors with icons don't need.
  renderer ??= import('./picture-renderer').then((x) => new x.PictureRenderer())
  const canvas = (await renderer).draw(picture)
  return canvas && new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
}
