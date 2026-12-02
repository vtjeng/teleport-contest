// phase2-adapter.mjs — the Phase II judge's entry point to this port.
//
// phase2/README.md, "Launch `config` and `observation`", is the contract. The
// judge imports this module once per worker and drives one game at a time:
//
//   const { session, observation } = await createSession(config, { storage });
//   for (const key of keys) observation = await session.step(key);
//   await session.close();
//
// This version plays ordinary NetHack with undo and redo (phase2/UNDO.md,
// js/undo.js). Extension modules in config.jsModules are listed and checked
// here (js/extensions.js list_extension_modules()) and loaded by the game
// once its selection is final, after character creation and before the
// dungeon is built. Loading needs no filesystem: each module file becomes a
// data URL (data:text/javascript;base64,...) whose relative imports are
// rewritten to the data URLs of the files they name, and import() runs the
// entry (js/extensions.js import_module_tree()). session.exportLivesnap() writes a Livesnap
// save (js/livesnap.js), and importLivesnap() starts a game from one
// (js/livesnap_import.js; see "Livesnap import" below).
//
// Where each Phase II feature lives. The headers of js/livesnap.js,
// js/livesnap_import.js, js/extensions.js, js/extension_api.js and
// js/undo.js each list that feature's facts one per line:
//   Livesnap export, every record field (manifest, global, level parts,
//     presentation part)        js/livesnap.js exportLivesnap()
//   Livesnap import, refusals, what is recomputed, PRNG/RNG restore order
//                               js/livesnap_import.js import_livesnap()
//   Extension modules: module.json rules, loading, mods option, hook loops,
//     module state (api.state, moduleState)   js/extensions.js
//   The api object a module receives: every operation's return values,
//     refusals and content limits             js/extension_api.js
//   api.map.permuteRectangles                 js/extension_permute.js
//   Undo and redo: keys, counts, history limit, undo conduct, snapshots
//                                             js/undo.js
//
// How a game is stepped one key at a time
// ---------------------------------------
// The engine is the Phase I one (js/jsmain.js): NethackGame.start() runs
// startup, then each moveloop_core() call runs one pass of allmain.c
// moveloop(). Every key the game reads goes through js/input.js nhgetch(),
// which first calls game._preNhgetchHook (the point where the C recorder
// captures an input boundary) and then awaits display.readKey(). When the
// key queue is empty, js/terminal.js readKey() calls onEmptyQueue() and
// returns a promise that the next pushKey() resolves. So:
//
//   1. the hook captures the screen, cursor and phase of the boundary;
//   2. onEmptyQueue() hands that observation to the caller waiting in
//      createSession() or step(), and the game stays suspended in readKey();
//   3. step(key) pushes the key, which resumes the game, and waits for the
//      next boundary.
//
// A game that ends goes through js/end.js nh_terminate(), which marks the
// game terminated, calls the same hook for its final screen and never
// returns; the loop in drive() then stops, and that capture is the
// 'terminal' observation. An engine error ends the game too, without
// throwing to the caller (see #settle()).
//
// Undo and redo
// -------------
// js/undo.js UndoHistory keeps the moves. The adapter tells it each time
// play reaches a command boundary (from onEmptyQueue), hands it every key
// first, in step(), so that it can recognize ^Z and its count before the
// game reads them, and answers the engine's history requests from the '#'
// prompt through game._undoHook. A travel puts the state back at another
// boundary, then drive() starts a new command chain there
// (js/allmain.js moveloop_resume_command()); the old chain stays parked in
// readKey() or in js/undo.js requestHistory(), never to run again. Each
// chain carries the generation it was started with, and one that a travel
// replaced does nothing more if termination ever wakes it.
//
// Livesnap import
// ---------------
// importLivesnap() refuses a record whose launch settings differ from
// `config` (checkRecordConfig()), then starts a session whose startup reads
// the record's options and rebuilds the game from it in place of a new game
// (js/jsmain.js NethackGame._startGame(), js/livesnap_import.js). An error
// in that rebuild throws from importLivesnap(), before any game owns input.
// The game then enters the command loop as an undo does, at a fresh
// rhack(0) (#drive(true)), with a fresh UndoHistory whose first point is
// that boundary. The first observation reports no PRNG calls and no frames.
// RNG streams restored on import: only core and display (FIELDS 4.4
// RngState), put back at their saved positions at the very end of the
// import, after the screen redraw, over whatever the rebuild drew.
// The lua RNG stream is not restored (not read); Lua's random calls draw
// from core. The lua RNG stream the export writes is a fresh stream seeded
// from the launch seed, never advanced. A key read during the rebuild
// would wait for ever, so it throws instead.
//
// Other facts of the Livesnap record (js/livesnap.js, js/livesnap_import.js).
// Schema defaults: the export never omits a field equal to its default; it
// writes the default value explicitly (FIELDS 0 lets the judge expand
// elided defaults, so both forms compare equal). The import allocates every object and
// monster by its id before filling any record, so references resolve in
// any order; it rebuilds the vision (line-of-sight) tables from the restored
// terrain, since the record holds none (derivations "vision-and-lighting");
// and it sets the hero's birth time from the record's time.birthDatetime.
//
// Process-wide engine state
// -------------------------
// The engine keeps one game per process: the `game` object of js/gstate.js,
// the random-number log of js/rng.js and the termination state beside it.
// NethackGame.start() replaces all three, so a new session starts clean.
// A closed session's game stays suspended in readKey() with nothing left to
// resume it, and is garbage once unreferenced. Only one session can be live:
// a second createSession() retires the first, whose later calls then throw,
// so an old session can never push a key into the new session's game.

