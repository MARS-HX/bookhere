let active;

export function clearPdf() {
  if (!active) return;
  const previous = active;
  active = undefined;
  previous.destroy().catch(() => {});
}

export async function showPdf(canvas, source, pageNumber, onError) {
  clearPdf();
  const { getDocument, GlobalWorkerOptions } = await import('/pdfjs/build/pdf.mjs');
  if (!canvas.isConnected) return;
  GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.mjs';
  const task = getDocument({
    ...(typeof source === 'string' ? { url:source } : { data:new Uint8Array(source) }),
    cMapUrl: '/pdfjs/cmaps/', cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/'
  });
  active = task;
  try {
    const document = await task.promise;
    const page = await document.getPage(pageNumber);
    if (active !== task || !canvas.isConnected) return;
    const original = page.getViewport({ scale: 1 });
    const scale = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const viewport = page.getViewport({ scale: (canvas.parentElement.clientWidth / original.width) * scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
  } catch (error) {
    if (active === task && canvas.isConnected) onError(error);
  }
}
