let active;
const renderedPages = new WeakMap();

async function loadPdf(source) {
  const { getDocument, GlobalWorkerOptions } = await import('/pdfjs/build/pdf.mjs');
  GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.mjs';
  return getDocument({
    ...(typeof source === 'string' ? { url:source } : { data:new Uint8Array(source) }),
    cMapUrl:'/pdfjs/cmaps/', cMapPacked:true,
    standardFontDataUrl:'/pdfjs/standard_fonts/', wasmUrl:'/pdfjs/wasm/'
  });
}

export async function pdfPageImage(canvas, pageNumber, getSource) {
  let page = canvas?.isConnected ? renderedPages.get(canvas)?.page : null;
  if (page?.pageNumber !== pageNumber) page = null;
  const temporary = page ? null : await loadPdf(await getSource());
  const output = document.createElement('canvas');
  const context = output.getContext('2d', { alpha:false });
  try {
    page ||= await (await temporary.promise).getPage(pageNumber);
    const original = page.getViewport({ scale:1 });
    const viewport = page.getViewport({ scale:2400 / Math.max(original.width, original.height) });
    output.width = Math.max(1, Math.floor(viewport.width));
    output.height = Math.max(1, Math.floor(viewport.height));
    await page.render({ canvas:output, canvasContext:context, viewport, background:'#ffffff' }).promise;
  } catch {
    throw Error('无法生成当前 PDF 页图像，请重新打开这一页后再试。');
  } finally {
    if (temporary) await temporary.destroy().catch(() => {});
  }
  const pixels = context.getImageData(0, 0, output.width, output.height).data;
  let hasContent = false;
  for (let i = 0; i < pixels.length; i += 4) {
    if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 230) {
      hasContent = true;
      break;
    }
  }
  if (!hasContent) throw Error('当前 PDF 页为空白，没有可发送的页面内容。');
  // Some WebKit ports fall back to PNG. For dense scans, shrink the page
  // before the native bridge's one-million-character message limit.
  let pageCanvas = output;
  try {
    for (const scale of [1, 0.75, 0.5, 0.375]) {
      if (scale !== 1) {
        if (pageCanvas === output) pageCanvas = document.createElement('canvas');
        pageCanvas.width = Math.max(1, Math.floor(output.width * scale));
        pageCanvas.height = Math.max(1, Math.floor(output.height * scale));
        const ctx = pageCanvas.getContext('2d', {alpha:false});
        ctx.drawImage(output, 0, 0, pageCanvas.width, pageCanvas.height);
      }
      for (const quality of [.88, .72, .54]) {
        const image = pageCanvas.toDataURL('image/jpeg', quality);
        const png = image.startsWith('data:image/png;base64,');
        if ((png || image.startsWith('data:image/jpeg;base64,')) && image.length <= 1000000) return image;
        if (png) break;
      }
    }
    throw Error('当前页面图像过大，无法发送。');
  } finally {
    pageCanvas.width = 0;
    if (pageCanvas !== output) output.width = 0;
  }
}

export function clearPdf() {
  if (!active) return;
  const previous = active;
  active = undefined;
  previous.destroy().catch(() => {});
}

export async function showPdf(canvas, source, pageNumber, onError) {
  clearPdf();
  const task = await loadPdf(source);
  if (!canvas.isConnected) {
    await task.destroy().catch(() => {});
    return;
  }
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
    if (active === task && canvas.isConnected) renderedPages.set(canvas, { page });
  } catch (error) {
    if (active === task && canvas.isConnected) onError(error);
  }
}
