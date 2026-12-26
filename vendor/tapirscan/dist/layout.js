// Pixel layout rules shared by the core and the browser entry. No WASM imports, so
// the browser entry can validate on the page without loading the core.
/**
 * Whether an image size is within the scanner limits: 3 to 65,535 pixels per
 * side and at most 256 megapixels.
 */
export function validSize(width, height) {
    return (Number.isSafeInteger(width) &&
        Number.isSafeInteger(height) &&
        width >= 3 &&
        height >= 3 &&
        Math.max(width, height) <= 65_535 &&
        width * height <= 256 * 1024 * 1024);
}
/** Validate decoded pixels against the scanner limits without copying them. */
export function pixelLayout(image) {
    if (image === null || typeof image !== "object" || !("data" in image))
        throw new TypeError("Expected ImageData or decoded pixels");
    const { data, width, height } = image;
    const explicit = "channels" in image;
    if (!explicit && !(data instanceof Uint8ClampedArray))
        throw new TypeError("Use ImageData or an explicit buffer with channels");
    const channels = explicit ? image.channels : 4;
    const stride = (explicit ? image.stride : undefined) ?? width * (channels ?? 0);
    const addressed = (height - 1) * stride + width * (channels ?? 0);
    if (!validSize(width, height) ||
        (channels !== 1 && channels !== 3 && channels !== 4) ||
        !Number.isSafeInteger(stride) ||
        stride < width * channels ||
        addressed > 1024 * 1024 * 1024 ||
        !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
        data.byteLength < addressed)
        throw new TypeError("Invalid image dimensions, channels, stride or buffer (maximum 1 GiB)");
    return { data, width, height, channels, stride, addressed };
}
