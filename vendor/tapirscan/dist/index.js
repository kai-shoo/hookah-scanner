import { hasKey, maskFor, resolveFormats, } from "./multiformat/formats.js";
import { freeze } from "./freeze.js";
import { pixelLayout } from "./layout.js";
import { registerRowScan } from "./row-scan.js";
import { RustScannerSession, ScannerError } from "./rust-session.js";
import { wasmSupported } from "./support.js";
export { commonFormats, commonLinearFormats, linearFormats, matrixFormats, retailFormats, } from "./multiformat/formats.js";
export { ScannerError } from "./rust-session.js";
const modes = {
    low: { id: 0, file: "low.wasm" },
    medium: { id: 1, file: "medium.wasm" },
    high: { id: 2, file: "high.wasm" },
    "very-high": { id: 3, file: "very-high.wasm" },
};
const turboFiles = {
    2: "experimental-turbo2.wasm",
    4: "experimental-turbo4.wasm",
    8: "experimental-turbo8.wasm",
    16: "experimental-turbo16.wasm",
};
const addOnPolicies = { ignore: 0, read: 1, require: 2 };
function pixels(image) {
    const { data, width, height, channels, stride } = pixelLayout(image);
    return {
        data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        width,
        height,
        channels,
        stride,
    };
}
// The package's wasm/ directory. Bundlers (Turbopack, webpack, Vite) resolve
// `new URL("literal", import.meta.url)` as a file and fail on a directory; browser
// bundles load WASM through tapirscan/browser's static per-file URLs instead.
// A module inlined into a blob: or data: worker cannot tell where the package is.
function packagedWasm() {
    const url = new URL(import.meta.url);
    if (url.protocol === "blob:" || url.protocol === "data:")
        return undefined;
    url.pathname = url.pathname.replace(/[^/]*\/[^/]*$/, "wasm/");
    return url;
}
// Relative URLs resolve against the page or worker in browsers and the module in
// Node. A blob: URL cannot be a base, so a blob: worker resolves against its origin.
function relativeBase() {
    if (typeof location === "undefined")
        return import.meta.url;
    return location.protocol === "blob:" ? `${location.origin}/` : location.href;
}
// Bound retained WASM bytes across stable modes, experimental presets and custom URLs.
const wasmLoads = new Map();
function loadDefault(url) {
    const key = url.href;
    const cached = wasmLoads.get(key);
    if (cached)
        return cached;
    const pending = readWasm(url).catch((error) => {
        if (wasmLoads.get(key) === pending)
            wasmLoads.delete(key);
        throw error;
    });
    wasmLoads.set(key, pending);
    if (wasmLoads.size > 4) {
        const oldest = wasmLoads.keys().next().value;
        if (oldest !== undefined)
            wasmLoads.delete(oldest);
    }
    return pending;
}
async function readWasm(url) {
    if (url.protocol === "file:") {
        const nodeFs = "node:fs/promises";
        const fs = (await import(/* @vite-ignore */ nodeFs));
        return new Uint8Array(await fs.readFile(url)).buffer;
    }
    const response = await fetch(url);
    if (!response.ok)
        throw new Error(`WASM load failed: ${String(response.status)}`);
    return response.arrayBuffer();
}
function wireResult(value) {
    if (value === null ||
        typeof value !== "object" ||
        !("barcodes" in value) ||
        !Array.isArray(value.barcodes) ||
        !("undecoded" in value) ||
        !Array.isArray(value.undecoded) ||
        !("image" in value) ||
        value.image === null ||
        typeof value.image !== "object" ||
        !("mode" in value) ||
        typeof value.mode !== "string" ||
        !hasKey(modes, value.mode))
        throw new ScannerError("invalid_output", "Scanner returned an invalid result");
    return value;
}
function publicResult(raw, elapsedMs, experimentalTurbo) {
    if (!raw.debug)
        throw new ScannerError("invalid_output", "Scanner omitted requested diagnostics");
    const barcodes = raw.barcodes;
    const undecoded = raw.undecoded.map(({ format, polygon }) => ({
        format: format ?? "Unknown",
        polygon,
    }));
    const regions = {
        proposals: raw.debug.localization?.proposals ?? null,
        searchWindows: raw.debug.searchWindows ?? null,
        undecoded,
    };
    return freeze({
        barcodes,
        values: barcodes.map((b) => b.text),
        best: bestOf(barcodes),
        image: raw.image,
        ...(experimentalTurbo === undefined ? { mode: raw.mode } : { experimentalTurbo }),
        elapsedMs,
        undecoded,
        diagnostics: { ...raw.debug, regions },
    });
}
/** A reusable scanner. Results own their data and remain valid after later scans or disposal. */
export class Scanner {
    host;
    mode;
    configuredFormats;
    addOnPolicy;
    experimentalTurbo;
    constructor(host, 
    /** Effort mode, fixed at creation; undefined for Turbo presets. */
    mode, configuredFormats, addOnPolicy, 
    /** @experimental Selected Turbo preset, fixed at creation. */
    experimentalTurbo) {
        this.host = host;
        this.mode = mode;
        this.configuredFormats = configuredFormats;
        this.addOnPolicy = addOnPolicy;
        this.experimentalTurbo = experimentalTurbo;
        Object.freeze(configuredFormats);
        // The browser worker streams large decoded images through this internal path.
        registerRowScan(this, (image, read, options, inspect) => {
            // Time spent producing rows (decoding, reading the canvas) is not scan time,
            // so elapsedMs matches inspecting the same pixels as one buffer.
            let reading = 0;
            const timedRead = (y, count, target) => {
                const readStart = performance.now();
                try {
                    read(y, count, target);
                }
                finally {
                    reading += performance.now() - readStart;
                }
            };
            const start = performance.now();
            const raw = this.host.scanRows(image, timedRead, ...scanArguments(options, inspect));
            return inspect
                ? publicResult(wireResult(raw), Math.max(0, performance.now() - start - reading), this.experimentalTurbo)
                : scanResult(raw);
        });
    }
    /** Default formats, fixed at creation; individual scans may override them. */
    get formats() {
        return this.configuredFormats;
    }
    get eanAddOnPolicy() {
        return this.addOnPolicy;
    }
    static async create(options = {}) {
        validateOptionsObject(options, "scanner");
        for (const key of Object.keys(options))
            if (![
                "mode",
                "experimentalTurbo",
                "formats",
                "wasmBaseUrl",
                "loadWasm",
                "eanAddOnPolicy",
            ].includes(key))
                throw new TypeError(`Unknown scanner option: ${key}`);
        const turbo = options.experimentalTurbo;
        if (turbo !== undefined) {
            if (typeof turbo !== "number" || !hasKey(turboFiles, turbo))
                throw new TypeError("experimentalTurbo must be 2, 4, 8 or 16");
            if (options.mode !== undefined)
                throw new TypeError("Choose mode or experimentalTurbo, not both");
            if (options.eanAddOnPolicy !== undefined && options.eanAddOnPolicy !== "ignore")
                throw new TypeError('experimentalTurbo requires eanAddOnPolicy: "ignore"');
        }
        // Only undefined or a supported string: null or objects that stringify to a mode are errors.
        if (options.mode !== undefined &&
            (typeof options.mode !== "string" || !hasKey(modes, options.mode)))
            throw new TypeError("Unknown scanner mode");
        const mode = turbo === undefined ? (options.mode ?? "medium") : "low";
        const formats = resolveFormats(options.formats);
        const addOnPolicy = options.eanAddOnPolicy === undefined ? "ignore" : options.eanAddOnPolicy;
        if (typeof addOnPolicy !== "string" || !hasKey(addOnPolicies, addOnPolicy))
            throw new TypeError('eanAddOnPolicy must be "ignore", "read" or "require"');
        if (options.loadWasm !== undefined && typeof options.loadWasm !== "function")
            throw new TypeError("loadWasm must be a function");
        if (options.wasmBaseUrl !== undefined &&
            typeof options.wasmBaseUrl !== "string" &&
            !(options.wasmBaseUrl instanceof URL))
            throw new TypeError("wasmBaseUrl must be a string or URL");
        // Checked before loading, so an unsupported runtime downloads nothing.
        if (!wasmSupported())
            throw new ScannerError("unsupported", "Tapirscan needs WebAssembly SIMD, which this runtime lacks");
        let base;
        try {
            base =
                options.wasmBaseUrl === undefined
                    ? (packagedWasm() ?? (options.loadWasm && new URL(relativeBase())))
                    : new URL(options.wasmBaseUrl, relativeBase());
        }
        catch {
            base = undefined;
        }
        if (base === undefined)
            throw new TypeError(options.wasmBaseUrl === undefined
                ? "Tapirscan cannot locate its WASM files from a blob: or data: URL; set an absolute wasmBaseUrl or loadWasm"
                : "wasmBaseUrl cannot be resolved here; use an absolute URL");
        if (!base.pathname.endsWith("/"))
            base.pathname += "/";
        const selected = modes[mode];
        const bytes = await (options.loadWasm ?? loadDefault)(new URL(turbo === undefined ? selected.file : turboFiles[turbo], base));
        const host = await RustScannerSession.create(bytes, selected.id, maskFor(formats), addOnPolicies[addOnPolicy], turbo);
        // Turbo presets run in the Low engine slot but have no effort mode of their own.
        return new Scanner(host, turbo === undefined ? mode : undefined, formats, addOnPolicy, turbo);
    }
    /** Decode barcodes with positions. Use inspect() for diagnostic evidence. */
    scan(inputImage, options = {}) {
        return scanResult(this.host.scan(pixels(inputImage), ...scanArguments(options, false)));
    }
    /** Inspect barcodes, unread regions, timing and engine diagnostics. */
    inspect(inputImage, options = {}) {
        const start = performance.now();
        const raw = wireResult(this.host.scan(pixels(inputImage), ...scanArguments(options, true)));
        return publicResult(raw, performance.now() - start, this.experimentalTurbo);
    }
    /** Release the WASM session. Repeated disposal is safe; scanning afterward fails. */
    dispose() {
        this.host.dispose();
    }
}
function validateOptionsObject(input, kind) {
    if (input === null || typeof input !== "object" || Array.isArray(input))
        throw new TypeError(`Invalid ${kind} options`);
}
/** Validate once for direct, worker, and row-streamed scans. Zero keeps the configured formats. */
function scanArguments(options, inspect) {
    validateOptionsObject(options, "scan");
    for (const key of Object.keys(options))
        if (key !== "formats" && key !== "stopAfterFirst")
            throw new TypeError(`Unknown scan option: ${key}`);
    const first = options.stopAfterFirst;
    if (first !== undefined && typeof first !== "boolean")
        throw new TypeError("stopAfterFirst must be a boolean");
    return [
        (inspect ? 2 : 0) | (first ? 4 : 0),
        options.formats === undefined ? 0 : maskFor(resolveFormats(options.formats)),
    ];
}
function scanResult(raw) {
    if (raw === null ||
        typeof raw !== "object" ||
        !("barcodes" in raw) ||
        !Array.isArray(raw.barcodes))
        throw new ScannerError("invalid_output", "Scanner returned an invalid barcode list");
    const barcodes = raw.barcodes;
    return freeze({
        barcodes,
        values: barcodes.map((barcode) => barcode.text),
        best: bestOf(barcodes),
    });
}
/** Highest support, keeping the first read on ties; undefined when empty. */
function bestOf(barcodes) {
    let winner;
    for (const barcode of barcodes)
        if (!winner || barcode.support > winner.support)
            winner = barcode;
    return winner;
}
/** Scan one image with automatic cleanup. Reuse Scanner for a stream of images. */
export async function scan(image, options = {}) {
    validateOptionsObject(options, "scanner");
    const { stopAfterFirst, ...configuration } = options;
    const scanner = await Scanner.create(configuration);
    try {
        return scanner.scan(image, { stopAfterFirst });
    }
    finally {
        scanner.dispose();
    }
}
/** Inspect one image with automatic cleanup. */
export async function inspect(image, options = {}) {
    validateOptionsObject(options, "scanner");
    const { stopAfterFirst, ...configuration } = options;
    const scanner = await Scanner.create(configuration);
    try {
        return scanner.inspect(image, { stopAfterFirst });
    }
    finally {
        scanner.dispose();
    }
}
