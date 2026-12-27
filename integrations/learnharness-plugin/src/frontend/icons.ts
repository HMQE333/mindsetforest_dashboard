/** Simple line icons in the style of the app's own set (24 px grid, 2 px round strokes). */
const line = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const icons = {
	companion: line('<path d="M12 21v-7"/><path d="M12 14c-4.5 0-7-2.500-7-6.500V6h1.500C10 6 12 8.500 12 12"/><path d="M12 11c0-4 2.200-7 6.500-7H20v1.500C20 9.800 17 12 12 12"/>'),
	board: line('<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21l4-4 4 4"/><path d="M7 13c2-6 4 2 6-2s2-2 4-2"/>'),
	play: line('<path d="M7 4.500v15l12-7.500z" fill="currentColor"/>'),
	pause: line('<path d="M8 5v14M16 5v14" stroke-width="3.500"/>'),
	replay: line('<path d="M3 12a9 9 0 1 0 3-6.700L3 8"/><path d="M3 3v5h5"/>'),
	expand: line('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
	sharper: line('<path d="M12 3l1.900 5.800a2 2 0 0 0 1.300 1.300L21 12l-5.800 1.900a2 2 0 0 0-1.300 1.300L12 21l-1.900-5.800a2 2 0 0 0-1.300-1.300L3 12l5.800-1.900a2 2 0 0 0 1.300-1.300z"/>'),
	keep: line('<path d="M20 6L9 17l-5-5"/>'),
	close: line('<path d="M18 6L6 18M6 6l12 12"/>'),
	pin: line('<path d="M12 17v5"/><path d="M9 3h6l-1 7 4 3v3H6v-3l4-3z"/>'),
	copy: line('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
	save: line('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>'),
	edit: line('<path d="M17 3a2.800 2.800 0 0 1 4 4L8 20l-5 1 1-5z"/>'),
	add: line('<path d="M12 5v14M5 12h14"/>'),
	trash: line('<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>'),
	history: line('<path d="M3 12a9 9 0 1 0 3-6.700L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
	refresh: line('<path d="M21 12a9 9 0 0 1-15.500 6.200L3 16M3 12A9 9 0 0 1 18.500 5.800L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>'),
	settings: line('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
	alert: line('<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.500v.010"/>'),
	chevron: line('<path d="M9 6l6 6-6 6"/>'),
	next: line('<path d="M5 12h14M13 6l6 6-6 6"/>'),
	box: line('<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
	search: line('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
	mic: line('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
	/** The edge of the panel, pushed out and back. */
	bigger: line('<path d="M21 4v16"/><path d="M16 12H4M9 7l-5 5 5 5"/>'),
	smaller: line('<path d="M21 4v16"/><path d="M4 12h12M11 7l5 5-5 5"/>'),
	undo: line('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
	redo: line('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
	compare: line('<path d="M12 3v18" stroke-dasharray="3 3"/><path d="M3 17c2-8 4-8 6-3M15 14c2-5 4-5 6 3"/>'),
	more: line('<path d="M5 12v.010M12 12v.010M19 12v.010" stroke-width="3"/>'),
	good: line('<path d="M7 11v9H4v-9zM7 11l4-8a2.500 2.500 0 0 1 2.500 2.500V9H19a2 2 0 0 1 2 2.300l-1.200 7A2 2 0 0 1 17.800 20H7"/>'),
	folder: line('<path d="M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>'),
} as const;
export type IconName = keyof typeof icons;

/** What a box looks like in the gallery before (or without) its real picture, by structure word. */
const glyphs: [RegExp, string][] = [
	[/feedback|loop|cycle/, '<path d="M32 14a18 18 0 1 1-13 6"/><path d="M19 11v9h9"/><circle cx="32" cy="50" r="3"/>'],
	[/analogy|mapping|bridge/, '<circle cx="14" cy="18" r="4"/><circle cx="14" cy="46" r="4"/><circle cx="50" cy="18" r="4"/><circle cx="50" cy="46" r="4"/><path d="M20 18h24M20 46h24" stroke-dasharray="3 4"/>'],
	[/network|graph|relation/, '<circle cx="16" cy="18" r="4"/><circle cx="46" cy="14" r="4"/><circle cx="32" cy="36" r="4"/><circle cx="50" cy="48" r="4"/><path d="M20 17l22-2M19 21l10 12M36 38l11 8M44 17L34 33"/>'],
	[/hierarchy|tree|branch/, '<circle cx="32" cy="12" r="4"/><circle cx="16" cy="34" r="4"/><circle cx="48" cy="34" r="4"/><circle cx="48" cy="54" r="4"/><path d="M29 15L18 31M35 15l11 16M48 38v12"/>'],
	[/comparison|contrast|versus|bars|part/, '<path d="M12 52V30M26 52V16M40 52V38M54 52V22" stroke-width="6" stroke-linecap="butt"/>'],
	[/sequence|process|timeline|steps|flow/, '<rect x="6" y="25" width="13" height="14" rx="2"/><rect x="26" y="25" width="13" height="14" rx="2"/><rect x="46" y="25" width="13" height="14" rx="2"/><path d="M19 32h7M39 32h7"/>'],
	[/distribution|probability|random/, '<path d="M6 50c14 0 16-34 26-34s12 34 26 34"/><path d="M6 50h52"/>'],
	[/oscillation|wave|period/, '<path d="M5 32c6-24 12-24 18 0s12 24 18 0 12-24 18 0"/>'],
	[/vector|force|field|geometry/, '<path d="M14 50L46 18M46 18H33M46 18v13"/><path d="M14 50h34" stroke-dasharray="3 4"/>'],
];
export function boxGlyph(shape: readonly string[]): string {
	const words = shape.join(" ").toLowerCase();
	const body = glyphs.find(([pattern]) => pattern.test(words))?.[1] ?? '<path d="M10 10v44h44"/><path d="M12 48c14-2 18-30 40-32"/>';
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
