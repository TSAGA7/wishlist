import { getPhotoBlob } from "@/database/wishlist-db";
import type { Checklist, ChecklistItem } from "@/types/wishlist";

const PAGE_W = 595;
const PAGE_H = 842;
const SCALE = 2;

/**
 * A one-page-or-more travel-journal sheet: lilac paper, the list title,
 * a thin progress line, and the items. Drawn with the app font, then wrapped as PDF.
 */
export async function shareChecklistPdf(list: Checklist, items: ChecklistItem[]): Promise<void> {
  await document.fonts.ready;
  const pages = await drawPages(list, items);
  const blob = pdfFromJpegs(pages);
  const file = new File([blob], fileName(list.title), { type: "application/pdf" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: list.title });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
}

function fileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Чек-лист";
  return `${clean}.pdf`;
}

async function drawPages(list: Checklist, items: ChecklistItem[]): Promise<Uint8Array[]> {
  const cover = await loadCover(list.coverImage);
  const sorted = [...items].sort((a, b) => a.order - b.order);
  const done = sorted.filter((item) => item.done).length;
  const percent = sorted.length ? Math.round((done / sorted.length) * 100) : 0;
  const pages: Uint8Array[] = [];
  let canvas = pageCanvas();
  let ctx = canvas.getContext("2d")!;
  let y = paintHeader(ctx, list.title, done, sorted.length, percent, cover);

  for (const item of sorted) {
    const block = measureItem(ctx, item);
    if (y + block > PAGE_H - 46) {
      paintFooter(ctx);
      pages.push(await jpeg(canvas));
      canvas = pageCanvas();
      ctx = canvas.getContext("2d")!;
      y = paintPaper(ctx) + 28;
    }
    y = paintItem(ctx, item, y);
  }
  paintFooter(ctx);
  pages.push(await jpeg(canvas));
  return pages;
}

function pageCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * SCALE;
  canvas.height = PAGE_H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  paintPaper(ctx);
  return canvas;
}

