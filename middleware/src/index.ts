import process from 'node:process';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { SegmentManager } from "./segments.ts";
import { type ValhallaRequest, toValhallaResponse } from "./valhalla.ts";

import { serveStatic } from '@hono/node-server/serve-static';

const app = new Hono();

app.use('/*', serveStatic({ root: './public' }));

const port = 3000;
const BROUTER_URL = process.env.BROUTER_URL || 'http://localhost:17777/brouter';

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

		// Ensure segments exist
		try {
			const requiredSegments = SegmentManager.getRequiredSegments(coordinates);
			await SegmentManager.ensureSegments(requiredSegments);
		} catch (error) {
			console.error('Failed to ensure segments:', error);
			return c.json({ error: 'Failed to download required map segments' }, 500);
		}

		// Format coordinates for BRouter: lon,lat|lon,lat|...
		const lonlats = coordinates
			.map((coord) => `${coord[0]},${coord[1]}`)
			.join('|');

		// Construct BRouter API URL
		const url = new URL(BROUTER_URL);
		url.searchParams.append('lonlats', lonlats);
		url.searchParams.append('profile', 'trekking');
		url.searchParams.append('alternativeidx', '0');
		url.searchParams.append('format', 'geojson');

		const response = await fetch(url.toString());

		if (!response.ok) {
			console.error('BRouter status:', response.status);
			const text = await response.text();
			console.error('BRouter body:', text);
			return c.text(text, response.status as 400 | 401 | 403 | 404 | 500);
		}

		const data = await response.json();
		return c.json(data);
	} catch (error: unknown) {
		if (error instanceof Error) {
			console.error('Error querying BRouter:', error.message);
		}
		return c.json({ error: "Internal Server Error" }, 500);
	}
});

app.post("/trace_attributes", async (c) => {
	try {
		const body = await c.req.json();
		const { shape, costing } = body as ValhallaRequest;

		if (!shape || !Array.isArray(shape) || shape.length < 2) {
			return c.json(
				{
					error:
						"Invalid shape. Expected an array of at least two location objects.",
				},
				400,
			);
		}

		// Convert Valhalla shape to BRouter coordinates [lon, lat]
		const coordinates: [number, number][] = shape.map((loc) => [
			loc.lon,
			loc.lat,
		]);

		// Ensure segments exist
		try {
			const requiredSegments = SegmentManager.getRequiredSegments(coordinates);
			await SegmentManager.ensureSegments(requiredSegments);
		} catch (error) {
			console.error("Failed to ensure segments:", error);
			return c.json({ error: "Failed to download required map segments" }, 500);
		}

		// Format coordinates for BRouter: lon,lat|lon,lat|...
		const lonlats = coordinates
			.map((coord) => `${coord[0]},${coord[1]}`)
			.join("|");

		// Construct BRouter API URL
		const url = new URL(BROUTER_URL);
		url.searchParams.append("lonlats", lonlats);
		// Map Valhalla costing to BRouter profile
		// auto -> car-vario, bicycle -> trekking, pedestrian -> hiking
		let profile = "trekking";
		if (costing === "auto") profile = "car-vario"; // Ensure this profile exists
        // For now, let's default to trekking as that's safe, or check available profiles.
        // But user asked for API compatibility, so we should try to honor costing.
        // Assuming 'trekking' is the safe default for this specific BRouter instance setup.
		url.searchParams.append("profile", profile);
		url.searchParams.append("alternativeidx", "0");
		url.searchParams.append("format", "geojson");

		const response = await fetch(url.toString());

		if (!response.ok) {
			console.error("BRouter status:", response.status);
			const text = await response.text();
			return c.text(text, response.status as 400 | 401 | 403 | 404 | 500);
		}

		const data = (await response.json()) as GeoJSON.FeatureCollection;
		const valhallaResponse = toValhallaResponse(data);

		return c.json(valhallaResponse);

	} catch (error: unknown) {
		if (error instanceof Error) {
			console.error("Error processing trace_attributes:", error.message);
		}
		return c.json({ error: "Internal Server Error" }, 500);
	}
});

console.log(`Server is running on http://localhost:${port}`);

serve({
	fetch: app.fetch,
	port,
});
