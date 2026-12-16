export type Move = "up" | "down" | "top" | "bottom";

/** Target index for moving item `from` in a list of `length` items. */
export function moveTarget(from: number, length: number, move: Move): number {
	switch (move) {
		case "up":
			return Math.max(0, from - 1);
		case "down":
			return Math.min(length - 1, from + 1);
		case "top":
			return 0;
		case "bottom":
			return length - 1;
	}
}

/** Return a new array with the item at `from` moved to `to`. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
	const out = [...items];
	const [item] = out.splice(from, 1);
	if (item === undefined) return items;
	out.splice(to, 0, item);
	return out;
}

/** Where an item that was at `index` ends up after moving `from` → `to`. */
export function remapIndex(index: number, from: number, to: number): number {
	if (index === from) return to;
	if (from < index && index <= to) return index - 1;
	if (to <= index && index < from) return index + 1;
	return index;
}
