import {
	CANVAS_PADDING,
	clampDeltaToCanvas,
	clonePoint,
	clonePolygon,
	clonePolygons,
	getBounds,
	getContrastColor,
	isInsideCanvas,
	pointInPolygon,
	pointsChanged,
	polygonOverlapsAny,
	translatePoints,
} from "./geometry.js";
import {
	CANVAS_GRID_START,
	CANVAS_GRID_STEP,
	CONTROL_PANEL_SAFE_GAP,
	DRAG_TOLERANCE,
	GENERATION_ANIMATION_MS,
	KEYBOARD_MOVE_DELTAS,
	KEYBOARD_MOVE_FAST_STEP,
	KEYBOARD_MOVE_STEP,
	MAX_GENERATION_ATTEMPTS,
	MAX_VERTICES,
	MIN_CANVAS_HEIGHT,
	MIN_CANVAS_WIDTH,
	MIN_GENERATION_RADIUS,
	MIN_VERTICES,
	PALETTE,
	POLYGON_CENTER_PADDING,
	RESIZE_COMPACT_CELL_FILL,
	RESIZE_SCALE_FACTORS,
	RESIZE_SEARCH_RINGS,
	RESIZE_SEARCH_STEP,
	SCENE_VERSION,
	TOAST_VISIBLE_MS,
} from "./app-config.js";
import { createAppTemplate } from "./app-template.js";
import {
	boundsIntersect,
	createPolygonPath,
	createRandomShapeAround,
	getPolygonCenter,
	normalizePointerEvent,
	randomBetween,
	randomInteger,
	scalePointsAround,
} from "./polygon-utils.js";

class PolygonEditorApp extends HTMLElement {
	constructor() {
		super();
		this.polygons = [];
		this.selectedId = null;
		this.undoStack = [];
		this.redoStack = [];
		this.nextPolygonNumber = 1;
		this.dragState = null;
		this.resizeObserver = null;
		this.frameRequest = null;
		this.pendingColorChange = null;

		this.handlePointerDown = this.handlePointerDown.bind(this);
		this.handlePointerMove = this.handlePointerMove.bind(this);
		this.handlePointerUp = this.handlePointerUp.bind(this);
		this.handleKeyDown = this.handleKeyDown.bind(this);
		this.handleResize = this.handleResize.bind(this);
		this.renderCanvas = this.renderCanvas.bind(this);
		this.handleSceneFileChange = this.handleSceneFileChange.bind(this);
	}

	connectedCallback() {
		this.render();
		this.cacheElements();
		this.bindEvents();
		this.resizeObserver = new ResizeObserver(this.handleResize);
		this.resizeObserver.observe(this.canvasWrap);
		this.updateFavicon();
		this.handleResize();
		this.updateUi();
		this.requestRender();
	}

	disconnectedCallback() {
		window.removeEventListener("keydown", this.handleKeyDown);
		window.removeEventListener("resize", this.handleResize);
		this.resizeObserver?.disconnect();

		if (this.frameRequest) {
			cancelAnimationFrame(this.frameRequest);
		}
	}

	render() {
		this.innerHTML = createAppTemplate();
	}

	cacheElements() {
		this.canvas = this.querySelector("canvas");
		this.context = this.canvas.getContext("2d");
		this.canvasWrap = this.querySelector("[data-canvas-wrap]");
		this.controlPanel = this.querySelector("[data-control-panel]");
		this.countElement = this.querySelector("[data-count]");
		this.selectionElement = this.querySelector("[data-selection]");
		this.emptyHint = this.querySelector("[data-empty-hint]");
		this.toast = this.querySelector("[data-toast]");
		this.buttons = {
			generate: this.querySelector('[data-action="generate"]'),
			delete: this.querySelector('[data-action="delete"]'),
			deleteAll: this.querySelector('[data-action="delete-all"]'),
			undo: this.querySelector('[data-action="undo"]'),
			redo: this.querySelector('[data-action="redo"]'),
			export: this.querySelector('[data-action="export"]'),
			import: this.querySelector('[data-action="import"]'),
		};
		this.colorControl = this.querySelector(".color-control");
		this.colorPalette = this.querySelector("[data-color-palette]");
		this.colorDot = this.querySelector("[data-color-dot]");
		this.paletteButtons = [...this.querySelectorAll("[data-palette-color]")];
		this.sceneFileInput = this.querySelector("[data-scene-file]");
	}

