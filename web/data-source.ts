import { Entry } from "./types";

interface DataSource {
	fetchData(): Promise<Entry[]>;
}

const DATA_SOURCE_URLS = [
	"https://raw.githubusercontent.com/rolldown/metric/main/metric.json",
	"https://raw.githubusercontent.com/rolldown/benchmark-results-storage/main/benchmark-node-output.jsonl",
];

class NetWorkDataSource implements DataSource {
	constructor(private url: string) {}

	async fetchData(): Promise<Entry[]> {
		const res = await fetch(this.url);
		if (!res.ok) {
			throw new Error(`HTTP ${res.status} fetching ${this.url}`);
		}
		const data = await res.text();
		const entries: Entry[] = data
			.split("\n")
			.filter(Boolean)
			.map((it) => JSON.parse(it));
		return entries;
	}
}

export interface DataSourceResult {
	entries: Entry[];
	failedUrls: string[];
}

export async function initDataSource(): Promise<DataSourceResult> {
	// Both sources are Entry-schema JSON lines; the benchmark one carries
	// `metric`/`unit` per line ("production build time" in ms, "peak memory"
	// in byte), so no normalization happens here anymore.
	const settled = await Promise.allSettled(
		DATA_SOURCE_URLS.map((url) => new NetWorkDataSource(url).fetchData()),
	);
	const entries: Entry[] = [];
	const failedUrls: string[] = [];

	settled.forEach((result, idx) => {
		if (result.status === "fulfilled") {
			entries.push(...result.value);
		} else {
			failedUrls.push(DATA_SOURCE_URLS[idx]);
			console.error(result.reason);
		}
	});

	if (failedUrls.length === DATA_SOURCE_URLS.length) {
		throw new Error("All benchmark data sources failed to load.");
	}

	return { entries, failedUrls };
}
