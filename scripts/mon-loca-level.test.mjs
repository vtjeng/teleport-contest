import assert from 'node:assert/strict';
import test from 'node:test';
import { QUEST_LEVEL_LOADERS } from '../js/quest_levels.js';

test('Mon-loca has a production loader for the whole Monk locate program', () => {
    assert.equal(typeof QUEST_LEVEL_LOADERS['Mon-loca'], 'function');
});