	bindEvents() {
		this.buttons.generate.addEventListener("click", () =>
			this.generatePolygon(),
		);
		this.buttons.delete.addEventListener("click", () =>
			this.deleteSelectedPolygon(),
		);
		this.buttons.deleteAll.addEventListener("click", () =>
			this.deleteAllPolygons(),
		);
		this.buttons.undo.addEventListener("click", () => this.undo());
		this.buttons.redo.addEventListener("click", () => this.redo());
		this.buttons.export.addEventListener("click", () => this.exportScene());
		this.buttons.import.addEventListener("click", () =>
			this.sceneFileInput.click(),
		);
		this.paletteButtons.forEach((button) => {
			button.addEventListener("click", () => {
				this.commitSelectedPolygonColor(button.dataset.paletteColor);
			});
		});
		this.sceneFileInput.addEventListener("change", this.handleSceneFileChange);
		this.canvas.addEventListener("pointerdown", this.handlePointerDown);
		this.canvas.addEventListener("pointermove", this.handlePointerMove);
		this.canvas.addEventListener("pointerup", this.handlePointerUp);
		this.canvas.addEventListener("pointercancel", this.handlePointerUp);
		window.addEventListener("keydown", this.handleKeyDown);
		window.addEventListener("resize", this.handleResize);
	}

	handleResize() {
		if (!this.canvasWrap || !this.canvas) {
			return;
		}

		const rect = this.canvasWrap.getBoundingClientRect();
		const nextWidth = Math.max(MIN_CANVAS_WIDTH, Math.floor(rect.width));
		const nextHeight = Math.max(MIN_CANVAS_HEIGHT, Math.floor(rect.height));
		const currentWidth = this.canvas.width || nextWidth;
		const currentHeight = this.canvas.height || nextHeight;

		if (currentWidth === nextWidth && currentHeight === nextHeight) {
			this.requestRender();
			return;
		}

		const scale = Math.min(
			nextWidth / currentWidth,
			nextHeight / currentHeight,
		);
		const previousCanvas = { width: currentWidth, height: currentHeight };
		this.canvas.width = nextWidth;
		this.canvas.height = nextHeight;

		const reflowResult = this.reflowPolygonsAfterResize(
			this.polygons,
			previousCanvas,
			{ width: nextWidth, height: nextHeight },
			scale,
		);
		this.polygons = reflowResult.polygons;

		if (reflowResult.compacted) {
			this.showToast("Полигоны компактно переставлены без удаления.");
		}

		this.requestRender();
	}

	reflowPolygonsAfterResize(
		polygons,
		previousCanvas,
		nextCanvas,
		preferredScale,
	) {
		const placedPolygons = [];

		for (const polygon of polygons) {
			const previousCenter = getPolygonCenter(polygon.points);
			const targetCenter = {
				x: (previousCenter.x / previousCanvas.width) * nextCanvas.width,
				y: (previousCenter.y / previousCanvas.height) * nextCanvas.height,
			};
			const scaleOptions = RESIZE_SCALE_FACTORS.map((factor) =>
				Math.min(preferredScale * factor, 1),
			);
			let placedPoints = null;

			for (const scale of scaleOptions) {
				const candidate = scalePointsAround(
					polygon.points,
					previousCenter,
					targetCenter,
					scale,
				);
				placedPoints = this.findNearestValidPlacement(
					candidate,
					placedPolygons,
					nextCanvas,
				);

				if (placedPoints) {
					break;
				}
			}

			if (placedPoints) {
				placedPolygons.push({ ...polygon, points: placedPoints });
				continue;
			}

			return {
				polygons: this.createCompactReflowLayout(polygons, nextCanvas),
				compacted: true,
			};
		}

		return { polygons: placedPolygons, compacted: false };
	}

	createCompactReflowLayout(polygons, canvasSize) {
		if (polygons.length === 0) {
			return [];
		}

		const contentWidth = Math.max(canvasSize.width - CANVAS_PADDING * 2, 1);
		const contentHeight = Math.max(canvasSize.height - CANVAS_PADDING * 2, 1);
		const columns = Math.max(
			1,
			Math.ceil(Math.sqrt((polygons.length * contentWidth) / contentHeight)),
		);
		const rows = Math.max(1, Math.ceil(polygons.length / columns));
		const cellWidth = contentWidth / columns;
		const cellHeight = contentHeight / rows;

		const placedPolygons = [];

		return polygons.map((polygon, index) => {
			const column = index % columns;
			const row = Math.floor(index / columns);
			const bounds = getBounds(polygon.points);
			const sourceCenter = getPolygonCenter(polygon.points);
			const polygonWidth = Math.max(bounds.maxX - bounds.minX, 1);
			const polygonHeight = Math.max(bounds.maxY - bounds.minY, 1);
			const scale = Math.min(
				1,
				(cellWidth * RESIZE_COMPACT_CELL_FILL) / polygonWidth,
				(cellHeight * RESIZE_COMPACT_CELL_FILL) / polygonHeight,
			);
			const targetCenter = {
				x: CANVAS_PADDING + cellWidth * (column + 0.5),
				y: CANVAS_PADDING + cellHeight * (row + 0.5),
			};

			const gridPoints = scalePointsAround(
				polygon.points,
				sourceCenter,
				targetCenter,
				scale,
			);
			const placedPoints =
				this.findNearestValidPlacement(
					gridPoints,
					placedPolygons,
					canvasSize,
				) ?? gridPoints;
			const placedPolygon = {
				...polygon,
				points: placedPoints,
			};

			placedPolygons.push(placedPolygon);
			return placedPolygon;
		});
	}

