import { maxFramesPerPage, textPadding } from './model.js';

export const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
export function constrain(page, rect) {
	const w = clamp(rect.w, Math.min(12, page.width), page.width),
		h = clamp(rect.h, Math.min(rect.type === 'text' ? 1 : 8, page.height), page.height);
	return { x: clamp(rect.x, 0, page.width - w), y: clamp(rect.y, 0, page.height - h), w, h };
}

export function geometrySnapshot(frames) {
	const before = new Map();
	for (const frame of frames) {
		const { x, y, w, h } = frame;
		before.set(frame, { x, y, w, h });
	}
	return before;
}

// Use the same limits for the live preview and the final move.
function translation(page, before, dx, dy) {
	let minX = -Infinity;
	let minY = -Infinity;
	let maxX = Infinity;
	let maxY = Infinity;
	for (const { x, y, w, h } of before.values()) {
		minX = Math.max(minX, -x);
		minY = Math.max(minY, -y);
		maxX = Math.min(maxX, page.width - w - x);
		maxY = Math.min(maxY, page.height - h - y);
	}
	if (minX > maxX + 1e-8 || minY > maxY + 1e-8) return null;
	return { dx: clamp(dx, minX, maxX), dy: clamp(dy, minY, maxY) };
}

export function moveFrames(page, before, dx, dy) {
	const offset = translation(page, before, dx, dy);
	if (!offset) return false;
	for (const [frame, { x, y }] of before) {
		frame.x = Math.max(0, x + offset.dx);
		frame.y = Math.max(0, y + offset.dy);
	}
	return true;
}

export function transferFrames(source, destination, before, dx = 0, dy = 0) {
	if (destination.frames.length + before.size > maxFramesPerPage) {
		throw Error('Move cancelled. A page can hold up to ' + maxFramesPerPage + ' frames.');
	}
	if (!moveFrames(destination, before, dx, dy)) {
		throw Error('Move cancelled. The selection is too large for this page.');
	}
	// Move the original objects in stacking order so all reference IDs survive.
	const indices = new Map();
	source.frames = source.frames.filter((frame, index) => {
		if (!before.has(frame)) return true;
		indices.set(frame, index);
		destination.frames.push(frame);
		return false;
	});
	return indices;
}

export function arrangeFrames(page, frames, axis, mode) {
	const size = axis === 'x' ? 'w' : 'h';
	const limit = axis === 'x' ? page.width : page.height;
	const center = frame => frame[axis] + frame[size] / 2;
	const start = Math.min(...frames.map(frame => frame[axis]));
	const end = Math.max(...frames.map(frame => frame[axis] + frame[size]));
	if (mode === 'distribute') {
		if (frames.length < 3) return;
		// Sort a copy to retain layer order. Snap would distort fractional intervals.
		const ordered = [...frames].sort((a, b) => center(a) - center(b));
		const first = center(ordered[0]);
		const interval = (center(ordered.at(-1)) - first) / (ordered.length - 1);
		const positions = ordered.slice(1, -1).map((frame, i) => {
			const position = first + interval * (i + 1) - frame[size] / 2;
			if (position < -1e-8 || position + frame[size] > limit + 1e-8) {
				throw Error('Cannot distribute within the page. Move the outer frames farther from the edges.');
			}
			return [frame, clamp(position, 0, limit - frame[size])];
		});
		for (const [frame, position] of positions) frame[axis] = position;
		return;
	}
	for (const frame of frames) {
		if (mode === 'start') frame[axis] = start;
		if (mode === 'center') frame[axis] = (start + end - frame[size]) / 2;
		if (mode === 'end') frame[axis] = end - frame[size];
	}
}

function svg(tag, attributes) {
	const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
	for (const [name, value] of Object.entries(attributes)) {
		node.setAttribute(name, value);
	}
	return node;
}

