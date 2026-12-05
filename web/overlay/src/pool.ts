/** Basit nesne havuzu: çöp toplayıcı takılmalarını önlemek için nesneler yeniden kullanılır (şartname §10). */
export class Pool<T> {
  private readonly free: T[] = [];
  created = 0;
  constructor(
    private readonly make: () => T,
    private readonly reset?: (t: T) => void,
  ) {}
  get(): T {
    const t = this.free.pop();
    if (t !== undefined) return t;
    this.created++;
    return this.make();
  }
  release(t: T): void {
    this.reset?.(t);
    this.free.push(t);
  }
  get available(): number {
    return this.free.length;
  }
}
