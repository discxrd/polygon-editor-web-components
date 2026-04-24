export const MIN_VERTICES = 3;
export const MAX_VERTICES = 7;
export const MAX_GENERATION_ATTEMPTS = 260;

export const DRAG_TOLERANCE = 2;
export const KEYBOARD_MOVE_STEP = 14;
export const KEYBOARD_MOVE_FAST_STEP = 42;
export const KEYBOARD_MOVE_DELTAS = Object.freeze({
	arrowup: { dx: 0, dy: -1 },
	arrowright: { dx: 1, dy: 0 },
	arrowdown: { dx: 0, dy: 1 },
	arrowleft: { dx: -1, dy: 0 },
});

export const GENERATION_ANIMATION_MS = 280;
export const MIN_GENERATION_RADIUS = 24;
export const POLYGON_CENTER_PADDING = 18;

export const RESIZE_SEARCH_STEP = 18;
export const RESIZE_SEARCH_RINGS = 22;
export const RESIZE_SCALE_FACTORS = [
	1, 0.92, 0.84, 0.76, 0.68, 0.58, 0.48, 0.38,
];
export const RESIZE_COMPACT_CELL_FILL = 0.58;

export const CONTROL_PANEL_SAFE_GAP = 16;
export const MIN_CANVAS_WIDTH = 320;
export const MIN_CANVAS_HEIGHT = 340;
export const CANVAS_GRID_START = 24;
export const CANVAS_GRID_STEP = 32;

export const TOAST_VISIBLE_MS = 2600;
export const SCENE_VERSION = 1;

export const PALETTE = [
	"#f97316",
	"#22c55e",
	"#06b6d4",
	"#3b82f6",
	"#a855f7",
	"#ec4899",
	"#eab308",
	"#14b8a6",
	"#ef4444",
];
