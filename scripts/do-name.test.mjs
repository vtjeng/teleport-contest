import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';

import { LAST_PROP } from '../js/const.js';
import { bytesText, encodeUtf8Text, s_suffix } from '../js/hacklib.js';
import {
    Amonnam,
    Adjmonnam,
    a_monnam,
    alreadynamed,
    bogon_is_pname,
    bogusmon,
    christen_orc,
    christen_monst,
    free_mgivenname,
    free_oname,
    lookup_novel,
    l_monnam,
    Monnam,
    Mgender,
    minimal_monnam,
    mon_nam,
    mon_nam_too,
    m_monnam,
    mon_pmname,
    new_mgivenname,
    new_oname,
    nextmbuf,
    noname_monnam,
    noveltitle,
    obj_pmname,
    oname,
    pmname,
    roguename,
    rndcolor,
    rndghostname,
    rndmonnam,
    rndorcname,
    safe_oname,
    SIR_TERRY_NOVELS,
    YMonnam,
    y_monnam,
    noit_mon_nam,
    noit_or_your_Monnam,
    noit_Monnam,
    some_mon_nam,
    Some_Monnam,
    hcolor,
    hliquid,
    coyotename,
    distant_monnam,
    x_monnam,
    do_mgivenname,
} from '../js/do_name.js';
import { ART_EXCALIBUR, ART_STING, init_artifacts } from '../js/artifact.js';
import {
    A_CHA,
    ARTICLE_A,
    ARTICLE_NONE,
    ARTICLE_THE,
    BLINDED,
    CORPSTAT_FEMALE,
    CORPSTAT_HISTORIC,
    CORPSTAT_MALE,
    CORPSTAT_NEUTER,
    CORPSTAT_RANDOM,
    DETECT_MONSTERS,
    HALLUC,
    HALLUC_RES,
    FEMALE,
    MALE,
    M_AP_MONSTER,
    MD_PAD_BOGONS,
    OBJ_FREE,
    OBJ_INVENT,
    ONAME_WISH,
    PL_PSIZ,
    SUPPRESS_HALLUCINATION,
    SUPPRESS_INVISIBLE,
    SUPPRESS_IT,
    TIP_GETPOS,
    W_SADDLE,
    has_oname,
} from '../js/const.js';
import {
    CORPSE,
    ELVEN_DAGGER,
    FIGURINE,
    LONG_SWORD,
    STATUE,
    objects_globals_init,
} from '../js/objects.js';
import { races, roles } from '../js/roles.js';
import {
    G_NOGEN,
    LOW_PM,
    M1_HUMANOID,
    M2_PNAME,
    NUMMONS,
    PM_ALIGNED_CLERIC,
    PM_ARCHEOLOGIST,
    PM_CLERIC,
    PM_DEATH,
    PM_GHOST,
    PM_GNOME_RULER,
    PM_HIGH_CLERIC,
    PM_JUIBLEX,
    PM_LONG_WORM,
    PM_NEWT,
    PM_SHOPKEEPER,
    SPECIAL_PM,
    monst_globals_init,
} from '../js/monsters.js';
import { xcrypt } from '../js/random_text.js';
import { RANDOM_TEXT_FILES } from '../js/random_text_data.js';
import { game } from '../js/gstate.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';

function titleDraw(result) {
    let draws = 0;
    return {
        env: {
            random: {
                rn2(bound) {
                    ++draws;
                    assert.equal(bound, SIR_TERRY_NOVELS.length);
                    return result;
                },
            },
        },
        get draws() { return draws; },
    };
}

test('ordinary monster names preserve article, saddle, pet, and possessive rules',
    () => {
        const state = {
            u: {
                uprops: [],
                uroleplay: { blind: false },
            },
        };
        // display.h canspotmon() is `canseemon(mon) || sensemon(mon)`, and
        // sensemon()'s Detect_monsters operand is the one this fixture can
        // satisfy without a map: the monster below stands nowhere, so
        // canseemon() has no square to test. Without it every name here would
        // be x_monnam()'s "it", which the last rows of this test pin.
        state.u.uprops[DETECT_MONSTERS] = {
            intrinsic: 1, extrinsic: 0, blocked: 0,
        };
        const monster = {
            data: { pmnames: ['pony'] },
            mextra: {},
            misc_worn_check: W_SADDLE,
            mtame: 10, // A positive tame value selects ARTICLE_YOUR.
        };

        assert.equal(mon_nam(monster, state), 'the saddled pony');
        assert.equal(Monnam(monster, state), 'The saddled pony');
        assert.equal(
            noit_Monnam(monster, state),
            'Your saddled pony',
        );
        assert.equal(
            s_suffix(Monnam(monster, state)),
            "The saddled pony's",
        );

        state.u.uprops[BLINDED] = {
            intrinsic: 1,
            extrinsic: 0,
            blocked: 0,
        };
        assert.equal(mon_nam(monster, state), 'the pony');
        monster.mextra.mgivenname = 'Horses';
        assert.equal(s_suffix(mon_nam(monster, state)), "Horses'");

        // do_name.c x_monnam():863-865 and 876-885. A hero who cannot spot the
        // monster gets "it", ahead of the given name, the article and the
        // saddle adjective alike. noit_mon_nam() (1053-1060) is the one
        // wrapper that keeps its name, because it passes SUPPRESS_IT.
        state.u.uprops[DETECT_MONSTERS].intrinsic = 0;
        assert.equal(mon_nam(monster, state), 'it');
        assert.equal(Monnam(monster, state), 'It');
        assert.equal(
            noit_Monnam(monster, state),
            'Horses',
        );
        delete monster.mextra.mgivenname;
        assert.equal(
            noit_Monnam(monster, state),
            'Your pony',
        );
        // do_name.c noit_or_your_Monnam() differs only in ARTICLE_THE, which
        // x_monnam() keeps for a pet.
        assert.equal(noit_or_your_Monnam(monster, state), 'The pony');

        // do_name.c noname_monnam() (1102-1105) passes SUPPRESS_NAME into
        // x_monnam(); after the visibility gate, C therefore returns the
        // species while omitting the assigned name.
        state.u.uprops[DETECT_MONSTERS].intrinsic = 1;
        assert.equal(
            noname_monnam(monster, ARTICLE_THE, state),
            'the pony',
        );
    });

test('mon_nam names a gendered species by the monster\'s own gender',
    () => {
        // do_name.c mon_nam():911 reads mon_pmname(), which pmname():1300-1308
        // resolves to pmnames[gender] and only falls back to the NEUTRAL slot
        // when that one is empty. The one-name fixtures above cannot tell
        // that from a read of the neutral slot, so this case uses the real
        // catalogue: PM_GNOME_RULER carries all three names ("gnome king",
        // "gnome queen", "gnome ruler"), and PM_NEWT carries only the neutral
        // one, so a female newt pins the fallback.
        const state = {
            u: { uprops: [], uroleplay: { blind: false } },
        };
        monst_globals_init(state);
        state.u.uprops[DETECT_MONSTERS] = {
            intrinsic: 1, extrinsic: 0, blocked: 0,
        };
        const ruler = { data: state.mons[PM_GNOME_RULER], mextra: {}, female: 0 };
        assert.equal(mon_nam(ruler, state), 'the gnome king');
        ruler.female = 1;
        assert.equal(mon_nam(ruler, state), 'the gnome queen');

        const newt = { data: state.mons[PM_NEWT], mextra: {}, female: 1 };
        assert.equal(mon_nam(newt, state), 'the newt');
    });

test('mon_nam uses a shopkeeper\'s stored name', () => {
    const state = {
        u: { uprops: [], uroleplay: { blind: false } },
    };
    monst_globals_init(state);
    const shopkeeper = {
        data: state.mons[PM_SHOPKEEPER],
        isshk: true,
        mextra: { eshk: { shknam: '-Akranes' } },
        mx: 1,
        my: 1,
    };
    assert.equal(
        mon_nam(shopkeeper, state, {
            canSpotMonster: () => true,
        }),
        'Akranes',
    );
    assert.equal(
        Monnam(shopkeeper, state, {
            canSpotMonster: () => true,
        }),
        'Akranes',
    );
});

