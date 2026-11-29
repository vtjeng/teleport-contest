// Tutorial special-level description.
// C/Lua ref: dat/tut-1.lua. Descriptor order is PRNG-significant.

import {
    PM_KNIGHT,
    PM_LICHEN,
    PM_MONK,
    PM_WOLF,
    PM_YELLOW_MOLD,
} from './monsters.js';
import {
    APPLE,
    BOULDER,
    CANDY_BAR,
    CORPSE,
    DAGGER,
    KNIFE,
    LARGE_BOX,
    LEATHER_ARMOR,
    LEATHER_GLOVES,
    POT_OBJECT_DETECTION,
    RIN_LEVITATION,
    ROCK,
    SCR_REMOVE_CURSE,
    SLING,
    SPE_LIGHT,
    WAN_SECRET_DOOR_DETECTION,
} from './objects.js';
import {
    bindingAt,
    commandKeyCode,
    createCommandBindingModel,
    visibleCommandKey,
} from './command_bindings.js';
import { selection_match } from './bigrm.js';
import { selection_area } from './themerooms.js';

export const TUTORIAL_MAP = Object.freeze([
    '---------------------------------------------------------------------------',
    '|-.--|.......|......|..S....|.F.......|.............|.......|.............|',
    '|.-..........|......|--|....|.F.....|.|S-------.....|.....................|',
    '||.--|.......|..T......|....|.F.....|.|.......|.....|.......|.............|',
    '||.|.|.......|......|-.|....|.F.....|.|.......|.....|--------.............|',
    '||.|.|.......|......||.|-.-----------.-.......|-S----.....................|',
    '|-+-S---------..---.||........................|...|.......................|',
    '|......|          |.-------------------.......|...|....--S----............|',
    '|......|  ######  |.........|      |..S.......|...|....|.....|............|',
    '|----.-| -+-   #  |.....---.|######+..|.......S...|....|.....|............|',
    '|----+----.----+---.|.--|.|.|#     ------------...|....|.....F............|',
    '|........|.|......|.|...F...|#  ........|.....+...|....|.....|............|',
    '|.P......-S|......|------.---# .........|.....|...|....-------........----|',
    '|..........|......+.|...|.|.S# ..--S-----.....|LLL|..................|..| |',
    '|.W......---......|.|.|.|.|.|# ..|......|.....|LLL|..................|..--|',
    '|....Z.L.S.F......|.|.|.|.---#   |......+.....|...|..................|..|.|',
    '|........|--......|...|.....|####+......|.....|...+..................||...|',
    '---------------------------------------------------------------------------',
]);

export const TUTORIAL_SECOND_LEVEL_MAP = Object.freeze([
    '--------------',
    '|............|',
    '|............|',
    '|............|',
    '|............|',
    '|............|',
    '|............|',
    '--------------',
]);

// gc.Cmd, which options.c initoptions() builds once from the configuration
// file and the option and key-binding menus then change in place.
function liveCommandBindings(state) {
    state.commandBindings ??= createCommandBindingModel(state);
    return state.commandBindings;
}

// C ref: nhlua.c nhl_get_cmd_key(), a Lua binding. The port runs the Lua
// program from dat/ as JavaScript, which calls the wrapped C function directly
// (nh.eckey() in the tutorial programs).
function tutorialCommandKey(command, model) {
    let nonPrintable = 0;
    for (const binding of model.bindings) {
        const key = binding.key;
        if (key === commandKeyCode(' ')) continue;
        if (!model.numPad
            && ((key >= commandKeyCode('0') && key <= commandKeyCode('9'))
                || (key === commandKeyCode('-') && command === 'fight'))) {
            continue;
        }
        if (binding.command !== command) continue;
        if (key >= 0x20 && key <= 0x7E) return visibleCommandKey(key);
        nonPrintable = key;
    }
    const space = bindingAt(model.bindings, commandKeyCode(' '));
    if (space?.command === command) return ' ';
    return nonPrintable ? visibleCommandKey(nonPrintable) : `#${command}`;
}

