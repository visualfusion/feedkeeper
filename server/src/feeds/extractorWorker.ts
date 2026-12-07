import { parentPort } from "node:worker_threads";
import { articleText } from "./articleContent.js";
import { cleanReaderHtml, LEAD_VERSION, leadText } from "./contentNoise.js";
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

export interface ReaderHtmlTaskItem {
  html: string;
  title?: string | null;
  author?: string | null;
  url?: string | null;
}

export type WorkerRequest =
  | { type: "extract"; id: number; html: string; url: string; itemTitle?: string | null; contentSnippet?: string | null }
  | { type: "parseFeed"; id: number; body: string }
  | { type: "prepareLeads"; id: number; items: LeadTaskItem[] }
  | { type: "cleanReaderHtml"; id: number; items: ReaderHtmlTaskItem[] };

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
    } else if (task.type === "cleanReaderHtml") {
      const result = task.items.map((item) => cleanReaderHtml(item.html, item.title, {}, item.author, item.url));
      parentPort?.postMessage({ id: task.id, result });
    } else {
      const result = parseArticleHtml(task.html, task.url);
      if (result.status === "ok") {
        result.article.plainTextLength = articleText(result.article.contentHtml).length;
        result.article.preparedLead = {
          contentLead: leadText({
            html: result.article.contentHtml,
            snippet: task.contentSnippet,
            title: task.itemTitle ?? result.article.title,
          }),
          leadVersion: LEAD_VERSION,
          isEmptyGallery: isEmptyGallery({
            link: task.url,
            content_snippet: task.contentSnippet,
            full_content_html: result.article.contentHtml,
          }),
        };
      }
      parentPort?.postMessage({ id: task.id, result });
    }
  } catch (error) {
    parentPort?.postMessage({ id: task.id, error: error instanceof Error ? error.message : "worker_parse_failed" });
  }
});
