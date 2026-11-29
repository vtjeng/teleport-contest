// Placeholder: the monster, object, timer and light-source records of the
// Livesnap export are being written; see js/livesnap.js.
import { monsterId, objectId } from './livesnap.js';

export const monsterRecord = (w, mon) => ({ id: monsterId(mon) });
export const objectRecord = (w, obj) => ({ id: objectId(obj) });
export const lightRecord = (w, ls, n) => ({ id: `light:${n}` });
// Placeholder until the full record is written: the monster appears as itself.
export const monsterAppearance = (w, mon) => ({ kind: 'self', value: null });