import {
    NethackGame,
    recordedInputCodes,
    segmentIterationLimit,
} from './js/jsmain.js';
import { game, resetArgumentMisuses } from './js/gstate.js';
import { GameDisplay } from './js/game_display.js';
import { getRngLog, isTerminated } from './js/rng.js';
import { moveloop_core, moveloop_resume_command } from './js/allmain.js';
import { nomux_get_cursor } from './js/tty_rawprint.js';
import { UndoHistory } from './js/undo.js';
import { check_saved_modules, list_extension_modules } from './js/extensions.js';
import { exportLivesnap } from './js/livesnap.js';

const ROWS = 24;
const COLS = 80;
const DEFAULT_CONFIGFILE_PATH = '/home/rodney/.nethackrc';
// The observation's PRNG call form (phase2/README.md, `rng`). js/rng.js
// already logs core calls this way, without caller annotations, logs rn1()
// as its inner rn2(), and never logs the display generator; the filter keeps
// any other entry out of an observation.
const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;

let liveSession = null;

// ── Screens ──
//
// An observed screen is the recorder's: patch 006 captures the tty's cells,
// scripts/record-session.mjs encodes each row, and the judge decodes that
// back into cells. GameDisplay.serialize() reproduces the encoding, and the
// cells below are what decoding it gives, except where Phase II tells colours
// apart that Phase I's decoder merged:
//
// - A row's cells after its last cell that is not a plain default space, and
//   every run of five or more spaces with one colour and attribute, are
//   written as cursor movement, which decodes as plain blanks.
// - Patch 006 nomux_set_fg() records CLR_BLACK as 8, bright black, when
//   use_darkgray (iflags.wc2_darkgray) is on, and nomux_capture_screen() turns
//   any other 0 and CLR_GRAY (7) into the default colour. The grid keeps
//   CLR_BLACK as 0 (js/display.js recorderMapColor()); its 8 is NetHack's
//   NO_COLOR, the default.
// - attr keeps inverse (1), bold (2) and underline (4).
// - DECgraphics cells already hold Unicode (js/display.js SCORER_DEC_MAP).
function observedColor(color, darkgray) {
    if (color === 0) return darkgray ? 8 : 'default';
    if (!Number.isInteger(color) || color < 1 || color > 15 || color === 7
        || color === 8) return 'default';
    return color;
}

function blankCell() {
    return { ch: ' ', color: 'default', attr: 0 };
}

// Patch 006 nomux_capture_screen() writes a row from column 0 through its
// last cell that is not a space with no attribute and the default colour,
// so a short run of bold or coloured spaces at either end keeps its look.
function observedRow(row, darkgray) {
    const cells = Array.from({ length: COLS }, blankCell);
    const last = row.findLastIndex((cell) => cell.ch !== ' ' || (cell.attr & 7) !== 0
        || observedColor(cell.color, darkgray) !== 'default');
    for (let col = 0; col <= last; col++) {
        const color = observedColor(row[col].color, darkgray);
        const attr = row[col].attr & 7;
        if (row[col].ch === ' ') {
            let run = 1;
            while (col + run <= last && row[col + run].ch === ' '
                && observedColor(row[col + run].color, darkgray) === color
                && (row[col + run].attr & 7) === attr) run++;
            if (run >= 5) {
                col += run - 1;
                continue;
            }
        }
        cells[col] = { ch: row[col].ch || ' ', color, attr };
    }
    return cells;
}

