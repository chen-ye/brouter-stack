import { createWriteStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { bbox } from '@turf/bbox';
import { lineString } from '@turf/helpers';

const SEGMENTS_DIR = process.env.SEGMENTS_DIR || 'segments';
const BROUTER_SEGMENTS_URL = 'https://brouter.de/brouter/segments4/';

export class SegmentManager {
	/**
	 * Calculate the required segment filenames for a given route.
	 */
	static getRequiredSegments(coordinates: [number, number][]): string[] {
		if (!coordinates || coordinates.length < 2) return [];

		// Convert to LineString to calculate bbox
		const line = lineString(coordinates);
		const box = bbox(line); // [minX, minY, maxX, maxY]
		const [minLon, minLat, maxLon, maxLat] = box;

		const segments = new Set<string>();

		// BRouter segments are 5x5 degree tiles
		// Grid aligns to multiples of 5. floor(val/5)*5.
		const startLon = Math.floor(minLon / 5) * 5;
		const endLon = Math.floor(maxLon / 5) * 5;
		const startLat = Math.floor(minLat / 5) * 5;
		const endLat = Math.floor(maxLat / 5) * 5;

		for (let lon = startLon; lon <= endLon; lon += 5) {
			for (let lat = startLat; lat <= endLat; lat += 5) {
				// Naming: E/W + lon + _ + N/S + lat + .rd5
				// e.g., E10_N50.rd5
				const lonPrefix = lon >= 0 ? 'E' : 'W';
				const latPrefix = lat >= 0 ? 'N' : 'S';

				const lonStr = Math.abs(lon).toString();
				const latStr = Math.abs(lat).toString();

				const filename = `${lonPrefix}${lonStr}_${latPrefix}${latStr}.rd5`;
				segments.add(filename);
			}
		}

		return Array.from(segments);
	}

	/**
	 * Ensure that all specified segments exist locally.
	 * Downloads any missing segments.
	 */
	static async ensureSegments(segments: string[]): Promise<void> {
		if (!existsSync(SEGMENTS_DIR)) {
			await fs.mkdir(SEGMENTS_DIR, { recursive: true });
		}

		await Promise.all(
			segments.map(async (segment) => {
				const filePath = path.join(SEGMENTS_DIR, segment);
				if (!existsSync(filePath)) {
					await SegmentManager.downloadSegment(segment, filePath);
				}
			}),
		);
	}

	/**
	 * Download a single segment file.
	 */
	private static async downloadSegment(
		filename: string,
		filePath: string,
	): Promise<void> {
		console.log(`Cache miss: Downloading segment ${filename}...`);
		const url = `${BROUTER_SEGMENTS_URL}${filename}`;

		// Temporary partial file to avoid corrupt files on interrupt
		const tempPath = `${filePath}.part`;

		try {
			const response = await fetch(url);
			if (!response.ok) {
				throw new Error(`Failed to download ${url}: ${response.statusText}`);
			}
			if (!response.body) {
				throw new Error(`No body in response for ${url}`);
			}

			const contentLength = response.headers.get('content-length');
			const total = contentLength ? Number.parseInt(contentLength, 10) : 0;

			const stream = createWriteStream(tempPath);
			const reader = response.body.getReader();

			let loaded = 0;
			let lastLog = 0;

			// Manual reading loop required to track progress, as pipeline doesn't easily expose progress
			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;

					if (value) {
						stream.write(value);
						loaded += value.length;
					}

					if (total) {
						const percent = Math.round((loaded / total) * 100);
						if (percent - lastLog >= 10) {
							console.log(`Downloading ${filename}: ${percent}%`);
							lastLog = percent;
						}
					}
				}
			} finally {
				stream.end();
				// Ensure stream is fully closed before renaming
				await new Promise((resolve) =>
					stream.on('finish', () => resolve(undefined)),
				);
			}

			await fs.rename(tempPath, filePath);
			console.log(`Downloaded ${filename} successfully.`);
		} catch (error) {
			console.error(`Error downloading ${filename}:`, error);
			try {
				if (existsSync(tempPath)) {
					await fs.unlink(tempPath);
				}
				if (existsSync(filePath)) {
					await fs.unlink(filePath);
				}
			} catch (_e) {
				// ignore
			}
			throw error;
		}
	}
}
