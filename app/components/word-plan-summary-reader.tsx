"use client";

import { useEffect, useRef, useState } from "react";
import { correctWordNumberingCss } from "../lib/word-numbering-css";
import { readWordLineGrid, applyWordLineGrid } from "../lib/word-line-grid";

// Keep document CSS and counters in their own document. The app's Tailwind
// reset must not suppress list markers or override Word paragraph styles.
const PREVIEW_SHELL = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; script-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
</head><body><div id="word-styles"></div><main id="word-pages" aria-label="Word 文档正文"></main></body></html>`;

const READER_STYLE = `
html { background: #eef1f7; }
body { margin: 0; font-family: "Songti SC", "SimSun", serif; }
.word-document-wrapper { background: #eef1f7; padding: 16px; padding-bottom: 0; }
.word-document-wrapper > section.word-document {
  flex: none; margin-bottom: 16px; overflow: visible;
  box-shadow: 0 3px 18px rgba(34, 46, 78, .12);
}
`;

export default function WordPlanSummaryReader({ document: summary }: { document: { key: string } }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!ready) return;
    let active = true;
    let resize: ResizeObserver | undefined;
    const controller = new AbortController();
    const frame = frameRef.current;
    const preview = frame?.contentDocument;
    const pages = preview?.getElementById("word-pages");
    const styles = preview?.getElementById("word-styles");
    setLoading(true);
    setError("");

    async function load() {
      if (!frame || !preview || !pages || !styles) throw new Error("preview unavailable");
      pages.replaceChildren();
      styles.replaceChildren();
      const response = await fetch(`/api/plan-summary?key=${encodeURIComponent(summary.key)}`, {
        signal: controller.signal, credentials: "same-origin",
      });
      if (!response.ok) throw new Error("document unavailable");
      const bytes = await response.arrayBuffer();
      const [{ renderAsync }, grid] = await Promise.all([import("docx-preview"), readWordLineGrid(bytes)]);
      if (!active) return;
      const renderedPages = preview.createElement("div");
      const renderedStyles = preview.createElement("div");
      await renderAsync(bytes, renderedPages, renderedStyles, {
        className: "word-document", inWrapper: true,
        ignoreWidth: false, ignoreHeight: false, ignoreFonts: false,
        breakPages: true, ignoreLastRenderedPageBreak: false,
        renderHeaders: true, renderFooters: true,
        renderFootnotes: true, renderEndnotes: true,
        renderAltChunks: false, useBase64URL: true,
      });
      if (!active) return;
      if (!renderedPages.querySelector("section.word-document")) throw new Error("empty document");
      for (const style of renderedStyles.querySelectorAll("style")) {
        style.textContent = correctWordNumberingCss(style.textContent || "");
      }
      // If a Word-specific Chinese serif font is absent on this computer,
      // retain its name first and provide matching local serif fallbacks.
      for (const element of renderedPages.querySelectorAll<HTMLElement>("[style]")) {
        if (/宋|明體|明体|Song|SimSun|Ming/i.test(element.style.fontFamily)) {
          element.style.fontFamily += ', "Songti SC", "SimSun", serif';
        }
      }
      // Allow safe links and internal bookmarks, with no navigation of the app.
      for (const link of renderedPages.querySelectorAll("a")) {
        const href = link.getAttribute("href") || "";
        if (href.startsWith("#")) continue;
        if (/^https?:\/\//i.test(href)) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        } else link.removeAttribute("href");
      }
      const readerStyle = preview.createElement("style");
      readerStyle.textContent = READER_STYLE;
      styles.replaceChildren(...renderedStyles.childNodes, readerStyle);
      pages.replaceChildren(...renderedPages.childNodes);
      await preview.fonts.ready;
      if (!active) return;
      applyWordLineGrid(pages, grid);
      // Fit narrow desktop windows without rewriting the original page width,
      // text size, table geometry or indentation. Never enlarge above 100%.
      const wrapper = pages.querySelector<HTMLElement>(".word-document-wrapper");
      const fit = () => {
        if (!wrapper || !preview.documentElement.clientWidth) return;
        const width = Math.max(...Array.from(pages.querySelectorAll<HTMLElement>("section.word-document"), (page) => page.offsetWidth));
        wrapper.style.setProperty("zoom", String(Math.min(1, preview.documentElement.clientWidth / (width + 32))));
      };
      fit();
      resize = new ResizeObserver(fit);
      resize.observe(frame);
      setLoading(false);
    }

    void load().catch(() => {
      if (active) {
        setLoading(false);
        setError("Word 文档暂时无法显示，请重试或下载原文件查看。");
      }
    });
    return () => {
      active = false;
      controller.abort();
      resize?.disconnect();
    };
  }, [summary.key, ready]);

  return (
    <div className="word-plan-summary" aria-busy={loading}>
      <iframe
        ref={frameRef}
        title="总计划总结 Word 文档预览"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={PREVIEW_SHELL}
        onLoad={() => setReady(true)}
        style={{ visibility: loading || error ? "hidden" : "visible" }}
      />
      {(loading || error) && (
        <div className={`plan-summary-reader-state${error ? " error" : ""}`} role={error ? "alert" : "status"}>
          {error || "正在加载 Word 文档排版…"}
        </div>
      )}
    </div>
  );
}