test('mon_nam uses C hallucinated names and display RNG', () => {
    const state = {
        u: { uprops: [], uroleplay: { blind: false } },
    };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = { intrinsic: 1 };
    state.u.uprops[HALLUC] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    state.u.uprops[DETECT_MONSTERS] = {
        intrinsic: 1,
        extrinsic: 0,
        blocked: 0,
    };
    const ordinary = state.mons.findIndex((species, index) => (
        index >= LOW_PM
        && index < SPECIAL_PM
        && !(species.mflags2 & M2_PNAME)
        && !(species.geno & G_NOGEN)
        && species.pmnames[1]
    ));
    assert.ok(ordinary >= LOW_PM);
    const script = [
        { bound: SPECIAL_PM + 100 - LOW_PM, result: ordinary },
        { bound: 2, result: 1 },
    ];
    const monster = {
        data: state.mons[PM_NEWT],
        mextra: {},
        mx: 0,
        my: 0,
    };
    assert.equal(
        mon_nam(monster, state, {
            displayRandom(bound) {
                const next = script.shift();
                assert.deepEqual(next?.bound, bound);
                return next.result;
            },
        }),
        `the ${state.mons[ordinary].pmnames[1]}`,
    );
    assert.deepEqual(script, []);
});

test('obj_pmname reads every corpse-statue gender and cleric substitution',
    () => {
        const state = {};
        monst_globals_init(state);
        const body = (otyp, corpsenm, spe) => ({ otyp, corpsenm, spe });

        // do_name.c:1336 admits exactly these three object types. All three
        // take the same neutral newt row from monsters.h.
        for (const otyp of [CORPSE, STATUE, FIGURINE]) {
            assert.equal(
                obj_pmname(body(otyp, PM_NEWT, CORPSTAT_RANDOM), state),
                'newt',
            );
        }

        // hack.h puts gender in spe's low two bits. The historic statue bit
        // above them must not interfere with the male selection.
        for (const [spe, expected] of [
            [CORPSTAT_FEMALE, 'gnome queen'],
            [CORPSTAT_MALE | CORPSTAT_HISTORIC, 'gnome king'],
            [CORPSTAT_NEUTER, 'gnome ruler'],
            [CORPSTAT_RANDOM, 'gnome ruler'],
        ]) {
            assert.equal(
                obj_pmname(body(STATUE, PM_GNOME_RULER, spe), state),
                expected,
            );
        }

        // A random aligned cleric substitutes the role species so that its
        // neutral name is "cleric". Explicit neuter is deliberately distinct
        // and retains "aligned cleric"; explicit sexes retain priest/priestess.
        for (const [spe, expected] of [
            [CORPSTAT_RANDOM, 'cleric'],
            [CORPSTAT_FEMALE, 'priestess'],
            [CORPSTAT_MALE, 'priest'],
            [CORPSTAT_NEUTER, 'aligned cleric'],
        ]) {
            assert.equal(
                obj_pmname(body(STATUE, PM_ALIGNED_CLERIC, spe), state),
                expected,
            );
        }

        // C's impossible() branch still returns its fixed sentinel. Pin both
        // halves of the admission condition independently.
        assert.equal(
            obj_pmname(body(LONG_SWORD, PM_NEWT, 0), state),
            'two-legged glorkum-seeker',
        );
        assert.equal(
            obj_pmname(body(STATUE, NUMMONS, 0), state),
            'two-legged glorkum-seeker',
        );
    });

test('bogon_is_pname recognizes only the three personal-name codes', () => {
    for (const code of ['-', '+', '=']) assert.equal(bogon_is_pname(code), true);
    for (const code of ['', '_', '|']) assert.equal(bogon_is_pname(code), false);
});

test('x_monnam formats named ghosts before the called-name branch', () => {
    const state = { u: { uprops: [] } };
    monst_globals_init(state);
    const monster = { data: state.mons[PM_GHOST], mextra: {} };
    // do_name.c x_monnam():964-967 uses s_suffix() and marks a personal name.
    // These names exercise hacklib.c's ordinary and trailing-s possessives.
    for (const [name, expected] of [
        ['Alex', "Alex's ghost"],
        ['James', "James' ghost"],
    ]) {
        monster.mextra.mgivenname = name;
        // The ghost branch precedes `called`, so either value gives the same
        // name. ARTICLE_A is suppressed for a personal name without adjectives;
        // SUPPRESS_IT makes this a naming test independent of visibility.
        for (const called of [false, true]) {
            assert.equal(x_monnam(monster, ARTICLE_A, null, SUPPRESS_IT,
                called, state), expected);
        }
        // An adjective retains the requested article ahead of the name.
        assert.equal(x_monnam(monster, ARTICLE_A, 'invisible', SUPPRESS_IT,
            false, state), `an invisible ${expected}`);
    }
});

test('mon_nam formats a named ghost as a possessive ghost', () => {
    const state = { u: { uprops: [] } };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = {
        intrinsic: 1, extrinsic: 0, blocked: 0,
    };
    const monster = {
        data: state.mons[PM_GHOST],
        mextra: { mgivenname: 'Elara' },
    };

    // uhitm.c missum() calls mon_nam(), whose x_monnam() ghost arm appends
    // the species after making the given name possessive.
    assert.equal(mon_nam(monster, state), "Elara's ghost");
});

test('Amonnam preserves gender, invisibility, appearance, and display RNG', () => {
    const state = {
        u: { uprops: [], uroleplay: { blind: false } },
    };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = { intrinsic: 1 };
    const monster = {
        data: state.mons[PM_GNOME_RULER],
        female: true,
        mextra: {},
        minvis: true,
        misc_worn_check: W_SADDLE,
        m_ap_type: 0,
    };
    assert.equal(Amonnam(monster, { state }), 'An invisible saddled gnome queen');

    monster.data = state.mons[PM_NEWT];
    monster.m_ap_type = M_AP_MONSTER;
    monster.mappearance = PM_GNOME_RULER;
    assert.equal(Amonnam(monster, { state }), 'An invisible saddled gnome queen');
    assert.equal(
        x_monnam(
            monster,
            ARTICLE_A,
            null,
            SUPPRESS_IT | SUPPRESS_INVISIBLE,
            false,
            state,
        ),
        'a saddled gnome queen',
        'x_monnam changes only the base name for a monster appearance',
    );

    const pname = state.mons.find((species) => species.mflags2 & M2_PNAME);
    assert.ok(pname, 'catalog has an apparent personal name');
    monster.minvis = false;
    monster.misc_worn_check = 0;
    monster.mappearance = pname.pmidx;
    // M_AP_MONSTER changes pm_name only.  C decides whether an article is
    // suppressed from the real newt, so a personal-looking appearance still
    // takes ARTICLE_A.
    assert.equal(
        Amonnam(monster, { state }),
        `A ${pname.pmnames[0] ?? pname.pmnames[2]}`,
    );

    monster.data = state.mons[PM_GHOST];
    monster.mappearance = PM_GNOME_RULER;
    monster.mextra.mgivenname = 'Alex';
    assert.equal(Amonnam(monster, { state }), "Alex's ghost");
    delete monster.mextra.mgivenname;

    monster.m_ap_type = 0;
    monster.data = state.mons[PM_NEWT];
    monster.minvis = true;
    monster.misc_worn_check = W_SADDLE;
    state.u.uprops[BLINDED] = {
        intrinsic: 1,
        extrinsic: 0,
        blocked: 0,
    };
    assert.equal(Amonnam(monster, { state }), 'An invisible newt');
    state.u.uprops[BLINDED] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    state.u.uprops[HALLUC] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    const selected = state.mons.findIndex((species, index) => (
        index >= LOW_PM
        && index < SPECIAL_PM
        && !(species.mflags2 & M2_PNAME)
        && !(species.geno & G_NOGEN)
    ));
    const displayDraws = [selected, 0];
    assert.equal(
        Amonnam(monster, {
            state,
            displayRandom(bound) {
                const result = displayDraws.shift();
                assert.ok(result < bound);
                return result;
            },
        }),
        `An invisible ${
            state.mons[selected].pmnames[0]
                ?? state.mons[selected].pmnames[2]
        }`,
    );
    assert.deepEqual(displayDraws, []);
});

