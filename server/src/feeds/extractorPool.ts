import { Worker } from "node:worker_threads";
import type { WorkerExtractionResult } from "./extractorParser.js";
import type { LeadTaskItem, PreparedLead, ReaderHtmlTaskItem } from "./extractorWorker.js";
import { parseFeedBody, type ParsedFeed } from "./feedParser.js";

export type { LeadTaskItem, PreparedLead, ReaderHtmlTaskItem } from "./extractorWorker.js";

type TaskPayload =
  | { type: "extract"; html: string; url: string; itemTitle?: string | null; contentSnippet?: string | null }
  | { type: "parseFeed"; body: string }
  | { type: "prepareLeads"; items: LeadTaskItem[] }
  | { type: "cleanReaderHtml"; items: ReaderHtmlTaskItem[] };

interface QueuedTask<T = unknown> {
  id: number;
  payload: TaskPayload;
  sizeChars: number;
  terminateOnAbort: boolean;
  cancelled: boolean;
  signal?: AbortSignal;
  resolve: (result: T) => void;
  reject: (error: Error) => void;
  abortListener?: () => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  current: QueuedTask | null;
  timer: NodeJS.Timeout | null;
  tasksProcessed: number;
}

interface WorkerResponse {
  id: number;
  result?: unknown;
  error?: string;
}

const PARSE_TIMEOUT_MS = 15_000;
const WORKER_MAX_OLD_SPACE_MB = 256;
const MAX_QUEUE_TASKS = 256;
const MAX_QUEUE_CHARS = 32 * 1024 * 1024;

function payloadSizeChars(payload: TaskPayload): number {
  switch (payload.type) {
    case "extract": return payload.html.length;
    case "parseFeed": return payload.body.length;
    case "prepareLeads": return payload.items.reduce((sum, item) => sum + (item.contentHtml?.length ?? 0) + (item.fullContentHtml?.length ?? 0) + (item.contentSnippet?.length ?? 0), 0);
    case "cleanReaderHtml": return payload.items.reduce((sum, item) => sum + item.html.length, 0);
  }
}

function readWorkerCount(): number {
  const raw = process.env.EXTRACTOR_WORKERS;
  if (raw === undefined) return 2;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 4) return 2;
  return parsed;
}

function readMaxTasksPerWorker(): number {
  const raw = process.env.EXTRACTOR_WORKER_MAX_TASKS;
  if (raw === undefined) return 250;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 10_000) return 250;
  return parsed;
}

function createWorker(): Worker {
  const isTs = import.meta.url.endsWith(".ts");
  const url = new URL(isTs ? "./extractorWorker.ts" : "./extractorWorker.js", import.meta.url);
  const resourceLimits = { maxOldGenerationSizeMb: WORKER_MAX_OLD_SPACE_MB };
  const worker = isTs
    ? new Worker(url, { execArgv: ["--import", "tsx"], resourceLimits })
    : new Worker(url, { resourceLimits });
  worker.unref();
  return worker;
}

class ExtractorWorkerPool {
  private slots: WorkerSlot[] = [];
  private queue: QueuedTask[] = [];
  private queuedChars = 0;
  private terminating = 0;
  private nextId = 1;
  private stopped = false;

  private ensureCapacity(): void {
    const target = readWorkerCount();
    while (
      !this.stopped &&
      this.slots.length + this.terminating < target &&
      this.slots.length < this.queue.length + this.activeCount()
    ) {
      this.slots.push(this.spawnSlot());
    }
  }

  private activeCount(): number {
    return this.slots.filter(slot => slot.busy).length;
  }

  private spawnSlot(): WorkerSlot {
    const worker = createWorker();
    const slot: WorkerSlot = { worker, busy: false, current: null, timer: null, tasksProcessed: 0 };

    worker.on("message", (msg: WorkerResponse) => {
      const task = slot.current;
      if (!task || task.id !== msg.id) return;
      this.finishSlot(slot);
      slot.tasksProcessed++;
      // Recycle workers periodically so long-lived JSDOM heaps return memory to the OS.
      if (slot.tasksProcessed >= readMaxTasksPerWorker()) {
        this.dropSlot(slot);
      }
      if (!task.cancelled) {
        if (msg.error) task.reject(new Error(msg.error));
        else if (msg.result) task.resolve(msg.result);
        else task.reject(new Error("worker_empty_response"));
      }
      this.pump();
    });

    const handleFailure = (reason: Error) => {
      const task = slot.current;
      this.dropSlot(slot);
      if (task && !task.cancelled) task.reject(reason);
      this.pump();
    };

    worker.on("error", err => handleFailure(err instanceof Error ? err : new Error(String(err))));
    worker.on("exit", code => {
      if (this.slots.includes(slot)) {
        handleFailure(new Error(`extractor_worker_exited_${code}`));
      }
    });

    return slot;
  }

  private finishSlot(slot: WorkerSlot): void {
    if (slot.timer) { clearTimeout(slot.timer); slot.timer = null; }
    const task = slot.current;
    if (task?.signal && task.abortListener) {
      task.signal.removeEventListener("abort", task.abortListener);
    }
    slot.current = null;
    slot.busy = false;
    slot.worker.unref();
  }

  private dropSlot(slot: WorkerSlot): void {
    if (slot.timer) { clearTimeout(slot.timer); slot.timer = null; }
    const task = slot.current;
    if (task?.signal && task.abortListener) {
      task.signal.removeEventListener("abort", task.abortListener);
    }
    slot.current = null;
    slot.busy = false;
    const before = this.slots.length;
    this.slots = this.slots.filter(entry => entry !== slot);
    if (this.slots.length === before) return;
    this.terminating++;
    void slot.worker.terminate().catch(() => {}).finally(() => {
      this.terminating--;
      if (!this.stopped) this.pump();
    });
  }

