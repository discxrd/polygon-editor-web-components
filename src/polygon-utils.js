import { getBounds } from "./geometry.js";

export function randomBetween(min, max) {
	return min + Math.random() * (max - min);
}

export function randomInteger(min, max) {
	return Math.floor(randomBetween(min, max + 1));
}

export function createPolygonPath(points) {
	const path = new Path2D();
	const [firstPoint] = points;

	path.moveTo(firstPoint.x, firstPoint.y);
	points.slice(1).forEach((point) => path.lineTo(point.x, point.y));
	path.closePath();

	return path;
}

export function normalizePointerEvent(event, canvas) {
	const rect = canvas.getBoundingClientRect();
	const scaleX = canvas.width / rect.width;
	const scaleY = canvas.height / rect.height;

	return {
		x: (event.clientX - rect.left) * scaleX,
		y: (event.clientY - rect.top) * scaleY,
	};
}

export function createRandomShapeAround(centerX, centerY, radius, vertices) {
	const step = (Math.PI * 2) / vertices;
	const startAngle = randomBetween(0, Math.PI * 2);

	return Array.from({ length: vertices }, (_, index) => {
		const angle =
			startAngle + step * index + randomBetween(-step * 0.28, step * 0.28);
		const localRadius = radius * randomBetween(0.45, 1.05);

		return {
			x: centerX + Math.cos(angle) * localRadius,
			y: centerY + Math.sin(angle) * localRadius,
		};
	});
}

export function getPolygonCenter(points) {
	const bounds = getBounds(points);

	return {
		x: (bounds.minX + bounds.maxX) / 2,
		y: (bounds.minY + bounds.maxY) / 2,
	};
}

export function boundsIntersect(first, second) {
	return !(
		first.maxX < second.minX ||
		first.minX > second.maxX ||
		first.maxY < second.minY ||
		first.minY > second.maxY
	);
}

export function scalePointsAround(points, sourceCenter, targetCenter, scale) {
	return points.map((point) => ({
		x: targetCenter.x + (point.x - sourceCenter.x) * scale,
		y: targetCenter.y + (point.y - sourceCenter.y) * scale,
	}));
}