test('a_monnam wires every source naming branch through x_monnam', () => {
    // Priests, minions, shopkeepers and player monsters all use x_monnam(),
    // exactly as do_name.c a_monnam() does.
    const state = {
        u: { uprops: Array.from({ length: LAST_PROP + 1 }, () => ({ intrinsic: 0, extrinsic: 0, blocked: 0 })), uroleplay: { blind: false } },
        urole: { lgod: 'Athena', ngod: 'Thoth', cgod: 'Set' },
    };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = { intrinsic: 1 };
    const newt = () => ({
        data: state.mons[PM_NEWT], mextra: {}, m_ap_type: 0, female: 0,
    });
    const rows = [
        // An ordinary, undisguised monster is the supported case.
        { monster: newt(), unsupported: false },
        // do_name.c x_monnam():893-906 supplies dedicated names for these
        // kinds, but they remain valid a_monnam() inputs.
        { monster: { ...newt(), ispriest: true }, unsupported: false },
        { monster: { ...newt(), isminion: true }, unsupported: false },
        {
            monster: {
                ...newt(),
                isshk: true,
                mextra: { eshk: { shknam: 'Izchak' } },
            },
            unsupported: false,
        },
        { monster: { ...newt(), data: state.mons[PM_ARCHEOLOGIST] }, unsupported: false },
        // do_name.c:908-910 reads mons[mappearance] for M_AP_MONSTER. The
        // gnome ruler is a real species, so that disguise is supported...
        {
            monster: {
                ...newt(), m_ap_type: M_AP_MONSTER, mappearance: PM_GNOME_RULER,
            },
            unsupported: false,
        },
    ];
    for (const [index, { monster }] of rows.entries())
        assert.doesNotThrow(
            () => a_monnam(monster, { state }),
            `row ${index}: a_monnam formats`,
        );
});

test('x_monnam formats priest, shopkeeper and player monster names', () => {
    // do_name.c:893-906. The special branches are selected after the common
    // visibility gate and retain their source-specific article rules.
    const state = {
        u: {
            uprops: Array.from({ length: LAST_PROP + 1 }, () => ({ intrinsic: 0, extrinsic: 0, blocked: 0 })),
            uroleplay: { blind: false },
            ualign: { type: 0 },
        },
        urole: { lgod: 'Athena', ngod: 'Thoth', cgod: 'Set' },
    };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = { intrinsic: 1 };

    const priest = {
        data: state.mons[PM_CLERIC],
        ispriest: true,
        female: false,
        mextra: { epri: { shralign: 0 } },
        minvis: false,
        m_ap_type: 0,
    };
    assert.equal(
        x_monnam(priest, ARTICLE_THE, null, 0, false, state),
        'the priest of Thoth',
    );

    const shopkeeper = {
        data: state.mons[PM_SHOPKEEPER],
        isshk: true,
        mextra: { eshk: { shknam: '-Izchak' } },
        minvis: false,
        m_ap_type: 0,
    };
    assert.equal(
        x_monnam(shopkeeper, ARTICLE_THE, null, 0, false, state),
        'Izchak',
    );

    const playerMonster = {
        data: state.mons[PM_ARCHEOLOGIST],
        m_lev: 5,
        female: false,
        mextra: {},
        minvis: false,
        m_ap_type: 0,
    };
    assert.equal(
        x_monnam(playerMonster, ARTICLE_THE, null, 0, false, state),
        'the field worker',
    );
});

test('x_monnam decides hallucination at run time, not by suppress flag', () => {
    const state = {
        u: { uprops: [], uroleplay: { blind: false } },
        program_state: {},
    };
    monst_globals_init(state);
    state.u.uprops[HALLUC] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    state.u.uprops[HALLUC_RES] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    const monster = {
        data: state.mons[PM_NEWT],
        mextra: {},
        m_ap_type: 0,
        mtame: 0,
        cham: -1,
        mx: 1,
        my: 1,
    };
    // apply.c:392 and insight.c:3392 pass exactly these two bits, and nothing
    // else; before this pair of callers arrived the port demanded
    // SUPPRESS_HALLUCINATION as well and stopped here.
    const STETHOSCOPE = SUPPRESS_IT | SUPPRESS_INVISIBLE;
    assert.equal(
        x_monnam(monster, ARTICLE_A, null, STETHOSCOPE, false, state),
        'a newt',
    );

    // do_name.c:861 raises do_hallu for a hallucinating hero whose caller did
    // not suppress it, and :950-955 then replaces the whole name with
    // rndmonnam(), which draws from the display RNG once per rejected species
    // and once more for the gender. A zero for both takes mons[LOW_PM], the
    // giant ant, and its neutral name.
    state.u.uprops[HALLUC].intrinsic = 1;
    const draws = [];
    assert.equal(
        x_monnam(monster, ARTICLE_A, null, STETHOSCOPE, false, state, {
            displayRandom: (bound) => { draws.push(bound); return 0; },
        }),
        'a giant ant',
    );
    // do_name.c rndmonnam(): the species index, then the gender.
    assert.deepEqual(draws, [SPECIAL_PM + 100 - LOW_PM, 2]);

    // youprop.h:119-120 spells Hallucination as the intrinsic minus
    // resistance from either source, so a resistant hero is not hallucinating.
    state.u.uprops[HALLUC_RES].extrinsic = 1;
    assert.equal(
        x_monnam(monster, ARTICLE_A, null, STETHOSCOPE, false, state),
        'a newt',
    );
    state.u.uprops[HALLUC_RES].extrinsic = 0;

    // steed.c mount_steed() passes SUPPRESS_HALLUCINATION, which is what its
    // killer string needs: the same hallucinating hero gets the true name.
    assert.equal(
        x_monnam(monster, ARTICLE_A, null,
                 STETHOSCOPE | SUPPRESS_HALLUCINATION, false, state),
        'a newt',
    );

    // do_name.c:845-846. Disclosure names every monster truly, so the game
    // being over sets the bit for a caller that did not.
    state.program_state.gameover = true;
    assert.equal(
        x_monnam(monster, ARTICLE_A, null, STETHOSCOPE, false, state),
        'a newt',
    );
});

test('the source novel catalog has all 41 titles in stable order', () => {
    assert.equal(SIR_TERRY_NOVELS.length, 41);
    assert.equal(SIR_TERRY_NOVELS[0], 'The Colour of Magic');
    assert.equal(SIR_TERRY_NOVELS[33], 'Thud!');
    assert.equal(SIR_TERRY_NOVELS[40], "The Shepherd's Crown");
    assert.ok(Object.isFrozen(SIR_TERRY_NOVELS));
});

test('rndmonnam retries source-excluded monsters before its gender draw', () => {
    const state = {};
    monst_globals_init(state);
    const excluded = state.mons.findIndex((monster, index) => (
        index >= LOW_PM
        && index < SPECIAL_PM
        && ((monster.mflags2 & M2_PNAME) || (monster.geno & G_NOGEN))
    ));
    const ordinary = state.mons.findIndex((monster, index) => (
        index >= LOW_PM
        && index < SPECIAL_PM
        && !(monster.mflags2 & M2_PNAME)
        && !(monster.geno & G_NOGEN)
        && monster.pmnames[1]
    ));
    assert.ok(excluded >= LOW_PM);
    assert.ok(ordinary >= LOW_PM);
    const script = [
        { bound: SPECIAL_PM + 100 - LOW_PM, result: excluded },
        { bound: SPECIAL_PM + 100 - LOW_PM, result: ordinary },
        { bound: 2, result: 1 },
    ];

    assert.equal(rndmonnam({
        state,
        random(bound) {
            const next = script.shift();
            assert.deepEqual(next?.bound, bound);
            return next.result;
        },
    }), state.mons[ordinary].pmnames[1]);
    assert.deepEqual(script, []);
});