  run<T>(payload: TaskPayload, signal?: AbortSignal, options: { terminateOnAbort?: boolean } = {}): Promise<T> {
    if (this.stopped) return Promise.reject(new DOMException("Extractor pool stopped", "AbortError"));
    if (signal?.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
    const sizeChars = payloadSizeChars(payload);
    if (this.queue.length >= MAX_QUEUE_TASKS || (this.queue.length > 0 && this.queuedChars + sizeChars > MAX_QUEUE_CHARS)) {
      return Promise.reject(new Error("extractor_queue_full"));
    }

    const terminateOnAbort = options.terminateOnAbort ?? true;
    return new Promise((resolve, reject) => {
      const task: QueuedTask<T> = { id: this.nextId++, payload, sizeChars, terminateOnAbort, cancelled: false, signal, resolve, reject };
      if (signal) {
        task.abortListener = () => {
          task.cancelled = true;
          const idx = this.queue.indexOf(task as QueuedTask);
          if (idx !== -1) {
            this.queue.splice(idx, 1);
            this.queuedChars = Math.max(0, this.queuedChars - task.sizeChars);
            reject(signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
            return;
          }
          const runningSlot = this.slots.find(s => s.current === task);
          if (runningSlot) {
            if (task.terminateOnAbort) {
              // Terminate a busy worker on timeout/shutdown so runaway DOM parsing cannot stall later tasks.
              this.dropSlot(runningSlot);
              this.pump();
            }
            reject(signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
          }
        };
        signal.addEventListener("abort", task.abortListener, { once: true });
      }
      this.queue.push(task as QueuedTask);
      this.queuedChars += sizeChars;
      this.pump();
    });
  }

  private pump(): void {
    if (this.stopped || this.queue.length === 0) return;
    this.ensureCapacity();
    for (const slot of this.slots) {
      if (slot.busy) continue;
      const task = this.queue.shift();
      if (!task) break;
      this.queuedChars = Math.max(0, this.queuedChars - task.sizeChars);
      slot.busy = true;
      slot.current = task;
      slot.worker.ref();
      slot.timer = setTimeout(() => {
        if (slot.current !== task) return;
        this.dropSlot(slot);
        if (!task.cancelled) task.reject(new DOMException("Worker parse deadline exceeded", "TimeoutError"));
        this.pump();
      }, PARSE_TIMEOUT_MS);
      slot.worker.postMessage({ id: task.id, ...task.payload });
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.queuedChars = 0;
    for (const task of this.queue.splice(0)) {
      if (task.signal && task.abortListener) task.signal.removeEventListener("abort", task.abortListener);
      if (!task.cancelled) task.reject(new DOMException("Extractor pool stopped", "AbortError"));
    }
    const closing = this.slots.splice(0);
    await Promise.all(closing.map(async slot => {
      if (slot.timer) clearTimeout(slot.timer);
      const task = slot.current;
      if (task?.signal && task.abortListener) task.signal.removeEventListener("abort", task.abortListener);
      if (task && !task.cancelled) task.reject(new DOMException("Extractor pool stopped", "AbortError"));
      await slot.worker.terminate().catch(() => {});
    }));
  }
}

let pool: ExtractorWorkerPool | undefined;
let permanentlyStopped = false;

function getPool(): ExtractorWorkerPool {
  if (permanentlyStopped) {
    throw new DOMException("Extractor pool stopped", "AbortError");
  }
  pool ??= new ExtractorWorkerPool();
  return pool;
}

export function parseArticleInWorker(
  html: string,
  url: string,
  signal?: AbortSignal,
  meta?: { title?: string | null; contentSnippet?: string | null },
): Promise<WorkerExtractionResult> {
  try {
    return getPool().run<WorkerExtractionResult>(
      { type: "extract", html, url, itemTitle: meta?.title, contentSnippet: meta?.contentSnippet },
      signal,
    );
  } catch (error) {
    return Promise.reject(error);
  }
}

const WORKER_FEED_PARSE_THRESHOLD_CHARS = 32_768;

export function parseFeedInWorker(body: string, signal?: AbortSignal): Promise<ParsedFeed> {
  try {
    return getPool().run<ParsedFeed>({ type: "parseFeed", body }, signal);
  } catch (error) {
    return Promise.reject(error);
  }
}

/** Offloads large feed payloads to the worker pool while avoiding worker-spawn overhead for tiny feeds. */
export function parseFeedBodyAdaptive(body: string, signal?: AbortSignal): Promise<ParsedFeed> {
  if (body.length < WORKER_FEED_PARSE_THRESHOLD_CHARS) {
    return parseFeedBody(body);
  }
  return parseFeedInWorker(body, signal);
}

export function prepareLeadsInWorker(items: LeadTaskItem[], signal?: AbortSignal): Promise<PreparedLead[]> {
  if (items.length === 0) return Promise.resolve([]);
  try {
    return getPool().run<PreparedLead[]>({ type: "prepareLeads", items }, signal);
  } catch (error) {
    return Promise.reject(error);
  }
}

export function cleanReaderHtmlInWorker(items: ReaderHtmlTaskItem[], signal?: AbortSignal): Promise<string[]> {
  if (items.length === 0) return Promise.resolve([]);
  try {
    // Client disconnects drop queued tasks immediately without terminating a healthy worker mid-parse.
    return getPool().run<string[]>({ type: "cleanReaderHtml", items }, signal, { terminateOnAbort: false });
  } catch (error) {
    return Promise.reject(error);
  }
}

export async function stopExtractorPool(options: { permanent?: boolean } = {}): Promise<void> {
  if (options.permanent) permanentlyStopped = true;
  if (!pool) return;
  const active = pool;
  pool = undefined;
  await active.stop();
}
