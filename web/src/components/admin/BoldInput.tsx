import { useEffect, useRef } from "react";
import { BOLD_HINT, boldParts } from "@/lib/rich-text";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function toHtml(md: string): string {
  return boldParts(md)
    .map((p) => (p.bold ? `<b>${esc(p.text)}</b>` : esc(p.text)))
    .join("");
}

function isBoldEl(el: HTMLElement): boolean {
  if (el.tagName === "B" || el.tagName === "STRONG") return true;
  const w = el.style?.fontWeight;
  return w === "bold" || (!!w && Number(w) >= 600);
}

/** Reads the field back as text with **bold** marks (spaces kept outside the marks). */
function toMd(node: Node, inBold = false): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/ /g, " ").replace(/\*\*/g, "");
  if (!(node instanceof HTMLElement)) return "";
  if (node.tagName === "BR") return "";
  const bold = !inBold && isBoldEl(node);
  const inner = Array.from(node.childNodes)
    .map((c) => toMd(c, inBold || bold))
    .join("");
  if (!bold) return inner;
  const lead = inner.match(/^\s*/)?.[0] ?? "";
  const trail = inner.match(/\s*$/)?.[0] ?? "";
  const core = inner.slice(lead.length, inner.length - trail.length);
  return core ? `${lead}**${core}**${trail}` : inner;
}

/**
 * Single-line admin text field where selected words can be made bold with Ctrl+B (Cmd+B on Mac) and show bold right
 * here, like in Word. The value is kept as text with **bold** marks, which the website renders bold.
 */
export function BoldInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || value === last.current) return;
    last.current = value;
    el.innerHTML = toHtml(value);
  }, [value]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const md = toMd(el).replace(/\*\*\*\*/g, "");
    if (!md && el.innerHTML) el.innerHTML = ""; // keeps the placeholder visible once emptied
    last.current = md;
    onChange(md);
  };

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      title={BOLD_HINT}
      data-placeholder={placeholder}
      onInput={emit}
      onBlur={emit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
        if ((e.ctrlKey || e.metaKey) && ["i", "u"].includes(e.key.toLowerCase())) e.preventDefault();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
          e.preventDefault();
          document.execCommand("bold");
          emit();
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain").replace(/\s*\n\s*/g, " ");
        document.execCommand("insertText", false, text);
      }}
      className="min-h-11 whitespace-pre-wrap break-words rounded-lg border border-border bg-muted px-3 py-3 text-sm leading-5 font-normal text-foreground focus:outline-none empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)] [&_b]:font-extrabold [&_strong]:font-extrabold"
    />
  );
}
