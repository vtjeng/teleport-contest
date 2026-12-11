// files.js -- Data-file handling shared by configuration readers.
// C refs: files.c nh_basename(), set_savefile_name(), read_sym_file(),
// plname_from_file(), get_saved_games().

import { SYMBOL_SET_DEFINITIONS } from './symbol_data.js';
import { game } from './gstate.js';
import {
    BUFSZ, LFILE_EXISTS, MIGR_NOBREAK, MIGR_NOSCATTER, MIGR_WITH_HERO,
    PL_NSIZ_PLUS,
} from './const.js';
import { COIN_CLASS } from './objects.js';
import {
    atoi, bytesText, textBytes, fuzzymatch, mungspaces, lcase,
    truncateByteString,
} from './hacklib.js';
import { coreRandom } from './rng.js';
import { free_config_sections } from './cfgfiles.js';
import { DAT_LUA_FILES } from './dat_files.js';
import { note_unported } from './unported.js';
import { TRIBUTE_DATA } from './tribute_data.js';
import { RECORDER_UID, regularize } from './unixunix.js';
import { recorderHost } from './recorder_host.js';
import { aligns, genders } from './roles.js';
import { parseSnapshot } from './snapshot.js';
import {
    vfsDeleteFile, vfsListFiles, vfsReadFile, vfsWriteFile,
} from './storage.js';

// The judge's recorder ran on macOS, whose default volume format, APFS, is
// case-insensitive and case-preserving: an open(), access() or fopen() of
// "Castle.lua" opens the installed castle.lua, and creating "save/1000AGENT"
// where "save/1000Agent" exists rewrites that file under its existing name.
// On Linux's ext4 the same calls fail with ENOENT or create a second file.
// Every lookup of a file name in the playground, HOME or the scorer's
// storage compares names under fileNameFold(), and every such lookup goes
// through this file (scripts/playground-case.test.mjs). js/recorder_host.js
// selects macOS or Linux.
//
// `name` holds C's bytes, one per code unit. APFS compares a name as
// UTF-8 text after canonical decomposition and Unicode case folding, so a
// name with bytes above 0x7f is decoded and folded too. The macOS recorder
// run 44669396862 showed it: #wizloaddes "\u212Anox" (KELVIN SIGN, which
// decomposes to K) opened knox.lua, and "\u017Foko1-1" (LONG S, which folds
// to s) opened soko1-1.lua. Run 44670028619 showed full folding: LIGATURE
// FI + "re" opened fire.lua and "a" + LIGATURE ST + "ral" astral.lua, while
// "f" + DOTLESS I + "re" and a byte that is not UTF-8 failed, and a save
// made as "\u00c9lodie" restored as "\u00e9LODIE". toUpperCase().toLowerCase()
// is JavaScript's nearest form of full case folding; DOTLESS I, which full
// folding leaves alone, is kept, and CAPITAL SHARP S folds to "ss" as small
// sharp s does.
// Bytes that are not UTF-8, and text that is not one byte per code unit,
// are compared exactly, behind a NUL no C string holds, so they never equal
// a decoded name. A leading EF BB BF is a character of the name, not a
// byte-order mark to drop.
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function unicodeFold(character) {
    if (character === '\u0131') return character;
    if (character === '\u1e9e') return 'ss';
    return character.toUpperCase().toLowerCase();
}

