// Keep editor controls outside the clipped table and its exported cell content.
// The handles share the frame's scale, including fractional canvas zoom.
let cancelDrag;
const sizes = new ResizeObserver(entries => {
	const tables = new Set(entries.map(entry => entry.target.closest('table')));
	for (const table of tables) {
		const frame = table?.closest('.frame');
		const handles = frame?.querySelector('.row-handles');
		if (!handles) continue;
		const sheet = frame.closest('.sheet').getBoundingClientRect();
		const bounds = frame.getBoundingClientRect();
		const width = handles.getBoundingClientRect().width;
		const tightLeft = bounds.left - sheet.left < width;
		const tightRight = sheet.right - bounds.right < width;
		handles.classList.toggle('right', tightLeft && !tightRight);
		handles.classList.toggle('inset', tightLeft && tightRight);
		const rows = table.tBodies[0].rows;
		for (const handle of handles.children) {
			const row = rows[handle.dataset.index];
			handle.style.top = row.offsetTop + 'px';
			handle.style.height = row.offsetHeight + 'px';
		}
	}
});

export function clearRowHandles() {
	cancelDrag?.();
	sizes.disconnect();
}

export function addRowHandles(frame, model, reorder) {
	const rows = frame.querySelector('tbody').rows;
	if (rows.length < 2) return;
	const handles = document.createElement('div');
	handles.className = 'row-handles';
	handles.dataset.printHide = 'true';
	const marker = document.createElement('div');
	marker.className = 'row-marker';
	marker.dataset.printHide = 'true';
	marker.hidden = true;
	frame.append(handles, marker);

	for (const row of rows) {
		const index = row.sectionRowIndex;
		const button = document.createElement('button');
		button.type = 'button';
		button.dataset.index = index;
		button.setAttribute('aria-label', 'Move row ' + (index + 1) + ' in ' + model.name);
		button.title = 'Drag row ' + (index + 1) + ' or press Alt + ↑ / ↓ to move it';
		button.addEventListener('keydown', event => {
			if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
			event.preventDefault();
			const to = index + (event.key === 'ArrowUp' ? -1 : 1);
			if (rows[to]) reorder(index, to, true);
		});
		button.addEventListener('pointerdown', event => {
			if (event.button !== 0 || !event.isPrimary) return;
			event.preventDefault();
			cancelDrag?.();
			button.setPointerCapture(event.pointerId);
			let to = index;

			function move(pointer) {
				if (pointer.pointerId !== event.pointerId) return;
				if (Math.abs(pointer.clientY - event.clientY) < 3) {
					marker.hidden = true;
					row.classList.remove('moving-row');
					to = index;
					return;
				}
				const bounds = frame.getBoundingClientRect();
				const margin = 32;
				const outside = pointer.clientX < bounds.left - margin || pointer.clientX > bounds.right + margin ||
					pointer.clientY < bounds.top - margin || pointer.clientY > bounds.bottom + margin;
				const y = (pointer.clientY - bounds.top) * frame.offsetHeight / bounds.height;
				let gap = 0;
				while (gap < rows.length && y > rows[gap].offsetTop + rows[gap].offsetHeight / 2) gap++;
				to = outside ? index : gap > index ? gap - 1 : gap;
				marker.hidden = to === index;
				const last = rows[rows.length - 1];
				marker.style.top = (rows[gap]?.offsetTop ?? last.offsetTop + last.offsetHeight) + 'px';
				row.classList.toggle('moving-row', !marker.hidden);
			}

			function cancel() {
				cancelDrag = null;
				marker.hidden = true;
				row.classList.remove('moving-row');
				button.removeEventListener('pointermove', move);
				button.removeEventListener('pointerup', finish);
				button.removeEventListener('lostpointercapture', cancel);
				document.removeEventListener('keydown', escape, true);
			}

			function escape(key) {
				if (key.key === 'Escape') {
					key.preventDefault();
					cancel();
				}
			}

			function finish(pointer) {
				if (pointer.pointerId !== event.pointerId) return;
				cancel();
				if (to !== index) reorder(index, to, false);
			}

			button.addEventListener('pointermove', move);
			button.addEventListener('pointerup', finish);
			button.addEventListener('lostpointercapture', cancel);
			document.addEventListener('keydown', escape, true);
			cancelDrag = cancel;
		});
		handles.append(button);
		sizes.observe(row);
	}
}
