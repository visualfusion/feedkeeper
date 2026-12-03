import { parentPort } from "node:worker_threads";
import { LEAD_VERSION, leadText } from "./contentNoise.js";
import { parseArticleHtml } from "./extractorParser.js";
import { parseFeedBody } from "./feedParser.js";
import { isEmptyGallery } from "./galleryContent.js";

export interface LeadTaskItem {
  title?: string | null;
  link?: string | null;
  contentSnippet?: string | null;
  contentHtml?: string | null;
  fullContentHtml?: string | null;
}

export interface PreparedLead {
  contentLead: string;
  leadVersion: number;
  isEmptyGallery: boolean;
}

export type WorkerRequest =
  | { type: "extract"; id: number; html: string; url: string }
  | { type: "parseFeed"; id: number; body: string }
  | { type: "prepareLeads"; id: number; items: LeadTaskItem[] };

function prepareLeads(items: LeadTaskItem[]): PreparedLead[] {
  return items.map((item) => ({
    contentLead: leadText({
      html: item.fullContentHtml || item.contentHtml,
      snippet: item.contentSnippet,
      title: item.title,
    }),
    leadVersion: LEAD_VERSION,
    isEmptyGallery: isEmptyGallery({
      link: item.link,
      content_snippet: item.contentSnippet,
      content_html: item.contentHtml,
      full_content_html: item.fullContentHtml,
    }),
  }));
}

parentPort?.on("message", async (task: WorkerRequest) => {
  try {
    if (task.type === "parseFeed") {
      const result = await parseFeedBody(task.body);
      parentPort?.postMessage({ id: task.id, result });
    } else if (task.type === "prepareLeads") {
      const result = prepareLeads(task.items);
      parentPort?.postMessage({ id: task.id, result });
    } else {
      const result = parseArticleHtml(task.html, task.url);
      parentPort?.postMessage({ id: task.id, result });
    }
  } catch (error) {
    parentPort?.postMessage({ id: task.id, error: error instanceof Error ? error.message : "worker_parse_failed" });
  }
});
