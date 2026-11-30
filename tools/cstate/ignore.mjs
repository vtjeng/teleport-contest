// Paths compare.mjs leaves out, each with its reason. A path is the
// generalised path compare-value.mjs reports (array indices and entity ids
// as []). Add a rule only after confirming that js/livesnap.js does not read
// the value, or reads it from another home that the comparison covers.
export const IGNORE = [
];

export function ignored(path) {
    return IGNORE.some(({ pattern }) => pattern.test(path));
}
