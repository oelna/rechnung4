const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Compare the pixels painted on the page, including fractional zoom and rounding.
// At each shared edge we cross just the grid, then the margin, then a frame.
async function measureEdges(page) {
	const image = await page.locator('.sheet').screenshot();
	return page.evaluate(async (data) => {
		const img = new Image();
		img.src = 'data:image/png;base64,' + data;
		await img.decode();
		const canvas = document.createElement('canvas');
		canvas.width = img.width;
		canvas.height = img.height;
		const context = canvas.getContext('2d');
		context.drawImage(img, 0, 0);
		const layer = document.querySelector('.page-guides');
		const scale = layer.getBoundingClientRect().width / layer.viewBox.baseVal.width;
		const px = (mm) => Math.round(mm * scale);

		function edge(position, vertical) {
			return [15, 45, 75].map((sample) => {
				const hits = [];
				for (let i = px(position) - 3; i <= px(position) + 3; i++) {
					const x = vertical ? i : px(sample);
					const y = vertical ? px(sample) : i;
					const [r, g, b] = context.getImageData(x, y, 1, 1).data;
					// At fractional positions the faint grid can cover two pixels.
					// Include both, even if one is only a few shades off white.
					if (Math.min(r, g, b) < 255) hits.push(i);
				}
				return hits;
			});
		}

		return {
			left: edge(20, true),
			right: edge(190, true),
			top: edge(20, false),
			bottom: edge(270, false)
		};
	}, image.toString('base64'));
}

(async () => {
	const { createProject, makeText } = await import('../src/model.js');
	const project = createProject();
	project.pages[0].frames = [makeText('Wide', '', 20, 60, 170, 40), makeText('Tall', '', 60, 20, 40, 250)];

	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1690, height: 1590 } });
		await page.addInitScript((project) => {
			localStorage.setItem('invoice-studio:projects:v1', JSON.stringify([project]));
			localStorage.setItem(
				'invoice-studio:settings:v1',
				JSON.stringify({
					gridSize: 10,
					marginTop: 20,
					marginBottom: 27,
					marginLeft: 20,
					marginRight: 20
				})
			);
		}, project);
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		for (const zoom of ['.55', '.7', '.85', '1', '1.25']) {
			await page.selectOption('#zoom', zoom);
			const edges = await measureEdges(page);
			for (const [side, [grid, margin, frame]] of Object.entries(edges)) {
				const label = side + ' at zoom ' + zoom;
				assert.ok(grid.length, label + ' has no visible line');
				assert.deepEqual(margin, grid, label + ' margin');
				assert.deepEqual(frame, grid, label + ' frame');
			}
		}
		console.log('Grid, margins and frame edges share the same pixels at all five zoom levels.');
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