function paintPaper(ctx: CanvasRenderingContext2D): number {
  ctx.fillStyle = "#f6f3fb";
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  const glow = ctx.createLinearGradient(0, 0, PAGE_W, 180);
  glow.addColorStop(0, "rgba(196, 181, 253, 0.45)");
  glow.addColorStop(1, "rgba(246, 243, 251, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PAGE_W, 180);
  return 36;
}

function paintHeader(
  ctx: CanvasRenderingContext2D,
  title: string,
  done: number,
  total: number,
  percent: number,
  cover: HTMLImageElement | null,
): number {
  let y = 36;
  if (cover) {
    roundImage(ctx, cover, 36, y, PAGE_W - 72, 168, 16);
    y += 184;
  }
  ctx.fillStyle = "#171a22";
  ctx.font = "650 26px Onest, sans-serif";
  const lines = wrap(ctx, title, PAGE_W - 72);
  for (const line of lines.slice(0, 3)) {
    ctx.fillText(line, 36, y + 26);
    y += 32;
  }
  y += 8;
  ctx.font = "600 13px Onest, sans-serif";
  ctx.fillStyle = "#171a22";
  ctx.fillText(`${done} из ${total}`, 36, y + 14);
  ctx.fillStyle = "#5c6578";
  ctx.textAlign = "right";
  ctx.fillText(`${percent}%`, PAGE_W - 36, y + 14);
  ctx.textAlign = "left";
  y += 26;
  roundRect(ctx, 36, y, PAGE_W - 72, 5, 3);
  ctx.fillStyle = "rgba(109, 77, 255, 0.14)";
  ctx.fill();
  roundRect(ctx, 36, y, Math.max(5, ((PAGE_W - 72) * percent) / 100), 5, 3);
  ctx.fillStyle = "#2fbe78";
  ctx.fill();
  return y + 28;
}

function measureItem(ctx: CanvasRenderingContext2D, item: ChecklistItem): number {
  ctx.font = "600 14px Onest, sans-serif";
  const titleLines = wrap(ctx, item.text, PAGE_W - 92);
  const noteLines = item.note ? wrap(ctx, item.note, PAGE_W - 92).slice(0, 2) : [];
  return 16 + titleLines.length * 18 + noteLines.length * 15;
}

function paintItem(ctx: CanvasRenderingContext2D, item: ChecklistItem, y: number): number {
  ctx.beginPath();
  ctx.arc(48, y + 10, 7, 0, Math.PI * 2);
  if (item.done) {
    ctx.fillStyle = "#2fbe78";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(44.5, 10 + y);
    ctx.lineTo(47.2, 13 + y);
    ctx.lineTo(52, 7.2 + y);
    ctx.stroke();
  } else {
    ctx.strokeStyle = "rgba(92, 101, 120, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.font = "600 14px Onest, sans-serif";
  ctx.fillStyle = "#171a22";
  const titleLines = wrap(ctx, item.text, PAGE_W - 92);
  let textY = y + 15;
  for (const line of titleLines) {
    ctx.fillText(line, 68, textY);
    if (item.done) {
      const width = ctx.measureText(line).width;
      ctx.strokeStyle = "rgba(23, 26, 34, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(68, textY - 4);
      ctx.lineTo(68 + width, textY - 4);
      ctx.stroke();
    }
    textY += 18;
  }
  if (item.note) {
    ctx.font = "500 12px Onest, sans-serif";
    ctx.fillStyle = "#5c6578";
    for (const line of wrap(ctx, item.note, PAGE_W - 92).slice(0, 2)) {
      ctx.fillText(line, 68, textY);
      textY += 15;
    }
  }
  return textY + 8;
}

function paintFooter(ctx: CanvasRenderingContext2D) {
  ctx.font = "600 11px Onest, sans-serif";
  ctx.fillStyle = "#8b93a7";
  ctx.fillText("Wishlist", 36, PAGE_H - 28);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function roundImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number, r: number) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  const scale = Math.max(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

async function loadCover(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null;
  try {
    const url = src.startsWith("idb:") ? await blobUrl(src) : src;
    if (!url) return null;
    const image = await loadImage(url);
    if (src.startsWith("idb:")) URL.revokeObjectURL(url);
    return image;
  } catch {
    return null;
  }
}

async function blobUrl(ref: string): Promise<string | null> {
  const blob = await getPhotoBlob(ref);
  return blob ? URL.createObjectURL(blob) : null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (src.startsWith("http")) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = src;
  });
}

function jpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("jpeg"));
          return;
        }
        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
      },
      "image/jpeg",
      0.92,
    );
  });
}

function pdfFromJpegs(images: Uint8Array[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  let size = 0;
  const push = (chunk: Uint8Array | string) => {
    const bytes = typeof chunk === "string" ? enc.encode(chunk) : chunk;
    parts.push(bytes);
    size += bytes.length;
  };
  const offsets: number[] = [];
  const obj = (body: Uint8Array | string) => {
    offsets.push(size);
    push(body);
  };
  push("%PDF-1.4\n");
  const count = images.length;
  obj("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  const kids = images.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
  obj(`2 0 obj\n<< /Type /Pages /Count ${count} /Kids [${kids}] >>\nendobj\n`);
  images.forEach((image, index) => {
    const pageId = 3 + index * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const content = `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /Im${index} Do Q`;
    obj(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /XObject << /Im${index} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    obj(`${contentId} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    obj(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${PAGE_W * SCALE} /Height ${PAGE_H * SCALE} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`,
    );
    push(image);
    push("\nendstream\nendobj\n");
  });
  const xref = size;
  const total = 2 + count * 3;
  let xrefBody = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xrefBody += `${String(offset).padStart(10, "0")} 00000 n \n`;
  push(xrefBody);
  push(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(size);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return new Blob([out], { type: "application/pdf" });
}
