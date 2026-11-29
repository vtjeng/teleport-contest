// topten.js -- high-score formatting and display.
// C ref: src/topten.c.

import { dungeon_display_name } from './extensions.js';
import {
    COLNO,
    CORPSTAT_FEMALE,
    CORPSTAT_MALE,
    ENTRYMAX,
    KILLED_BY,
    KILLED_BY_AN,
    NO_KILLER_PREFIX,
    ONAME_NO_FLAGS,
    PANICKED,
    PERSMAX,
    POINTSMIN,
    VERSION_MAJOR,
    VERSION_MINOR,
    PATCHLEVEL,
} from './const.js';
import { yyyymmdd } from './calendar.js';
import { depth, deepest_lev_reached } from './dungeon.js';
import { game } from './gstate.js';
import { atoi, atol, highc, onlyspace, ordin, strsubst } from './hacklib.js';
import { an } from './objnam.js';
import { genders, aligns, roles } from './roles.js';
import {
    NON_PM,
    PM_ARCHEOLOGIST,
    PM_HUMAN,
    PM_HUMAN_MUMMY,
    PM_RANGER,
    PM_WIZARD,
} from './monsters.js';
import { christen_monst, oname } from './do_name.js';
import { set_corpsenm } from './mkobj.js';
import { playgroundReadFile, playgroundWriteFile } from './files.js';
import { tty_raw_print, tty_raw_print_bold } from './tty_rawprint.js';
import { displayTtyTextWindow } from './tty_menu.js';
import { ATR_BOLD } from './terminal.js';
import { coreRandom, rnd } from './rng.js';

import { RECORDER_UID } from './unixunix.js';
import { canseemon } from './display.js';
import { sync_impossible } from './source_steps.js';
import { note_unported } from './unported.js';

// C ref: topten.c:96-105 killed_by_prefix[].  Indexed by game_end_types
// (hack.h:483-498): DIED, CHOKING, POISONING, STARVING, DROWNING, BURNING,
// DISSOLVED, CRUSHING, STONING, TURNED_SLIME, GENOCIDED, PANICKED, TRICKED,
// QUIT, ESCAPED, ASCENDED.
const killed_by_prefix = Object.freeze([
    'killed by ', 'choked on ', 'poisoned by ', 'died of ',
    'drowned in ', 'burned by ', 'dissolved in ', 'crushed to death by ',
    'petrified by ', 'turned to slime by ', 'killed by ',
    '', '', '', '', '',
]);

// C ref: topten.c formatkiller() (90-162).  Builds the death description
// string for the tombstone, bones grave inscription, and score file.
//
// `siz` is C's buffer size, which every caller passes: the text is cut to
// siz - 1 bytes, and the ", while <reason>" suffix is replaced by ", while
// helpless", or left out, when it would not fit in the space C's countdown
// leaves.  The countdown's `--siz > 0` test also spends one byte when the
// name ends, so the room it reports is one less than the buffer really has.
// A topten or bones entry (DTHSZ + 1) loses a helpless reason that a longer
// buffer would keep.  Each string character stands for one C byte.
export function formatkiller(how, incl_helpless, state = game, siz) {
    if (!Number.isInteger(siz) || siz < 1)
        throw new TypeError(`formatkiller needs C's buffer size, not ${siz}`);
    const killer = state.killer;
    let kname = killer.name ?? '';

    let buf = '';
    switch (killer.format) {
    default:
        // C: impossible("bad killer format? (%d)", svk.killer.format);
        sync_impossible(`bad killer format? (${killer.format})`, state);
        // fall through
    case NO_KILLER_PREFIX:
        break;
    case KILLED_BY_AN:
        kname = an(kname, state);
        // fall through
    case KILLED_BY:
        // strncat(buf, killed_by_prefix[how], siz - 1)
        buf = (killed_by_prefix[how] ?? '').slice(0, siz - 1);
        siz -= buf.length;
        break;
    }

    // Copy kname, sanitizing characters that would confuse field splitting
    // when record/logfile/xlogfile is re-read.
    let index = 0;
    while (--siz > 0) {
        if (index >= kname.length) break;
        const ch = kname[index++];
        buf += ch === ',' ? ';' : ch === '=' ? '_' : ch === '\t' ? ' ' : ch;
    }

    // C ref: topten.c:152-161. Append helpless reason when the hero was
    // paralyzed (multi < 0) at time of death.  sizeof ", while " is 9 and
    // sizeof ", while helpless" is 17, each counting the terminator.
    if (incl_helpless && (state.multi ?? 0) < 0) {
        const reason = state.multi_reason;
        if (reason && reason.length + 9 <= siz)
            buf += `, while ${reason}`;
        else if (17 <= siz)
            buf += ', while helpless';
    }

    return buf;
}

