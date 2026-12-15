import { textPadding } from './model.js';

export const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
export function constrain(page, rect) {
	const w = clamp(rect.w, Math.min(12, page.width), page.width),
		h = clamp(rect.h, Math.min(rect.type === 'text' ? 1 : 8, page.height), page.height);
	return { x: clamp(rect.x, 0, page.width - w), y: clamp(rect.y, 0, page.height - h), w, h };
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
		const edges = guideEdges(marginLeft, marginTop, right, bottom);
		guides.append(
			svg('path', { class: 'page-margin horizontal', d: edges.horizontal }),
			svg('path', { class: 'page-margin vertical', d: edges.vertical })
		);
	}
	return guides;
}

export function bindFrame(element, frame, page, guides, onChange, getSnapSize) {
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

	element.addEventListener('pointerdown', (event) => {
		if (event.button !== 0) return;
		const resize = Boolean(event.target.closest('.grip'));
		if (!resize && !event.target.closest('.move')) return;
		event.preventDefault();
		const sheet = element.closest('.sheet').getBoundingClientRect();
		const scale = page.width / sheet.width;
		const origin = { type: frame.type, x: frame.x, y: frame.y, w: frame.w, h: frame.h };
		const startX = event.clientX,
			startY = event.clientY;
		const step = getSnapSize();
		const snap = (n) => Number((Math.round(n / step) * step).toFixed(6));
		element.setPointerCapture(event.pointerId);
		let firstAxis;
		const move = (e) => {
			if (e.pointerId !== event.pointerId) return;
			const dx = (e.clientX - startX) * scale;
			const dy = (e.clientY - startY) * scale;
			if (!firstAxis) {
				if (!dx && !dy) return;
				firstAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
			}
			// Preserve the locked axis exactly, even if it is off the snap grid.
			const horizontal = !e.shiftKey || firstAxis === 'x';
			const vertical = !e.shiftKey || firstAxis === 'y';
			const next = { ...origin };
			if (resize) {
				if (horizontal) next.w = Math.min(page.width - origin.x, snap(origin.w + dx));
				if (vertical) next.h = Math.min(page.height - origin.y, snap(origin.h + dy));
			} else {
				if (horizontal) next.x = snap(origin.x + dx);
				if (vertical) next.y = snap(origin.y + dy);
			}
			Object.assign(frame, constrain(page, next));
			position();
		};
		const stop = (e) => {
			if (e.pointerId !== event.pointerId) return;
			element.removeEventListener('pointermove', move);
			element.removeEventListener('pointerup', stop);
			element.removeEventListener('pointercancel', stop);
			onChange(origin);
		};
		element.addEventListener('pointermove', move);
		element.addEventListener('pointerup', stop);
		element.addEventListener('pointercancel', stop);
	});
}
export function setupPrint(pages) {
	document.querySelector('#paper-rules').textContent = pages
		.map((p, i) => '@page sheet' + i + ' { size: ' + p.width + 'mm ' + p.height + 'mm; margin:0; }')
		.join('\n');
}
