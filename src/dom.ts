// 画面の各部で共有する DOM の道具

export function must<E extends Element>(sel: string, root: ParentNode = document): E {
  const el = root.querySelector<E>(sel);
  if (!el) throw new Error(`${sel} が無い`);
  return el;
}

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