// Stroke each edge like an individual grid line. A closed rectangle can be
// rasterized differently from a line, even at the same SVG coordinates.
function guideEdges(left, top, right, bottom) {
	return {
		horizontal: `M ${left} ${top} H ${right} M ${left} ${bottom} H ${right}`,
		vertical: `M ${left} ${top} V ${bottom} M ${right} ${top} V ${bottom}`
	};
}

export function columnWidth(width, { marginLeft, marginRight, columnCount, columnGap }) {
	const inside = width - marginLeft - marginRight;
	return (inside - (columnCount - 1) * columnGap) / columnCount;
}

function columnGuides(width, bottom, settings) {
	const { marginLeft, marginRight, marginTop, columnCount, columnGap } = settings;
	const right = width - marginRight;
	const size = columnWidth(width, settings);
	// A global gap may fit a wide page but leave no column space on a narrow one.
	if (columnCount === 1 || size <= 0) return guideEdges(marginLeft, marginTop, right, bottom);

	const horizontal = [];
	const vertical = [];
	for (let i = 0; i < columnCount; i++) {
		const left = marginLeft + i * (size + columnGap);
		const end = i === columnCount - 1 ? right : left + size;
		const edges = guideEdges(left, marginTop, end, bottom);
		horizontal.push(edges.horizontal);
		vertical.push(edges.vertical);
	}
	return { horizontal: horizontal.join(' '), vertical: vertical.join(' ') };
}

// All guide strokes share one coordinate system, with one SVG unit per mm.
// Measure every grid line from the page origin so pixel rounding never accumulates.
export function pageGuides({ width, height }, settings, showGrid) {
	const guides = svg('svg', {
		class: 'page-guides',
		viewBox: `0 0 ${width} ${height}`,
		preserveAspectRatio: 'none',
		'aria-hidden': 'true'
	});
	if (!showGrid) return guides;

	const { gridSize, marginTop, marginBottom, marginLeft, marginRight } = settings;
	const lines = [];
	for (let i = 1; i * gridSize < width; i++) {
		lines.push(`M ${i * gridSize} 0 V ${height}`);
	}
	for (let i = 1; i * gridSize < height; i++) {
		lines.push(`M 0 ${i * gridSize} H ${width}`);
	}
	guides.append(svg('path', { class: 'page-grid', d: lines.join(' ') }));

	const right = width - marginRight;
	const bottom = height - marginBottom;
	if (marginLeft < right && marginTop < bottom) {
		const edges = columnGuides(width, bottom, settings);
		guides.append(
			svg('path', { class: 'page-margin horizontal', d: edges.horizontal }),
			svg('path', { class: 'page-margin vertical', d: edges.vertical })
		);
	}
	return guides;
}

function previewDrop(target, destination, before, dx, dy) {
	target.classList.add('page-drop');
	const ghosts = [];
	const offset = translation(destination, before, dx, dy);
	if (target.classList.contains('sheet') && offset) {
		for (const { x, y, w, h } of before.values()) {
			const ghost = document.createElement('div');
			ghost.className = 'page-ghost';
			ghost.dataset.printHide = 'true';
			Object.assign(ghost.style, {
				left: x + offset.dx + 'mm',
				top: y + offset.dy + 'mm',
				width: w + 'mm',
				height: h + 'mm'
			});
			target.append(ghost);
			ghosts.push(ghost);
		}
	}
	return {
		destination, dx, dy,
		clear() {
			target.classList.remove('page-drop');
			for (const ghost of ghosts) ghost.remove();
		}
	};
}