// With js/recorder_host.js's filenames set to 'linux', names are the exact
// bytes ext4 compares, and the fold is the identity.
export function fileNameFold(name) {
    const text = String(name);
    if (recorderHost.filenames === 'linux') return text;
    if (/^[\x00-\x7f]*$/u.test(text)) return asciiFold(text);
    if (/[^\x00-\xff]/u.test(text)) return `\0${text}`;
    let decoded;
    try {
        decoded = UTF8.decode(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    } catch {
        return `\0${text}`;
    }
    return [...decoded.normalize('NFD')].map(unicodeFold).join('');
}

// C ref: the fopen(), access() and unlink() calls that files.c,
// restore.c, save.c and topten.c make on the playground files the game
// itself writes: save/<uid><plname> (set_savefile_name()), the bones files
// (files_bones.js set_bonesfile_name()) and the record file. The port keeps
// them in the scorer's storage under the name C used. On APFS a name that
// differs only in case reaches the stored file, and a write keeps its name.
// Returns the stored name `path` reaches, or `path` when none exists.
function playgroundKey(path) {
    const files = vfsListFiles('');
    if (files.includes(path)) return path;
    const folded = fileNameFold(path);
    return files.find((file) => fileNameFold(file) === folded) ?? path;
}

// fopen(path, "r") of a playground file the game writes: its text, or null.
export function playgroundReadFile(path) {
    const stored = playgroundKey(path);
    return vfsReadFile(stored);
}

// Whether creat(path) or fopen(path, "w") can make a new file there. APFS
// stores every name as UTF-8 and refuses to create one that is not: the call
// fails with EILSEQ, where Linux's ext4 takes any bytes. The macOS recorder
// run 45507166983 showed it: #save under a player name that unixmain.c
// process_options() had cut to 31 bytes inside a three-byte character
// printed "Cannot open save file." and the game went on, and the next
// process found no save file. `path` holds C's bytes, one per code unit, as
// fileNameFold() reads them; text that is not one byte per code unit is
// already decoded and names nothing APFS refuses.
export function playgroundCanCreate(path) {
    const text = String(path);
    if (recorderHost.filenames === 'linux') return true;
    if (/^[\x00-\x7f]*$/u.test(text) || /[^\x00-\xff]/u.test(text)) return true;
    try {
        UTF8.decode(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    } catch {
        return false;
    }
    return true;
}

// fopen(path, "w") and fwrite(): replaces the file `path` reaches.
export function playgroundWriteFile(path, content) {
    const stored = playgroundKey(path);
    return vfsWriteFile(stored, content);
}

// unlink(path): true when a file was removed.
export function playgroundDeleteFile(path) {
    const stored = playgroundKey(path);
    return vfsDeleteFile(stored);
}

// C ref: files.c nh_basename() (198-229), the non-VMS arm.  The backslash cut
// at 207-210 is compiled only for WIN32 and MSDOS, so a UNIX build keeps a
// backslash as an ordinary name byte.  `keepSuffix` false truncates at the
// last '.' only when the result fits C's 80-byte static buffer, which is why
// the length is spelled out rather than assumed.
export function nh_basename(fname, keepSuffix) {
    let name = String(fname);
    const slash = name.lastIndexOf('/');
    if (slash >= 0) name = name.slice(slash + 1);
    const dot = name.lastIndexOf('.');
    if (dot >= 0 && !keepSuffix && dot < 80) name = name.slice(0, dot);
    return name;
}

// gs.SAVEF, the name of the save file every files.c save-file call opens,
// creates or deletes. It is state of its own, not a function of svp.plname:
// only set_savefile_name(), set_error_savefile() and plname_from_file() write
// it. Between startup and a save it can name another hero's file: a
// saved-games menu leaves it at the last file it listed, and role_init()'s
// plnamesuffix() (role.c:1988) can rename the hero. save.c dosave0() calls
// set_savefile_name() first, so a save always lands in the current hero's
// file. A new process starts with it empty (decl.c). Only the functions
// below read or write it.
function SAVEF(state) {
    return (state.gs ??= {}).SAVEF ?? '';
}

// C ref: files.c set_savefile_name(TRUE) (1020-1123), the UNIX arm:
// "save/<uid><plname>" with regularize() applied after "save/". The recorder
// build defines no SAVE_EXTENSION and no save-file indicator.
export function set_savefile_name(state = game) {
    (state.gs ??= {}).SAVEF = `save/${regularize(`${RECORDER_UID}${state.plname ?? ''}`)}`;
}

// C ref: files.c set_error_savefile() (1137-1155), the UNIX arm: ".e" is
// appended to gs.SAVEF as it stands.
export function set_error_savefile(state = game) {
    (state.gs ??= {}).SAVEF = `${SAVEF(state)}.e`;
}

// C ref: save.c dosave0():100, the `!gs.SAVEF[0]` test.
export function have_savefile_name(state = game) {
    return SAVEF(state) !== '';
}

// C ref: files.c create_savefile() (1159-1213), its creat() of the file
// gs.SAVEF names: false where C gets no file descriptor and returns no
// NHFILE. save.c dosave0() calls it at save.c:128, before it writes anything;
// the port tests the name there and writes the whole file afterwards with
// create_savefile() below.
export function savefile_creatable(state = game) {
    return playgroundCanCreate(SAVEF(state));
}

// C ref: files.c create_savefile() (1159-1213) and the writes that follow
// it: the file gs.SAVEF names is replaced with `content`.
export function create_savefile(content, state = game) {
    return playgroundWriteFile(SAVEF(state), content);
}

// C ref: files.c open_savefile() (1217-1255): the text of the file gs.SAVEF
// names, or null where C returns no NHFILE.
export function open_savefile(state = game) {
    return playgroundReadFile(SAVEF(state));
}

// C ref: files.c delete_savefile() (1259-1266).
export function delete_savefile(state = game) {
    playgroundDeleteFile(SAVEF(state));
    return 0;
}

// C ref: files.c restore_saved_game() (1270-1288): names the save file for
// the current svp.plname and opens it. validate() cannot fail on a file the
// port wrote. nh_uncompress() has no VFS counterpart.
export function restore_saved_game(state = game) {
    set_savefile_name(state);
    return open_savefile(state);
}

// C ref: unixmain.c:244-246, `(void) chmod(fq_save, 0)`, "disallow parallel
// restores": once restore_saved_game() has opened the save file, no other
// open of it succeeds for a process that is not root, until dorecover()
// deletes it or the keep-save answer restores its mode (unixmain.c:271).
// The mode is not kept across segments: a process that ends in between
// leaves the file unreadable in C and readable here.
export function chmod_savefile(readable, state = game) {
    (state.gs ??= {}).unreadableSavefile = readable ? null : SAVEF(state);
}

// C ref: files.c check_panic_save() (1311-1351). C tests for the panic save
// file with COMPRESS_EXTENSION appended and then without it; the port's
// storage keeps every file uncompressed, so one test covers both. The
// closing set_savefile_name(TRUE) resets gs.SAVEF to the current hero's.
export function check_panic_save(state = game) {
    set_error_savefile(state);
    const result = open_savefile(state) != null;
    set_savefile_name(state); /* reset to normal */
    return result;
}

// C ref: files.c plname_from_file() (1355-1388) and the get_plname_from_file()
// (restore.c 1338-1362) call it makes with name_only FALSE. The save file's
// header is the PL_NSIZ_PLUS-byte buffer that save.c store_plname_in_file()
// (999-1027) built at save time: "name-role-race-gend-algn", NULs, and the
// playmode ('D', 'X' or '-') in the last byte. The snapshot keeps every value
// that header encodes, so the buffer is rebuilt from it here, with each NUL a
// '\0' character. A file that does not parse, which validate() would refuse,
// gives null. files.c:1366 copies `filename` into gs.SAVEF first and nothing
// restores it, so the last file get_saved_games() lists stays there.
export function plname_from_file(filename, state = game) {
    (state.gs ??= {}).SAVEF = filename;
    // The file a restore in progress has made unreadable: reached only when
    // restgamestate()'s role_init() finds the saved name generic and
    // tty_askname() lists the saved games. open_savefile() fails, as it
    // does for the recorder, which does not run as root. nh_compress() then
    // forks a compressor that cannot read the file either, and
    // docompress_file():1756-1759 shows a --More--; that part is not ported.
    const unreadable = state.gs.unreadableSavefile;
    if (unreadable != null && fileNameFold(unreadable) === fileNameFold(filename)) {
        note_unported('files.c docompress_file');
        return null;
    }
    const raw = open_savefile(state);
    if (raw == null) return null;
    let snapshot;
    try {
        snapshot = parseSnapshot(raw);
    } catch {
        return null;
    }
    // Snprintf(hero, sizeof hero, "%s-%.3s-%.3s-%.3s-%.3s", ...); the
    // gender and alignment are the ones in effect when the game was saved.
    const codes = [
        snapshot.urole?.filecode,
        snapshot.urace?.filecode,
        genders[snapshot.flags?.female ? 1 : 0].filecode,
        aligns[1 - (snapshot.u?.ualign?.type ?? 0)].filecode,
    ].map((code) => `-${String(code ?? '').slice(0, 3)}`);
    const hero = (String(snapshot.plname ?? '') + codes.join(''))
        .slice(0, PL_NSIZ_PLUS - 2);
    // wizard and discover are C's flags.debug and flags.explore.
    const mode = snapshot.flags?.debug ? 'D' : snapshot.flags?.explore ? 'X' : '-';
    return hero.padEnd(PL_NSIZ_PLUS - 1, '\0') + mode;
}

// C ref: files.c get_saved_games() (1397-1540), the UNIX arm. Each file in
// save/ whose name sscanf("%d%63s") splits into this process's uid and a rest
// contributes the buffer plname_from_file() reads from it; the buffers are
// then sorted with strcmp(), which stops at the first NUL.
// C ref: files.c strcmp_wrap(), the strcmp() order of the saved-game names.
export function get_saved_games(state = game) {
    const result = [];
    for (const path of vfsListFiles('save/')) {
        const match = /^([-+]?\d+)(\S{1,63})/u.exec(path.slice('save/'.length));
        if (!match) continue;
        // glibc converts the %d field as atoi(), keeping the low 32 bits.
        const uid = atoi(match[1]);
        if (uid !== RECORDER_UID) continue;
        const r = plname_from_file(`save/${uid}${match[2]}`, state);
        if (r) result.push(r);
    }
    const cstr = (buffer) => buffer.split('\0')[0];
    return result.sort((a, b) => {
        const x = cstr(a);
        const y = cstr(b);
        return x < y ? -1 : x > y ? 1 : 0;
    });
}

// C ref: files.c read_sym_file() (2653-2656), its test for a name that
// "looks like" the built-in set: a fuzzymatch() against "Default symbols"
// that skips ' ', '-' and '_' and folds case, or strcmpi() against "default".
export function isDefaultSymsetName(name) {
    const text = String(name ?? '');
    return fuzzymatch(text, 'Default symbols', ' -_', true)
        || lcase(text) === 'default';
}

// C ref: files.c read_sym_file().  The scorer installs the generated projection
// of dat/symbols, so opening or parsing that immutable file cannot fail here.
// This covers the function's selected-name/default-alias result; symbols.c owns
// the table and metadata mutations made while the matching block is parsed.
//
// C reads the file with parse_conf_file() (2646) whatever the name, and that
// calls free_config_sections() before and after its loop (cfgfiles.c:1849,
// 1858). dat/symbols holds no CHOOSE or section line, so the one state change
// left is that gc.config_section_chosen and gc.config_section_current are
// null afterwards. `state` is the holder of those two fields: the parser
// result while a configuration file is being read.
export function read_sym_file(name, state = game) {
    free_config_sections(state);
    if (isDefaultSymsetName(name)) return true;
    const folded = lcase(String(name));
    return SYMBOL_SET_DEFINITIONS.some(
        (definition) => lcase(definition.name) === folded,
    );
}

// C ref: files.c delete_levelfile() (719-730). Level files are in-memory
// snapshots in this port; clearing LFILE_EXISTS is the corresponding unlink.
// Level 0 is always considered present by the C owner, even when its row was
// created by port-specific startup code.
export function delete_levelfile(ledger, state = game) {
    const level = Math.trunc(ledger);
    state.svl ??= {};
    state.svl.level_info ??= [];
    const info = state.svl.level_info[level] ??= { flags: 0 };
    if (level === 0 || (info.flags & LFILE_EXISTS)) {
        info.flags &= ~LFILE_EXISTS;
        // The in-memory snapshot is this port's level-file equivalent.  Keep
        // its lifetime under the same C unlink gate as LFILE_EXISTS.
        delete state._savedLevels?.[level];
    }
}

// C ref: files.c livelog_add() (3667-3719).  C writes the LIVELOG file only
// when sysopt.livelog selects the event type.  sys.c sys_early_init() sets
// LL_NONE and the recorder's sysconf leaves LIVELOG disabled; sysconf is not
// a session input, and jsmain.js set_playmode() is the only writer of
// sysopt.livelog, so C always returns at that first test.
export function livelog_add(_llType, _text, _state = game) {}

const MAXPASSAGES = 30; // SIZE(svc.context.novel.pasg) in context.h.
const SECTION = 1;
const TITLE = 2;
const PASSAGE = 3;

function asciiFold(text) {
    return String(text).replace(/[A-Z]/gu, (character) => (
        String.fromCharCode(character.charCodeAt(0) + 32)
    ));
}

function prefixCommand(line, command) {
    return asciiFold(line.slice(1, 1 + command.length))
        === asciiFold(command);
}

// C ref: files.c choose_passage() (3431-3468). It stores a shuffled
// without-replacement sample in svc.context.novel.pasg and selects a passage
// by swapping the last available index into the chosen slot.
export function choose_passage(passagecnt, oid, state = game, random = coreRandom) {
    const count = Math.trunc(passagecnt);
    if (count < 1) return 0;
    if (typeof random.rn2 !== 'function')
        throw new TypeError('choose_passage random source requires rn2');

    // svc.context.novel is this port's state.context.novel, which the save
    // file carries with the rest of svc.context. C zeroes it at startup;
    // the first reading creates the zeroed record here.
    state.context ??= {};
    const novel = state.context.novel ??= {
        id: 0,
        count: 0,
        pasg: Array(MAXPASSAGES).fill(0),
    };
    novel.pasg ??= Array(MAXPASSAGES).fill(0);
    if (oid !== novel.id || novel.count === 0) {
        let range = count;
        let limit = MAXPASSAGES;
        novel.id = oid;
        if (range <= limit) {
            novel.count = count;
            for (let index = 0; index < MAXPASSAGES; index++)
                novel.pasg[index] = index < count ? index + 1 : 0;
        } else {
            novel.count = MAXPASSAGES;
            let idx = 0;
            for (let index = 0; index < count; ++index, --range) {
                if (range > 0 && random.rn2(range) < limit) {
                    novel.pasg[idx++] = index + 1;
                    --limit;
                }
            }
        }
    }

    const index = random.rn2(novel.count);
    const result = novel.pasg[index];
    --novel.count;
    novel.pasg[index] = novel.pasg[novel.count];
    return result;
}

// C ref: files.c read_tribute() (3474-3642). `nowin_buf` is represented by
// `{ value }`, the JavaScript equivalent of the caller-owned C output buffer;
// without it, C builds and displays an NHW_MENU text window.
export async function read_tribute(
    tribsection,
    tribtitle,
    tribpassage,
    nowin_buf,
    bufsz,
    oid,
    state = game,
    env = {},
) {
    if (nowin_buf) nowin_buf.value = '';
    const badTranslation = 'an incomprehensible foreign translation';
    if (!tribsection || !tribtitle) {
        if (!nowin_buf) {
            const message = env.message
                ?? (await import('./tty_message.js')).ttyPline;
            await message(`It's ${badTranslation} of "${tribtitle}"!`, state);
        }
        return false;
    }

    const lines = String(TRIBUTE_DATA).split('\n').map((line) => (
        line.endsWith('\r') ? line.slice(0, -1) : line
    ));
    let scope = 0;
    let passagecnt = 0;
    let targetpassage = 0;
    let matchedsection = false;
    let matchedtitle = false;
    let foundpassage = false;
    let lastline = '';
    const passageLines = [];
    let bufferText = '';

    for (const originalLine of lines) {
        const line = originalLine;
        if (line.startsWith('%')) {
            if (prefixCommand(line, 'section ')) {
                scope = SECTION;
                matchedsection = asciiFold(line.slice(9))
                    === asciiFold(tribsection);
            } else if (prefixCommand(line, 'title ')) {
                const title = line.slice(7);
                const open = title.indexOf('(');
                if (open >= 0) {
                    const normalizedTitle = mungspaces(title.slice(0, open));
                    const close = title.indexOf(')', open + 1);
                    if (close >= 0) {
                        passagecnt = atoi(title.slice(open + 1, close));
                        scope = TITLE;
                        if (matchedsection
                            && asciiFold(normalizedTitle)
                                === asciiFold(tribtitle)) {
                            matchedtitle = true;
                            targetpassage = !tribpassage
                                ? choose_passage(passagecnt, oid, state, env.random ?? coreRandom)
                                : tribpassage <= passagecnt
                                    ? tribpassage : 0;
                        } else {
                            matchedtitle = false;
                        }
                    }
                }
            } else if (prefixCommand(line, 'passage ')) {
                const passagenum = atoi(mungspaces(line.slice(9)));
                if (passagenum > 0 && passagenum <= passagecnt) {
                    scope = PASSAGE;
                    if (matchedtitle && passagenum === targetpassage)
                        foundpassage = true;
                }
            } else if (prefixCommand(line, 'e ')) {
                if (foundpassage) break;
                if (scope === TITLE) matchedtitle = false;
                if (scope === SECTION) matchedsection = false;
                if (scope) --scope;
            }
            continue;
        }
        if (line.startsWith('#') || !foundpassage) continue;
        if (nowin_buf) {
            const maxBytes = Math.max(0, Math.trunc(bufsz) - 1);
            bufferText = bytesText(
                textBytes(line).slice(0, maxBytes),
            );
            nowin_buf.value = bufferText;
            break;
        }
        passageLines.push(line);
        if (line) lastline = line;
    }

    if (nowin_buf) return Boolean(bufferText);
    if (lastline) {
        const displayTextWindow = env.displayTextWindow
            ?? (await import('./tty_menu.js')).displayTtyMenuTextWindow;
        await displayTextWindow(state, passageLines);
        const { tty_putmsghistory } = await import('./topl.js');
        // C files.c read_tribute() puts a numbered attribution in history,
        // even when the passage itself already has an attribution line.
        let attribution = lastline.includes('[')
            ? mungspaces(lastline)
            : `[${tribtitle}, by Terry Pratchett]`;
        const closing = attribution.lastIndexOf(']');
        if (closing >= 0)
            attribution = `${attribution.slice(0, closing)}; passage #${targetpassage}]`;
        tty_putmsghistory(attribution, false, state);
        return true;
    }
    const message = env.message
        ?? (await import('./tty_message.js')).ttyPline;
    await message(`It seems to be ${badTranslation} of "${tribtitle}"!`, state);
    return false;
}

// C ref: files.c Death_quote() (3648-3653), including its fixed non-novel
// identifier used by choose_passage().
export async function Death_quote(buffer, bufsz, state = game, env = {}) {
    return await read_tribute(
        'Death', 'Death Quotes', 0, buffer, bufsz, 1, state, env,
    );
}

// The playground's files other than dat/'s Lua files (sys/unix/Makefile.top
// DAT and VARDIR installs, plus the programs the recorder installs there), and
// its save directory.
const PLAYGROUND_NON_LUA_FILES = new Set([
    'bogusmon', 'cmdhelp', 'data', 'engrave', 'epitaph', 'help', 'hh',
    'history', 'keyhelp', 'license', 'livelog', 'logfile', 'nethack',
    'opthelp', 'options', 'optmenu', 'oracles', 'perm', 'record', 'recover',
    'rumors', 'save', 'symbols', 'sysconf', 'tribute', 'usagehlp', 'wizhelp',
    'xlogfile',
]);

// Every installed playground file under fileNameFold(), mapped to what an
// open() of any spelling of it reaches on APFS: its kind and installed name.
const INSTALLED_BY_FOLD = new Map([
    ...[...DAT_LUA_FILES].map((file) => [fileNameFold(file), { kind: 'lua', file }]),
    ...[...PLAYGROUND_NON_LUA_FILES].map((file) => [fileNameFold(file), { kind: 'file', file }]),
]);

// errno values that path resolution and access() fail with; <errno.h> gives all the
// same numbers on macOS, the judge's host, and on Linux.
const ENOENT = 2;
const EACCES = 13;
const ENOTDIR = 20;

// What fopen(name, "r") reaches with C's working directory in the playground,
// following POSIX path resolution on the judge's case-insensitive APFS
// volume: { kind: 'lua', file } for one of dat/'s Lua files, with `file` its
// installed name whatever case `name` spells it in (so "Castle.lua" reaches
// castle.lua, where Linux's fopen() fails); 'file' for another playground
// file; 'directory' for the playground or its save directory; 'unknown' for
// a name the game itself may have written ("<lock>.<n>", "bonD0.<n>",
// anything in save/);
// { kind: 'absent', errno } when resolution fails inside the playground, with
// ENOENT for no such entry and ENOTDIR for a file used as a directory; and
// 'outside' for an absolute name or one that climbs above the playground,
// which reaches a host directory the port cannot read.
export function resolvePlaygroundPath(name) {
    const text = String(name);
    if (text.startsWith('/')) return { kind: 'outside' };
    let dir = 'playground';
    let file = null;
    const parts = text.split('/');
    for (const part of parts) {
        // A file followed by any component, even "." or a trailing slash,
        // fails with ENOTDIR.
        if (file !== null) return { kind: 'absent', errno: ENOTDIR };
        if (part === '' || part === '.') continue;
        if (part === '..') {
            if (dir === 'playground') return { kind: 'outside' };
            dir = 'playground';
        } else if (dir === 'save') {
            return { kind: 'unknown' };
        } else if (fileNameFold(part) === 'save') {
            dir = 'save';
        } else if (INSTALLED_BY_FOLD.has(fileNameFold(part))) {
            file = INSTALLED_BY_FOLD.get(fileNameFold(part));
        } else if (/\.\d+$/u.test(part)) {
            return { kind: 'unknown' };
        } else {
            return { kind: 'absent', errno: ENOENT };
        }
    }
    if (file === null) return { kind: 'directory' };
    return { ...file };
}

// The entries of the root directory on the hosts a recording is made on:
// macOS, the judge's host, and Linux, where local recordings are made. The
// names are folded because the judge's volume is case-insensitive. Either
// host can hold others, which is the limit of resolveHostRootPath() below.
const HOST_ROOT_ENTRIES = new Set([
    // macOS
    '.DocumentRevisions-V100', '.Spotlight-V100', '.TemporaryItems',
    '.Trashes', '.VolumeIcon.icns', '.file', '.fseventsd', '.nofollow',
    '.resolve', '.vol', 'Applications', 'Library', 'Network', 'System',
    'Users', 'Volumes', 'bin', 'cores', 'dev', 'etc', 'home', 'net', 'opt',
    'private', 'sbin', 'tmp', 'usr', 'var',
    // Linux
    'boot', 'lib', 'lib32', 'lib64', 'libx32', 'lost+found', 'media', 'mnt',
    'proc', 'root', 'run', 'snap', 'srv', 'sys',
].map(fileNameFold));

// Entries of /etc that macOS or a Linux distribution installs. A name under
// /etc that is none of these is taken to be absent; a host can hold others,
// which is the limit of resolveHostRootPath() below.
const HOST_ETC_ENTRIES = new Set([
    'aliases', 'bashrc', 'ca-certificates', 'crontab', 'cups', 'default',
    'environment', 'fstab', 'ftpusers', 'group', 'gshadow', 'hostname',
    'hosts', 'init.d', 'inputrc', 'issue', 'ld.so.cache', 'ld.so.conf',
    'localtime', 'login.defs', 'machine-id', 'manpaths', 'master.passwd',
    'motd', 'mtab', 'networks', 'nsswitch.conf', 'ntp.conf', 'os-release',
    'pam.d', 'passwd', 'paths', 'paths.d', 'profile', 'profile.d',
    'protocols', 'resolv.conf', 'rc.common', 'rpc', 'security', 'services',
    'shadow', 'shells', 'ssh', 'ssl', 'sudo.conf', 'sudoers.d', 'sysctl.conf',
    'syslog.conf', 'systemd', 'timezone', 'ttys', 'zprofile', 'zshrc',
].map(fileNameFold));

// What access(name, R_OK) and fopen(name, "r") reach for an absolute name, as
// far as the port can tell without the host's filesystem:
// - 'directory' for the root directory, /dev, /etc and /tmp, which both hosts
//   hold (/etc and /tmp through a symbolic link on macOS);
// - 'empty' for /dev/null, which opens on both hosts and reads as no bytes;
// - { kind: 'absent', errno: ENOENT } when the first component that leaves the
//   root is none of HOST_ROOT_ENTRIES, whatever follows it, because resolution
//   stops there, and for a name under /tmp, or under /etc and not in
//   HOST_ETC_ENTRIES, which the port takes to be missing;
// - { kind: 'absent', errno: ENOTDIR } for a name that continues past
//   /dev/null, even with "." or a trailing slash;
// - { kind: 'absent', errno: EACCES } for /etc/sudoers, which both hosts keep
//   at mode 0440 owned by root, so access() refuses the recorder's user; and
// - 'outside' for any other name that enters one of the root's entries, whose
//   contents the port cannot see.
// ".." in the root directory stays there. Below it the answer differs between
// the hosts, because macOS resolves /tmp/.. to /private, so it is 'outside'.
// The names under /dev and /tmp are matched exactly: devfs is case-sensitive
// on macOS.
export function resolveHostRootPath(name) {
    const parts = String(name).split('/');
    let index = 0;
    // The next component that is not empty or ".", or null at the end.
    const next = () => {
        while (index < parts.length
            && (parts[index] === '' || parts[index] === '.')) index++;
        return index < parts.length ? parts[index++] : null;
    };
    let first = next();
    while (first === '..') first = next();
    if (first === null) return { kind: 'directory' };
    const entry = fileNameFold(first);
    if (!HOST_ROOT_ENTRIES.has(entry))
        return { kind: 'absent', errno: ENOENT };
    if (entry !== 'dev' && entry !== 'etc' && entry !== 'tmp')
        return { kind: 'outside' };
    // Whether any component, even an empty one, follows the last one read.
    const second = next();
    if (second === null) return { kind: 'directory' };
    if (second === '..') return { kind: 'outside' };
    if (entry === 'dev') {
        if (second !== 'null') return { kind: 'outside' };
        return index < parts.length
            ? { kind: 'absent', errno: ENOTDIR } : { kind: 'empty' };
    }
    if (entry === 'etc') {
        if (fileNameFold(second) === 'sudoers') {
            return index < parts.length
                ? { kind: 'outside' } : { kind: 'absent', errno: EACCES };
        }
        if (HOST_ETC_ENTRIES.has(fileNameFold(second)))
            return { kind: 'outside' };
    }
    return { kind: 'absent', errno: ENOENT };
}

// What fopen_wizkit_file()'s fopen("$HOME/<name>", "r") reaches. The
// recorder's HOME holds only the config file it writes before each launch
// (docs/recording-environment.md), so the result is 'file' for that file,
// 'directory' for HOME itself, 'outside' for a name that climbs above HOME,
// and { kind: 'absent', errno } as resolvePlaygroundPath() gives it. C joins
// HOME and the name with "/", so even an absolute name resolves inside HOME.
// HOME is on the same case-insensitive APFS volume, so ".NETHACKRC" opens
// the config file.
export function resolveRecorderHomePath(name, configfile) {
    let file = false;
    for (const part of String(name).split('/')) {
        if (file) return { kind: 'absent', errno: ENOTDIR };
        if (part === '' || part === '.') continue;
        if (part === '..') return { kind: 'outside' };
        if (fileNameFold(part) !== fileNameFold(configfile))
            return { kind: 'absent', errno: ENOENT };
        file = true;
    }
    return { kind: file ? 'file' : 'directory' };
}

// C ref: pline.c raw_printf() followed by tty_wait_synch(). raw_printf() and
// vraw_printf() each count the message until moveloop_preamble() sets
// beyond_savefile_load.
async function wizkit_raw_printf(state, message) {
    const { tty_raw_print, tty_wait_synch } = await import('./tty_rawprint.js');
    tty_raw_print(state, message);
    if (!state.program_state?.beyond_savefile_load) {
        state.ge ??= { early_raw_messages: 0 };
        state.ge.early_raw_messages += 2;
    }
    await tty_wait_synch(state);
}

// C ref: files.c fopen_wizkit_file() (2465-2530), UNIX arm. The WIZKIT
// environment variable is not part of a session's input, and the recorder
// does not set it. access() resolves the name in the playground, C's working
// directory; when it fails, C reports its errno and tries $HOME/<name>, and
// reports any failure there other than ENOENT. HOME is the directory of
// the options file, which the recorder writes there and a segment names as
// configfile_path (phase2/README.md).
//
// Answers the text C's stream reads, or null where C returns NULL. A
// directory opens for reading and its first fgets() fails, so it reads as
// empty text. $HOME holds only the config file the recorder writes, whose
// text the segment supplies. The port has no copy of any other playground
// file's bytes, and cannot see a host directory outside the playground or
// HOME, so those names stay a gap. An absolute name is the exception where
// resolveHostRootPath() can tell what both hosts hold: the root directory,
// /dev/null, and names it takes to be missing or unreadable.
async function fopen_wizkit_file(state) {
    const name = state.wizkit ?? '';
    if (!name) return null;
    const target = name.startsWith('/')
        ? resolveHostRootPath(name) : resolvePlaygroundPath(name);
    if (target.kind === 'directory' || target.kind === 'empty') return '';
    if (target.kind !== 'absent') {
        note_unported('files.c fopen_wizkit_file');
        return null;
    }
    await wizkit_raw_printf(state, `Access to ${name} denied (${target.errno}).`);
    const { get_configfile } = await import('./cfgfiles.js');
    const rc = get_configfile(state);
    const home = resolveRecorderHomePath(name, nh_basename(rc, true));
    if (home.kind === 'file') return state.homeConfigText ?? '';
    if (home.kind === 'directory') return '';
    if (home.kind !== 'absent') {
        note_unported('files.c fopen_wizkit_file');
        return null;
    }
    if (home.errno !== ENOENT) {
        await wizkit_raw_printf(state, "Couldn't open default gw.wizkit file "
            + `${rc.slice(0, rc.lastIndexOf('/'))}/${name} (${home.errno}).`);
    }
    return null;
}

// C ref: files.c wizkit_addinv() (2533-2556). Adds a wished-for object to
// the hero's inventory, or, when every letter is taken and it would not
// merge, schedules it to arrive with the hero on level 1 of the main
// dungeon, which newgame()'s obj_delivery() then does.
async function wizkit_addinv(obj, state) {
    const { hands_obj, INVLET_BASIC, merge_choice, addinv_runtime }
        = await import('./invent.js');
    if (!obj || obj === hands_obj) return;

    /* subset of starting inventory pre-ID */
    const { observe_object } = await import('./o_init.js');
    observe_object(obj, state);
    const { PM_CLERIC } = await import('./monsters.js');
    if (state.urole?.mnum === PM_CLERIC)
        obj.bknown = 1; /* ok to bypass set_bknown() */
    /* same criteria as lift_object()'s check for available inventory slot */
    const { inv_cnt } = await import('./hack.js');
    if (obj.oclass !== COIN_CLASS && inv_cnt(false, state) >= INVLET_BASIC
        && !merge_choice(state.invent, obj, state)) {
        /* inventory overflow; can't just place & stack object since
           hero isn't in position yet, so schedule for arrival later */
        const { add_to_migration_async } = await import('./mkobj.js');
        await add_to_migration_async(obj, state);
        obj.ox = 0; /* index of main dungeon */
        obj.oy = 1; /* starting level number */
        obj.owornmask = MIGR_WITH_HERO | MIGR_NOBREAK | MIGR_NOSCATTER;
    } else {
        await addinv_runtime(obj, { state });
    }
}

// C ref: files.c proc_wizkit_line() (2558-2581). C's readobjnam() edits buf
// in place: mungspaces() first, then cuts such as " named " write a NUL into
// it, so wish_history_add() records the line as readobjnam() left it, which
// readobjnam() hands back through env.buffer.
export async function proc_wizkit_line(buf, state = game) {
    let line = buf;
    if (textBytes(line).length >= BUFSZ)
        line = truncateByteString(line, BUFSZ - 1);
    const { readobjnam } = await import('./objnam_readobjnam.js');
    const { objectGenerationEnv } = await import('./object_generation.js');
    const { y_n } = await import('./cmd.js');
    const buffer = {};
    const otmp = await readobjnam(
        line, null, objectGenerationEnv({ state, askYesNo: y_n, buffer }),
    );

    if (otmp) {
        const { hands_obj } = await import('./invent.js');
        if (otmp !== hands_obj) {
            const { wish_history_add } = await import('./zap.js');
            wish_history_add(buffer.text(), state);
            await wizkit_addinv(otmp, state);
        }
    } else {
        /* .60 limits output line width to 79 chars */
        const { config_error_add } = await import('./cfgfiles.js');
        config_error_add(state.configErrorFrame,
            `Bad wizkit item: "${truncateByteString(line, 60)}"`);
        return false;
    }
    return true;
}

// C ref: files.c read_wizkit() (2584-2601). program_state.wizkit_wishing
// makes pline.c vpline() discard every message until it is cleared, so the
// error frame's report is never shown; config_error_done()'s wait_synch()
// still runs when a line failed. config_error_init() pushes the frame that
// state.configErrorFrame names and config_error_done() pops it.
export async function read_wizkit(state = game) {
    if (!state.wizard) return;
    const text = await fopen_wizkit_file(state);
    if (text === null) return;

    state.program_state ??= {};
    state.program_state.wizkit_wishing = 1;
    const {
        config_error_done, config_error_init, parse_conf_file,
    } = await import('./cfgfiles.js');
    const outerFrame = state.configErrorFrame;
    state.configErrorFrame = config_error_init(null, 'WIZKIT');

    state.gc ??= {};
    // parse_conf_file() yields null before each CHOOSE draw; a wizkit line's
    // reports are already on the screen, so there is nothing to show then.
    for (const configLine of parse_conf_file(text, state))
        if (configLine) await proc_wizkit_line(configLine.line, state);

    const errors = config_error_done(state.configErrorFrame, state);
    if (errors) {
        const { tty_wait_synch } = await import('./tty_rawprint.js');
        await tty_wait_synch(state);
    }
    state.configErrorFrame = outerFrame;
    state.program_state.wizkit_wishing = 0;
}
