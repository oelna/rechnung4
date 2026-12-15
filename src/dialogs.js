import {clamp} from './layout.js';

// Keep the native modal open so inspection never submits a form, drops its
// draft or allows a click through to the editor underneath.
export function setupDialog(dialog, viewport) {
  const header = dialog.querySelector('header');
  const title = header.querySelector('h2');
  const body = dialog.querySelector('.dialog-body');
  if (!title.id) title.id = dialog.id + '-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'dialog-toggle';
  header.querySelector('[data-close]').before(toggle);
  title.title = 'Drag to move · Double-click to collapse or expand';

  let scrollTop = 0;
  let drag = null;
  function place(x, y) {
    const {clientWidth, clientHeight} = document.documentElement;
    dialog.style.left = clamp(x, 0, clientWidth - dialog.offsetWidth) + 'px';
    dialog.style.top = clamp(y, 0, clientHeight - dialog.offsetHeight) + 'px';
    dialog.classList.add('positioned');
  }
  function keepInView() {
    if (!dialog.open || !dialog.classList.contains('positioned')) return;
    const rect = dialog.getBoundingClientRect();
    place(rect.left, rect.top);
  }
  // An expanded panel may also grow as rows, groups or key details appear.
  new ResizeObserver(keepInView).observe(dialog);
  window.addEventListener('resize', keepInView);

  function setCollapsed(collapsed) {
    dialog.classList.toggle('collapsed', collapsed);
		// Chrome can skip wheel events outside the small header when the
		// backdrop is transparent. Listen across the window only while folded.
		if (collapsed) window.addEventListener('wheel', scrollCanvas, { passive: false });
		else window.removeEventListener('wheel', scrollCanvas);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    const action = collapsed ? 'Expand' : 'Collapse';
    toggle.setAttribute('aria-label', action + ' ' + title.textContent);
    toggle.title = action + ' · Alt + arrow keys to move';
  }
  function fold() {
    const collapse = !dialog.classList.contains('collapsed');
    if (collapse) scrollTop = body.scrollTop;
    setCollapsed(collapse);
    keepInView();
    toggle.focus({preventScroll:true});
    if (!collapse) body.scrollTop = scrollTop;
  }
  setCollapsed(false);
  toggle.addEventListener('click', fold);
  header.addEventListener('dblclick', event => {
    if (!event.target.closest('button')) fold();
  });
  header.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || event.target.closest('button')) return;
    event.preventDefault();
    const rect = dialog.getBoundingClientRect();
    drag = {id:event.pointerId, dx:event.clientX - rect.left, dy:event.clientY - rect.top};
    header.setPointerCapture(event.pointerId);
  });
  header.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) place(event.clientX - drag.dx, event.clientY - drag.dy);
  });
  header.addEventListener('lostpointercapture', () => { drag = null; });

	function scrollCanvas(event) {
		if (!dialog.open || event.ctrlKey || event.defaultPrevented) return;
		event.preventDefault();
		const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
		viewport.scrollBy(event.deltaX * scale, event.deltaY * scale);
	}

	dialog.addEventListener('wheel', (event) => {
		if (event.target === dialog && !dialog.classList.contains('collapsed')) scrollCanvas(event);
	}, { passive: false });
  header.addEventListener('keydown', event => {
    const dir = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if (!dir || event.ctrlKey || event.metaKey) return;
    if (event.altKey) {
      const rect = dialog.getBoundingClientRect();
      place(rect.left + dir[0]*20, rect.top + dir[1]*20);
    } else if (dialog.classList.contains('collapsed')) {
      viewport.scrollBy(dir[0]*60, dir[1]*60);
    } else return;
    event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    drag = null;
    setCollapsed(false);
    dialog.classList.remove('positioned');
    dialog.style.removeProperty('left');
    dialog.style.removeProperty('top');
    body.scrollTop = 0;
  });
}