// The cursor is the one the recorder reports (js/tty_rawprint.js
// nomux_get_cursor()), held inside the 24×80 grid; the recording does not
// track cursor visibility, so `visible` is always true.
function observedScreen(display) {
    const darkgray = Boolean(game.iflags?.wc2_darkgray);
    const [col, row] = nomux_get_cursor(display);
    return {
        cells: display.grid.slice(0, ROWS)
            .map((cells) => observedRow(cells.slice(0, COLS), darkgray)),
        cursor: {
            row: Math.min(Math.max(row, 0), ROWS - 1),
            col: Math.min(Math.max(col, 0), COLS - 1),
            visible: true,
        },
    };
}

// ── Phase ──
//
// 'command' means the next key starts a new command: rhack() has called C
// parse() for a new command and parse() is reading its first key.
// js/cmd.js rhack() raises game.awaitingCommandKey around that call, and the
// hook clears it at the first boundary inside it (iflags.in_parse is set), so
// a count's later digits and the key after number_pad's `n` are prompts.
// rhack() calls parse() again for the key after a prefix (F, m, g, G) without
// the flag, so that key is a prompt too, as phase2/README.md defines. Every
// other wait is a 'prompt': a menu, --More--, a direction, text input.
function boundaryPhase() {
    if (isTerminated()) return 'terminal';
    if (!game.iflags?.in_parse || !game.awaitingCommandKey) return 'prompt';
    game.awaitingCommandKey = false;
    return 'command';
}

// ── Launch config ──

// phase2/README.md, `importLivesnap(record, config)`: refuse a record
// unless its launch settings are `config`'s (historyLimit aside) and its
// modules are configured in the same order with the same bytes.
const LAUNCH_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];
function checkRecordConfig(record, config, listing) {
    if (record?.format !== 'mazes-phase2-session-3' || record.game?.format !== 'nethack-livesnap-bundle-1')
        throw new TypeError('importLivesnap() needs a mazes-phase2-session-3 record');
    const saved = record.config ?? {};
    for (const key of LAUNCH_KEYS) {
        const want = key === 'tzOffset' ? config.tzOffset ?? 0 : config[key];
        if (saved[key] !== want)
            throw new TypeError(`the record's config.${key} differs from the launch config's`);
    }
    check_saved_modules(saved.jsModules, listing);
}

function checkConfig(config) {
    if (!config || typeof config !== 'object')
        throw new TypeError('createSession() needs a config object');
    const { seed, datetime, tzOffset, nethackrc } = config;
    if (!Number.isSafeInteger(seed))
        throw new TypeError('config.seed must be a safe integer');
    if (typeof datetime !== 'string' || !/^\d{14}$/.test(datetime))
        throw new TypeError('config.datetime must be a "YYYYMMDDhhmmss" string');
    if (tzOffset !== undefined && !Number.isInteger(tzOffset))
        throw new TypeError('config.tzOffset must be an integer number of minutes');
    if (typeof nethackrc !== 'string')
        throw new TypeError('config.nethackrc must be a string');
    // phase2/extensions/API.md, "Module identity and loading": a module
    // whose record or module.json breaks a rule is refused before
    // character creation, so no game starts with it.
    return list_extension_modules(config.jsModules);
}

// ── Session ──

class Phase2Session {
    #nh;
    #display;
    // The boundary the hook captured last: { phase, turn, screen }.
    #boundary = null;
    // Animation frames drawn since the last observation.
    #frames = [];
    // The caller waiting for the next observation.
    #resolve = null;
    // moveloop_core() passes since the last key, for the runaway guard.
    #passes = 0;
    #ended = false;
    #closed = false;
    // True while a Livesnap import rebuilds the game.
    #importing = false;
    // The launch config, which a Livesnap record repeats (FIELDS.md 0).
    #config;
    // Keys stepped and records exported: the process-local
    // manifest.checkpoint.inputSequence and manifest.generation.
    #keys = 0;
    #exports = 0;
    #history;
    // The drive() chain now playing; a travel starts the next one.
    #generation = 0;
    // The engine error that ended the game, as { name, message, stack }, or
    // null. js/jsmain.js runSegment() keeps the same record as
    // game.segmentError; nothing in an observation reports it, so it is
    // here for local diagnosis.
    segmentError = null;