	getControlPanelObstacle() {
		if (!this.canvas || !this.controlPanel) {
			return null;
		}

		const canvasRect = this.canvas.getBoundingClientRect();
		const panelRect = this.controlPanel.getBoundingClientRect();
		const scaleX = this.canvas.width / canvasRect.width;
		const scaleY = this.canvas.height / canvasRect.height;

		return {
			minX: Math.max(
				CANVAS_PADDING,
				(panelRect.left - canvasRect.left) * scaleX - CONTROL_PANEL_SAFE_GAP,
			),
			minY: Math.max(
				CANVAS_PADDING,
				(panelRect.top - canvasRect.top) * scaleY - CONTROL_PANEL_SAFE_GAP,
			),
			maxX: Math.min(
				this.canvas.width - CANVAS_PADDING,
				(panelRect.right - canvasRect.left) * scaleX + CONTROL_PANEL_SAFE_GAP,
			),
			maxY: Math.min(
				this.canvas.height - CANVAS_PADDING,
				(panelRect.bottom - canvasRect.top) * scaleY + CONTROL_PANEL_SAFE_GAP,
			),
		};
	}

	isVisibleFromControls(points) {
		const obstacle = this.getControlPanelObstacle();

		if (!obstacle) {
			return true;
		}

		const bounds = getBounds(points);
		return !boundsIntersect(bounds, obstacle);
	}

	findNearestValidPlacement(points, placedPolygons, canvasSize) {
		const baseDelta = clampDeltaToCanvas(
			points,
			0,
			0,
			canvasSize.width,
			canvasSize.height,
		);
		const clampedPoints = translatePoints(points, baseDelta.dx, baseDelta.dy);

		if (
			isInsideCanvas(clampedPoints, canvasSize.width, canvasSize.height) &&
			this.isVisibleFromControls(clampedPoints) &&
			!polygonOverlapsAny(clampedPoints, placedPolygons)
		) {
			return clampedPoints;
		}

		for (let ring = 1; ring <= RESIZE_SEARCH_RINGS; ring += 1) {
			for (let offsetX = -ring; offsetX <= ring; offsetX += 1) {
				for (let offsetY = -ring; offsetY <= ring; offsetY += 1) {
					if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== ring) {
						continue;
					}

					const desiredDx = baseDelta.dx + offsetX * RESIZE_SEARCH_STEP;
					const desiredDy = baseDelta.dy + offsetY * RESIZE_SEARCH_STEP;
					const nextDelta = clampDeltaToCanvas(
						points,
						desiredDx,
						desiredDy,
						canvasSize.width,
						canvasSize.height,
					);
					const candidate = translatePoints(points, nextDelta.dx, nextDelta.dy);

					if (
						isInsideCanvas(candidate, canvasSize.width, canvasSize.height) &&
						this.isVisibleFromControls(candidate) &&
						!polygonOverlapsAny(candidate, placedPolygons)
					) {
						return candidate;
					}
				}
			}
		}

