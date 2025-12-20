import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

// Assuming the service is running via Docker Compose on port 8090
// or locally on 3000. We'll try 8090 first as this is the primary "E2E" target.
const API_URL = process.env.API_URL || 'http://localhost:8090/match';

const TEST_DATA_PATH = path.resolve(
	process.cwd(),
	'../testdata/test-route.geojson',
);

test('POST /match - should work with real route and download segments', async (t) => {
	if (!fs.existsSync(TEST_DATA_PATH)) {
		// Try resolving relative to src if cwd is not project root
		// But assuming npm test run from middleware root
		console.warn(`Test data not found at ${TEST_DATA_PATH}, skipping test.`);
		t.skip('Test data not found');
		return;
	}

	const raw = fs.readFileSync(TEST_DATA_PATH, 'utf-8');
	const geojson = JSON.parse(raw);

	// Extract coordinates from the first feature (LineString)
	// FeatureCollection -> features[0] -> geometry -> coordinates
	const coordinates = geojson.features[0].geometry.coordinates;

	console.log(`Sending ${coordinates.length} coordinates to ${API_URL}...`);

	try {
		const response = await fetch(API_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ coordinates }),
		});

		if (response.status !== 200) {
			const text = await response.text();
			console.error('Response error:', text);
		}

		assert.strictEqual(response.status, 200, 'Should return 200 OK');

		const data = (await response.json()) as GeoJSON.FeatureCollection;
		assert.strictEqual(
			data.type,
			'FeatureCollection',
			'Should return a FeatureCollection',
		);
		assert.ok(data.features.length > 0, 'Should have features');
	} catch (error) {
		console.error('Fetch failed:', error);
		throw error;
	}
});
