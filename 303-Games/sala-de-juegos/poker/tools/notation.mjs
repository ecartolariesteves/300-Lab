// Notación de rangos de póker compartida por los generadores de tablas.
// "22+", "77-TT", "A2s+", "K9s+", "ATo+", "KQo", "A5s-A2s"; ":0.5" = frecuencia.
const R = 'AKQJT98765432';
const idx = (c) => R.indexOf(c);

// Expande un token como "A2s+" o "77-TT" a la lista de manos de 169
export function expand(token) {
  const t = token.trim();
  if (!t) return [];
  let m;
  if ((m = t.match(/^([AKQJT2-9])\1\+$/))) { const out = []; for (let i = idx(m[1]); i >= 0; i--) out.push(R[i] + R[i]); return out; }
  if ((m = t.match(/^([AKQJT2-9])\1-([AKQJT2-9])\2$/))) {
    const [a, b] = [idx(m[1]), idx(m[2])].sort((x, y) => x - y); const out = [];
    for (let i = a; i <= b; i++) out.push(R[i] + R[i]); return out;
  }
  if ((m = t.match(/^([AKQJT2-9])\1$/))) return [t];
  if ((m = t.match(/^([AKQJT2-9])([AKQJT2-9])([so])\+$/))) {
    const hi = idx(m[1]), lo = idx(m[2]), out = [];
    for (let j = lo; j > hi; j--) out.push(m[1] + R[j] + m[3]); return out;
  }
  if ((m = t.match(/^([AKQJT2-9])([AKQJT2-9])([so])-([AKQJT2-9])([AKQJT2-9])\3$/))) {
    if (m[1] !== m[4]) throw new Error('Rango no soportado: ' + t);
    const [a, b] = [idx(m[2]), idx(m[5])].sort((x, y) => x - y), out = [];
    for (let j = a; j <= b; j++) out.push(m[1] + R[j] + m[3]); return out;
  }
  if ((m = t.match(/^([AKQJT2-9])([AKQJT2-9])([so])$/))) {
    if (idx(m[1]) >= idx(m[2])) throw new Error('Orden de cartas incorrecto: ' + t);
    return [t];
  }
  throw new Error('No entiendo el token: ' + t);
}

// "A2s+, KTs:0.5" → { A2s: 1, …, KTs: 0.5 }. Si una mano se repite, gana la última.
export function parse(str) {
  const out = {};
  for (const raw of str.split(',')) {
    if (!raw.trim()) continue;
    const [tok, f] = raw.split(':');
    const v = f === undefined ? 1 : Number(f);
    for (const h of expand(tok)) out[h] = v;
  }
  return out;
}

