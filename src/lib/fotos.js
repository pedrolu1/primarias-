// Fotos do checklist: a câmera do celular gera arquivos de 3 a 8 MB; aqui a
// foto é reduzida (lado maior até 1600 px, JPEG) para caber num documento do
// Firestore e subir rápido mesmo com sinal fraco. A legenda (forno, lado,
// primária, data e hora) vai gravada na própria imagem, como evidência.
export async function comprimirFoto(arquivo, { legenda = '', maxLado = 1600, limite = 600_000 } = {}) {
  const img = await carregar(arquivo);
  const larg = img.width || img.naturalWidth;
  const alt = img.height || img.naturalHeight;
  let lado = maxLado;
  let q = 0.78;
  let resultado = null;
  // uma tela só para todas as tentativas, liberada no fim: no celular com pouca
  // memória, várias telas de 1600 px ao mesmo tempo pesam
  const tela = document.createElement('canvas');
  try {
    for (let tentativa = 0; tentativa < 10; tentativa++) {
      const esc = Math.min(1, lado / Math.max(larg, alt));
      const w = Math.round(larg * esc);
      const h = Math.round(alt * esc);
      tela.width = w;
      tela.height = h;
      const ctx = tela.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      if (legenda) carimbar(ctx, w, h, legenda);
      const dataUrl = tela.toDataURL('image/jpeg', q);
      resultado = { dataUrl, largura: w, altura: h, bytes: Math.round(dataUrl.length * 0.75) };
      if (dataUrl.length <= limite) break;
      if (q > 0.5) q -= 0.1;
      else lado = Math.round(lado * 0.8);
    }
  } finally {
    img.close?.();
    tela.width = 0;
    tela.height = 0;
  }
  return resultado;
}

async function carregar(arquivo) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
    } catch {
      /* navegador antigo: cai para <img> */
    }
  }
  return new Promise((ok, falha) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      ok(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      falha(err);
    };
    img.src = url;
  });
}

function carimbar(ctx, w, h, texto) {
  const tam = Math.max(14, Math.round(w / 45));
  ctx.font = `600 ${tam}px Barlow, Arial, sans-serif`;
  const pad = Math.round(tam * 0.5);
  const larg = ctx.measureText(texto).width + pad * 2;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(0, h - tam - pad * 2, larg, tam + pad * 2);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, pad, h - (tam + pad * 2) / 2);
}

/** Bytes de uma imagem em data URL ("data:image/jpeg;base64,..."). */
export function bytesDoDataUrl(url) {
  const bin = atob(String(url).slice(String(url).indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Foto do checklist pronta para a planilha de checklist: JPEG com o lado
 * maior até 1200 px (do tamanho das fotos que a equipe já cola lá), para cada
 * aba de forno, com 8 fotos, não deixar o arquivo mais pesado que precisa.
 * A legenda já está gravada na imagem.
 */
export async function fotoParaPlanilha(dataUrl, { maxLado = 1200, qualidade = 0.72 } = {}) {
  const original = bytesDoDataUrl(dataUrl);
  try {
    const tipo = /^data:([^;,]+)/.exec(dataUrl)?.[1] || 'image/jpeg';
    const img = await carregar(new Blob([original], { type: tipo }));
    const larg = img.width || img.naturalWidth;
    const alt = img.height || img.naturalHeight;
    const esc = Math.min(1, maxLado / Math.max(larg, alt));
    const tela = document.createElement('canvas');
    tela.width = Math.round(larg * esc);
    tela.height = Math.round(alt * esc);
    tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
    img.close?.();
    const blob = await new Promise((ok) => tela.toBlob(ok, 'image/jpeg', qualidade));
    tela.width = 0;
    if (!blob) return original;
    const menor = new Uint8Array(await blob.arrayBuffer());
    return menor.length < original.length ? menor : original;
  } catch {
    return original;
  }
}