// ---- topten struct, I/O, and display (C ref: topten.c:38-926) ----

const NAMSZ = 10;
// C ref: topten.c DTHSZ; a death text fills a DTHSZ + 1 byte buffer in
// struct toptenentry and in rm.h struct cemetery (bones).
export const DTHSZ = 100;
const ROLESZ = 3;
// pers_is_uid: the C build uses uid-based per-player limits; all JS games
// share a single constant uid so the behavior matches.
const PERS_IS_UID = true;

// C ref: topten.c:38-55 struct toptenentry, 61 zerott.
function newttentry() {
    return {
        points: 0,
        deathdnum: 0, deathlev: 0,
        maxlvl: 0, hp: 0, maxhp: 0, deaths: 0,
        ver_major: 0, ver_minor: 0, patchlevel: 0,
        deathdate: 0, birthdate: 0,
        uid: 0,
        plrole: '', plrace: '', plgend: '', plalign: '',
        name: '', death: '',
        tt_next: null,
    };
}

// C ref: topten.c:182-204 observable_depth(). The #if 0 block for endgame
// planes is disabled in C, so this is just depth().
export function observable_depth(lev, state = game) {
    return depth(lev, state);
}

// C ref: topten.c:219-298 readentry(). Parses one record line in the format
// produced by writeentry(). Returns a populated toptenentry or one with
// points == 0 on failure.
// C ref: topten.c discardexcess(), the record-line parsing.
function readentry(line) {
    const tt = newttentry();
    if (!line) return tt;

    // fmt: "%d.%d.%d %ld %d %d %d %d %d %d %ld %ld %d "
    // then: "%s %s %s %s %[^,],%[^\n]"
    const match = line.match(
        /^(\d+)\.(\d+)\.(\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (.*)$/,
    );
    if (!match) return tt;

    // glibc converts each %d field as atoi() and each %ld field as atol().
    tt.ver_major = atoi(match[1]);
    tt.ver_minor = atoi(match[2]);
    tt.patchlevel = atoi(match[3]);
    tt.points = Number(atol(match[4]));
    tt.deathdnum = atoi(match[5]);
    tt.deathlev = atoi(match[6]);
    tt.maxlvl = atoi(match[7]);
    tt.hp = atoi(match[8]);
    tt.maxhp = atoi(match[9]);
    tt.deaths = atoi(match[10]);
    tt.deathdate = Number(atol(match[11]));
    tt.birthdate = Number(atol(match[12]));
    tt.uid = atoi(match[13]);

    const rest = match[14];
    // Version < 3.3 uses a two-char format; version >= 3.3 uses
    // "%s %s %s %s %[^,],%[^\n]" for role race gender alignment name,death.
    if (tt.ver_major < 3 || (tt.ver_major === 3 && tt.ver_minor < 3)) {
        // Old format: not expected in practice for version 5.0.0 records.
        tt.points = 0;
        return tt;
    }
    // fmt33: "%s %s %s %s %[^,],%[^\n]"
    const m2 = rest.match(/^(\S+) (\S+) (\S+) (\S+) ([^,]*),(.*)$/);
    if (!m2) {
        tt.points = 0;
        return tt;
    }
    tt.plrole = m2[1].substring(0, ROLESZ);
    tt.plrace = m2[2].substring(0, ROLESZ);
    tt.plgend = m2[3].substring(0, ROLESZ);
    tt.plalign = m2[4].substring(0, ROLESZ);
    tt.name = m2[5].substring(0, NAMSZ);
    tt.death = m2[6].substring(0, DTHSZ);

    // Y2K fixups
    if (tt.points > 0) {
        if (tt.birthdate < 19000000) tt.birthdate += 19000000;
        if (tt.deathdate < 19000000) tt.deathdate += 19000000;
    }
    return tt;
}

// C ref: topten.c classmon() (1355-1375).  Score entries store the first
// three characters of a role's filecode; an old Elf entry is the only legacy
// one-character alias accepted by the source.
export function classmon(plrole) {
    const code = String(plrole ?? '');
    const role = roles.find((candidate) =>
        code.slice(0, ROLESZ) === candidate.filecode.slice(0, ROLESZ));
    if (role) return role.mnum !== NON_PM ? role.mnum : PM_HUMAN;
    if (code === 'E') return PM_RANGER;
    // C's impossible() diagnostic is emitted by pline.c; keep the gap owner
    // aligned with that source call rather than naming the caller file.
    sync_impossible(`What weird role is this? (${code})`, game);
    return PM_HUMAN_MUMMY;
}

// C ref: topten.c get_rnd_toptenentry() (1381-1419).  Keep the record lines
// in place while selecting a rank: C stops at the first malformed/EOF entry,
// then retries rank one, rather than filtering bad lines and changing rank.
export function get_rnd_toptenentry(rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    // NethackGame installs the same storage object on game.mockStorage that
    // vfsReadFile() reads.  A hand-built source test can supply that owner on
    // its state directly; this keeps the scorefile contract state-local
    // without inventing a second parser or a test-only empty-file fallback.
    const recordData = state.mockStorage
        ? state.mockStorage.getItem?.('vfs:record') ?? null
        : playgroundReadFile('record');
    // A missing record file follows fopen's early return and consumes no RNG.
    // The recorder startup owner creates an empty file before gameplay, so an
    // existing empty file still takes C's rank draw below.
    if (recordData == null) {
        // C: impossible("Cannot open record file!"). The recorder always
        // has a record file; here the file is missing only when a caller
        // starts a game without storage (js/jsmain.js _startGame() cannot
        // create it then), which every unit test that plays a segment does.
        // The report stays a gap until that startup creates the file.
        note_unported('pline.c impossible: get_rnd_toptenentry fopen record');
        return null;
    }
    const lines = String(recordData).split('\n');
    const maxrank = state.sysopt?.tt_oname_maxrank ?? 10;
    const roll = typeof random.rnd === 'function' ? random.rnd : rnd;
    let rank = roll(maxrank);
    let entry = newttentry();
    // C's readentry() loop consumes at most `rank` sequential lines and
    // stops on the first zero/malformed record.  It then rewinds and retries
    // rank one, so a bad record before the requested row cannot be skipped.
    for (let index = rank; index > 0; --index) {
        entry = readentry(lines[rank - index] ?? '');
        if (!entry.points) break;
    }
    if (!entry.points && rank > 1) {
        rank = 1;
        entry = readentry(lines[0] ?? '');
    }
    return entry.points ? entry : null;
}

// C ref: topten.c tt_oname() (1420-1442).  Gives a statue or corpse the
// role, gender and name of a random score entry, or returns null, leaving
// the object alone, when get_rnd_toptenentry() finds none.
export function tt_oname(otmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    if (!otmp) return null;

    const tt = get_rnd_toptenentry({ ...rawEnv, state, random });
    if (!tt) return null;

    set_corpsenm(otmp, classmon(tt.plrole), { ...rawEnv, state, random });
    if (tt.plgend[0] === 'F') otmp.spe = CORPSTAT_FEMALE;
    else if (tt.plgend[0] === 'M') otmp.spe = CORPSTAT_MALE;
    return oname(otmp, tt.name, ONAME_NO_FLAGS, { ...rawEnv, state });
}

// C ref: topten.c tt_doppel() (1445-1463).  Its return value selects the
// doppelganger's class; a nonempty score entry also supplies gender and a
// visible name.  This helper owns the scorefile draw so mon.c cannot bypass
// the source's rank/empty-file behavior.
export function tt_doppel(monster, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const entry = random.rn2(13)
        ? get_rnd_toptenentry({ ...rawEnv, state, random }) : null;
    if (!entry) {
        return random.rn1(
            PM_WIZARD - PM_ARCHEOLOGIST + 1,
            PM_ARCHEOLOGIST,
        );
    }
    if (entry.plgend[0] === 'F') monster.female = true;
    else if (entry.plgend[0] === 'M') monster.female = false;
    const mndx = classmon(entry.plrole);
    const visible = typeof rawEnv.canSeeMonster === 'function'
        ? rawEnv.canSeeMonster(monster, rawEnv)
        : canseemon(monster, state);
    if (visible) christen_monst(monster, entry.name, { state });
    return mndx;
}

// C ref: topten.c:300-332 writeentry(). Produces the text line for one record.
function writeentry(tt) {
    // fmt0: "%d.%d.%d %ld %d %d %d %d %d %d %ld %ld %d "
    let line = `${tt.ver_major}.${tt.ver_minor}.${tt.patchlevel}`
        + ` ${tt.points}`
        + ` ${tt.deathdnum} ${tt.deathlev} ${tt.maxlvl}`
        + ` ${tt.hp} ${tt.maxhp} ${tt.deaths}`
        + ` ${tt.deathdate} ${tt.birthdate} ${tt.uid} `;
    // fmt33: "%s %s %s %s "
    line += `${tt.plrole} ${tt.plrace} ${tt.plgend} ${tt.plalign} `;
    // fmtX: "%s,%s"
    const name = onlyspace(tt.name) ? '_' : tt.name;
    line += `${name},${tt.death}`;
    return line;
}

// C ref: topten.c:928-940 outheader().
function outheader(state) {
    // " No  Points     Name" padded to COLNO-9, then "Hp [max]"
    let line = ' No  Points     Name';
    while (line.length < COLNO - 9) line += ' ';
    line += 'Hp [max]';
    topten_print(state, line);
}

// C ref: topten.c:164-180 topten_print() / topten_print_bold().
// `state.toptenwin` stands for gt.toptenwin: the lines of the NHW_TEXT window
// topten() creates when iflags.toptenwin is set, and null (WIN_ERR) otherwise.
function topten_print(state, str) {
    if (!state.toptenwin) tty_raw_print(state, str);
    else state.toptenwin.push({ text: str });
}

function topten_print_bold(state, str) {
    if (!state.toptenwin) tty_raw_print_bold(state, str);
    else state.toptenwin.push({ text: str, attr: ATR_BOLD });
}

// C ref: topten.c:945-1107 outentry(). Formats and prints one score entry.
// The `so` flag makes the current entry bold and padded to COLNO-1.
function outentry(rank, t1, so, state) {
    let secondLine = true;
    let linebuf = '';

    if (rank) {
        linebuf += String(rank).padStart(3, ' ');
    } else {
        linebuf += '   ';
    }

    // points: 10 columns right-justified; name: 10 chars left-justified.
    const pts = t1.points ? t1.points : state.u.urexp;
    linebuf += ` ${String(pts).padStart(10, ' ')}  ${t1.name.substring(0, 10)}`;
    linebuf += `-${t1.plrole}`;
    if (t1.plrace[0] !== '?') linebuf += `-${t1.plrace}`;
    linebuf += `-${t1.plgend}`;
    if (t1.plalign[0] !== '?') linebuf += `-${t1.plalign} `;
    else linebuf += ' ';

    if (t1.death.startsWith('escaped')) {
        const after7 = t1.death.substring(7);
        const paren = after7.startsWith(' (') ? after7.substring(2) : '';
        linebuf += `escaped the dungeon ${paren}[max level ${t1.maxlvl}]`;
        // fixup for closing paren
        const parenIdx = linebuf.indexOf(')');
        if (parenIdx >= 0) {
            if (t1.deathdnum === state.astral_level?.dnum) {
                linebuf = linebuf.substring(0, parenIdx);
            } else {
                linebuf = linebuf.substring(0, parenIdx) + ' '
                    + linebuf.substring(parenIdx + 1);
            }
        }
        secondLine = false;
    } else if (t1.death.startsWith('ascended')) {
        linebuf += `ascended to demigod${t1.plgend[0] === 'F' ? 'dess' : ''}-hood`;
        secondLine = false;
    } else {
        if (t1.death.startsWith('quit')) {
            linebuf += 'quit';
            secondLine = false;
        } else if (t1.death.startsWith('died of st')) {
            linebuf += 'starved to death';
            secondLine = false;
        } else if (t1.death.startsWith('choked')) {
            linebuf += `choked on h${t1.plgend[0] === 'F' ? 'er' : 'is'} food`;
        } else if (t1.death.startsWith('poisoned')) {
            linebuf += 'was poisoned';
        } else if (t1.death.startsWith('crushed')) {
            linebuf += 'was crushed to death';
        } else if (t1.death.startsWith('petrified by ')) {
            linebuf += 'turned to stone';
        } else {
            linebuf += 'died';
        }

        if (t1.deathdnum === state.astral_level?.dnum) {
            let arg, fmt;
            switch (t1.deathlev) {
            case -5: fmt = ' on the %s Plane'; arg = 'Astral'; break;
            case -4: fmt = ' on the Plane of %s'; arg = 'Water'; break;
            case -3: fmt = ' on the Plane of %s'; arg = 'Fire'; break;
            case -2: fmt = ' on the Plane of %s'; arg = 'Air'; break;
            case -1: fmt = ' on the Plane of %s'; arg = 'Earth'; break;
            default: fmt = ' on the Plane of %s'; arg = 'Void'; break;
            }
            linebuf += fmt.replace('%s', arg);
        } else {
            // API.md, "Branch name in game text": the high-score list.
            const dname = dungeon_display_name(t1.deathdnum, state)
                ?? 'The Dungeons of Doom';
            linebuf += ` in ${dname}`;
            if (t1.deathdnum !== state.knox_level?.dnum)
                linebuf += ` on level ${t1.deathlev}`;
            if (t1.deathlev !== t1.maxlvl)
                linebuf += ` [max ${t1.maxlvl}]`;
        }

        // kludge for "quit while already on Charon's boat"
        if (t1.death.startsWith('quit '))
            linebuf += t1.death.substring(4);
    }
    linebuf += '.';

    // Quit, starved, ascended, and escaped contain no second line.
    if (secondLine) {
        let deathDesc = `  ${highc(t1.death[0])}${t1.death.substring(1)}.`;
        // Fix up "Killed by Mr. Asidonhopo; the shopkeeper" -> ", the"
        deathDesc = strsubst(deathDesc, '; the ', ', the ');
        linebuf += deathDesc;
    }

    // HP column
    let hpbuf;
    if (t1.hp <= 0) {
        hpbuf = '-';
    } else {
        hpbuf = String(t1.hp);
    }
    // hppos: beginning of hp column after padding
    const hpposHeader = COLNO - 'Hp [max]'.length - 2; // sizeof "  Hp [max]" - sizeof ""
    let lngr = linebuf.length;

    while (lngr >= hpposHeader) {
        // Find a space to wrap at, searching backward from hppos
        let bp = hpposHeader - 1;
        while (bp > 0 && !(linebuf[bp] === ' ' && bp < hpposHeader)) bp--;
        // special case: word is too long, wrap in the middle
        if (bp <= 15) bp = hpposHeader - 1;
        // special case: if about to wrap in the middle of "[max", wrap before
        if (bp > 5 && linebuf.substring(bp - 5, bp) === ' [max')
            bp -= 5;

        let linebuf3;
        if (linebuf[bp] !== ' ') {
            linebuf3 = linebuf.substring(bp);
        } else {
            linebuf3 = linebuf.substring(bp + 1);
        }
        linebuf = linebuf.substring(0, bp);

        if (so) {
            linebuf = linebuf.padEnd(COLNO - 1, ' ');
            topten_print_bold(state, linebuf);
        } else {
            topten_print(state, linebuf);
        }
        linebuf = ''.padStart(15, ' ') + ' ' + linebuf3;
        lngr = linebuf.length;
    }

    // beginning of hp column not including padding
    const hppos = COLNO - 7 - hpbuf.length;

    if (linebuf.length <= hppos) {
        linebuf = linebuf.padEnd(hppos, ' ');
        linebuf += hpbuf;
        const maxhpPad = t1.maxhp < 10 ? '  ' : t1.maxhp < 100 ? ' ' : '';
        linebuf += ` ${maxhpPad}[${t1.maxhp}]`;
    }

    if (so) {
        linebuf = linebuf.padEnd(COLNO - 1, ' ');
        topten_print_bold(state, linebuf);
    } else {
        topten_print(state, linebuf);
    }
}

// C ref: topten.c:628-926 topten(). Main entry point: creates a new entry,
// reads the record file from VFS storage, inserts the entry, rewrites the
// file, and displays the relevant portion of the high-score list.
export async function topten(how, when, state = game) {
    if (state.program_state?.panicking) return;

    if (state.iflags?.toptenwin) state.toptenwin = [];
    try {
        toptenEntries(how, when, state);
        // showwin: (topten.c:908-918)
        if (!state.program_state?.stopprint && state.iflags?.toptenwin)
            await displayTtyTextWindow(state, state.toptenwin);
    } finally {
        // destroywin: (topten.c:919-925)
        state.toptenwin = null;
    }
}

// topten.c:661-906, from the wizard/discover check to the last outentry().
// Each `return` here is a `goto showwin` in C.
function toptenEntries(how, when, state) {
    if (state.wizard || state.discover) {
        if (how !== PANICKED) {
            topten_print(state, '');
            const modeWord = state.wizard ? 'wizard' : 'discover';
            topten_print(state,
                `Since you were in ${modeWord} mode, `
                + 'the score list will not be checked.');
        }
        return;
    }

    // C ref: topten.c:754. Print an initial blank line before processing.
    topten_print(state, '');

    // Build new entry for this game.
    const t0 = newttentry();
    t0.ver_major = VERSION_MAJOR;
    t0.ver_minor = VERSION_MINOR;
    t0.patchlevel = PATCHLEVEL;
    t0.points = state.u.urexp;
    t0.deathdnum = state.u.uz.dnum;
    t0.deathlev = observable_depth(state.u.uz, state);
    t0.maxlvl = deepest_lev_reached(state, true);
    t0.hp = state.u.uhp;
    t0.maxhp = state.u.uhpmax;
    t0.deaths = state.u.umortality;
    t0.uid = RECORDER_UID;
    t0.plrole = (state.urole?.filecode ?? '???').substring(0, ROLESZ);
    t0.plrace = (state.urace?.filecode ?? '???').substring(0, ROLESZ);
    t0.plgend = (genders[state.flags.female ? 1 : 0]?.filecode ?? 'Mal')
        .substring(0, ROLESZ);
    t0.plalign = (aligns[1 - (state.u.ualign?.type ?? 0)]?.filecode ?? '???')
        .substring(0, ROLESZ);
    t0.name = (state.plname ?? '').substring(0, NAMSZ);
    t0.death = formatkiller(how, true, state, DTHSZ + 1);
    t0.birthdate = yyyymmdd(state, state.ubirthday);
    t0.deathdate = yyyymmdd(state, when);
    t0.tt_next = null;

    // Read existing record file from VFS storage.
    const recordData = playgroundReadFile('record');
    const existingLines = recordData
        ? recordData.split('\n').filter((l) => l.length > 0) : [];

    // Build linked list from existing entries.
    const entries = existingLines.map(readentry).filter((e) => e.points > 0);

    // C ref: topten.c:757-758. Assure minimum number of points before the
    // insertion loop, so a below-minimum entry is never inserted.
    if (t0.points < POINTSMIN) t0.points = 0;

    // Insert t0 into sorted position and enforce per-player limits.
    let rank0 = -1; // -1 undefined, 0 not_on_list, n = rank on list
    let rank1 = 0;
    let occ_cnt = PERSMAX;
    let flg = 0;
    const allEntries = [];  // flat array in rank order
    let t0_inserted = false;
    let rank = 1;

    for (let i = 0; i <= entries.length; i++) {
        const t1 = i < entries.length ? entries[i] : newttentry();
        if (t1.points < POINTSMIN) t1.points = 0;

        if (rank0 < 0 && t1.points < t0.points && !t0_inserted) {
            rank0 = rank++;
            allEntries.push(t0);
            t0_inserted = true;
            occ_cnt--;
            flg++;
            // t0 was inserted before t1, now process t1 normally
        }

        if (t1.points === 0) break;

        // Per-player limit check
        const samePlayer = PERS_IS_UID
            ? t1.uid === t0.uid
            : t1.name.substring(0, NAMSZ) === t0.name.substring(0, NAMSZ);
        if (samePlayer
            && t1.plrole.substring(0, ROLESZ) === t0.plrole.substring(0, ROLESZ)
            && --occ_cnt <= 0) {
            if (rank0 < 0) {
                rank0 = 0;
                rank1 = rank;
                topten_print(state,
                    `You didn't beat your previous score of ${t1.points} points.`);
                topten_print(state, '');
            }
            if (occ_cnt < 0) {
                flg++;
                continue; // drop this entry
            }
        }

        if (rank <= ENTRYMAX) {
            allEntries.push(t1);
            rank++;
        }
        if (rank > ENTRYMAX) break;
    }

    // If t0 wasn't inserted yet (scores lower than all existing or no entries),
    // it will be appended below if rank0 >= rank (at the end of display).

    // Rewrite record file if changed
    if (flg || t0_inserted) {
        const lines = allEntries
            .filter((e) => e.points > 0)
            .map(writeentry);
        playgroundWriteFile('record', lines.join('\n') + '\n');
    }

    // Display
    const stopprint = state.program_state?.stopprint;
    if (!stopprint) {
        if (flg && rank0 > 0) {
            if (rank0 <= 10) {
                topten_print(state, 'You made the top ten list!');
            } else {
                topten_print(state,
                    `You reached the ${rank0}${ordin(rank0)} place `
                    + `on the top ${ENTRYMAX} list.`);
            }
            topten_print(state, '');
        }
    }

    const skipScores = !state.flags.end_top && !state.flags.end_around
        && !state.flags.end_own;
    if (rank0 === 0) rank0 = rank1;
    if (rank0 <= 0) rank0 = rank;

    if (!skipScores && !stopprint) outheader(state);

    rank = 1;
    for (const t1 of allEntries) {
        if (t1.points === 0) continue;
        if (!skipScores && !stopprint) {
            if (rank <= state.flags.end_top
                || (rank >= rank0 - state.flags.end_around
                    && rank <= rank0 + state.flags.end_around)
                || (state.flags.end_own && (PERS_IS_UID
                    ? t1.uid === t0.uid
                    : t1.name.substring(0, NAMSZ)
                        === t0.name.substring(0, NAMSZ)))) {
                if (rank === rank0 - state.flags.end_around
                    && rank0 > state.flags.end_top + state.flags.end_around + 1
                    && !state.flags.end_own) {
                    topten_print(state, '');
                }

                if (rank !== rank0) {
                    outentry(rank, t1, false, state);
                } else if (!rank1) {
                    outentry(rank, t1, true, state);
                } else {
                    outentry(rank, t1, true, state);
                    outentry(0, t0, true, state);
                }
            }
        }
        rank++;
    }

    // If rank0 >= rank, the entry wasn't displayed yet
    if (rank0 >= rank && !skipScores && !stopprint) {
        outentry(0, t0, true, state);
    }
}