    // The session's js/undo.js UndoHistory, for local diagnosis and the
    // undo checks (scripts/undo-exactness.mjs); the judge never reads it.
    get history() { return this.#history; }

    constructor(config, storage, extensionListing, livesnap = null) {
        this.#config = config;
        this.#history = new UndoHistory(config.historyLimit ?? 100);
        this.#display = new GameDisplay(null);
        // A pending read is the boundary the caller is waiting for. Returning
        // nothing lets readKey() wait for the key that step() pushes.
        this.#display.onEmptyQueue = () => {
            if (this.#importing) throw new Error('the Livesnap import waited for a key');
            if (this.#boundary?.phase === 'command') this.#history.reached();
            else this.#history.waiting(game);
            this.#settle();
            return null;
        };
        const session = this;
        // js/jsmain.js NethackGame, with this adapter's capture in place of
        // the Phase I per-segment capture; startup is unchanged.
        class AdapterGame extends NethackGame {
            _installCaptureHook() {
                // hack.c nh_delay_output(): one frame per call.
                game._animationFrameHook = async () => {
                    session.#frames.push(observedScreen(game.nhDisplay));
                    await null;
                };
                game._preNhgetchHook = async () => {
                    session.#boundary = {
                        phase: boundaryPhase(),
                        turn: game.moves ?? 0,
                        screen: observedScreen(game.nhDisplay),
                    };
                };
                game._undoHook = (request) => session.#historyRequest(request);
            }
        }
        this.#nh = new AdapterGame({
            seed: config.seed,
            datetime: config.datetime,
            nethackrc: config.nethackrc,
            tzOffset: config.tzOffset ?? 0,
            // phase2/README.md: an omitted unix_username matches no sysconf
            // list except `*`, which an empty account name gives.
            unixUsername: config.unix_username ?? '',
            configfilePath: config.configfile_path ?? DEFAULT_CONFIGFILE_PATH,
            // js/undo.js UndoHistory.journal(): undo puts back what moves
            // wrote to storage, such as a bones file a level arrival used.
            storage: storage ? this.#history.journal(storage) : null,
            extensionListing,
            livesnap,
        });
        this.#nh._pendingDisplay = this.#display;
    }

    // Start the game and resolve with its first observation.
    start() {
        resetArgumentMisuses();
        const first = this.#next();
        this.#drive();
        return first;
    }

    // The whole game, run as one background task: startup, then
    // moveloop_core() until the game terminates (js/jsmain.js playSegment()
    // runs the same loop over a recorded key list). It ends only on
    // termination or an engine error; otherwise it stays suspended in
    // readKey() between keys. After a travel, `resume` starts the chain at
    // the restored command boundary instead of at startup.
    async #drive(resume = false) {
        const generation = ++this.#generation;
        const current = () => generation === this.#generation;
        const limit = segmentIterationLimit(1);
        try {
            if (resume) await moveloop_resume_command();
            if (resume || await this.#nh.start()) {
                while (current() && !isTerminated()
                    && !game.program_state?.gameover) {
                    // A counted command can run up to MAX_COMMAND_COUNT
                    // passes on one key (the bound playSegment() uses).
                    if (++this.#passes > limit)
                        throw new Error(`no key was read in ${limit} turns`);
                    await moveloop_core();
                }
            }
        } catch (error) {
            if (current()) this.#fail(error);
        }
        if (!current()) return;
        this.#ended = true;
        this.#settle();
    }

    // An engine error, an unported path's Unsupported*Error included, ends
    // the game the way js/jsmain.js runSegment() ends a segment: the caller
    // gets what was captured before it, and nothing throws. In Phase I a
    // runSegment() that threw cost the judge that segment and every later
    // one. An error inside an undo or redo ends the game the same way.
    #fail(error) {
        this.segmentError = {
            name: error instanceof Error ? error.name : typeof error,
            message: String(error instanceof Error ? error.message : error),
            stack: error instanceof Error ? error.stack ?? null : null,
        };
    }

    // Put the game back at history point `id` and restart the command chain
    // there. The observation of the boundary it reaches reports no PRNG
    // calls and no animation frames: the travel runs no gameplay, and what
    // the abandoned keys drew or drew from the PRNG is undone with them.
    #travel(id) {
        this.#generation++;
        try {
            this.#history.travel(id);
        } catch (error) {
            this.#fail(error);
            this.#ended = true;
            this.#settle();
            return;
        }
        getRngLog().length = 0;
        this.#frames = [];
        this.#passes = 0;
        this.#drive(true);
    }

    // game._undoHook: a request from the '#' prompt (js/undo.js
    // requestHistory()). When it travels, the engine's call stack is about
    // to park for good; the travel waits for that, then runs.
    #historyRequest(request) {
        const id = this.#history.target(request, game);
        if (id === null) return false;
        queueMicrotask(() => this.#travel(id));
        return true;
    }

    #next() {
        return new Promise((resolve) => { this.#resolve = resolve; });
    }

    // Answer the waiting caller with the boundary the hook captured last, and
    // the PRNG calls and animation frames since the previous observation.
    //
    // Once the game has ended, by termination or by an engine error, the
    // phase is 'terminal'. After an error the screen is the last one
    // captured before it, as runSegment() keeps only captured screens; the
    // observation still carries the calls and frames up to the error.
    // 'terminal' is the phase for a game that reads no more keys, so the
    // judge stops sending them instead of comparing a frozen screen with
    // the rest of the recording. Every later step() answers with the same
    // screen and no calls or frames.
    #settle() {
        const resolve = this.#resolve;
        if (!resolve) return;
        this.#resolve = null;
        // The calls are taken out of js/rng.js's log, which then holds only
        // those no observation has reported: a session's memory must not
        // grow with the moves it plays (phase2/UNDO.md, "The 10 performance
        // points": resident memory growth).
        const rng = getRngLog().splice(0).filter((e) => RNG_CALL.test(e));
        const animationFrames = this.#frames;
        this.#frames = [];
        // A game that ended in startup before any boundary shows a blank
        // screen.
        const boundary = this.#boundary ?? {
            phase: 'terminal',
            turn: 0,
            screen: observedScreen(this.#display),
        };
        resolve({
            phase: this.#ended ? 'terminal' : boundary.phase,
            turn: boundary.turn,
            screen: boundary.screen,
            rng,
            animationFrames,
        });
    }

    #checkOpen() {
        if (this.#closed) throw new Error('this session is closed');
        if (liveSession !== this) {
            throw new Error('a later createSession() or importLivesnap() '
                + 'replaced this session');
        }
    }

    // Feed one key: a one-character string, as the recorder sends one byte
    // per key, or its character code. A carriage return arrives as a newline
    // (js/jsmain.js recordedInputCodes()).
    async step(key) {
        this.#checkOpen();
        const codes = typeof key === 'number' ? [key]
            : recordedInputCodes(String(key));
        if (codes.length !== 1 || !Number.isInteger(codes[0]))
            throw new TypeError(`step() takes one key, not ${JSON.stringify(key)}`);
        const next = this.#next();
        if (this.#ended) {
            // After the game ends, a key changes nothing; undo and redo are
            // no longer available.
            this.#settle();
            return next;
        }
        // ^Z, or its count's last key, never reaches the game. A failure in
        // the history's bookkeeping stops undo, never the game.
        let id = null;
        try {
            const request = this.#history.beforeKey(codes[0], game);
            id = request && this.#history.target(request, game);
        } catch (error) {
            this.#history.error ??= error;
        }
        if (Number.isInteger(id)) {
            this.#travel(id);
            return next;
        }
        this.#passes = 0;
        this.#keys++;
        this.#display.pushKey(codes[0]);
        return next;
    }

    // A Livesnap record of the game (js/livesnap.js), only at a command
    // boundary. An export error throws from here; it never reaches step().
    async exportLivesnap() {
        this.#checkOpen();
        if (this.#ended || this.#boundary?.phase !== 'command')
            throw new Error('exportLivesnap() needs a command boundary');
        return exportLivesnap(game, this.#config, {
            gameId: 'game:phase2-session',
            generation: ++this.#exports,
            inputSequence: this.#keys,
            turns: game.moves,
        });
    }

    // Release the game. It stays suspended in readKey(), which nothing can
    // now resume.
    async close() {
        this.#closed = true;
        this.#resolve = null;
        this.#display = null;
        this.#nh = null;
        if (liveSession === this) liveSession = null;
    }

    // Rebuild the game from a Livesnap record, then answer with the first
    // boundary of a new command chain (see "Livesnap import" above).
    async restore() {
        resetArgumentMisuses();
        this.#importing = true;
        try {
            if (!await this.#nh.start()) throw new Error('the Livesnap import ended the game');
        } finally {
            this.#importing = false;
        }
        getRngLog().length = 0;
        this.#frames = [];
        const first = this.#next();
        this.#drive(true);
        return first;
    }

    static async import(record, config, storage) {
        const listing = checkConfig(config);
        checkRecordConfig(record, config, listing);
        const session = new Phase2Session(config, storage, listing, record);
        liveSession = session;
        try {
            const observation = await session.restore();
            return { session, observation };
        } catch (error) {
            if (liveSession === session) liveSession = null;
            session.#closed = true;
            throw error;
        }
    }

    static async create(config, storage) {
        const extensionListing = checkConfig(config);
        const session = new Phase2Session(config, storage, extensionListing);
        liveSession = session;
        const observation = await session.start();
        return { session, observation };
    }
}

export async function createSession(config, context = {}) {
    return Phase2Session.create(config, context?.storage);
}

export async function importLivesnap(record, config, context = {}) {
    return Phase2Session.import(record, config ?? record?.config, context?.storage);
}
