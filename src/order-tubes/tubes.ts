import { BadRequestException } from '@nestjs/common';

/** Sample tube types the phlebotomist app and admin offer. Free text is refused so the same tube merges. */
export const TUBE_TYPES = ['EDTA', 'SST', 'Fluoride', 'Citrate', 'Heparin', 'Plain', 'Urine container'] as const;
export type TubeType = (typeof TUBE_TYPES)[number];
export type TubeSpec = { tubeType: TubeType; quantity: number };

const MAX_QTY = 10;

/** The canonical spelling of a tube type ("edta" → "EDTA"), or null when it is not one we know. */
export function canonicalTubeType(value: unknown): TubeType | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return TUBE_TYPES.find((t) => t.toLowerCase() === v) ?? null;
}

/** A stored tube list (JSON column) read safely: unknown types and bad counts dropped, same type merged. */
export function readTubes(json: unknown): TubeSpec[] {
  if (!Array.isArray(json)) return [];
  return mergeTubes(
    json.flatMap((t) => {
      const tubeType = canonicalTubeType((t as { tubeType?: unknown })?.tubeType);
      const q = Number((t as { quantity?: unknown })?.quantity ?? 1);
      return tubeType ? [{ tubeType, quantity: Number.isInteger(q) && q >= 1 ? Math.min(q, MAX_QTY) : 1 }] : [];
    }),
  );
}

/** Same tube type once, with the largest count asked for (CBC + HbA1c both need 1 EDTA → 1 EDTA). */
export function mergeTubes(lists: TubeSpec[]): TubeSpec[] {
  const byType = new Map<TubeType, number>();
  for (const t of lists) byType.set(t.tubeType, Math.max(byType.get(t.tubeType) ?? 0, t.quantity));
  return TUBE_TYPES.filter((t) => byType.has(t)).map((tubeType) => ({ tubeType, quantity: byType.get(tubeType)! }));
}

/** Admin input → the list to store. Refuses (400) an unknown tube type or a bad count instead of dropping it. */
export function parseTubesInput(input: unknown): TubeSpec[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new BadRequestException('tubes must be a list');
  if (input.length > TUBE_TYPES.length * 2) throw new BadRequestException('Too many tubes');
  const list = input.map((t) => {
    const tubeType = canonicalTubeType((t as { tubeType?: unknown })?.tubeType);
    if (!tubeType) throw new BadRequestException(`Tube type must be one of: ${TUBE_TYPES.join(', ')}`);
    const q = Number((t as { quantity?: unknown })?.quantity ?? 1);
    if (!Number.isInteger(q) || q < 1 || q > MAX_QTY) throw new BadRequestException(`Tube count must be 1 to ${MAX_QTY}`);
    return { tubeType, quantity: q };
  });
  return mergeTubes(list);
}