test('rndmonnam uses the generated bogusmon byte layout and strips codes', () => {
    const state = {};
    monst_globals_init(state);
    // makedefs emits one 60-byte header record before the 7,640-byte selectable
    // bogusmon payload used as get_rnd_text()'s offset bound.
    const selectableBytes = RANDOM_TEXT_FILES.bogusmon.length - 60;
    assert.equal(selectableBytes, 7640);
    const script = [
        { bound: SPECIAL_PM + 100 - LOW_PM, result: SPECIAL_PM },
        // Offset zero skips the generated "grue" default and selects the
        // first source record.
        { bound: selectableBytes, result: 0 },
    ];
    assert.equal(rndmonnam({
        state,
        random(bound) {
            const next = script.shift();
            assert.deepEqual(next?.bound, bound);
            return next.result;
        },
    }), 'jumbo shrimp');
    assert.deepEqual(script, []);

    const comment = "#\tgenerated\n";
    // MD_PAD_BOGONS includes the trailing newline in each padded record.
    const pad = (text) => `${text}${
        '_'.repeat(MD_PAD_BOGONS - 1 - text.length)
    }\n`;
    const files = {
        bogusmon: comment
            + xcrypt(pad('discard'))
            + xcrypt(pad('-Alice')),
    };
    const selected = bogusmon({
        files,
        random: () => 0,
    });
    assert.deepEqual(selected, { name: 'Alice', code: '-' });
});

test('noveltitle stores a random index only for the -1 sentinel', () => {
    const random = titleDraw(33);
    assert.deepEqual(noveltitle(-1, random.env), {
        novelidx: 33,
        title: 'Thud!',
    });
    assert.equal(random.draws, 1);
});

test('noveltitle consumes a draw before honoring a valid saved index', () => {
    const random = titleDraw(33);
    assert.deepEqual(noveltitle(3, random.env), {
        novelidx: 3,
        title: 'Mort',
    });
    assert.equal(random.draws, 1);
});

test('noveltitle leaves invalid indices untouched but uses its draw', () => {
    const random = titleDraw(9);
    assert.deepEqual(noveltitle(99, random.env), {
        novelidx: 99,
        title: 'Moving Pictures',
    });
    assert.equal(random.draws, 1);
});

// Typed text reaches the game as bytes, one code unit each (js/hacklib.js);
// a non-ASCII character typed as UTF-8 is these bytes.
const utf8 = (text) => bytesText(encodeUtf8Text(text));

test('lookup_novel canonicalizes source aliases and preserves valid fallback', () => {
    assert.deepEqual(lookup_novel('Color of Magic', 12), {
        novelidx: 0,
        title: 'The Colour of Magic',
    });
    assert.deepEqual(lookup_novel('sorcery', 12), {
        novelidx: 4,
        title: 'Sourcery',
    });
    assert.deepEqual(lookup_novel('Masquerade', 12), {
        novelidx: 17,
        title: 'Maskerade',
    });
    assert.deepEqual(lookup_novel('The Amazing Maurice', 12), {
        novelidx: 27,
        title: 'The Amazing Maurice and His Educated Rodents',
    });
    assert.deepEqual(lookup_novel('Thud', 12), {
        novelidx: 33,
        title: 'Thud!',
    });
    assert.deepEqual(lookup_novel('not a Discworld novel', 12), {
        novelidx: 12,
        title: 'Small Gods',
    });
    assert.deepEqual(lookup_novel('Light Fantastic', 9), {
        novelidx: 9,
        title: 'Moving Pictures',
    });
    assert.deepEqual(lookup_novel('light fantastic', 9), {
        novelidx: 1,
        title: 'The Light Fantastic',
    });
    assert.deepEqual(lookup_novel('not a Discworld novel', -1), {
        novelidx: -1,
        title: null,
    });
    // C folds ASCII only; the Kelvin sign's bytes must not become an ASCII k.
    assert.deepEqual(lookup_novel(utf8('MaKing Money'), 9), {
        novelidx: 9,
        title: 'Moving Pictures',
    });
});

test('lookup_novel applies the configured-fruit article exception', () => {
    // Fruit ids start at one; only exact fruit-name identity matters here.
    const fruit = {
        fname: 'Light Fantastic',
        fid: 1,
        nextf: null,
    };
    const noArtifactState = {
        gf: { ffruit: fruit },
        // artilist[0] is the source table's unused dummy and the zero type
        // after it is its terminator, so this is an artifact table with no
        // artifacts in it.
        artilist: [{ otyp: 0 }, { otyp: 0 }],
    };
    assert.deepEqual(lookup_novel('Light Fantastic', 9, {
        state: noArtifactState,
    }), {
        novelidx: 1,
        title: 'The Light Fantastic',
    });

    const artifactState = {
        gf: { ffruit: fruit },
        artilist: [
            { otyp: 0 },
            // Any nonzero type keeps this artifact-table entry live.
            { otyp: 1, name: 'Light Fantastic' },
            // A zero type is the source table terminator.
            { otyp: 0 },
        ],
    };
    assert.deepEqual(lookup_novel('Light Fantastic', 9, {
        state: artifactState,
    }), {
        novelidx: 9,
        title: 'Moving Pictures',
    });

    artifactState.artilist[1].name = 'The Light Fantastic';
    assert.deepEqual(lookup_novel('Light Fantastic', 9, {
        state: artifactState,
    }), {
        novelidx: 1,
        title: 'The Light Fantastic',
    });

    // objnam.c:2192 asks artifact_name() with fuzzy FALSE, so an artifact
    // whose name differs from the fruit's only by a space is not that fruit's
    // artifact and the article goes back in.  A fuzzy comparison here would
    // treat the two as one name and drop it.
    artifactState.artilist[1].name = 'LightFantastic';
    assert.deepEqual(lookup_novel('Light Fantastic', 9, {
        state: artifactState,
    }), {
        novelidx: 1,
        title: 'The Light Fantastic',
    });
});

// A leashed monster takes christen_monst()'s update_inventory() branch,
// which the recorder's tty port draws nothing for.
test('christen_monst renames and clears a leashed monster', () => {
    const monster = {
        mleashed: true,
        mextra: { mgivenname: 'Fido' },
    };
    assert.equal(christen_monst(monster, 'Rover'), monster);
    assert.equal(monster.mextra.mgivenname, 'Rover');
    assert.equal(christen_monst(monster, ''), monster);
    assert.equal(monster.mextra.mgivenname, undefined);
});

// do_name.c:20-100. The five-buffer helper rotates through five reusable
// slots, while the name allocators retain their extra record and replace only
// the selected name field.
test('name storage helpers preserve source allocation and clearing rules', () => {
    assert.equal(nextmbuf(), '');
    const monster = { mextra: { mgivenname: 'Fido', other: 7 } };
    new_mgivenname(monster, 6);
    assert.equal(monster.mextra.mgivenname, undefined);
    monster.mextra.mgivenname = 'Rover';
    free_mgivenname(monster);
    assert.equal(monster.mextra.mgivenname, undefined);
    assert.equal(monster.mextra.other, 7);

    const object = { oextra: { oname: 'old', other: 9 } };
    new_oname(object, 5);
    assert.equal(safe_oname(object), '');
    object.oextra.oname = 'new';
    free_oname(object);
    assert.equal(safe_oname(object), '');
    assert.equal(object.oextra.other, 9);
});

test('alreadynamed leaves an unrelated name available', async () => {
    const state = { u: { uprops: [] }, mons: [] };
    const rider = { data: { pmidx: PM_DEATH }, mextra: {} };
    assert.equal(await alreadynamed(rider, 'Death', 'Mortal', state), false);
});

