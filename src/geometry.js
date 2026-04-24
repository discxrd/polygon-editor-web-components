export const CANVAS_PADDING = 12;

const GEOMETRY_EPSILON = 0.0001;
const ORIENTATION_COLLINEAR = 0;
const ORIENTATION_CLOCKWISE = 1;
const ORIENTATION_COUNTER_CLOCKWISE = 2;

export function clonePoint(point) {
	return { x: point.x, y: point.y };
}

export function clonePolygon(polygon) {
	return {
		...polygon,
		points: polygon.points.map(clonePoint),
		animationStartedAt: polygon.animationStartedAt ?? 0,
	};
}

export function clonePolygons(polygons) {
	return polygons.map(clonePolygon);
}

export function getBounds(points) {
	return points.reduce(
		(bounds, point) => ({
			minX: Math.min(bounds.minX, point.x),
			maxX: Math.max(bounds.maxX, point.x),
			minY: Math.min(bounds.minY, point.y),
			maxY: Math.max(bounds.maxY, point.y),
		}),
		{
			minX: Number.POSITIVE_INFINITY,
			maxX: Number.NEGATIVE_INFINITY,
			minY: Number.POSITIVE_INFINITY,
			maxY: Number.NEGATIVE_INFINITY,
		},
	);
}

export function translatePoints(points, dx, dy) {
	return points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
}

export function clampDeltaToCanvas(
	points,
	desiredDx,
	desiredDy,
	width,
	height,
) {
	const bounds = getBounds(points);
	const minDx = CANVAS_PADDING - bounds.minX;
	const maxDx = width - CANVAS_PADDING - bounds.maxX;
	const minDy = CANVAS_PADDING - bounds.minY;
	const maxDy = height - CANVAS_PADDING - bounds.maxY;

	return {
		dx: Math.min(Math.max(desiredDx, minDx), maxDx),
		dy: Math.min(Math.max(desiredDy, minDy), maxDy),
	};
}

export function pointInPolygon(point, polygonPoints) {
	let inside = false;

	for (
		let i = 0, j = polygonPoints.length - 1;
		i < polygonPoints.length;
		j = i, i += 1
	) {
		const current = polygonPoints[i];
		const previous = polygonPoints[j];
		const intersects =
			current.y > point.y !== previous.y > point.y &&
			point.x <
				((previous.x - current.x) * (point.y - current.y)) /
					(previous.y - current.y) +
					current.x;

		if (intersects) {
			inside = !inside;
		}
	}

	return inside;
}

function orientation(a, b, c) {
	const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);

	if (Math.abs(value) < GEOMETRY_EPSILON) {
		return ORIENTATION_COLLINEAR;
	}

	return value > 0 ? ORIENTATION_CLOCKWISE : ORIENTATION_COUNTER_CLOCKWISE;
}

function onSegment(a, b, c) {
	return (
		b.x <= Math.max(a.x, c.x) + GEOMETRY_EPSILON &&
		b.x + GEOMETRY_EPSILON >= Math.min(a.x, c.x) &&
		b.y <= Math.max(a.y, c.y) + GEOMETRY_EPSILON &&
		b.y + GEOMETRY_EPSILON >= Math.min(a.y, c.y)
	);
}

export function segmentsIntersect(a, b, c, d) {
	const o1 = orientation(a, b, c);
	const o2 = orientation(a, b, d);
	const o3 = orientation(c, d, a);
	const o4 = orientation(c, d, b);

	if (o1 !== o2 && o3 !== o4) {
		return true;
	}

	return (
		(o1 === ORIENTATION_COLLINEAR && onSegment(a, c, b)) ||
		(o2 === ORIENTATION_COLLINEAR && onSegment(a, d, b)) ||
		(o3 === ORIENTATION_COLLINEAR && onSegment(c, a, d)) ||
		(o4 === ORIENTATION_COLLINEAR && onSegment(c, b, d))
	);
}

function boundsOverlap(first, second) {
	return !(
		first.maxX < second.minX ||
		first.minX > second.maxX ||
		first.maxY < second.minY ||
		first.minY > second.maxY
	);
}

export function polygonsOverlap(firstPoints, secondPoints) {
	if (!boundsOverlap(getBounds(firstPoints), getBounds(secondPoints))) {
		return false;
	}

	for (let i = 0; i < firstPoints.length; i += 1) {
		const firstA = firstPoints[i];
		const firstB = firstPoints[(i + 1) % firstPoints.length];

		for (let j = 0; j < secondPoints.length; j += 1) {
			const secondA = secondPoints[j];
			const secondB = secondPoints[(j + 1) % secondPoints.length];

			if (segmentsIntersect(firstA, firstB, secondA, secondB)) {
				return true;
			}
		}
	}

	return (
		pointInPolygon(firstPoints[0], secondPoints) ||
		pointInPolygon(secondPoints[0], firstPoints)
	);
}

export function polygonOverlapsAny(points, polygons, ignoredId = null) {
	return polygons.some(
		(polygon) =>
			polygon.id !== ignoredId && polygonsOverlap(points, polygon.points),
	);
}

export function isInsideCanvas(points, width, height) {
	const bounds = getBounds(points);

	return (
		bounds.minX >= CANVAS_PADDING &&
		bounds.minY >= CANVAS_PADDING &&
		bounds.maxX <= width - CANVAS_PADDING &&
		bounds.maxY <= height - CANVAS_PADDING
	);
}

export function getContrastColor(hexColor) {
	const normalized = hexColor.replace("#", "");
	const red = Number.parseInt(normalized.slice(0, 2), 16);
	const green = Number.parseInt(normalized.slice(2, 4), 16);
	const blue = Number.parseInt(normalized.slice(4, 6), 16);
	const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;

	return luminance > 0.56 ? "#111827" : "#f8fafc";
}

export function pointsChanged(firstPoints, secondPoints, tolerance = 0.5) {
	if (firstPoints.length !== secondPoints.length) {
		return true;
	}

	return firstPoints.some((point, index) => {
		const other = secondPoints[index];
		return (
			Math.abs(point.x - other.x) > tolerance ||
			Math.abs(point.y - other.y) > tolerance
		);
	});
}
