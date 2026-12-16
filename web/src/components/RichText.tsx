import { boldParts } from "@/lib/rich-text";

/**
 * Text with admin's **bold** words. `rich` is the marked copy (null = nothing bold → `text` as is). In a heading that is
 * already bold, pass `lightRest` so the words admin did not mark show lighter and the marked ones stand out.
 */
export function RichText({ text, rich, lightRest = false }: { text: string; rich?: string | null | undefined; lightRest?: boolean }) {
  if (!rich) return <>{text}</>;
  return (
    <>
      {boldParts(rich).map((p, i) =>
        p.bold ? (
          <strong key={i} className="font-extrabold">
            {p.text}
          </strong>
        ) : lightRest ? (
          <span key={i} className="font-normal">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
