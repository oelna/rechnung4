import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeFrames, geometrySnapshot, moveFrames, transferFrames } from '../src/layout.js';
import { maxFramesPerPage } from '../src/model.js';

const page = { width: 210, height: 297 };
const sample = () => [
	{ x: 54, y: 120, w: 26, h: 31 },
	{ x: 20, y: 16, w: 92, h: 27 },
	{ x: 75, y: 41, w: 116, h: 41 },
	{ x: 24, y: 160, w: 24, h: 20 }
];

test('aligns different frame sizes to the edges and center of the selection bounds', () => {
	for (const [axis, size, start, end] of [['x', 'w', 20, 191], ['y', 'h', 16, 180]]) {
		for (const [mode, factor] of [['start', 0], ['center', .5], ['end', 1]]) {
			const frames = sample();
			const original = sample();
			arrangeFrames(page, frames, axis, mode);
			for (const [i, frame] of frames.entries()) {
				assert.equal(frame[axis] + factor * frame[size], start + (end - start) * factor);
				assert.deepEqual(frame, { ...original[i], [axis]: frame[axis] });
			}
		}
	}
});

test('distribution uses center order, retains the extremes and preserves layer order', () => {
	for (const [axis, size] of [['x', 'w'], ['y', 'h']]) {
		const frames = sample();
		const original = sample();
		const center = frame => frame[axis] + frame[size] / 2;
		const sorted = [...frames].sort((a, b) => center(a) - center(b));
		const first = center(sorted[0]);
		const last = center(sorted.at(-1));
		arrangeFrames(page, frames, axis, 'distribute');
		assert.equal(center(sorted[0]), first);
		assert.equal(center(sorted.at(-1)), last);
		for (const [i, frame] of sorted.entries()) {
			assert.ok(Math.abs(center(frame) - first - (last - first) * i / 3) < 1e-8);
		}
		for (const [i, frame] of frames.entries()) {
			assert.deepEqual(frame, { ...original[i], [axis]: frame[axis] });
		}
	}
});

test('distribution never partially applies a layout that would push a frame off the page', () => {
	const frames = [
		{ x: 1, w: 12 },
		{ x: 4, w: 12 },
		{ x: 0, w: 190 },
		{ x: 100, w: 20 }
	];
	const original = structuredClone(frames);
	assert.throws(() => arrangeFrames(page, frames, 'x', 'distribute'), /within the page/);
	assert.deepEqual(frames, original);
});

test('group moves stop together at the page edges and are relative to the drag origin', () => {
	const frames = sample();
	const before = geometrySnapshot(frames);
	for (const [distance, dx, dy] of [[-300, -20, -16], [300, 19, 117], [3, 3, 3]]) {
		moveFrames(page, before, distance, distance);
		for (const [frame, original] of before) {
			assert.deepEqual(frame, { ...original, x: original.x + dx, y: original.y + dy });
		}
	}
});

test('moving to a smaller page shifts a group just enough to fit and preserves stacking', () => {
	const source = { ...page, frames: sample() };
	const destination = { width: 130, height: 85, frames: [] };
	const [a, b, c, d] = source.frames;
	const indices = transferFrames(source, destination, geometrySnapshot([d, a]));
	assert.deepEqual(source.frames, [b, c]);
	assert.deepEqual(destination.frames, [a, d]);
	assert.deepEqual([...indices], [[a, 0], [d, 3]]);
	assert.deepEqual(a, { x: 54, y: 25, w: 26, h: 31 });
	assert.deepEqual(d, { x: 24, y: 65, w: 24, h: 20 });
});

test('a selection that cannot fit leaves both pages and all frame positions unchanged', () => {
	const source = { ...page, frames: sample() };
	const before = geometrySnapshot(source.frames);
	const small = { width: 130, height: 240, frames: [] };
	const full = { ...page, frames: Array.from({ length: maxFramesPerPage }, () => ({})) };
	assert.throws(() => transferFrames(source, small, before), /too large/);
	assert.throws(() => transferFrames(source, full, before), /up to/);
	assert.deepEqual(source.frames, sample());
	assert.equal(small.frames.length, 0);
	assert.equal(full.frames.length, maxFramesPerPage);
});
