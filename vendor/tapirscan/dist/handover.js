// Bitmaps that tapirscan/camera hands to a tapirscan/browser scanner, which then
// sends them to its worker without the copy it otherwise makes. Internal.
const handedOver = new WeakSet();
/** Give up `bitmap`: a scanner that receives it may transfer and close it. */
export function handOver(bitmap) {
    handedOver.add(bitmap);
}
/** Whether `bitmap` was handed over; true once, for the scan that takes it. */
export function takeOver(bitmap) {
    return handedOver.delete(bitmap);
}
