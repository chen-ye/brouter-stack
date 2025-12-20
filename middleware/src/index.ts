import { readdir } from 'node:fs/promises';
import process from 'node:process';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { SegmentManager } from './segments.ts';
import { toValhallaResponse, type ValhallaRequest } from './valhalla.ts';

const app = new Hono();

app.use('/*', serveStatic({ root: './public' }));

const port = 3000;
const BROUTER_URL = process.env.BROUTER_URL || 'http://localhost:17777/brouter';

// Helper to query BRouter
async function queryBRouter(
	coordinates: [number, number][],
	profile: string,
): Promise<GeoJSON.FeatureCollection> {
	// Ensure segments exist
	try {
		const requiredSegments = SegmentManager.getRequiredSegments(coordinates);
		await SegmentManager.ensureSegments(requiredSegments);
	} catch (error) {
		console.error('Failed to ensure segments:', error);
		throw new Error('Failed to download required map segments');
	}

	// Format coordinates for BRouter: lon,lat|lon,lat|...
	const lonlats = coordinates
		.map((coord) => `${coord[0]},${coord[1]}`)
		.join('|');

	// Construct BRouter API URL
	const url = new URL(BROUTER_URL);
	url.searchParams.append('lonlats', lonlats);
	url.searchParams.append('profile', profile);
	url.searchParams.append('alternativeidx', '0');
	url.searchParams.append('format', 'geojson');

	const response = await fetch(url.toString());

	if (!response.ok) {
		const text = await response.text();
		console.error('BRouter error:', response.status, text);
		// Throw an error that includes status for proper handling if needed,
		// or just throw generic for now since we want to normalize.
		// For simplicity in this DRY refactor, we'll throw a generic error
		// but ideally we'd pass the status.
		// Let's attach status to the error object.
		const err = new Error(text) as Error & { status: number };
		err.status = response.status;
		throw err;
	}

	return (await response.json()) as GeoJSON.FeatureCollection;
}

app.get('/profiles', async (c) => {
	const profilesDir = process.env.PROFILES_DIR;
	if (!profilesDir) {
		return c.json({ error: 'PROFILES_DIR not configured' }, 500);
	}
	try {
		const files = await readdir(profilesDir);
		const profiles = files
			.filter((f) => f.endsWith('.brf'))
			.map((f) => f.slice(0, -4));
		return c.json(profiles);
	} catch (err: any) {
		console.error('Error reading profiles directory:', err);
		return c.json({ error: 'Failed to list profiles' }, 500);
	}
});

app.post('/match', async (c) => {
	try {
		const body = await c.req.json();
		const { coordinates } = body as { coordinates: [number, number][] };

		if (!coordinates || !Array.isArray(coordinates) || coordinates.length < 2) {
			return c.json(
				{
					error:
						'Invalid coordinates. Expected an array of at least two [lon, lat] pairs.',
				},
				400,
			);
		}

		const data = await queryBRouter(coordinates, 'trekking');
		return c.json(data);
	} catch (error: any) {
		if (error.status) {
			return c.text(error.message, error.status);
		}
		console.error('Error querying BRouter:', error.message);
		return c.json({ error: error.message || 'Internal Server Error' }, 500);
	}
});

app.post('/trace_attributes', async (c) => {
	try {
		const body = await c.req.json();
		const { shape, costing } = body as ValhallaRequest;

		if (!shape || !Array.isArray(shape) || shape.length < 2) {
			return c.json(
				{
					error:
						'Invalid shape. Expected an array of at least two location objects.',
				},
				400,
			);
		}

		// Convert Valhalla shape to BRouter coordinates [lon, lat]
		const coordinates: [number, number][] = shape.map((loc) => [
			loc.lon,
			loc.lat,
		]);

		// Map Valhalla costing to BRouter profile
		// auto -> car-vario, bicycle -> trekking, pedestrian -> hiking
		let profile = 'trekking';
		if (costing === 'auto') profile = 'car-vario'; // Ensure this profile exists

		const data = await queryBRouter(coordinates, profile);
		const valhallaResponse = toValhallaResponse(data);

		return c.json(valhallaResponse);
	} catch (error: any) {
		if (error.status) {
			return c.text(error.message, error.status);
		}
		console.error('Error processing trace_attributes:', error.message);
		return c.json({ error: error.message || 'Internal Server Error' }, 500);
	}
});

console.log(`Server is running on http://localhost:${port}`);

// Valhalla Proxy for comparison
app.post('/valhalla-proxy', async (c) => {
	try {
        const body = await c.req.json();
		const response = await fetch('https://valhalla1.openstreetmap.de/trace_attributes', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		});

		if (!response.ok) {
            const text = await response.text();
			return c.text(text, response.status as any);
		}

		const data = await response.json();
		return c.json(data);
	} catch (error) {
		console.error('Valhalla Proxy error:', error);
		return c.text('Failed to proxy request to Valhalla', 500);
	}
});

serve({
	fetch: app.fetch,
	port,
});
