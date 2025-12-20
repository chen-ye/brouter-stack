import test from 'node:test';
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
	// Add other fields as needed by clients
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
	// BRouter returns a FeatureCollection
	// The first feature is usually the track (LineString) with properties
	// Subsequent features might be voices/messages if enabled, but middleware asks for geojson

	const trackFeature = brouterGeoJSON.features.find(
		(f) => f.geometry.type === 'LineString',
	);

	if (!trackFeature || trackFeature.geometry.type !== 'LineString') {
		throw new Error('No valid track found in BRouter response');
	}

	const coordinates = trackFeature.geometry.coordinates as [number, number][];

	// Encode polyline
	// mapbox-polyline takes [lat, lon], geojson is [lon, lat]
	const latLons = coordinates.map(
		(coord) => [coord[1], coord[0]] as [number, number],
	);
	const encodedShape = polyline.encode(latLons, 6); // Valhalla uses precision 6

	// Dummy edges for now - BRouter doesn't easily give us edge-by-edge details in simple GeoJSON output
	// to get detailed edges, we'd need to parse the messages or use a different output format.
	// For basic "show me the line" usage, minimal edges might suffice or we leave it empty.
    // However, some clients might crash if edges are empty.
    // We can create one giant edge representing the whole trip if needed, or just return empty.
    // Let's return empty for now and see if clients complain.
	const edges: ValhallaEdge[] = [];

	// Matched points: BRouter snaps internally.
    // We can infer matched points from the input vs output if we really wanted to,
    // but BRouter's GeoJSON doesn't explicitly list "matched input points".
    // We will return a simplified list or empty if not critical.
    // Valhalla docs say matched_points is optional.
	const matched_points: ValhallaMatchedPoint[] = [];

	return {
		edges,
		shape: encodedShape,
		matched_points,
		units: 'kilometers', // BRouter usually metric
	};
}
