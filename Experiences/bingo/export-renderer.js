/*
 * Render the same Bingo card DOM/CSS the user sees in the live preview.
 * The export canvas only rasterizes this snapshot; it does not lay out a
 * second, hand-maintained version of each theme.
 */
const OUTPUT_SCALE = 2;
let stylesPromise;
let brandPromise;
const fail=(language,pt,en)=>{throw new Error(language==='pt'?pt:en)};

async function loadAssets(doc,fetchImpl,language) {
  const stylesheet=doc.querySelector('link[href*="/bingo/bingo.css"]')?.href || new URL('/bingo/bingo.css',doc.location.href).href;
  if(!stylesPromise) stylesPromise=(async()=>{
    const response=await fetchImpl(stylesheet,{credentials:'same-origin',cache:'force-cache'});
    if(!response.ok)fail(language,'Não foi possível carregar o estilo da cartela.','Could not load the card styles.');
    return response.text();
  })().catch(error=>{stylesPromise=null;throw error;});
  const brandURL=new URL('/shared/brand-mark.png?v=20261215',doc.location.href).href;
  if(!brandPromise) brandPromise=loadImage(brandURL,doc.defaultView.Image,language)
    .catch(()=>{brandPromise=null;fail(language,'Não foi possível carregar a marca da cartela.','Could not load the card logo.');});
  const [css,brand]=await Promise.all([stylesPromise,brandPromise]);
  // A nested bitmap may be missing from the first SVG paint in Safari.
  // Reserve its original box and paint the decoded PNG at those exact bounds.
  return {css:css.replace(/url\(\s*['"]?[^)]*?brand-mark\.png[^)]*\)/g,'none'),brand};
}

function brandPlacements(stage,width,language) {
  const origin=stage.getBoundingClientRect();
  if(!origin.width||!origin.height)fail(language,'A prévia da cartela está vazia.','The card preview is empty.');
  // WebKit exposes fractional page coordinates after scaling. Snap back
  // to layout units before cropping so resizing never changes a logo pixel.
  const intrinsic=value=>Math.round(value*width/origin.width*64)/64;
  return Array.from(stage.querySelectorAll('.app-brand-icon'),icon=>{
    const rect=icon.getBoundingClientRect();
    const size=icon.ownerDocument.defaultView.getComputedStyle(icon).backgroundSize;
    return {x:intrinsic(rect.left-origin.left),y:intrinsic(rect.top-origin.top),
      width:intrinsic(rect.width),height:intrinsic(rect.height),
      zoom:size.includes('%')?parseFloat(size)/100:1};
  });
}

function paintBrands(ctx,brand,placements,ratio) {
  ctx.save();
  ctx.scale(ratio,ratio);
  for(const {x,y,width,height,zoom} of placements){
    // Match the preview's centered, percentage-width background with auto height.
    const w=width*zoom,h=w*brand.naturalHeight/brand.naturalWidth;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,width,height);
    ctx.clip();
    ctx.drawImage(brand,x+(width-w)/2,y+(height-h)/2,w,h);
    ctx.restore();
  }
  ctx.restore();
}

export function buildBingoSVG(css,bodyHTML,width,height,viewWidth=width,viewHeight=height) {
  const cdata=css.replaceAll(']]>',']]]]><![CDATA[>');
  // WebKit can draw foreignObject at its unscaled CSS size, ignoring the
  // SVG viewBox scale. Use one coordinate space and scale the HTML itself.
  const ratio=width/viewWidth;
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${viewWidth}px;height:${viewHeight}px;transform-origin:0 0;transform:scale(${ratio})"><style type="text/css"><![CDATA[${cdata}]]></style>${bodyHTML}</div></foreignObject></svg>`;
}

export function bingoSVGDataURL(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function bingoOutputDimensions(width,height,scale=OUTPUT_SCALE) {
  return {width:Math.round(width*scale),height:Math.round(height*scale)};
}

function loadImage(url,ImageClass,language) {
  return new Promise((resolve,reject)=>{
    const image=new ImageClass();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(new Error(language==='pt'?'O navegador não conseguiu preparar a imagem da cartela.':'The browser could not prepare the card image.'));
    image.src=url;
    if(image.complete && image.naturalWidth)resolve(image);
  });
}

async function canvasPNG(canvas,canvasScale,language) {
  const dimensions=bingoOutputDimensions(canvasScale.width,canvasScale.height,canvasScale.scale??OUTPUT_SCALE);
  canvas.width=dimensions.width;
  canvas.height=dimensions.height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error(language==='pt'?'O navegador não conseguiu criar a imagem da cartela.':'The browser could not create the card image.');
  ctx.drawImage(canvasScale.image,0,0,dimensions.width,dimensions.height);
  paintBrands(ctx,canvasScale.brand,canvasScale.placements,dimensions.width/canvasScale.width);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error(language==='pt'?'O navegador não conseguiu gerar o PNG.':'The browser could not create the PNG.')),'image/png'));
}

export async function renderBingoPreview(stage,{width,height,language='en',documentRef=globalThis.document,fetchImpl=globalThis.fetch,scale=OUTPUT_SCALE}={}) {
  if(!stage || !Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1)fail(language,'Não foi possível preparar a cartela para exportação.','Could not prepare the card for export.');
  if(!documentRef?.body || !fetchImpl)fail(language,'Não foi possível preparar a cartela neste navegador.','Could not prepare the card in this browser.');
  // Take the snapshot before waiting for assets. A later edit or format change
  // can detach the live stage while the browser is preparing this PNG.
  const placements=brandPlacements(stage,width,language);
  const clone=stage.cloneNode(true);
  clone.querySelectorAll('.bingo-cell').forEach(cell=>{
    // Selection is an editor control. Keep prediction marks, but omit the
    // active editing outline from the shareable artwork.
    cell.removeAttribute('aria-pressed');
    cell.removeAttribute('data-action');
    cell.removeAttribute('data-index');
    cell.removeAttribute('draggable');
  });
  const markup=new documentRef.defaultView.XMLSerializer().serializeToString(clone);
  const {css,brand}=await loadAssets(documentRef,fetchImpl,language);
  const output=bingoOutputDimensions(width,height,scale);
  const svg=buildBingoSVG(css,markup,output.width,output.height,width,height);
  // Keep foreignObject inline so rasterizing the snapshot does not taint the canvas.
  const image=await loadImage(bingoSVGDataURL(svg),documentRef.defaultView.Image,language);
  return canvasPNG(documentRef.createElement('canvas'),{image,width,height,scale,brand,placements},language);
}