		return null;
	}

	requestRender() {
		if (this.frameRequest) {
			return;
		}

		this.frameRequest = requestAnimationFrame(this.renderCanvas);
	}

	renderCanvas(timestamp = performance.now()) {
		this.frameRequest = null;
		const { width, height } = this.canvas;
		this.context.clearRect(0, 0, width, height);
		this.drawCanvasBackground(width, height);

		this.polygons.forEach((polygon) => this.drawPolygon(polygon, timestamp));

		if (
			this.polygons.some(
				(polygon) =>
					timestamp - polygon.animationStartedAt < GENERATION_ANIMATION_MS,
			)
		) {
			this.requestRender();
		}
	}

	drawCanvasBackground(width, height) {
		this.context.fillStyle = "#f4f7fb";
		this.context.fillRect(0, 0, width, height);

		this.context.save();
		this.context.strokeStyle = "rgba(38, 54, 86, 0.08)";
		this.context.lineWidth = 1;

		for (let x = CANVAS_GRID_START; x < width; x += CANVAS_GRID_STEP) {
			this.context.beginPath();
			this.context.moveTo(x, 0);
			this.context.lineTo(x, height);
			this.context.stroke();
		}

		for (let y = CANVAS_GRID_START; y < height; y += CANVAS_GRID_STEP) {
			this.context.beginPath();
			this.context.moveTo(0, y);
			this.context.lineTo(width, y);
			this.context.stroke();
		}

		this.context.restore();
	}

	drawPolygon(polygon, timestamp) {
		const isSelected = polygon.id === this.selectedId;
		const age = timestamp - polygon.animationStartedAt;
		const animationProgress = Math.min(
			Math.max(age / GENERATION_ANIMATION_MS, 0),
			1,
		);
		const easedProgress = 1 - Math.pow(1 - animationProgress, 3);
		const bounds = getBounds(polygon.points);
		const center = {
			x: (bounds.minX + bounds.maxX) / 2,
			y: (bounds.minY + bounds.maxY) / 2,
		};
		const scale = polygon.animationStartedAt ? 0.78 + easedProgress * 0.22 : 1;
		const alpha = polygon.animationStartedAt ? easedProgress : 1;

		this.context.save();
		this.context.translate(center.x, center.y);
		this.context.scale(scale, scale);
		this.context.translate(-center.x, -center.y);
		this.context.globalAlpha = alpha;

		const path = createPolygonPath(polygon.points);
		const outline = getContrastColor(polygon.color);
		this.context.shadowColor = "rgba(15, 23, 42, 0.18)";
		this.context.shadowBlur = isSelected ? 20 : 12;
		this.context.shadowOffsetY = isSelected ? 10 : 6;
		this.context.fillStyle = polygon.color;
		this.context.fill(path);

		this.context.shadowColor = "transparent";
		this.context.lineJoin = "round";
		this.context.lineCap = "round";
		this.context.strokeStyle = isSelected ? "#ffffff" : outline;
		this.context.lineWidth = isSelected ? 6 : 3;
		this.context.stroke(path);

		if (isSelected) {
			this.context.strokeStyle = "#111827";
			this.context.lineWidth = 2;
			this.context.setLineDash([8, 6]);
			this.context.stroke(path);
			this.context.setLineDash([]);
		}

		this.context.restore();
	}

	generatePolygon() {
		this.commitPendingColorChange();
		const polygon = this.createRandomPolygon();

		if (!polygon) {
			this.showToast("Не удалось найти свободное место для нового полигона.");
			return;
		}

		this.polygons = [...this.polygons, polygon];
		this.selectedId = polygon.id;
		this.pushHistory({ type: "add", polygon: clonePolygon(polygon) });
		this.updateUi();
		this.requestRender();
	}

	createRandomPolygon() {
		const { width, height } = this.canvas;

		for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
			const vertices = randomInteger(MIN_VERTICES, MAX_VERTICES);
			const availableRadius = Math.max(
				MIN_GENERATION_RADIUS,
				Math.min(width, height) * randomBetween(0.06, 0.13),
			);
			const centerX = randomBetween(
				availableRadius + POLYGON_CENTER_PADDING,
				width - availableRadius - POLYGON_CENTER_PADDING,
			);
			const centerY = randomBetween(
				availableRadius + POLYGON_CENTER_PADDING,
				height - availableRadius - POLYGON_CENTER_PADDING,
			);
			const points = createRandomShapeAround(
				centerX,
				centerY,
				availableRadius,
				vertices,
			);

			if (
				!isInsideCanvas(points, width, height) ||
				!this.isVisibleFromControls(points) ||
				polygonOverlapsAny(points, this.polygons)
			) {
				continue;
			}

			const number = this.nextPolygonNumber;
			this.nextPolygonNumber += 1;

			return {
				id: crypto.randomUUID(),
				name: `Полигон ${number}`,
				color: PALETTE[randomInteger(0, PALETTE.length - 1)],
				points,
				animationStartedAt: performance.now(),
			};
		}

		return null;
	}

	deleteSelectedPolygon() {
		this.commitPendingColorChange();
		const polygon = this.getSelectedPolygon();

		if (!polygon) {
			this.showToast("Полигон не выбран.");
			return;
		}

		this.polygons = this.polygons.filter((item) => item.id !== polygon.id);
		this.selectedId = null;
		this.pushHistory({ type: "delete", polygon: clonePolygon(polygon) });
		this.updateUi();
		this.requestRender();
	}

	deleteAllPolygons() {
		this.commitPendingColorChange();

		if (this.polygons.length === 0) {
			this.showToast("На холсте пока нет полигонов.");
			return;
		}

		const removedPolygons = clonePolygons(this.polygons);
		this.polygons = [];
		this.selectedId = null;
		this.pushHistory({ type: "delete-all", polygons: removedPolygons });
		this.updateUi();
		this.requestRender();
	}

	undo() {
		this.commitPendingColorChange();
		const action = this.undoStack.pop();

		if (!action) {
			this.showToast("Нет действий для отмены.");
			return;
		}

		this.applyAction(action, true);
		this.redoStack.push(this.cloneAction(action));
		this.updateUi();
		this.requestRender();
	}

	redo() {
		this.commitPendingColorChange();
		const action = this.redoStack.pop();

		if (!action) {
			this.showToast("Нет действий для повтора.");
			return;
		}

		this.applyAction(action, false);
		this.undoStack.push(this.cloneAction(action));
		this.updateUi();
		this.requestRender();
	}

	applyAction(action, isUndo) {
		if (action.type === "add") {
			if (isUndo) {
				this.polygons = this.polygons.filter(
					(polygon) => polygon.id !== action.polygon.id,
				);
				this.selectedId = null;
			} else {
				this.polygons = [
					...this.polygons,
					{
						...clonePolygon(action.polygon),
						animationStartedAt: performance.now(),
					},
				];
				this.selectedId = action.polygon.id;
			}
			return;
		}

		if (action.type === "delete") {
			if (isUndo) {
				this.polygons = [...this.polygons, clonePolygon(action.polygon)];
				this.selectedId = action.polygon.id;
			} else {
				this.polygons = this.polygons.filter(
					(polygon) => polygon.id !== action.polygon.id,
				);
				this.selectedId = null;
			}
			return;
		}

		if (action.type === "delete-all") {
			if (isUndo) {
				this.polygons = clonePolygons(action.polygons);
			} else {
				this.polygons = [];
			}
			this.selectedId = null;
			return;
		}

		if (action.type === "move") {
			const targetPoints = isUndo ? action.from : action.to;
			this.polygons = this.polygons.map((polygon) =>
				polygon.id === action.id
					? { ...polygon, points: targetPoints.map(clonePoint) }
					: polygon,
			);
			this.selectedId = action.id;
			return;
		}

		if (action.type === "color") {
			const color = isUndo ? action.from : action.to;
			this.polygons = this.polygons.map((polygon) =>
				polygon.id === action.id ? { ...polygon, color } : polygon,
			);
			this.selectedId = action.id;
			return;
		}

		if (action.type === "replace-scene") {
			const scene = isUndo ? action.from : action.to;
			this.polygons = clonePolygons(scene.polygons);
			this.selectedId = scene.selectedId;
			this.nextPolygonNumber = scene.nextPolygonNumber;
		}
	}

	pushHistory(action) {
		this.undoStack.push(this.cloneAction(action));
		this.redoStack = [];
	}

	cloneAction(action) {
		if (action.type === "add" || action.type === "delete") {
			return { ...action, polygon: clonePolygon(action.polygon) };
		}

		if (action.type === "delete-all") {
			return { ...action, polygons: clonePolygons(action.polygons) };
		}

		if (action.type === "move") {
			return {
				...action,
				from: action.from.map(clonePoint),
				to: action.to.map(clonePoint),
			};
		}

		if (action.type === "color") {
			return { ...action };
		}

		if (action.type === "replace-scene") {
			return {
				...action,
				from: this.cloneSceneSnapshot(action.from),
				to: this.cloneSceneSnapshot(action.to),
			};
		}

		return { ...action };
	}

	cloneSceneSnapshot(scene) {
		return {
			polygons: clonePolygons(scene.polygons),
			selectedId: scene.selectedId,
			nextPolygonNumber: scene.nextPolygonNumber,
		};
	}

	moveSelectedPolygonBy(desiredDx, desiredDy) {
		this.commitPendingColorChange();
		const polygon = this.getSelectedPolygon();

		if (!polygon) {
			return false;
		}

		const from = polygon.points.map(clonePoint);
		const clampedDelta = clampDeltaToCanvas(
			from,
			desiredDx,
			desiredDy,
			this.canvas.width,
			this.canvas.height,
		);
		const nextPoints = translatePoints(from, clampedDelta.dx, clampedDelta.dy);

		if (
			!pointsChanged(from, nextPoints, 0.5) ||
			!this.isVisibleFromControls(nextPoints) ||
			polygonOverlapsAny(nextPoints, this.polygons, polygon.id)
		) {
			return false;
		}

		this.polygons = this.polygons.map((item) =>
			item.id === polygon.id ? { ...item, points: nextPoints } : item,
		);
		this.pushHistory({
			type: "move",
			id: polygon.id,
			from,
			to: nextPoints.map(clonePoint),
		});
		this.updateUi();
		this.requestRender();

		return true;
	}

	previewSelectedPolygonColor(nextColor) {
		const polygon = this.getSelectedPolygon();
		const normalizedColor = this.normalizeHexColor(nextColor);

		if (!polygon) {
			this.showToast("Полигон не выбран.");
			this.updateUi();
			return;
		}

		if (!normalizedColor) {
			this.showToast("Выберите корректный цвет.");
			this.updateUi();
			return;
		}

		if (polygon.color.toLowerCase() === normalizedColor.toLowerCase()) {
			this.updateUi();
			return;
		}

		if (this.pendingColorChange?.id !== polygon.id) {
			this.commitPendingColorChange();
			this.pendingColorChange = {
				id: polygon.id,
				from: polygon.color,
			};
		}

		this.polygons = this.polygons.map((item) =>
			item.id === polygon.id ? { ...item, color: normalizedColor } : item,
		);
		this.updateUi();
		this.requestRender();
	}

	commitSelectedPolygonColor(nextColor) {
		this.previewSelectedPolygonColor(nextColor);
		this.commitPendingColorChange();
	}

	commitPendingColorChange() {
		const pending = this.pendingColorChange;

		if (!pending) {
			return;
		}

		this.pendingColorChange = null;
		const polygon = this.polygons.find((item) => item.id === pending.id);

		if (!polygon) {
			return;
		}

		const currentColor = polygon.color;

		if (pending.from.toLowerCase() === currentColor.toLowerCase()) {
			return;
		}

		this.pushHistory({
			type: "color",
			id: pending.id,
			from: pending.from,
			to: currentColor,
		});
	}

	exportScene() {
		this.commitPendingColorChange();
		const scene = this.createExportScene();
		const json = JSON.stringify(scene, null, 2);
		const blob = new Blob([json], { type: "application/json" });
		const link = document.createElement("a");
		const timestamp = new Date().toISOString().replace(/[:.]/g, "-");

		link.href = URL.createObjectURL(blob);
		link.download = `polygon-scene-${timestamp}.json`;
		link.click();
		URL.revokeObjectURL(link.href);
		this.showToast("JSON экспортирован.");
	}

	createExportScene() {
		return {
			version: SCENE_VERSION,
			canvas: {
				width: this.canvas.width,
				height: this.canvas.height,
			},
			nextPolygonNumber: this.nextPolygonNumber,
			selectedId: this.selectedId,
			polygons: this.polygons.map((polygon) => ({
				id: polygon.id,
				name: polygon.name,
				color: polygon.color,
				points: polygon.points.map(clonePoint),
			})),
		};
	}

	handleSceneFileChange(event) {
		const [file] = event.target.files;

		if (!file) {
			return;
		}

		const reader = new FileReader();
		reader.addEventListener("load", () => {
			this.importScene(String(reader.result ?? ""));
			event.target.value = "";
		});
		reader.addEventListener("error", () => {
			this.showToast("Не удалось прочитать JSON файл.");
			event.target.value = "";
		});
		reader.readAsText(file);
	}

	importScene(json) {
		this.commitPendingColorChange();

		let data;

		try {
			data = JSON.parse(json);
		} catch {
			this.showToast("JSON повреждён.");
			return;
		}

		const importedScene = this.parseSceneData(data);

		if (!importedScene) {
			return;
		}

		const previousScene = this.getSceneSnapshot();
		this.polygons = importedScene.polygons;
		this.selectedId = importedScene.selectedId;
		this.nextPolygonNumber = importedScene.nextPolygonNumber;
		this.pushHistory({
			type: "replace-scene",
			from: previousScene,
			to: this.getSceneSnapshot(),
		});
		this.updateUi();
		this.requestRender();
		this.showToast("JSON импортирован.");
	}

	parseSceneData(data) {
		if (!data || !Array.isArray(data.polygons)) {
			this.showToast("JSON не похож на данные полигонов.");
			return null;
		}

		const importedPolygons = [];
		const usedIds = new Set();
		const sourceCanvas = this.getImportCanvasSize(data.canvas);
		const validationCanvas = sourceCanvas ?? {
			width: this.canvas.width,
			height: this.canvas.height,
		};

		for (const item of data.polygons) {
			const polygon = this.normalizeImportedPolygon(item, usedIds);

			if (!polygon) {
				return null;
			}

			if (
				!isInsideCanvas(
					polygon.points,
					validationCanvas.width,
					validationCanvas.height,
				)
			) {
				this.showToast("Импорт отменён: полигоны выходят за границы холста.");
				return null;
			}

			if (polygonOverlapsAny(polygon.points, importedPolygons)) {
				this.showToast("Импорт отменён: в JSON есть пересекающиеся полигоны.");
				return null;
			}

			importedPolygons.push(polygon);
		}

		const currentCanvas = {
			width: this.canvas.width,
			height: this.canvas.height,
		};
		const polygons = sourceCanvas
			? this.reflowPolygonsAfterResize(
					importedPolygons,
					sourceCanvas,
					currentCanvas,
					Math.min(
						currentCanvas.width / sourceCanvas.width,
						currentCanvas.height / sourceCanvas.height,
					),
				).polygons
			: importedPolygons;
		const selectedId = importedPolygons.some(
			(polygon) => polygon.id === data.selectedId,
		)
			? data.selectedId
			: null;
		const nextNumberFromNames = importedPolygons.reduce(
			(nextNumber, polygon) => {
				const match = polygon.name.match(/^Полигон (\d+)$/);
				return match
					? Math.max(nextNumber, Number.parseInt(match[1], 10) + 1)
					: nextNumber;
			},
			1,
		);
		const nextPolygonNumber = Math.max(
			Number.isInteger(data.nextPolygonNumber) ? data.nextPolygonNumber : 1,
			nextNumberFromNames,
		);

		return { polygons, selectedId, nextPolygonNumber };
	}

	getImportCanvasSize(canvas) {
		if (!canvas || typeof canvas !== "object") {
			return null;
		}

		const width = Number(canvas.width);
		const height = Number(canvas.height);

		if (
			!Number.isFinite(width) ||
			!Number.isFinite(height) ||
			width <= 0 ||
			height <= 0
		) {
			return null;
		}

		return { width, height };
	}

	normalizeImportedPolygon(item, usedIds) {
		if (!item || !Array.isArray(item.points)) {
			this.showToast("В JSON есть полигон без массива точек.");
			return null;
		}

		if (
			item.points.length < MIN_VERTICES ||
			item.points.length > MAX_VERTICES
		) {
			this.showToast("В JSON есть полигон с некорректным числом вершин.");
			return null;
		}

		const points = item.points.map((point) => ({
			x: Number(point?.x),
			y: Number(point?.y),
		}));

		if (
			points.some(
				(point) => !Number.isFinite(point.x) || !Number.isFinite(point.y),
			)
		) {
			this.showToast("В JSON есть точка с некорректными координатами.");
			return null;
		}

		const color = this.normalizeHexColor(item.color);

		if (!color) {
			this.showToast("В JSON есть полигон с некорректным цветом.");
			return null;
		}

		const id =
			typeof item.id === "string" && item.id.trim() && !usedIds.has(item.id)
				? item.id
				: crypto.randomUUID();
		usedIds.add(id);

		return {
			id,
			name:
				typeof item.name === "string" && item.name.trim()
					? item.name.trim()
					: `Полигон ${usedIds.size}`,
			color,
			points,
			animationStartedAt: performance.now(),
		};
	}

	getSceneSnapshot() {
		return {
			polygons: clonePolygons(this.polygons),
			selectedId: this.selectedId,
			nextPolygonNumber: this.nextPolygonNumber,
		};
	}

	normalizeHexColor(value) {
		if (typeof value !== "string") {
			return null;
		}

		const normalized = value.trim();

		return /^#[\da-f]{6}$/i.test(normalized) ? normalized.toLowerCase() : null;
	}

	updateFavicon() {
		const vertices = randomInteger(MIN_VERTICES, MAX_VERTICES);
		const color = PALETTE[randomInteger(0, PALETTE.length - 1)];
		const points = createRandomShapeAround(32, 32, 26, vertices)
			.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
			.join(" ");
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#f8fbff"/><polygon points="${points}" fill="${color}" stroke="${getContrastColor(color)}" stroke-width="5" stroke-linejoin="round"/></svg>`;
		let link = document.querySelector('link[rel="icon"]');

		if (!link) {
			link = document.createElement("link");
			link.rel = "icon";
			document.head.append(link);
		}

		link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
	}

	handlePointerDown(event) {
		this.commitPendingColorChange();
		const point = normalizePointerEvent(event, this.canvas);
		const polygon = this.findPolygonAt(point);

		if (!polygon) {
			this.selectedId = null;
			this.dragState = null;
			this.updateUi();
			this.requestRender();
			return;
		}

		this.canvas.focus({ preventScroll: true });
		this.canvas.setPointerCapture(event.pointerId);
		this.selectedId = polygon.id;
		this.dragState = {
			pointerId: event.pointerId,
			startPointer: point,
			polygonId: polygon.id,
			startPoints: polygon.points.map(clonePoint),
		};
		this.updateUi();
		this.requestRender();
	}

	handlePointerMove(event) {
		if (!this.dragState || this.dragState.pointerId !== event.pointerId) {
			return;
		}

		const point = normalizePointerEvent(event, this.canvas);
		const desiredDx = point.x - this.dragState.startPointer.x;
		const desiredDy = point.y - this.dragState.startPointer.y;
		const clampedDelta = clampDeltaToCanvas(
			this.dragState.startPoints,
			desiredDx,
			desiredDy,
			this.canvas.width,
			this.canvas.height,
		);
		const nextPoints = translatePoints(
			this.dragState.startPoints,
			clampedDelta.dx,
			clampedDelta.dy,
		);

		if (
			!this.isVisibleFromControls(nextPoints) ||
			polygonOverlapsAny(nextPoints, this.polygons, this.dragState.polygonId)
		) {
			return;
		}

		this.polygons = this.polygons.map((polygon) =>
			polygon.id === this.dragState.polygonId
				? { ...polygon, points: nextPoints }
				: polygon,
		);
		this.requestRender();
	}

	handlePointerUp(event) {
		if (!this.dragState || this.dragState.pointerId !== event.pointerId) {
			return;
		}

		const polygon = this.polygons.find(
			(item) => item.id === this.dragState.polygonId,
		);
		const startPoints = this.dragState.startPoints.map(clonePoint);
		this.dragState = null;

		if (this.canvas.hasPointerCapture(event.pointerId)) {
			this.canvas.releasePointerCapture(event.pointerId);
		}

		if (polygon && pointsChanged(startPoints, polygon.points, DRAG_TOLERANCE)) {
			this.pushHistory({
				type: "move",
				id: polygon.id,
				from: startPoints,
				to: polygon.points.map(clonePoint),
			});
			this.updateUi();
		}
	}

	handleKeyDown(event) {
		const target = event.target;
		const isEditableTarget =
			target instanceof HTMLElement &&
			(target.isContentEditable ||
				["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

		if (isEditableTarget) {
			return;
		}

		const key = event.key.toLowerCase();
		const hasCommandModifier = event.ctrlKey || event.metaKey;

		if (hasCommandModifier && key === "g") {
			event.preventDefault();
			this.generatePolygon();
			return;
		}

		if (hasCommandModifier && event.key === "Delete") {
			event.preventDefault();
			this.deleteAllPolygons();
			return;
		}

		if (event.key === "Delete") {
			this.deleteSelectedPolygon();
			return;
		}

		if (hasCommandModifier && key === "z" && !event.shiftKey) {
			event.preventDefault();
			this.undo();
			return;
		}

		if (
			hasCommandModifier &&
			(key === "y" || (key === "z" && event.shiftKey))
		) {
			event.preventDefault();
			this.redo();
			return;
		}

		const moveDelta = KEYBOARD_MOVE_DELTAS[key];

		if (moveDelta && !hasCommandModifier) {
			const step = event.shiftKey
				? KEYBOARD_MOVE_FAST_STEP
				: KEYBOARD_MOVE_STEP;

			if (this.getSelectedPolygon()) {
				event.preventDefault();
				this.moveSelectedPolygonBy(moveDelta.dx * step, moveDelta.dy * step);
			}
		}
	}

	findPolygonAt(point) {
		for (let index = this.polygons.length - 1; index >= 0; index -= 1) {
			const polygon = this.polygons[index];

			if (pointInPolygon(point, polygon.points)) {
				return polygon;
			}
		}

		return null;
	}

	getSelectedPolygon() {
		return (
			this.polygons.find((polygon) => polygon.id === this.selectedId) ?? null
		);
	}

	updateUi() {
		const count = this.polygons.length;
		const selected = this.getSelectedPolygon();
		this.countElement.textContent = `${count} ${this.getPlural(count, "полигон", "полигона", "полигонов")}`;
		this.selectionElement.textContent = selected
			? `Выбран: ${selected.name}`
			: "Ничего не выбрано";
		this.colorControl.classList.toggle("is-disabled", !selected);
		this.colorControl.setAttribute("aria-disabled", String(!selected));
		this.colorPalette.classList.toggle("is-disabled", !selected);
		this.colorPalette.setAttribute("aria-disabled", String(!selected));
		this.colorDot.style.backgroundColor = selected?.color ?? PALETTE[0];
		this.paletteButtons.forEach((button) => {
			const isActive =
				Boolean(selected) &&
				button.dataset.paletteColor.toLowerCase() ===
					selected.color.toLowerCase();

			button.disabled = !selected;
			button.classList.toggle("is-active", isActive);
			button.setAttribute("aria-pressed", String(isActive));
		});

		this.buttons.delete.disabled = false;
		this.buttons.deleteAll.disabled = count === 0;
		this.buttons.undo.disabled = this.undoStack.length === 0;
		this.buttons.redo.disabled = this.redoStack.length === 0;
		this.buttons.export.disabled = count === 0;
		this.emptyHint.classList.toggle("is-hidden", count > 0);
	}

	getPlural(number, one, few, many) {
		const mod10 = number % 10;
		const mod100 = number % 100;

		if (mod10 === 1 && mod100 !== 11) {
			return one;
		}

		if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
			return few;
		}

		return many;
	}

	showToast(message) {
		this.toast.textContent = message;
		this.toast.classList.add("is-visible");
		clearTimeout(this.toastTimer);
		this.toastTimer = window.setTimeout(() => {
			this.toast.classList.remove("is-visible");
		}, TOAST_VISIBLE_MS);
	}
}

customElements.define("polygon-editor-app", PolygonEditorApp);
