// 数の書き方。大きな数は 10ⁿ の形（G などの接頭辞は使わない）、数字は Plex Mono、単位は Plex Sans。

// 10ⁿ の形の仮数と指数。仮数は小数 digits 桁（既定は有効数字 4 桁）
export function sciParts(v: number, digits = 3): { mantissa: string; exponent: number } {
  let exponent = Math.floor(Math.log10(v));
  let mantissa = (v / 10 ** exponent).toFixed(digits);
  if (+mantissa >= 10) {
    exponent += 1;
    mantissa = (v / 10 ** exponent).toFixed(digits);
  }
  return { mantissa, exponent };
}

export const comma = (v: number): string => Math.round(v).toLocaleString('en-US');

// 大きな整数を、濃く出す上の桁（3 桁以上）と薄く出す残りの桁に分ける
export function digitSplit(v: number): [string, string] {
  const groups = comma(v).split(',');
  let k = 1;
  let digits = groups[0]?.length ?? 0;
  while (digits < 3 && k < groups.length) digits += groups[k++]?.length ?? 0;
  const rest = groups.slice(k);
  return [groups.slice(0, k).join(','), rest.length ? `,${rest.join(',')}` : ''];
}

// 割合（%）: 1 % 以上は小数 1 桁、1 % 未満は小数 2 桁、0.01 % 未満は「<0.01」
export const pctText = (p: number): string => (p >= 1 ? p.toFixed(1) : p >= 0.01 ? p.toFixed(2) : '<0.01');

export const monthDay = (d: Date): string => `${d.getMonth() + 1}/${d.getDate()}`;

export const escapeHtml = (t: string): string =>
  t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

// HTML: 仮数・×10・指数は同じ太さ
export function sciHtml(v: number): string {
  const { mantissa, exponent } = sciParts(v);
  return `${mantissa}<span class="tx">×10</span><sup>${exponent}</sup>`;
}

// SVG の目盛り: 仮数は意味のある桁だけ（5×10⁹、1.5×10⁹）
export function sciSvg(v: number): string {
  const { mantissa, exponent } = sciParts(v);
  return `${+mantissa}×10<tspan dy="-.42em" font-size=".74em">${exponent}</tspan>`;
}

export function digitHtml(v: number): string {
  const [hi, lo] = digitSplit(v);
  return lo ? `${hi}<span class="lo">${lo}</span>` : hi;
}
