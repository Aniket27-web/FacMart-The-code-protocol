export class BackgroundJobQueue {
  private pending = 0;

  enqueue(label: string, task: () => void | Promise<void>): void {
    this.pending += 1;
    queueMicrotask(async () => {
      try {
        await task();
      } catch (err) {
        console.error(`[job:${label}] failed:`, err);
      } finally {
        this.pending -= 1;
      }
    });
  }

  getPendingCount(): number {
    return this.pending;
  }
}
