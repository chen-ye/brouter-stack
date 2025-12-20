import assert from 'node:assert';
import process from 'node:process';
import { test } from 'node:test';

import fs from 'node:fs';
import path from 'node:path';

const API_URL = process.env.API_URL || 'http://localhost:8090/trace_attributes';

test('POST /trace_attributes - should accept Valhalla format and return Valhalla response', async (t) => {
    // Load test route from file
    const testDataPath = path.join(process.cwd(), '../testdata/test-route.geojson');
    const testData = JSON.parse(fs.readFileSync(testDataPath, 'utf8'));

    // Extract coordinates from the first feature (assuming it's a LineString)
    const coordinates = testData.features[0].geometry.coordinates;
    const shape = coordinates.map((coord: number[]) => ({
        lon: coord[0],
        lat: coord[1]
    }));

    const payload = {
        shape,
        costing: "auto",
        shape_match: "map_snap"
    };

    console.log(`Sending Valhalla request to ${API_URL}...`);

    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (response.status !== 200) {
            const text = await response.text();
            console.error('Response error:', text);
        }

        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const data = await response.json() as any;

        // precise validation of response structure based on my implementation
        assert.ok(data.shape, 'Response should have a shape (encoded polyline)');
        assert.strictEqual(typeof data.shape, 'string', 'Shape should be a string');
        assert.ok(Array.isArray(data.edges), 'Response should have edges array');
        assert.ok(Array.isArray(data.matched_points), 'Response should have matched_points array');
        assert.strictEqual(data.units, 'kilometers', 'Units should be kilometers');

    } catch (error) {
        console.error('Fetch failed:', error);
        throw error;
    }
});
