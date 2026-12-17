// Phones make WebP pictures by themselves. Only a browser needs help: see webp.web.ts.
export async function canvasToWebp(_canvas: unknown): Promise<string> {
  throw new Error('only for the website');
}