test('alreadynamed accepts a Juiblex substring beginning at offset zero', async () => {
    const state = { u: { uprops: [] } };
    monst_globals_init(state);
    const juiblexTemplate = state.mons[PM_JUIBLEX];
    assert.equal(await alreadynamed(
        { data: juiblexTemplate, mextra: {} },
        'Juiblex',
        'Jubilex',
        state,
    ), true);
});

test('alreadynamed recognizes Juiblex by species index, not object identity', async () => {
    const state = { u: { uprops: [] } };
    monst_globals_init(state);
    const juiblexTemplate = state.mons[PM_JUIBLEX];
    const juiblexInstanceData = {
        ...juiblexTemplate,
        pmnames: [...juiblexTemplate.pmnames],
        mattk: juiblexTemplate.mattk.map((attack) => ({ ...attack })),
    };

    assert.notEqual(juiblexInstanceData, juiblexTemplate);
    assert.equal(juiblexInstanceData.pmidx, juiblexTemplate.pmidx);
    assert.equal(await alreadynamed(
        { data: juiblexInstanceData, mextra: {} },
        'Juiblex',
        'Jubilex',
        state,
    ), true);
});

// do_name.c oname() and new_oname(). objnam.c readobjnam() is the only live
// caller, and scripts/run-wizard-wish.mjs carries its end-to-end evidence;
// these pin what a wish cannot show.
function namingState() {
    const state = {
        flags: { initalign: 0 },
        urole: { ...roles.find((role) => role.filecode === 'Val') },
        urace: { ...races.find((race) => race.noun === 'human') },
    };
    objects_globals_init(state);
    init_artifacts(state);
    return state;
}

test('do_mgivenname uses apply.c beautiful for the hero square', async () => {
    // Stop at the welcome-message boundary, then select the hero's current
    // square. This enters do_name.c:do_mgivenname()'s u_at() branch.
    await runSegment({
        seed: 424242,
        datetime: '20320405060708',
        nethackrc: 'OPTIONS=name:CallerTest,role:Wizard,race:human,gender:male,align:neutral\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen\n'
            + 'OPTIONS=pettype:none,!acoustics,!autopickup,playmode:debug\n',
        moves: '',
    });
    game.context ??= {};
    game.context.tips = (game.context.tips ?? 0) | (1 << TIP_GETPOS);
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    game.nhDisplay.pushKey('.'.charCodeAt(0));

    await do_mgivenname(game);

    // apply.c:beautiful() returns plain for the Wizard's starting CHA 10
    // (apply.c:1011, `cha >= 9`). The f08b2abe themerms.lua "Meat" fill
    // added an rn2() to level creation, which allmain.c newgame() runs
    // before u_init_inventory_attrs() rolls the attributes; under 5.0.0
    // this seed rolled CHA 11, "cute".
    assert.equal(game.u.acurr.a[A_CHA], 10);
    assert.equal(game._pending_message,
        `This plain creature is called ${game.plname} and cannot be renamed.`);
});

test('oname names an object and converts a matching artifact', () => {
    const state = namingState();

    // A name no artifact carries is only a label: do_name.c:394-397 writes
    // ONAME and 399-400's artifact_exists() finds nothing to make.
    const plain = { otyp: LONG_SWORD, oartifact: 0, where: OBJ_FREE };
    assert.equal(oname(plain, 'Fido', ONAME_WISH, { state }), plain);
    assert.equal(plain.oextra.oname, 'Fido');
    assert.equal(plain.oartifact, 0);

    // The artifact's own type and name together make the artifact.
    const sword = { otyp: LONG_SWORD, oartifact: 0, where: OBJ_FREE };
    oname(sword, 'Excalibur', ONAME_WISH, { state });
    assert.equal(sword.oartifact, ART_EXCALIBUR);
    assert.equal(state.artiexist[ART_EXCALIBUR].exists, 1);
    assert.equal(state.artiexist[ART_EXCALIBUR].wish, 1);

    // 385-388: a second object cannot take a name the game has already used.
    // The would-be duplicate keeps whatever name it had, which is none.
    const duplicate = { otyp: LONG_SWORD, oartifact: 0, where: OBJ_FREE };
    oname(duplicate, 'Excalibur', ONAME_WISH, { state });
    assert.equal(duplicate.oartifact, 0);
    assert.equal(duplicate.oextra, undefined);

    // The same test spares an object that is already an artifact, so naming
    // Excalibur "Fido" changes nothing about it.
    oname(sword, 'Fido', ONAME_WISH, { state });
    assert.equal(sword.oextra.oname, 'Excalibur');

    // 392: new_oname() drops the old name, so renaming replaces rather than
    // appends, and an empty name clears it.
    oname(plain, 'Rover', ONAME_WISH, { state });
    assert.equal(plain.oextra.oname, 'Rover');
    oname(plain, '', ONAME_WISH, { state });
    assert.equal(has_oname(plain), false);
});

test('oname ends two-weapon combat when Sting is named in the secondary slot', async () => {
    await runSegment({
        seed: 424243,
        datetime: '20320405060708',
        nethackrc: 'OPTIONS=name:StingTest,role:Wizard,race:human,gender:male,align:neutral\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,!autopickup,playmode:debug\n',
        moves: '',
    });

    const state = game;
    const dagger = { otyp: ELVEN_DAGGER, oartifact: 0, where: OBJ_FREE };
    state.uswapwep = dagger;
    state.u.twoweap = true;
    state.nhDisplay.pushKey(' '.charCodeAt(0));

    await oname(dagger, 'Sting', ONAME_WISH, { state });

    assert.equal(dagger.oartifact, ART_STING);
    assert.equal(state.u.twoweap, false);
    assert.equal(state._pending_message,
        'You can no longer wield two weapons at once.');
});

test('oname truncates a name at PL_PSIZ and stops on a held object', () => {
    const state = namingState();
    const obj = { otyp: LONG_SWORD, oartifact: 0, where: OBJ_FREE };

    // do_name.c:381-385 keeps PL_PSIZ - 1 bytes plus the terminator, so a
    // 70-character name comes back 62 characters long.
    oname(obj, 'x'.repeat(70), ONAME_WISH, { state });
    assert.equal(obj.oextra.oname.length, PL_PSIZ - 1);
    // One byte shorter than the limit is kept whole.
    oname(obj, 'y'.repeat(PL_PSIZ - 1), ONAME_WISH, { state });
    assert.equal(obj.oextra.oname.length, PL_PSIZ - 1);
    oname(obj, 'z'.repeat(PL_PSIZ - 2), ONAME_WISH, { state });
    assert.equal(obj.oextra.oname.length, PL_PSIZ - 2);

    // C measures the buffer in bytes, so a name of multi-byte characters is
    // cut on a byte boundary rather than a code-point one -- and the cut can
    // land inside a character. 'a' plus forty e-acutes is 81 bytes; keeping
    // PL_PSIZ - 1 of them keeps 'a', thirty whole e-acutes and the leading
    // 0xC3 of the thirty-first.
    oname(obj, utf8(`a${'é'.repeat(40)}`), ONAME_WISH, { state });
    assert.equal(obj.oextra.oname.length, PL_PSIZ - 1);
    assert.equal(obj.oextra.oname.slice(0, PL_PSIZ - 2),
        utf8(`a${'é'.repeat(30)}`));
    assert.equal(obj.oextra.oname.charCodeAt(PL_PSIZ - 2), 0xC3);

    // 424-425 refreshes the inventory window for an object the hero holds.
    const held = { otyp: LONG_SWORD, oartifact: 0, where: OBJ_INVENT };
    assert.equal(oname(held, 'Fido', ONAME_WISH, { state }), held);
    assert.equal(held.oextra.oname, 'Fido');
});

