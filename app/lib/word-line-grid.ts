import JSZip from "jszip";

const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

// Word's Chinese line grid is absent from docx-preview's layout model. Read
// only this extra layout information; the renderer still owns all content.
export async function readWordLineGrid(bytes: ArrayBuffer) {
  const zip = await JSZip.loadAsync(bytes);
  const source = await zip.file("word/document.xml")?.async("string");
  if (!source) return null;
  const xml = new DOMParser().parseFromString(source, "application/xml");
  const sections = xml.getElementsByTagNameNS(WORD_NS, "sectPr");
  // Multiple sections have separate grids; don't guess their paragraph mapping.
  if (sections.length !== 1) return null;
  const grid = sections[0].getElementsByTagNameNS(WORD_NS, "docGrid")[0];
  if (!grid || !["lines", "linesAndChars"].includes(grid.getAttributeNS(WORD_NS, "type") || "")) return null;
  const pitch = Number(grid.getAttributeNS(WORD_NS, "linePitch")) / 15;
  if (!Number.isFinite(pitch) || pitch <= 0) return null;
  const body = xml.getElementsByTagNameNS(WORD_NS, "body")[0];
  const paragraphs = Array.from(body.getElementsByTagNameNS(WORD_NS, "p"));
  return {
    pitch,
    paragraphs: paragraphs.map((p) => {
      const properties = Array.from(p.children).find((child) => child.localName === "pPr");
      const snap = properties?.getElementsByTagNameNS(WORD_NS, "snapToGrid")[0]?.getAttributeNS(WORD_NS, "val");
      const markSize = properties?.getElementsByTagNameNS(WORD_NS, "sz")[0]?.getAttributeNS(WORD_NS, "val");
      const markFonts = properties?.getElementsByTagNameNS(WORD_NS, "rFonts")[0];
      return {
        text: Array.from(p.getElementsByTagNameNS(WORD_NS, "t")).map((t) => t.textContent || "").join(""),
        snap: !["0", "false", "off"].includes(snap || ""),
        markSize: markSize ? Number(markSize) * 2 / 3 : null,
        markFont: markFonts?.getAttributeNS(WORD_NS, "eastAsia") || markFonts?.getAttributeNS(WORD_NS, "ascii") || null,
      };
    }),
  };
}

export function applyWordLineGrid(pages: HTMLElement, grid: Awaited<ReturnType<typeof readWordLineGrid>>) {
  if (!grid) return;
  const paragraphs = Array.from(pages.querySelectorAll<HTMLElement>("section > article p"));
  // Page-break splitting and text boxes can alter paragraph counts. Apply a
  // supplement only when source and rendered paragraphs match exactly.
  if (paragraphs.length !== grid.paragraphs.length || paragraphs.some((p, index) => p.textContent !== grid.paragraphs[index].text)) return;
  for (let index = 0; index < paragraphs.length; index++) {
    const p = paragraphs[index];
    const source = grid.paragraphs[index];
    if (source.markSize && !p.style.fontSize) p.style.fontSize = `${source.markSize}px`;
    if (source.markFont && !p.style.fontFamily) {
      p.style.fontFamily = source.markFont;
      if (/宋|明體|明体|Song|SimSun|Ming/i.test(source.markFont)) p.style.fontFamily += ', "Songti SC", "SimSun", serif';
    }
    if (!source.snap || p.style.lineHeight) continue;
    const spans = Array.from(p.querySelectorAll("span"));
    const view = p.ownerDocument.defaultView!;
    const largest = spans.sort((a, b) => Number.parseFloat(view.getComputedStyle(b).fontSize) - Number.parseFloat(view.getComputedStyle(a).fontSize))[0] || p;
    const font = view.getComputedStyle(largest);
    const probe = p.ownerDocument.createElement("span");
    probe.textContent = "\u200b";
    probe.style.fontFamily = font.fontFamily;
    probe.style.fontSize = !spans.length && source.markSize ? `${source.markSize}px` : font.fontSize;
    probe.style.fontWeight = font.fontWeight;
    probe.style.lineHeight = "normal";
    p.appendChild(probe);
    // A full text span may cover many lines. Measure one glyph's font box.
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    if (height) p.style.lineHeight = `${Math.ceil(height / grid.pitch) * grid.pitch}px`;
  }
}
