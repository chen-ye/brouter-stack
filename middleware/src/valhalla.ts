import polyline from '@mapbox/polyline';

export interface ValhallaLocation {
	lat: number;
	lon: number;
	type?: string;
}

export interface ValhallaRequest {
	shape: ValhallaLocation[];
	costing?: string;
	shape_match?: string;
	filters?: {
		attributes?: string[];
		action?: string;
	};
}

export interface ValhallaMatchedPoint {
	lat: number;
	lon: number;
	type: string;
	edge_index: number;
	distance_from_start: number;
	distance_from_trace_point: number;
}

export interface ValhallaEdge {
	way_id: number;
	names: string[];
	length: number;
	speed: number;

	// Additional fields helpful for debugging/display
	begin_shape_index: number;
	end_shape_index: number;
	attributes?: Record<string, string>;
}

export interface ValhallaResponse {
	edges: ValhallaEdge[];
	shape: string; // encoded polyline
	matched_points: ValhallaMatchedPoint[];
	units: string;
}

export function toValhallaResponse(
	brouterGeoJSON: GeoJSON.FeatureCollection,
): ValhallaResponse {
	const trackFeature = brouterGeoJSON.features.find(
		(f) => f.geometry.type === 'LineString',
	);

	if (!trackFeature || trackFeature.geometry.type !== 'LineString') {
		throw new Error('No valid track found in BRouter response');
	}

	const coordinates = trackFeature.geometry.coordinates as [number, number][];
	const properties = trackFeature.properties || {};

	// 1. Encode Polyline
	// mapbox-polyline takes [lat, lon], geojson is [lon, lat]
	const latLons = coordinates.map(
		(coord) => [coord[1], coord[0]] as [number, number],
	);
	const encodedShape = polyline.encode(latLons, 6);

	// 2. Parse Messages to extract Edges
	const edges: ValhallaEdge[] = [];
	const messages = properties.messages as string[][] | undefined;

	// Map "lon,lat" (micro-degrees) to attributes
	const messageMap = new Map<string, Record<string, string>>();

	if (messages && Array.isArray(messages) && messages.length > 1) {
		const headers = messages[0];
		const tagsIdx = headers.indexOf('WayTags');
		const lonIdx = headers.indexOf('Longitude');
		const latIdx = headers.indexOf('Latitude');

		for (let i = 1; i < messages.length; i++) {
			const row = messages[i];
			const lon = parseInt(row[lonIdx], 10);
			const lat = parseInt(row[latIdx], 10);
			const key = `${lon},${lat}`;

			const tagString = row[tagsIdx];
			const tags: Record<string, string> = {};
			if (tagString) {
				tagString.split(' ').forEach((tag) => {
					const parts = tag.split('=');
					if (parts.length >= 2) {
						tags[parts[0]] = parts.slice(1).join('=');
					} else if (parts[0]) {
						tags[parts[0]] = 'yes';
					}
				});
			}
			messageMap.set(key, tags);
		}
	}

	// 3. Build Edges by traversing coordinates
	let currentBeginIndex = 0;
	// Try to get initial attributes from start point
	let currentAttributes: Record<string, string> = {};
	const startKey = `${Math.round(coordinates[0][0] * 1000000)},${Math.round(coordinates[0][1] * 1000000)}`;
	if (messageMap.has(startKey)) {
		currentAttributes = messageMap.get(startKey)!;
	}

	for (let i = 1; i < coordinates.length; i++) {
		const coord = coordinates[i];
		// Check if this point triggers a new message (is a new key point)
		const microLon = Math.round(coord[0] * 1000000);
		const microLat = Math.round(coord[1] * 1000000);
		const key = `${microLon},${microLat}`;

		if (messageMap.has(key)) {
			// Get new attributes
			const newAttributes = messageMap.get(key)!;

            // Only split edge if attributes drastically change?
            // For now, let's split on every message to be safe and precise as per user request.
            // But we can check for equality to merge segments.
            // BRouter messages might just be "junctions" without tag changes.
            // But let's stick to the message points as segment boundaries.

			// End current edge here
			edges.push({
				way_id: 0, // Placeholder
				names: [], // Placeholder
				length: 0, // Calculate actual length if needed
				speed: 0,
				begin_shape_index: currentBeginIndex,
				end_shape_index: i,
				attributes: { ...currentAttributes },
			});

			// Start new edge
			currentBeginIndex = i;
			currentAttributes = newAttributes;
		}
	}

	// Close final edge
	if (currentBeginIndex < coordinates.length) {
		edges.push({
			way_id: 0,
			names: [],
			length: 0,
			speed: 0,
			begin_shape_index: currentBeginIndex,
			end_shape_index: coordinates.length - 1,
			attributes: { ...currentAttributes },
		});
	}

	// 4. Matched Points (Dummy implementation for now)
	const matched_points: ValhallaMatchedPoint[] = coordinates.map((c, i) => ({
		lat: c[1],
		lon: c[0],
		type: 'matched',
		edge_index: 0, // simplifying
		distance_from_start: 0,
		distance_from_trace_point: 0,
	}));

	return {
		edges,
		shape: encodedShape,
		matched_points,
		units: 'kilometers',
	};
}
