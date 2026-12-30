/**
 * Adding to one of Obsidian's own functions, for what it has no event for, and taking it back. When another plugin has
 * wrapped the same function since, ours cannot be lifted out from under it: it then only passes the call on.
 */
type Fn = (this: unknown, ...args: never[]) => unknown;
type Any = (this: unknown, ...args: unknown[]) => unknown;

/** Put `make(before)` in the place of `on[name]`. Nothing happens when there is no such function. */
export function wrap(on: object | null | undefined, name: string, make: (before: Any) => Fn): () => void {
  const at = on as Record<string, unknown> | null | undefined, before = at?.[name];
  if (!at || typeof before !== 'function') return () => {};
  const own = Object.hasOwn(at, name), ours = make(before as Any) as Any;
  let live = true;
  const mine: Any = function (...args) { return (live ? ours : (before as Any)).apply(this, args); };
  at[name] = mine;
  return () => {
    live = false;
    if (at[name] !== mine) return;
    if (own) at[name] = before; else delete at[name];
  };
}

const told = new Set<string>();
/** Do something of ours. If it fails, Obsidian goes on as if it had not been there, and the console says so once. */
export function safely(what: string, f: () => void): void {
  try { f(); } catch (e) { if (!told.has(what)) { told.add(what); console.error(`Canvas Tools (${what}):`, e); } }
}

/** Do `f` after `on[name]`, with its object, arguments and result. */
export function after(on: object | null | undefined, name: string, f: (self: never, args: never, result: never) => void): () => void {
  return wrap(on, name, (before) => function (this: unknown, ...args: unknown[]) {
    const result = before.apply(this, args);
    safely(name, () => f(this as never, args as never, result as never));
    return result;
  } as unknown as Fn);
}

/** The object in the chain of prototypes that has this function itself. */
export function owner(of: object, name: string): object | null {
  for (let p: object | null = Object.getPrototypeOf(of) as object | null; p; p = Object.getPrototypeOf(p) as object | null) if (Object.hasOwn(p, name)) return p;
  return null;
}