export function bindFrame(element, frame, { page, pages, guides, positions, onChange, getSnapSize }) {
	const selected = element.classList.contains('selected');
	const outline = svg('path', { class: selected ? 'frame-guide selected' : 'frame-guide' });
	const text = element.querySelector('.frame-text');
	guides.append(outline);

	function position() {
		const { x, y, w, h } = frame;
		Object.assign(element.style, {
			left: x + 'mm',
			top: y + 'mm',
			width: w + 'mm',
			height: h + 'mm'
		});
		if (text) text.style.padding = textPadding(frame) + 'mm';
		const edges = guideEdges(x, y, x + w, y + h);
		outline.setAttribute('d', edges.horizontal + ' ' + edges.vertical);
	}

	position();
	if (!selected) return;
	positions.set(frame, position);

	element.addEventListener('pointerdown', (event) => {
		if (event.button !== 0) return;
		const resize = Boolean(event.target.closest('.grip'));
		if (!resize && !event.target.closest('.move')) return;
		event.preventDefault();
		const sheet = element.closest('.sheet').getBoundingClientRect();
		const scale = page.width / sheet.width;
		const before = geometrySnapshot(positions.keys());
		const origin = before.get(frame);
		const startX = event.clientX,
			startY = event.clientY;
		const step = getSnapSize();
		const snap = (n) => Number((Math.round(n / step) * step).toFixed(6));
		element.setPointerCapture(event.pointerId);
		let firstAxis;
		let drop;
		const move = (e) => {
			if (e.pointerId !== event.pointerId) return;
			drop?.clear();
			drop = null;
			const dx = (e.clientX - startX) * scale;
			const dy = (e.clientY - startY) * scale;
			if (!firstAxis) {
				if (!dx && !dy) return;
				firstAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
			}
			// Preserve the locked axis exactly, even if it is off the snap grid.
			const horizontal = !e.shiftKey || firstAxis === 'x';
			const vertical = !e.shiftKey || firstAxis === 'y';
			if (resize) {
				const next = { ...origin, type: frame.type };
				if (horizontal) next.w = Math.min(page.width - origin.x, snap(origin.w + dx));
				if (vertical) next.h = Math.min(page.height - origin.y, snap(origin.h + dy));
				Object.assign(frame, constrain(page, next));
			} else {
				// With pointer capture, event.target stays on the original frame.
				const underPointer = document.elementFromPoint(e.clientX, e.clientY);
				const target = underPointer?.closest('[data-page-index]');
				const destination = target && pages[target.dataset.pageIndex];
				if (destination && destination !== page) {
					moveFrames(page, before, 0, 0);
					let x = 0;
					let y = 0;
					if (target.classList.contains('sheet')) {
						const bounds = target.getBoundingClientRect();
						const localX = dx + (sheet.left - bounds.left) * scale;
						const localY = dy + (sheet.top - bounds.top) * scale;
						if (horizontal) x = snap(origin.x + localX) - origin.x;
						if (vertical) y = snap(origin.y + localY) - origin.y;
					}
					drop = previewDrop(target, destination, before, x, y);
				} else if (underPointer?.closest('.left-panel')) {
					// Missing the icon should not send the selection to the page edge.
					moveFrames(page, before, 0, 0);
				} else {
					const x = horizontal ? snap(origin.x + dx) - origin.x : 0;
					const y = vertical ? snap(origin.y + dy) - origin.y : 0;
					moveFrames(page, before, x, y);
				}
			}
			for (const update of positions.values()) update();
		};
		const stop = e => {
			if (e.type === 'keydown') {
				if (e.key !== 'Escape') return;
				e.preventDefault();
			} else if (e.pointerId !== event.pointerId) return;
			element.removeEventListener('pointermove', move);
			element.removeEventListener('pointerup', stop);
			document.removeEventListener('lostpointercapture', stop);
			document.removeEventListener('keydown', stop, true);
			drop?.clear();
			if (e.type === 'pointerup') {
				onChange(before, drop);
			} else {
				for (const [item, rect] of before) Object.assign(item, rect);
				for (const update of positions.values()) update();
			}
		};
		element.addEventListener('pointermove', move);
		element.addEventListener('pointerup', stop);
		document.addEventListener('lostpointercapture', stop);
		document.addEventListener('keydown', stop, true);
	});
}
export function setupPrint(pages) {
	document.querySelector('#paper-rules').textContent = pages
		.map((p, i) => '@page sheet' + i + ' { size: ' + p.width + 'mm ' + p.height + 'mm; margin:0; }')
		.join('\n');
}
