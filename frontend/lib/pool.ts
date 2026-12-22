export type Outcome<T, R> = { item: T; value: R } | { item: T; error: string };

/** Run a task for every item, a few at a time. One failure does not stop the others. */
export async function runAll<T, R>(items: T[], task: (item: T) => Promise<R>, limit = 4): Promise<Outcome<T, R>[]> {
  const outcomes: Outcome<T, R>[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      try { outcomes[index] = { item, value: await task(item) }; }
      catch (exc) { outcomes[index] = { item, error: exc instanceof Error ? exc.message : "The request failed." }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return outcomes;
}