// do_name.c mon_nam_too() (1189-1216). mhitm.c missmm() and hitmm() name the
// defender through it, so the pronoun rows are what a monster attacking itself
// would read. mondata.c pronoun_gender() decides which one, and its
// PRONOUN_HALLU arm spends the only draw here.
test('mon_nam_too swaps a second reference for a reflexive pronoun', () => {
    const state = {
        mons: [],
        u: { uprops: [], uroleplay: { blind: false } },
    };
    // mon_nam_too() reaches mon_nam(), whose do_it arm answers "it" for a
    // monster the hero cannot spot. Detect_monsters is sensemon()'s operand
    // that a monster standing nowhere can still satisfy.
    state.u.uprops[DETECT_MONSTERS] = {
        intrinsic: 1, extrinsic: 0, blocked: 0,
    };
    const other = {
        data: { pmnames: ['jackal'], mflags1: 0, mflags2: 0, mflags3: 0 },
        mextra: {},
    };
    const mon = {
        data: {
            pmnames: ['gnome lord'],
            // mondata.h humanoid() is the first term pronoun_gender() reads
            // after the neuter test, and M1_HUMANOID is its flag.
            mflags1: M1_HUMANOID,
            mflags2: 0,
            mflags3: 0,
            geno: 0,
        },
        female: false,
        mextra: {},
    };
    const env = { canSpotMonster: () => true, random: { rn2: () => 3 } };

    // Two different monsters read as an ordinary name.
    assert.equal(mon_nam_too(mon, other, state, env), 'the gnome lord');

    // The production caller normally supplies only its state and random
    // owner. mon_nam_too() supplies display.h's canSpotMonster operation to
    // pronoun_gender(), so this path must not require a test-only override.
    assert.equal(mon_nam_too(mon, mon, state), 'himself');
    assert.equal(mon_nam_too(mon, mon, state, {
        random: { rn2: () => 3 },
    }), 'himself');

    // The same monster twice reads as a pronoun chosen by gender.
    assert.equal(mon_nam_too(mon, mon, state, env), 'himself');
    mon.female = true;
    assert.equal(mon_nam_too(mon, mon, state, env), 'herself');

    // A monster the hero cannot spot is neuter, which is C's `default` arm
    // sharing its body with `case 2`.
    const unseen = { ...env, canSpotMonster: () => false };
    assert.equal(mon_nam_too(mon, mon, state, unseen), 'itself');

    // Hallucination lets pronoun_gender() answer 3, C's "could happen when
    // hallucinating" row.
    state.u.uprops[HALLUC] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    assert.equal(mon_nam_too(mon, mon, state, env), 'themselves');
});

// do_name.c x_monnam() says "it" only when !canspotmon(mtmp). A monster-turn
// env carries a canSeeMonster (canseemon()) operation too; a monster the
// hero senses but does not see must keep its name, as "Dirk's ghost" does
// when a barbed devil's adhere attempt passes through it.
test('x_monnam reads canspotmon(), not an env canSeeMonster seam', () => {
    // The same bare state as the mon_nam_too() test above: Detect_monsters
    // lets sensemon(), and so canspotmon(), answer TRUE for this monster.
    const state = { mons: [], u: { uprops: [], uroleplay: { blind: false } } };
    state.u.uprops[DETECT_MONSTERS] = {
        intrinsic: 1, extrinsic: 0, blocked: 0,
    };
    const mon = {
        data: { pmnames: ['gnome lord'], mflags1: M1_HUMANOID,
            mflags2: 0, mflags3: 0, geno: 0 },
        female: false,
        mextra: {},
    };
    // canseemon() is FALSE: the monster is sensed, not seen.
    const env = { canSeeMonster: () => false };
    assert.equal(mon_nam(mon, state, env), 'the gnome lord');
    assert.equal(mon_nam(mon, state, { ...env, canSpotMonster: () => false }),
        'it');
});

test('the remaining do_name monster wrappers preserve source article rules', () => {
    const state = { u: { uprops: [], uroleplay: { blind: false } } };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = { intrinsic: 1 };
    const monster = {
        data: state.mons[PM_GNOME_RULER],
        female: true,
        mtame: 1,
        misc_worn_check: W_SADDLE,
        mextra: { mgivenname: 'Fido' },
    };

    // do_name.c:1035-1139. Named monsters suppress saddles, and each
    // sentence wrapper changes only the first character after naming.
    assert.equal(l_monnam(monster, state), 'gnome queen called Fido');
    assert.equal(mon_nam_too(monster, { ...monster }, state, {
        canSpotMonster: () => true,
    }), 'Fido');
    assert.equal(noit_mon_nam(monster, state), 'Fido');
    assert.equal(noit_Monnam(monster, state), 'Fido');
    assert.equal(some_mon_nam(monster, state), 'Fido');
    assert.equal(Some_Monnam(monster, state), 'Fido');
    assert.equal(y_monnam(monster, state), 'Fido');
    assert.equal(YMonnam(monster, state), 'Fido');
    assert.equal(Adjmonnam(monster, 'angry', state), 'The angry Fido');
    // m_monnam() uses EXACT_NAME (0x1f): it suppresses monster appearance
    // but deliberately does not include SUPPRESS_NAME (0x20).
    assert.equal(m_monnam(monster, state), 'Fido');

    // noname_monnam() suppresses the given name only after the visibility
    // gate.  The source's ARTICLE_A therefore yields the gendered species.
    assert.equal(noname_monnam(monster, ARTICLE_A, state), 'a saddled gnome queen');
});

test('Mgender, pmname, and mon_pmname follow C gender fallback', () => {
    const state = {
        u: { uprops: [], umonnum: PM_GHOST, umonster: PM_NEWT, mfemale: 1 },
        flags: { female: 0 },
    };
    monst_globals_init(state);
    state.youmonst = {};
    // Mgender() reads the current polymorphed form for gy.youmonst.
    assert.equal(Mgender(state.youmonst, state), FEMALE);
    state.u.umonnum = PM_NEWT;
    state.u.umonster = PM_NEWT;
    assert.equal(Mgender(state.youmonst, state), MALE);

    // pmname() falls back to the neutral slot for an invalid or absent
    // sex-specific row. PM_NEWT has only its neutral "newt" spelling.
    const newt = state.mons[PM_NEWT];
    assert.equal(pmname(newt, -1), 'newt');
    assert.equal(pmname(newt, 1), 'newt');
    assert.equal(mon_pmname({ data: newt, female: true }, state), 'newt');
    assert.equal(mon_pmname({ data: state.mons[PM_GNOME_RULER], female: true }, state), 'gnome queen');
});

test('minimal_monnam and distant_monnam preserve diagnostic branches', () => {
    const state = {
        u: { uprops: [], ux: 1, uy: 1, uz: { dnum: 1, dlevel: 1 } },
        astral_level: { dnum: 1, dlevel: 1 },
        level: { monsters: [] },
    };
    monst_globals_init(state);
    assert.equal(minimal_monnam(null, false, state), '[Null monster]');
    assert.equal(minimal_monnam({ data: null }, false, state), '[Null mon->data]');
    assert.equal(
        minimal_monnam({ data: { pmidx: -1 } }, false, state),
        '[Invalid mon->data <ptr> < <ptr>]',
    );
    assert.equal(
        minimal_monnam({ data: { pmidx: NUMMONS } }, false, state),
        '[Invalid mon->data <ptr> >= <ptr>]',
    );
    const worm = {
        data: state.mons[PM_LONG_WORM],
        mx: 4,
        my: 5,
        m_id: 17,
        mtame: 1,
        cham: PM_NEWT,
    };
    // C's level.monsters[x][y] pointer differs from the worm pointer here, so
    // ckloc selects the long-worm-tail diagnostic and does not append cham.
    assert.equal(minimal_monnam(worm, true, state), 'long worm tail <4,5>');
    const ordinary = {
        data: state.mons[PM_NEWT], mx: 2, my: 3, mp: 0,
        m_id: 18, mpeaceful: 1, cham: PM_GNOME_RULER,
    };
    assert.equal(
        minimal_monnam(ordinary, false, state),
        'peaceful newt <2,3>{gnome king}',
    );

    const high = {
        data: state.mons[PM_HIGH_CLERIC], female: false, mx: 5, my: 5,
    };
    // do_name.c conceals a remote Astral high priest as rank only, but allows
    // the normal x_monnam() result on an adjacent square.
    const remote = [];
    assert.equal(distant_monnam(high, ARTICLE_THE, remote, state), 'the high priest');
    assert.equal(remote[0], 'the high priest');
    high.mx = 2;
    high.my = 1;
    assert.equal(distant_monnam(high, ARTICLE_NONE, [], state, {
        canSpotMonster: () => true,
    }), 'high priest');
});