function tutorialKeys(des, state) {
    let controlKey = null;
    // nh.eckey() asks cmd.c cmd_from_ecname(), which reads the live gc.Cmd
    // table: a key the player rebound in play, before this level was made,
    // is the key the engraving names.
    const commandBindings = des.eckey ? null : liveCommandBindings(state);

    function key(command) {
        const source = des.eckey?.(command)
            ?? tutorialCommandKey(command, commandBindings);
        let match = source.match(/^\^([A-Z])$/u);
        if (match) {
            controlKey = match[1];
            return `Ctrl-${match[1]}`;
        }
        match = source.match(/^M-([A-Z])$/u);
        if (match) return `Alt-${match[1]}`;
        return source;
    }

    async function help(x, y) {
        if (controlKey == null) return;
        await des.engraving({
            coord: [x, y],
            type: 'engrave',
            text: 'Note: Outside the tutorial, Ctrl-key combinations are '
                + `shown prefixed with a caret, like '^${controlKey}'`,
            degrade: false,
        });
        controlKey = null;
    }

    return { key, help };
}

export const _tutorialLevelInternals = Object.freeze({
    commandKeyCode,
    createCommandBindingModel,
    tutorialCommandKey,
});

// Port of dat/tut-1.lua. The injected `des` object deliberately mirrors the
// small slice of the Lua special-level API used by this one level. Every
// des.* call is awaited: under #wizloadlua, outside level creation,
// des.monster() returns a Promise for makemon()'s runtime tail, whose
// appearance message can wait at --More--, and Lua finishes each call
// before its next statement (scripts/lua-des-await.test.mjs).
// C ref: nhlua.c nhl_parse_config(), a Lua binding. The port runs the Lua
// program from dat/ as JavaScript, which calls the wrapped C function directly
// (nh.parse_config() in tut-1.lua).
export async function loadTutorialLevel(des, state) {
    const { key: tutKey, help: tutKeyHelp } = tutorialKeys(des, state);
    const percent = (threshold) => des.random.rn2(100) < threshold;

    await des.level_init({ style: 'solidfill', fg: ' ' });
    await des.level_flags(
        'mazelevel',
        'noflip',
        'nomongen',
        'nodeathdrops',
        'noautosearch',
    );
    await des.map(TUTORIAL_MAP);
    await des.region(selection_area(1, 1, 73, 16), 'lit');
    await des.non_diggable();
    await des.teleport_region({ region: [9, 3, 9, 3] });

    des.parse_config('mention_walls', true);
    des.parse_config('mention_decor', true);
    des.parse_config('lit_corridor', true);

    const moveKeys = [
        tutKey('movewest'),
        tutKey('movesouth'),
        tutKey('movenorth'),
        tutKey('moveeast'),
    ].join(' ');
    const diagonalMoveKeys = [
        tutKey('movesouthwest'),
        tutKey('movenortheast'),
        tutKey('movesoutheast'),
        tutKey('movenorthwest'),
    ].join(' ');

    await des.engraving({
        coord: [9, 3], type: 'engrave',
        text: `Move around with ${moveKeys}`, degrade: false,
    });
    await des.engraving({
        coord: [5, 2], type: 'engrave',
        text: `Move diagonally with ${diagonalMoveKeys}`, degrade: false,
    });
    if (state.urole?.mnum === PM_KNIGHT) {
        await des.engraving({
            coord: [12, 1], type: 'engrave',
            text: `Knights can jump with '${tutKey('jump')}'`,
            degrade: false,
        });
    }

    await des.engraving({
        coord: [2, 4], type: 'engrave',
        text: 'Some actions may require multiple tries before succeeding',
        degrade: false,
    });
    await des.engraving({
        coord: [2, 5], type: 'engrave',
        text: 'Open the door by moving into it', degrade: false,
    });
    await des.door({ coord: [2, 6], state: 'closed' });
    await des.engraving({
        coord: [2, 7], type: 'engrave',
        text: `Close the door with '${tutKey('close')}'`, degrade: false,
    });

    await des.engraving({
        coord: [4, 5], type: 'engrave',
        text: 'You can leave the tutorial via the magic portal.',
        degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [4, 4], seen: true });

    await des.engraving({
        coord: [5, 9], type: 'engrave',
        text: `This door is locked. Kick it with '${tutKey('kick')}'`,
        degrade: false,
    });
    await des.door({ coord: [5, 10], state: 'locked' });
    await tutKeyHelp(6, 8);
    await des.engraving({
        coord: [5, 12], type: 'engrave',
        text: `Look around the map with '${tutKey('glance')}', press ESC when you're done`,
        degrade: false,
    });

    await des.engraving({
        coord: [10, 13], type: 'engrave',
        text: `Use '${tutKey('search')}' to search for secret doors`,
        degrade: false,
    });
    await des.engraving({
        coord: [10, 15], type: 'engrave',
        text: 'Wrong secret', degrade: false,
    });

    await des.engraving({
        coord: [10, 10], type: 'engrave',
        text: 'Behind this door is a dark corridor', degrade: false,
    });
    await des.door({
        coord: [10, 9], state: percent(50) ? 'locked' : 'closed',
    });
    await des.region(selection_match('#', state), 'unlit');
    await des.region(selection_match(' ', state), 'unlit');
    await des.door({
        coord: [15, 10], state: percent(50) ? 'locked' : 'closed',
    });

    await des.engraving({
        coord: [15, 11], type: 'engrave',
        text: 'There are four traps next to you! Search for them.',
        degrade: false,
    });
    const locations = [[14, 11], [14, 12], [15, 12], [16, 12], [16, 11]];
    des.shuffle(locations);
    for (let index = 0; index < 4; ++index) {
        await des.trap({
            type: percent(50) ? 'sleep gas' : 'board',
            coord: locations[index],
            victim: false,
        });
    }
    await des.engraving({
        coord: [15, 15], type: 'engrave',
        text: `Some traps can be disabled with '${tutKey('untrap')}'`,
        degrade: false,
    });
    await des.trap({
        coord: [15, 16], type: 'web', spider_on_web: false,
    });

    await des.door({ coord: [18, 13], state: 'closed' });
    await des.engraving({
        coord: [19, 13], type: 'engrave',
        text: `Pick up items with '${tutKey('pickup')}'`, degrade: false,
    });
    const armor = state.urole?.mnum === PM_MONK
        ? LEATHER_GLOVES : LEATHER_ARMOR;
    await des.object({
        id: armor, spe: 0, buc: 'cursed', coord: [19, 14],
    });
    await des.engraving({
        coord: [19, 15], type: 'engrave',
        text: `Wear armor with '${tutKey('wear')}'`, degrade: false,
    });
    await des.object({
        id: DAGGER, spe: 0, buc: 'not-cursed', coord: [21, 15],
    });
    await des.engraving({
        coord: [21, 14], type: 'engrave',
        text: `Wield weapons with '${tutKey('wield')}'`, degrade: false,
    });
    await des.engraving({
        coord: [22, 13], type: 'engrave',
        text: 'Hit monsters by walking into them.', degrade: false,
    });
    await des.monster({
        id: PM_LICHEN, coord: [23, 15], waiting: true, countbirth: false,
    });

    await des.engraving({
        coord: [24, 16], type: 'engrave',
        text: 'Now you know the very basics. You can leave the tutorial via the magic portal.',
        degrade: false,
    });
    await des.engraving({
        coord: [26, 16], type: 'engrave',
        text: 'Step into this portal to leave the tutorial', degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [27, 16], seen: true });

    await des.engraving({
        coord: [25, 13], type: 'engrave',
        text: 'Push boulders by moving into them', degrade: false,
    });
    await des.object({ id: BOULDER, coord: [25, 12] });
    await des.engraving({
        coord: [27, 9], type: 'engrave',
        text: `Take off armor with '${tutKey('takeoff')}'`, degrade: false,
    });

    await des.object({
        id: SCR_REMOVE_CURSE, buc: 'blessed', coord: [23, 11],
    });
    await des.engraving({
        coord: [22, 11], type: 'engrave',
        text: 'Some items have shuffled descriptions, different each game',
        degrade: false,
    });
    await des.engraving({
        coord: [23, 11], type: 'engrave',
        text: `Pick up this scroll, read it with '${tutKey('read')}', and try to remove the armor again`,
        degrade: false,
    });

    await des.engraving({
        coord: [19, 10], type: 'engrave',
        text: 'Another magic portal, a way to leave this tutorial',
        degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [19, 11], seen: true });

    await des.object({
        coord: [14, 5], id: ROCK, quantity: des.random.rn1(50, 50),
    });
    await des.object({
        coord: [15, 5], id: ROCK, quantity: des.random.rn1(21, 10),
    });
    await des.object({
        coord: [14, 4], id: ROCK, quantity: des.random.rn1(21, 10),
    });
    await des.object({
        coord: [15, 6], id: ROCK, quantity: des.random.rn1(31, 30),
    });
    await des.object({
        coord: [14, 6], id: ROCK, quantity: des.random.rn1(31, 30),
    });
    await des.object({ coord: [14, 6], id: BOULDER });
    await des.door({
        coord: [20, 3], state: percent(50) ? 'open' : 'closed',
    });
    await des.engraving({
        coord: [21, 3], type: 'engrave',
        text: 'Avoid being burdened, it slows you down', degrade: false,
    });
    await des.engraving({
        coord: [22, 3], type: 'engrave',
        text: `Drop items with '${tutKey('drop')}'`, degrade: false,
    });
    await des.engraving({
        coord: [22, 4], type: 'engrave',
        text: 'You can drop partial stacks by prefixing the item slot letter with a number',
        degrade: false,
    });

    await des.monster({
        id: PM_YELLOW_MOLD, coord: [26, 2], waiting: true,
        countbirth: false,
    });
    await des.engraving({
        coord: [25, 5], type: 'engrave',
        text: `Throw items with '${tutKey('throw')}'`, degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [21, 1], seen: true });

    await des.monster({
        id: PM_WOLF, coord: [29, 2], peaceful: false, waiting: true,
        countbirth: false,
    });
    await des.engraving({
        coord: [37, 4], type: 'engrave',
        text: 'Missiles, such as rocks, work better when fired from appropriate launcher',
        degrade: false,
    });
    await des.object({
        coord: [37, 3], id: SLING, buc: 'not-cursed', spe: 9,
    });
    await des.engraving({
        coord: [37, 3], type: 'engrave',
        text: 'Wield the sling', degrade: false,
    });
    await des.engraving({
        coord: [36, 1], type: 'engrave',
        text: `Use '${tutKey('fire')}' to fire missiles with the wielded launcher`,
        degrade: false,
    });
    await des.engraving({
        coord: [35, 4], type: 'engrave',
        text: `Firing launches items from your quiver; Use '${tutKey('quiver')}' to put items in it`,
        degrade: false,
    });
    await des.engraving({
        coord: [33, 4], type: 'engrave',
        text: `You can wait a turn with '${tutKey('wait')}'`, degrade: false,
    });

    await des.door({ coord: [38, 6], state: 'closed' });
    await des.engraving({
        coord: [39, 6], type: 'engrave',
        text: `You loot containers with '${tutKey('loot')}'`, degrade: false,
    });
    await des.object({
        coord: [41, 6], id: LARGE_BOX, broken: true, trapped: false,
        async contents() {
            await des.object({ id: WAN_SECRET_DOOR_DETECTION, spe: 30 });
        },
    });
    await des.engraving({
        coord: [42, 6], type: 'engrave',
        text: `Containers can also be emptied with '${tutKey('tip')}'`,
        degrade: false,
    });
    await des.engraving({
        coord: [45, 6], type: 'engrave',
        text: `Magic wands are used with '${tutKey('zap')}'`, degrade: false,
    });

    await des.door({ coord: [35, 9], state: 'nodoor' });
    await des.engraving({
        coord: [34, 9], type: 'engrave',
        text: `You can run by prefixing a movement key with '${tutKey('run')}'`,
        degrade: false,
    });
    await des.door({ coord: [33, 16], state: 'nodoor' });
    await des.engraving({
        coord: [35, 15], type: 'engrave',
        text: `Travel across the level with '${tutKey('travel')}'`,
        degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [27, 14], seen: true });

    await des.engraving({
        coord: [48, 1], type: 'burn',
        text: `Use '${tutKey('eat')}' to eat edible things`, degrade: false,
    });
    await des.object({ coord: [50, 3], id: APPLE, buc: 'not-cursed' });
    await des.object({ coord: [50, 3], id: CANDY_BAR, buc: 'not-cursed' });
    await des.object({
        coord: [50, 3], id: CORPSE, montype: PM_LICHEN,
        buc: 'not-cursed',
    });

    await des.door({ coord: [46, 11], state: 'closed' });
    await des.engraving({
        coord: [43, 11], type: 'burn',
        text: `Use '${tutKey('twoweapon')}' to use two weapons at once`,
        degrade: false,
    });
    await des.object({ coord: [43, 13], id: KNIFE, buc: 'uncursed' });
    await des.object({ coord: [43, 14], id: DAGGER, buc: 'blessed' });
    await des.engraving({
        coord: [43, 16], type: 'burn',
        text: `Swap weapons quickly with '${tutKey('swap')}'`, degrade: false,
    });
    await des.door({ coord: [40, 15], state: 'random' });

    await des.object({
        coord: [48, 7], id: RIN_LEVITATION, buc: 'not-cursed',
    });
    await des.engraving({
        coord: [48, 10], type: 'burn',
        text: `Put on accessories with '${tutKey('puton')}'`, degrade: false,
    });
    await des.engraving({
        coord: [48, 16], type: 'burn',
        text: `Remove accessories with '${tutKey('remove')}'`, degrade: false,
    });
    await des.door({ coord: [50, 16], state: 'closed' });

    await des.engraving({
        coord: [58, 9], type: 'burn',
        text: `Use '${tutKey('down')}' to go down the stairs`, degrade: false,
    });
    await des.stair({ dir: 'down', coord: [58, 10] });
    await tutKeyHelp(64, 4);
    await des.engraving({
        coord: [65, 3], type: 'burn',
        text: 'UNDER CONSTRUCTION', degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [66, 2], seen: true });

    await des.engraving({
        coord: [69, 12], type: 'burn',
        text: "Can't get through?  You're carrying too much.",
        degrade: false,
    });
    await des.engraving({
        coord: [70, 13], type: 'burn',
        text: `Drop multiple items with '${tutKey('droptype')}'`,
        degrade: false,
    });
    await des.object({ id: BOULDER, coord: [71, 16] });
    await des.object({ id: BOULDER, coord: [72, 16] });
    await des.object({ id: BOULDER, coord: [73, 16] });
    await des.trap({ type: 'trap door', coord: [73, 15] });

    await des.engraving({
        coord: [60, 2], type: 'engrave',
        text: 'Spellcasting', degrade: false,
    });
    if ((state.u?.uenmax ?? 0) < 5) {
        await des.engraving({
            coord: [59, 2], type: 'engrave',
            text: "Unfortunately you don't have enough energy to cast spells.",
            degrade: false,
        });
    }
    await des.engraving({
        coord: [57, 2], type: 'engrave',
        text: `Pick up the spellbook with '${tutKey('pickup')}'`,
        degrade: false,
    });
    await des.object({ coord: [57, 2], id: SPE_LIGHT, buc: 'blessed' });
    await des.engraving({
        coord: [55, 2], type: 'engrave',
        text: `Read the spellbook with '${tutKey('read')}'`, degrade: false,
    });
    await des.engraving({
        coord: [53, 2], type: 'engrave',
        text: `Use '${tutKey('cast')}' to cast a spell`, degrade: false,
    });
    await des.region(selection_area(53, 1, 59, 3), 'unlit');

    await des.engraving({
        coord: [72, 2], type: 'engrave',
        text: `You "quaff" potions with '${tutKey('quaff')}'`, degrade: false,
    });
    await des.object({
        coord: [72, 2], id: POT_OBJECT_DETECTION, buc: 'blessed',
    });
}

// Port of dat/tut-2.lua. Both tutorial levels use the normal special-level
// registry below, which do.c goto_level() reaches through mklev().
export async function loadTutorialSecondLevel(des, state) {
    await des.level_init({ style: 'solidfill', fg: ' ' });
    await des.level_flags(
        'mazelevel',
        'noflip',
        'nomongen',
        'nodeathdrops',
        'noautosearch',
    );
    await des.map(TUTORIAL_SECOND_LEVEL_MAP);
    await des.region(selection_area(1, 1, 73, 16), 'lit');
    await des.stair({ dir: 'up', coord: [2, 2] });
    await des.engraving({
        coord: [1, 1],
        type: 'burn',
        text: `Use '${tutorialCommandKey('up', liveCommandBindings(state))}'`
            + ' to go up the stairs',
        degrade: false,
    });
    await des.trap({ type: 'magic portal', coord: [11, 5], seen: true });
    await des.non_diggable();
}

export const TUTORIAL_LEVEL_LOADERS = Object.freeze({
    'tut-1': loadTutorialLevel,
    'tut-2': loadTutorialSecondLevel,
});
