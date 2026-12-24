import type { Result, Task } from './butterfly.worker'
import { PEOPLE } from './engine'

/** Lives one future for every person in the city, each with that one person held up or kept at home. */
export function findButterfly(url: string, moment: { now: Int32Array; end: Int32Array }, kind: number, progress: (done: Result[]) => void, signal: AbortSignal): Promise<Result[]> {
  const parts = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2))
  return new Promise((resolve, reject) => {
    const results: Result[] = []
    const workers: Worker[] = []
    const stop = () => workers.forEach((w) => w.terminate())
    signal.addEventListener('abort', () => { stop(); reject(new DOMException('Stopped', 'AbortError')) })
    for (let part = 0; part < parts; part++) {
      const w = new Worker(new URL('./butterfly.worker.ts', import.meta.url), { type: 'module' })
      workers.push(w)
      w.onerror = (e) => { stop(); reject(new Error(e.message || 'The search stopped unexpectedly.')) }
      w.onmessage = ({ data }: MessageEvent<Result>) => {
        results.push(data)
        progress(results)
        if (results.length === PEOPLE) { stop(); resolve(results.sort((x, y) => y.lives - x.lives || y.places - x.places)) }
      }
      w.postMessage({ url, ...moment, kind, part, parts } satisfies Task)
    }
  })
}
