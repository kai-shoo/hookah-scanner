export { workingPixels } from "./rust-session.js";
const rowScans = new WeakMap();
/** Called by each Scanner as it is constructed. */
export function registerRowScan(scanner, scan) {
    rowScans.set(scanner, scan);
}
/**
 * Scan an image above the working size row by row: `read` fills each chunk on
 * demand. Results equal scanning the same pixels as one buffer.
 */
export function scanRows(scanner, image, read, options, inspect) {
    const scan = rowScans.get(scanner);
    if (!scan)
        throw new TypeError("Expected a scanner");
    return scan(image, read, options, inspect);
}