test('hallucination colors and liquids retain source tables and draws', () => {
    const state = { u: { uprops: [] }, program_state: {} };
    monst_globals_init(state);
    let draws = 0;
    assert.equal(hcolor('blue', state, {
        displayRandom: () => { draws++; return 0; },
    }), 'blue');
    assert.equal(draws, 0);
    state.u.uprops[HALLUC] = { intrinsic: 1 };
    assert.equal(hcolor('blue', state, {
        displayRandom(bound) {
            assert.equal(bound, 74); // do_name.c hcolors[] has 74 entries.
            draws++;
            return 0;
        },
    }), 'ultraviolet');
    assert.equal(draws, 1);
    state.u.uprops[HALLUC] = { intrinsic: 0, extrinsic: 1 };
    assert.equal(hcolor('blue', state, {
        displayRandom: () => { throw new Error('extrinsic hallucination must not draw'); },
    }), 'blue');
    state.u.uprops[HALLUC] = { intrinsic: 1 };
    const colorDraws = [];
    assert.equal(rndcolor({ u: { uprops: [] } }, {
        random: (bound) => {
            colorDraws.push(['gameplay', bound]);
            return 8;
        },
    }), 'colorless');
    assert.equal(rndcolor(state, {
        random: (bound) => {
            colorDraws.push(['gameplay', bound]);
            return 0;
        },
        displayRandom: (bound) => {
            colorDraws.push(['display', bound]);
            return 1;
        },
    }), 'infrared');
    assert.deepEqual(colorDraws, [
        ['gameplay', 16], ['gameplay', 16], ['display', 74],
    ]);
    assert.equal(hliquid('water', {
        state,
        displayRandom(bound) {
            assert.equal(bound, 41); // 40 hliquids plus the preferred value.
            return 40; // C's final slot preserves a non-hallucinatory default.
        },
    }), 'water');
    state.program_state.gameover = true;
    assert.equal(hliquid('water', {
        state,
        displayRandom: () => { throw new Error('gameover must not draw'); },
    }), 'water');
});

test('random ghost, Rogue, coyote, and orc names preserve C draw order', () => {
    const ghostDraws = [];
    assert.equal(rndghostname({
        state: { plname: 'Hero' },
        random: { rn2(bound) { ghostDraws.push(bound); return bound === 7 ? 1 : 0; } },
    }), 'Adri');
    assert.deepEqual(ghostDraws, [7, 34]);
    assert.equal(roguename({ environment: { ROGUEOPTS: 'fruit=apple,name=Red,score=1' } }), 'Red');
    let rogueDraw = 0;
    assert.equal(roguename({}, (bound) => {
        ++rogueDraw;
        return bound === 3 ? 0 : 1;
    }), 'Glenn Wichman');
    assert.equal(rogueDraw, 1);

    const state = { u: { uprops: [] } };
    monst_globals_init(state);
    state.u.uprops[DETECT_MONSTERS] = { intrinsic: 1 };
    const coyote = {
        data: state.mons[PM_NEWT], m_id: 1, mcan: false,
        mextra: { mgivenname: 'Fido' },
    };
    const coyoteOut = [];
    assert.equal(
        coyotename(coyote, coyoteOut, state),
        'newt called Fido - Road-Runnerus Digestus',
    );
    assert.equal(coyoteOut[0], 'newt called Fido - Road-Runnerus Digestus');
    coyote.mcan = true;
    assert.equal(coyotename(coyote, {}, state), 'newt called Fido - Canis latrans');

    const draws = [];
    const random = {
        rn1(a, b) { draws.push(['rn1', a, b]); return 2; },
        rn2(bound) {
            draws.push(['rn2', bound]);
            return bound === 30 ? 1 : 0;
        },
    };
    assert.equal(rndorcname(random), 'agor');
    assert.deepEqual(draws, [
        ['rn1', 2, 3], ['rn2', 2], ['rn2', 4],
        // The clang-built recorder evaluates Sprintf's arguments left to
        // right, so the hyphen draw precedes the chunk selection
        // (recordings/mkmaze.c/orcish-town-stolen-booty.session.json).
        ['rn2', 30], ['rn2', 11],
    ]);
});

test('christen_orc preserves pointer branches and the C byte limit', () => {
    const random = {
        rn1() { return 2; }, // Two chunks keep each expected test name short.
        rn2(bound) { return bound === 30 ? 1 : 0; }, // No hyphens.
    };
    const gangMonster = { mextra: {} };
    assert.equal(
        christen_orc(gangMonster, 'orcish horde', '', { random }),
        gangMonster,
    );
    assert.equal(gangMonster.mextra.mgivenname, 'Agor of Orcish horde');

    const emptyGangMonster = { mextra: {} };
    christen_orc(emptyGangMonster, '', '', { random });
    // C tests whether gang is non-NULL, so an empty string still selects the
    // "of" branch.
    assert.equal(emptyGangMonster.mextra.mgivenname, 'Agor of ');

    const otherMonster = { mextra: {} };
    christen_orc(otherMonster, null, ' called Gruk', { random });
    assert.equal(otherMonster.mextra.mgivenname, 'Agor called Gruk');

    const unnamedMonster = { mextra: { mgivenname: 'Old name' } };
    christen_orc(unnamedMonster, null, null, { random });
    assert.equal(unnamedMonster.mextra.mgivenname, 'Old name');

    const oversizedMonster = { mextra: {} };
    christen_orc(oversizedMonster, utf8('é'.repeat(126)), null, { random });
    // 126 two-byte characters plus the generated name and " of " exceed the
    // 256-byte BUFSZ check.
    assert.equal(oversizedMonster.mextra.mgivenname, undefined);
});

// do_name.c has one mon_nam(). The port once had a second, under a name of
// its own, which took a suppression mask and honoured part of it, and its 56
// callers included muse.c you_aggravate(), where C calls noit_mon_nam() and
// a tame drinker is "your kitten". A caller names the function C calls.
test('js/ has no second port of mon_nam()', () => {
    // Assembled so that this file does not hold the name it searches for.
    const name = ['monster', 'Common', 'Name'].join('');
    const holders = readdirSync('js').filter((file) => file.endsWith('.js'))
        .filter((file) => readFileSync(`js/${file}`, 'utf8').includes(name));
    assert.deepEqual(holders, []);
    const muse = readFileSync('js/muse.js', 'utf8');
    const body = muse.match(/\nasync function you_aggravate\(mtmp, state\) \{([\s\S]*?)\n\}/u)?.[1];
    // muse.c:2633-2641 names the drinker twice, both times with
    // noit_mon_nam().
    assert.equal(body.match(/\bnoit_mon_nam\(mtmp, state\)/gu)?.length, 2);
});

function portedFunctionBody(file, name) {
    const source = readFileSync(`js/${file}`, 'utf8');
    const body = source.match(new RegExp(
        `\\n(?:export )?(?:async )?function ${name}\\([\\s\\S]*?\\n\\}\\n`, 'u',
    ))?.[0];
    assert.ok(body, `${file} ${name}()`);
    return body;
}

