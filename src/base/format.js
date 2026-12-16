/** Iniciais para o avatar: "Pedro Lucas Silva" → "PS". */
export function initials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Formatadores guardados: criar um a cada número (toLocaleString com opções)
// pesava nos gráficos, que formatam centenas de rótulos por desenho.
const formatos = new Map();
/** Número no padrão brasileiro, com até `casas` decimais (e no mínimo `minimo`). */
export function num(v, casas = 1, minimo = 0) {
  const chave = `${casas}/${minimo}`;
  let f = formatos.get(chave);
  if (!f) formatos.set(chave, (f = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: minimo, maximumFractionDigits: casas })));
  return f.format(v);
}
