import { setIcon } from "obsidian";

export type PopoverItem =
	| {
			label: string;
			/** Lucide icon name (Obsidian's icon set) */
			icon?: string;
			checked?: boolean;
			disabled?: boolean;
			/** Destructive action, shown in the error color */
			danger?: boolean;
			onClick: () => void;
	  }
	| { heading: string }
	| "separator";

let openPopover: { el: HTMLElement; close: () => void } | null = null;

/** Close whichever popover is open (at most one at a time). */
export function closePopover(): void {
	openPopover?.close();
}

/**
 * Small floating menu anchored to `anchor` (instead of Obsidian's Menu, which is a
 * full-width bottom sheet on phones). Opens below the anchor, or above when there
 * isn't room; closes on outside tap, scroll, resize, Escape or choosing an item.
 */
export function showPopover(anchor: HTMLElement, items: PopoverItem[]): void {
	const reopenSame = openPopover && anchor.hasClass("ln-popover-anchor-open");
	closePopover();
	if (reopenSame) return; // tapping the button again toggles it shut

	const doc = anchor.ownerDocument;
	const win = doc.defaultView ?? window;
	const el = doc.body.createDiv({ cls: "ln-popover", attr: { role: "menu" } });

	for (const item of items) {
		if (item === "separator") {
			el.createDiv({ cls: "ln-popover-sep" });
			continue;
		}
		if ("heading" in item) {
			el.createDiv({ cls: "ln-popover-heading", text: item.heading });
			continue;
		}
		const row = el.createEl("button", {
			cls: `ln-popover-item${item.checked ? " is-checked" : ""}${item.danger ? " is-danger" : ""}`,
			attr: { role: "menuitem", type: "button" },
		});
		const iconEl = row.createSpan({ cls: "ln-popover-icon" });
		if (item.icon) setIcon(iconEl, item.icon);
		row.createSpan({ cls: "ln-popover-label", text: item.label });
		if (item.checked) setIcon(row.createSpan({ cls: "ln-popover-check" }), "check");
		if (item.disabled) {
			row.disabled = true;
		} else {
			row.addEventListener("click", (evt) => {
				evt.stopPropagation();
				close();
				item.onClick();
			});
		}
	}

	// Position: right-aligned to the anchor, below it, flipped above / clamped to the viewport.
	const margin = 8;
	const a = anchor.getBoundingClientRect();
	const vw = win.innerWidth;
	const vh = win.innerHeight;
	const w = el.offsetWidth;
	const h = el.offsetHeight;
	let left = a.right - w;
	left = Math.max(margin, Math.min(left, vw - w - margin));
	let top = a.bottom + 4;
	if (top + h > vh - margin && a.top - 4 - h >= margin) {
		top = a.top - 4 - h;
		el.addClass("ln-popover-above");
	}
	top = Math.max(margin, Math.min(top, vh - h - margin));
	el.style.left = `${left}px`;
	el.style.top = `${top}px`;
	anchor.addClass("ln-popover-anchor-open");

	const onOutside = (evt: Event) => {
		const t = evt.target as Node;
		if (el.contains(t)) return;
		// A tap on the same button is handled by its own click (toggle), so let it through.
		if (anchor.contains(t)) return;
		close();
	};
	const onKey = (evt: KeyboardEvent) => {
		if (evt.key === "Escape") close();
	};
	const onScroll = (evt: Event) => {
		if (!el.contains(evt.target as Node)) close();
	};

	function close(): void {
		el.remove();
		anchor.removeClass("ln-popover-anchor-open");
		doc.removeEventListener("pointerdown", onOutside, true);
		doc.removeEventListener("keydown", onKey, true);
		doc.removeEventListener("scroll", onScroll, true);
		win.removeEventListener("resize", close);
		if (openPopover?.el === el) openPopover = null;
	}

	// Defer so the tap that opened the popover doesn't immediately close it.
	win.setTimeout(() => {
		doc.addEventListener("pointerdown", onOutside, true);
		doc.addEventListener("keydown", onKey, true);
		doc.addEventListener("scroll", onScroll, true);
		win.addEventListener("resize", close);
	}, 0);

	openPopover = { el, close };
}