// Four functions called a "name the monster whatever the hero sees" helper
// (noit_mon_nam() or noit_Monnam()) or Monnam() where C calls another
// do_name.c function. The first three are reached only with a monster the
// hero can spot, or a tame one, and for those the spellings agree; the fourth
// is an impossible() text. No recording tells them apart, so the text of each
// function is pinned here instead.
test('four callers name the monster with the function C calls', () => {
    // hack.c domove_swap_with_pet() 2126, 2133, 2139, 2151 and 2160: each of
    // the five "You stop." refusals names the monster with YMonnam(). 2170
    // calls x_monnam() directly.
    const swap = portedFunctionBody('hack.js', 'domove_swap_with_pet');
    assert.equal(swap.match(/You stop\. {2}\$\{YMonnam\(monster, state\)\}/gu)?.length, 5);
    assert.doesNotMatch(swap, /noit_/u);
    // uhitm.c do_attack() 498-500: y_monnam() with its first byte raised.
    assert.match(portedFunctionBody('uhitm.js', 'do_attack'),
        /You stop\. {2}\$\{upstart\(y_monnam\(monster, state\)\)\} /u);
    // dogmove.c quickmimic() 1502: y_monnam(), taken before the appearance
    // changes.
    assert.match(portedFunctionBody('dogmove.js', 'quickmimic'),
        /const oldName = y_monnam\(mtmp, state\);\n\s*const spotted = canspotmon/u);
    // mhitu.c wildmiss() 188-189: the impossible() text uses Some_Monnam(),
    // an unseen attacker being "Someone" or "Something"; the messages after
    // the early returns use Monnam() (204).
    const wildmiss = portedFunctionBody('mhitu.js', 'wildmiss');
    assert.match(wildmiss,
        /\$\{Some_Monnam\(mtmp, state, rawEnv\)\} attacks you /u);
});

// do_name.c defines each naming function once. The port held second copies
// under names of its own: one of Monnam(), one of noit_mon_nam(), one of
// noit_Monnam(), and a helper that chose between s_suffix(Monnam()) and
// s_suffix(mon_nam()) by a flag. A caller could not be compared with its C
// statement by name, and 8 of the 189 callers of the first three had drifted
// to a function C does not call there. The three checks below keep a copy
// from returning.
test('js/ has no second port of a do_name.c naming function', () => {
    const files = readdirSync('js').filter((file) => file.endsWith('.js'));
    const sources = new Map(files.map(
        (file) => [file, readFileSync(`js/${file}`, 'utf8')],
    ));

    // Assembled so that this file does not hold the names it searches for.
    const deleted = [
        ['capitalized', 'Monster', 'Name'],
        ['always', 'Visible', 'Monster', 'Name'],
        ['capitalized', 'Always', 'Visible', 'Monster', 'Name'],
        ['monster', 'Possessive'],
    ].map((parts) => parts.join(''));
    for (const name of deleted) {
        assert.deepEqual(
            files.filter((file) => sources.get(file).includes(name)), [], name,
        );
    }

    // A function js/do_name.js exports carries the name of a function
    // do_name.c defines. A C definition starts in column one with its name
    // and an opening parenthesis.
    const cNames = new Set([...readFileSync(
        'nethack-c/upstream/src/do_name.c', 'utf8',
    ).matchAll(/^([A-Za-z_][A-Za-z0-9_]*)\(/gmu)].map((match) => match[1]));
    // do_name.c defines 57 functions (f08b2abe adds noit_or_your_mon_nam()
    // and noit_or_your_Monnam()); a different count means this pattern
    // no longer reads the file.
    assert.equal(cNames.size, 57);
    const exported = [...sources.get('do_name.js').matchAll(
        /^export (?:async )?function\*? ([A-Za-z_$][A-Za-z0-9_$]*)/gmu,
    )].map((match) => match[1]);
    // One exception: rndmonnamDetails() is rndmonnam() (do_name.c 1388-1408)
    // returning the species index and gender it drew beside the name.
    assert.deepEqual(
        exported.filter((name) => !cNames.has(name)), ['rndmonnamDetails'],
    );

    // No function elsewhere in js/ opens with a call of one of the monster
    // naming functions, returned or saved, with or without its first letter
    // raised, unless it carries the name of a C function, as uhitm.c
    // dynamic_multi_reason() does.
    const sourceDir = 'nethack-c/upstream/src';
    const allCNames = new Set(readdirSync(sourceDir)
        .filter((file) => file.endsWith('.c'))
        .flatMap((file) => [...readFileSync(`${sourceDir}/${file}`, 'utf8')
            .matchAll(/^([A-Za-z_][A-Za-z0-9_]*)\(/gmu)].map((match) => match[1])));
    const naming = 'x_monnam|l_monnam|mon_nam|noit_mon_nam|some_mon_nam|Monnam'
        + '|noit_Monnam|Some_Monnam|noname_monnam|m_monnam|y_monnam|YMonnam'
        + '|Adjmonnam|a_monnam|Amonnam|distant_monnam|mon_nam_too';
    const wrapper = new RegExp(
        '(?:function\\*? ([A-Za-z_$][A-Za-z0-9_$]*)\\([^)]*\\) \\{'
        + '|(?:const|let) ([A-Za-z_$][A-Za-z0-9_$]*) = (?:async )?\\([^)]*\\) =>(?: \\{)?)'
        + `\\s*(?:(?:const|let) [A-Za-z_$]+ = |return )?(?:upstart\\(|s_suffix\\()*(?:${naming})\\(`,
        'gu',
    );
    const wrappers = [];
    for (const [file, source] of sources) {
        if (file === 'do_name.js') continue;
        for (const match of source.matchAll(wrapper)) {
            const name = match[1] ?? match[2];
            if (!allCNames.has(name)) wrappers.push(`${file} ${name}`);
        }
    }
    assert.deepEqual(wrappers, []);

    // Callers of mcastu.c and muse.c functions put Monnam() and mon_nam() on
    // an env as `monsterName` and `monnam` operations, five and two of them,
    // and nine places in js/mcastu.js and js/muse.js called the operation
    // instead of the function C calls. No env carries a naming operation:
    // neither key is set, read or destructured anywhere in js/.
    const operation = /\.(?:monsterName|monnam)\b|\b(?:monsterName|monnam)\s*:|\{[^}]*\b(?:monsterName|monnam)\b[^}]*\}\s*=/u;
    assert.deepEqual(
        files.filter((file) => operation.test(sources.get(file))), [],
    );
});

// potion.c djinni_from_bottle() 2826 names the djinni with a_monnam(). The
// port called Amonnam() and lowered the first letter again, which is the same
// text only while the name starts with an article: a hallucinated proper name
// such as "Dudley" has none and came out as "dudley".
// recordings/potion.c/djinni-from-bottle-hallucinated-proper-name replays
// that case; this pins the call.
test('djinni_from_bottle names the djinni with a_monnam()', () => {
    const body = portedFunctionBody('potion.js', 'djinni_from_bottle');
    assert.match(body,
        /In a cloud of smoke, \$\{a_monnam\(monster, \{ state \}\)\} emerges!/u);
    assert.doesNotMatch(body, /Amonnam\(|lcase\(/u);
});

// hack.c notice_mon() 1720-1727 names the monster it announces with one
// x_monnam() call, which js/hack.js notice_mon() makes for its printing
// callers and for vision.c vision_recalc()'s queueing one alike; this pins
// its arguments to C's. f08b2abe gives a hallucinating hero "a" rather than
// "your" for a pet (hack.c:1722).
test('notice_mon names the monster with C\'s x_monnam() arguments', () => {
    const body = portedFunctionBody('hack.js', 'notice_mon');
    assert.match(body, /const given = has_mgivenname\(mtmp\);/u);
    assert.match(body, /const name = x_monnam\(mtmp,\s*mtmp\.mtame && !Hallucination\(state\.u\) \? ARTICLE_YOUR\s*: !given && !type_is_pname\(mtmp\.data\) \? ARTICLE_A\s*: ARTICLE_NONE,\s*mtmp\.mpeaceful && !mtmp\.mtame \? 'peaceful' : null,\s*given \? SUPPRESS_SADDLE : 0, false, state,/u);
});
