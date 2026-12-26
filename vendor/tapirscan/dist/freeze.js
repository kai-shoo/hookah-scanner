/** Freeze plain result data in place, so results stay immutable at runtime. */
export function freeze(value) {
    for (const child of Object.values(value))
        if (child !== null && typeof child === "object")
            freeze(child);
    return Object.freeze(value);
}
