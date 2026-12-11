// jsmain.js — Game engine: NethackGame class + per-segment runner.
// C ref: unixmain.c — nethack_main() initialization and game setup.
//
// Contest contract: the judge orchestrates sessions (load JSON,
// normalize v4/v5, loop segments, aggregate scores). It calls
// runSegment(input) for each game segment and reads back
// game.getScreens() / getRngLog() / getCursors() to compare with
// C-recorded session data. Cross-segment state travels through input.storage.
//
// For browser play, index.html constructs NethackGame directly.

import {
    apply_mods_option,
    begin_extension_game,
    load_enabled_extensions,
} from './extensions.js';
import {
    game,
    recordedArgumentMisuses,
    resetGame,
    resetArgumentMisuses,
    setArgumentMisuseRecording,
} from './gstate.js';
import {
    MAX_COMMAND_COUNT,
    yn_function,
} from './cmd.js';
import {
    activate_chosen_soundlib,
} from './sounds.js';
import {
    initRng,
    enableRngLog,
    getRngLog,
    isTerminated,
    oneMacrotask,
    queuedOutputViolations,
    raceTermination,
    resetQueuedOutput,
    resetTermination,
    terminationViolations,
} from './rng.js';
import {
    newgame,
    moveloop_core,
} from './allmain.js';
import {
    initoptions_finish,
    parseNethackrcSteps,
} from './options.js';
import {
    config_error_done,
    rcfile_only_this_option,
    RECORDER_CONFIGFILE,
    set_configfile_name,
} from './cfgfiles.js';
import {
    nomux_get_cursor,
    tty_raw_print,
    tty_wait_synch,
} from './tty_rawprint.js';
import { GameDisplay } from './game_display.js';
import { JUDGE_RECORDER_IS_DST } from './calendar.js';
import { setStorageForTesting } from './storage.js';
import { light_globals_init } from './light.js';
import { shk_globals_init } from './shk.js';
import { objects_globals_init } from './objects.js';
import { monst_globals_init } from './monsters.js';
import { run_timers, timeout_globals_init } from './timeout.js';
import { maybe_do_tutorial } from './tutorial_startup.js';
import { reset_in_tele_trap } from './teleport.js';
import {
    runMoveloopPreambleAtStartupBoundary,
} from './moveloop_preamble.js';
import {
    initialize_symbols_from_options,
} from './symbols.js';
import {
    clearTtyMessageWindow,
    displayPendingTtyMessageWindow,
    ttyPline,
} from './tty_message.js';
import {
    tty_create_nhwindow,
    tty_init_nhwindows,
    tty_player_selection,
} from './wintty.js';
import { LL_NONE, NHW_MESSAGE, REST_CURRENT_LEVEL, Upolyd } from './const.js';
import { dorestore } from './restore.js';
import { save_currentstate } from './do.js';
import {
    check_panic_save, chmod_savefile, delete_savefile, playgroundReadFile,
    playgroundWriteFile, restore_saved_game,
} from './files.js';
import { ask_about_panic_save } from './unixunix.js';
import {
    plnamesuffix, welcomeBackMessage, welcomeHallucinationMessage,
} from './role_init.js';
import { udeadinside, ugenocided } from './polyself.js';
import {
    cls,
    docrt,
    newsym,
    status_initialize,
    reglyph_darkroom,
} from './display.js';
import {
    init_vision_globals,
    vision_reset,
} from './vision.js';
import { initUnported } from './unported.js';
import { lcase } from './hacklib.js';
import { initial_instance_globals } from './decl.js';
import { zero_context_info } from './context.js';
import { process_options, recorderArguments } from './unixmain.js';

// Every Unsupported*Error is a fail-closed refusal of an unported code path.
// runSegment() catches them as boundary stops so the session scan and scorer
// preserve the screens emitted before the refusal.
function isUnportedBoundary(error) {
    return error instanceof Error
        && typeof error.name === 'string'
        && error.name.startsWith('Unsupported')
        && error.name.endsWith('Error');
}

const RECORDER_SYSTEM_OPTIONS = Object.freeze({
    // nethack-c/upstream/sys/unix/sysconf, which nethack-c/build-recorder.sh
    // installs into the recorder's HACKDIR and edits to WIZARDS=*, so any
    // account, a Phase II launch's unix_username among them, may enter
    // debug mode.
    wizards: '*',
    explorers: '*',
    // GENERICUSERS: role.c plnamesuffix() asks "Who are you?" in place of
    // each of these names. The recorder's installed sysconf has the same
    // line (nethack-c/recorder/install/games/lib/nethackdir/sysconf:43).
    genericusers: 'play player game games nethack nethacker ec2-user',
});

// A stand-in for whatever get_unix_pw() returns under the recorder, not a
// measured account name.  check_user_string() (unixmain.c:695) matches that
// name against sysopt.wizards above and reads it from get_unix_pw() rather
// than from any game input, so like the pinned seed and date it belongs to the
// fixed recorder environment.
//
// A launch's unixUsername (game.loginName) replaces it. Under the Phase II
// recorder's WIZARDS=* no account changes the outcome, and a test in
// scripts/runtime-foundation.test.mjs pins that through the same predicate
// set_playmode() uses.
//
// Recorded evidence that the recorder's own account is authorized: no
// playmode:debug session carries the "Only users root or games may access
// debug (wizard) mode." message that wd_message() prints on denial.  Debug
// mode changes starting inventory and dungeon PRNG order, so a port that
// denies it diverges from the reference within the first hundred random-number
// calls.
const RECORDER_ACCOUNT = 'root';

// C refs: end.c wordcount(), bel_copy1(), build_english_list().
function buildEnglishList(value) {
    const words = String(value).trim().split(/\s+/u).filter(Boolean);
    if (words.length < 2) return words[0] ?? '';
    if (words.length === 2) return `${words[0]} or ${words[1]}`;
    return `${words.slice(0, -1).join(', ')}, or ${words.at(-1)}`;
}

// C refs: options.c:set_playmode() and unixmain.c:check_user_string().
// This runs after tty initialization and before plnamesuffix(), matching the
// Unix startup owner.  The account is the optional loginName argument, else
// state.loginName (a launch's unixUsername), else RECORDER_ACCOUNT.  Passing another name
// exercises the denied branch, and passing '' stands for check_user_string()
// finding an empty pw_name (unixmain.c:709), which it rejects before scanning
// the option string.
// C refs: cfgfiles.c cnf_line_EXPLORERS(), cnf_line_GENERICUSERS(), a sysconf
// statement that the recorder's fixed sysconf sets; RECORDER_SYSTEM_OPTIONS in
// js/jsmain.js holds the result.
export function set_playmode(state = game, { loginName } = {}) {
    const flags = state.flags ??= {};
    const iflags = state.iflags ??= {};
    const sysopt = state.sysopt ??= {};
    // C sys.c:sys_early_init() starts each process with no live-log sink;
    // the recorder's sysconf leaves LIVELOG disabled.  Keep this canonical
    // system option explicit before the play-mode fields are layered on.
    sysopt.livelog ??= LL_NONE;
    sysopt.wizards ??= RECORDER_SYSTEM_OPTIONS.wizards;
    // The recorder defines SYSCF, and its sysconf sets WIZARDS=*.
    // cfgfiles.c cnf_line_WIZARDS() formats fmtd_wizard_list only for a
    // list other than "*", so it stays NULL. Do not create it here — the
    // contact page must omit the "local support" line to match C's output.
    sysopt.explorers ??= RECORDER_SYSTEM_OPTIONS.explorers;
    sysopt.genericusers ??= RECORDER_SYSTEM_OPTIONS.genericusers;

    const username = String(loginName ?? state.loginName ?? RECORDER_ACCOUNT);
    const authorized = (configuredUsers) => {
        const text = String(configuredUsers ?? '');
        if (text.startsWith('*')) return true;
        if (!username) return false;
        return text.split(/\s+/u).filter(Boolean).includes(username);
    };

    let wizard = Boolean(flags.debug);
    let discover = Boolean(flags.explore);
    if (wizard) {
        if (authorized(sysopt.wizards)) {
            state.plname = 'wizard';
            state.gp ??= {};
            state.gp.plnamelen = state.plname.length;
        } else {
            iflags.wiz_error_flag = true;
            wizard = false;
        }
        // A denied debug request falls through to explore mode.  Successful
        // wizard authorization stays out of explore mode.
        discover = !wizard;
        iflags.deferred_X = false;
    }
    if (discover && !authorized(sysopt.explorers)) {
        iflags.explore_error_flag = true;
        discover = false;
        iflags.deferred_X = false;
    }

    flags.debug = wizard;
    flags.explore = discover;
    state.wizard = wizard;
    state.discover = discover;
    return state;
}

// C ref: sys/unix/unixmain.c wd_message().  set_playmode() has already made
// and recorded the authorization decision; this reports it after newgame.
export async function wd_message(
    state = game,
    { pline = ttyPline } = {},
) {
    const iflags = state.iflags ??= {};
    const flags = state.flags ??= {};

    // C aliases wizard/discover to flags.debug/flags.explore. JavaScript keeps
    // both spellings for source-shaped consumers, so each paranoia assignment
    // below synchronizes the duplicated field it actually clears. The earlier
    // set_playmode() decision is responsible for the authorization state.

    if (iflags.wiz_error_flag) {
        const wizards = String(state.sysopt?.wizards ?? '');
        if (wizards.length) {
            await pline(
                `Only user${wizards.includes(' ') ? 's' : ''} `
                    + `${buildEnglishList(wizards)} may access debug `
                    + '(wizard) mode.',
                state,
            );
        } else {
            await pline('You cannot access debug (wizard) mode.', state);
        }
        state.wizard = false;
        flags.debug = false;
        if (!iflags.explore_error_flag) {
            await pline('Entering explore/discovery mode instead.', state);
        }
    } else if (iflags.explore_error_flag) {
        await pline('You cannot access explore mode.', state);
        state.discover = false;
        flags.explore = false;
        iflags.deferred_X = false;
    } else if (state.discover) {
        await pline(
            'You are in non-scoring explore/discovery mode.',
            state,
        );
    }
}

// ── NethackGame ──
// Wraps a single game session with replay infrastructure.
export class NethackGame {
    constructor(opts = {}) {
        this._seed = opts.seed || 0;
        this._datetime = opts.datetime || null;
        // Recorder patch 001 leaks tm_isdst into fixed-time parsing. The
        // judge passes no recorderIsDst, so it replays with the daylight-time
        // bit its recorder inherited (calendar.js JUDGE_RECORDER_IS_DST).
        // Local recordings use that bit too (patch 009); unit tests may pass
        // another.
        this._recorderIsDst = opts.recorderIsDst ?? JUDGE_RECORDER_IS_DST;
        this._nethackrc = opts.nethackrc || '';
        // Phase II launch settings (phase2/README.md, "Launch config"), which
        // Phase I callers leave out: tzOffset fixes the time zone
        // (js/calendar.js), unixUsername is the account that sysconf's user
        // lists check, and configfilePath is the options file's name as
        // NetHack prints it.
        this._tzOffset = opts.tzOffset;
        this._loginName = opts.unixUsername;
        this._configfile = opts.configfilePath ?? RECORDER_CONFIGFILE;
        // The extension modules configured for the game, as
        // js/extensions.js list_extension_modules() checked them.
        this._extensionListing = opts.extensionListing ?? [];
        // A Livesnap record to restore in place of a new game
        // (phase2-adapter.mjs importLivesnap(), js/livesnap_import.js).
        this._livesnap = opts.livesnap ?? null;
        // Cross-segment persistence handle. The judge sandbox passes a
        // shared Web-Storage-shaped object here so save / record /
        // bones survive across segments of a session; the browser
        // /play/<owner>/ page passes a localStorage-backed view so
        // those files also survive page reloads. If a port doesn't
        // need persistence (no save/restore implemented yet), it can
        // ignore this; the field just sits unused.
        this._storage = opts.storage || null;
        this._screens = [];
        this._cursors = [];
        this._rngSlices = [];
        // Animation frames captured during each step.  Outer index is
        // one entry per input boundary, as frozen/ps_test_runner.mjs
        // indexes its C-side frames (_screens and _cursors skip a blank
        // boundary; see _installCaptureHook()); inner array
        // is the frames that fired between this boundary and the
        // previous one, in emit order.  Populated by animationFrame()
        // calls; committed at each input boundary.
        this._animFramesByStep = [];
        this._pendingAnimFrames = [];
        this._lastRngIdx = 0;
        // rng.js keeps one RNG log per process, and start() replaces it with
        // a fresh one, so until then the process log still holds the previous
        // segment's calls; a segment that stops before that point has logged
        // none.
        this._rngLogStarted = false;
        // runSegment() records here the error that ended the segment early,
        // as { name, message, stack }; null when nothing crashed.
        this.segmentError = null;
        this._themeroomSelectionCollector
            = opts.themeroomSelectionCollector ?? null;
    }

    // Universal animation-frame hook.  Call once per intermediate
    // animation state — typically inside whatever your port writes as
    // the equivalent of NetHack's nh_delay_output() (zap beams, thrown
    // objects, hurtle steps, explosion expansions).
    //
    // Same call, same code, in every runtime:
    //   * Browser /play/  — your writes to the Terminal already update
    //                        the visible DOM cells; we yield via
    //                        requestAnimationFrame so the browser
    //                        actually paints between frames.
    //   * Judge sandbox    — the Terminal is a pure data structure;
    //                        we yield a microtask, effectively
    //                        immediate.
    //   * Local score.sh   — same as judge sandbox.
    //
    // The yield mechanism is the only environment-sensitive bit, and
    // it is invisible to contestant code: every caller writes the same
    // `await game.animationFrame()`.
    //
    // Frames are scored as a SUPPLEMENTAL metric (see API.md).  Not
    // implementing animation frames doesn't penalise your official
    // RNG / screen score in any way.
    async animationFrame() {
        const disp = game?.nhDisplay;
        this._pendingAnimFrames.push({
            screen: disp ? disp.serialize() : '',
            cursor: disp ? [...nomux_get_cursor(disp), 1] : null,
        });
        if (typeof requestAnimationFrame === 'function') {
            await new Promise((resolve) => requestAnimationFrame(resolve));
        } else {
            await null;
        }
    }

    // Returns true once the game is ready for moveloop_core(), false when the
    // segment terminated during start-up (a bail() or death there).
    async start() {
        // Let any chain an earlier segment discarded finish or reach
        // nhgetch()'s guard before this segment resets the termination
        // state and the RNG log (js/rng.js, "Segment termination").
        await oneMacrotask();
        resetTermination();
        resetQueuedOutput();
        // teleport.c tele_trap()'s static guard is restored by a finally
        // block, which does not run when the game terminates inside it.
        reset_in_tele_trap();
        const outcome = await raceTermination(this._startGame());
        return outcome.terminated ? false : outcome.value;
    }

    // C ref: unixmain.c nethack_main() from early_init() to moveloop().
    async _startGame() {
        const g = resetGame();
        initUnported();
        // phase2/extensions/API.md, "Loading", step 1: the listing exists
        // before the .nethackrc's `mods` option is read.
        begin_extension_game(g, this._extensionListing);
        // C ref: allmain.c early_init() — clone both mutable source catalogs
        // before options and role initialization; per-game resets run later.
        objects_globals_init(g);
        monst_globals_init(g);
        timeout_globals_init(g);
        light_globals_init(g);
        shk_globals_init();
        setStorageForTesting(this._storage);
        // record-session.mjs creates the recorder's scorefile before C
        // starts. Mirror that startup contract for the browser and judge
        // VFS, while preserving an existing scorefile across segments.
        if (playgroundReadFile('record') === null)
            playgroundWriteFile('record', '');
        // Recorder patch 001 routes calendar.c:getnow() through this fixed
        // YYYYMMDDHHMMSS value and leaks its current tm_isdst bit.
        g.fixedDatetime = this._datetime;
        g.recorderIsDst = this._recorderIsDst;
        g.tzOffset = this._tzOffset;
        g.loginName = this._loginName;

        // C initializes the game RNG before reading the configuration file.
        initRng(this._seed);
        enableRngLog();
        this._rngLogStarted = true;

        // choose_windows(DEFAULT_WINDOW_SYS) (unixmain.c:104) installs the tty
        // window procs long before init_nhwindows(), so raw_print() already
        // reaches the terminal while initoptions() reads the configuration
        // file.  A configuration error printed there is the first thing a
        // session can see, and it waits for a key, so both the surface and the
        // boundary capture have to exist by now.
        if (this._pendingDisplay) {
            g.nhDisplay = this._pendingDisplay;
            this._pendingDisplay = null;
        }
        this._installCaptureHook();

        // C cfgfiles.c fopen_config_file() stores $HOME/.nethackrc before
        // option parsing can report errors or option_help() can display its
        // path. The recorder HOME is a documented global environment value;
        // keep it in cfgfiles.js and use the canonical setter here so the
        // fixed BUFSZ truncation contract remains in one place.
        set_configfile_name(this._configfile, g);
        // decl.c g_init_e zero-initializes ge.early_raw_messages. pline.c
        // raw_printf() adds to it until program_state.beyond_savefile_load is
        // set, which no configuration output can follow; the restore branch
        // below and restore.c dorecover() read it.
        g.ge.early_raw_messages = 0;
        // Each event names the C call that printed it. A pline() reaches
        // vpline()'s raw_print() arm (pline.c:239) because
        // iflags.window_inited is still FALSE; a raw_print() or raw_printf()
        // prints directly. An import shows the record's screen instead, and
        // reads no key.
        let startupEventsShown = 0;
        const showStartupEvents = async (events, through) => {
            if (this._livesnap) return;
            while (startupEventsShown < through) {
                const event = events[startupEventsShown++];
                if (event.pline) await ttyPline(event.text, g);
                else tty_raw_print(g, event.text);
                // raw_printf() and its vraw_printf() each add one
                // (pline.c:557, :580); the readers test only for zero.
                if (event.raw_printf) g.ge.early_raw_messages += 2;
                if (event.wait) await tty_wait_synch(g);
            }
        };
        // Parse nethackrc after the source-owned config buffer is initialized.
        // C prints each report and waits in wait_synch() while it reads the
        // file, so a CHOOSE line draws its section only after the key that
        // ends an earlier wait (cfgfiles.c get_uchars(), parse_conf_buf()).
        // parseNethackrcSteps() yields before each draw; the events up to the
        // last waiting one are shown then, and the rest after
        // config_error_done() below.
        const rcSteps = parseNethackrcSteps(this._nethackrc);
        let rcStep;
        while (!(rcStep = rcSteps.next()).done) {
            const events = rcStep.value.startupEvents;
            const through = events.findLastIndex((event) => event.wait) + 1;
            await showStartupEvents(events, through);
        }
        const opts = rcStep.value;
        g.plname = opts.name ?? '';
        g.flags = { ...opts.flags };
        // options.c initoptions_finish() disregards mention_decor during
        // this read; cfgfiles.js rcfile_only_this_option() applies it later.
        g.rcfileMentionDecor = opts.mention_decor_set ? g.flags.mention_decor : null;
        g.rcfileHasOptions = /^[ \t]*options[ \t]*=/mu.test(lcase(this._nethackrc ?? ''));
        g.flags.mention_decor = false;
        // options.c initoptions() writes the process's zeroed iflags;
        // js/options.js parseNethackrc() builds that result from the same
        // zero_instance_flags() js/gstate.js created at process start, which
        // nothing has written yet.
        g.iflags = { ...opts.iflags };
        // cfgfiles.c cnf_line_MENUCOLOR() has finished prepending the
        // per-game coloratt.c list before any menu can be built.
        g.gm = { ...opts.gm };
        // glyphs.c to_custom_symset_entry_callback() keeps its static
        // glyphnag and colornag counters for the whole process, so the live
        // glyph option handler shares the parser's record of them.
        g.parserGlyphSetContext = opts.parserGlyphSetContext;
        g.options_set_window_colors_flag
            = opts.options_set_window_colors_flag;
        g.wcolors_opt = [...opts.wcolors_opt];
        g.gc = { ...opts.gc };
        g.gf = {
            ...opts.gf,
            fqn_prefix: [...(opts.gf?.fqn_prefix ?? [])],
        };
        installParsedGa(g, opts);
        g.gw = {
            ...opts.gw,
            warnsyms: [...opts.gw.warnsyms],
        };
        // C ref: sys/share/unixtty.c setftty() (251-259).  No option writes
        // iflags.cbreak, so it keeps its zero, FALSE, until
        // tty_init_nhwindows() raises it.  Between here and there,
        // js/tty_message.js xwaitforspace() reads only Return and Enter,
        // which is what the configuration errors reported just after this
        // wait on.
        g.a11y = { ...opts.a11y };
        if (opts.go) g.go = { ...opts.go };
        g.give_opt_msg = opts.give_opt_msg;
        g.roleFilter = {
            roles: [...(opts.roleFilter?.roles ?? [])],
            mask: opts.roleFilter?.mask ?? 0,
        };
        // role.c calls this global gr.rfilter; selection code accepts the
        // descriptive JS name while legacy ports can use the source name.
        g.rfilter = g.roleFilter;
        g.catname = opts.catname ?? '';
        g.dogname = opts.dogname ?? '';
        g.horsename = opts.horsename ?? '';
        g.wizkit = opts.wizkit ?? ''; // C ref: gw.wizkit
        // The bytes of $HOME/.nethackrc, which the recorder writes from the
        // segment's nethackrc before each launch
        // (docs/recording-environment.md).  initoptions() has read it; files.c
        // fopen_wizkit_file() can open it again when WIZKIT names it.
        g.homeConfigText = this._nethackrc;
        if (Object.hasOwn(opts, 'modsEnabled')) apply_mods_option(g, opts.modsEnabled);
        g.gameplayBindings = opts.gameplayBindings.map((binding) => ({
            ...binding,
        }));
        g.commandOperations = opts.commandOperations.map((operation) => ({
            ...operation,
        }));
        g.extcmdFlags = [...opts.extcmdFlags];
        g.unportedConfigStatements = [...opts.unportedConfigStatements];
        if (opts.tutorial_set) g.tutorial_set_in_config = true;

        // C ref: cfgfiles.c rcfile():1945, the config_error_done() that closes
        // configuration read. config_error_done() appends its summary before
        // startup events are replayed. Most configuration output has no input
        // boundary until the final wait, but cfgfiles.c get_uchars() writes a
        // raw syntax error and waits immediately, so each event carries its
        // own boundary when the source has one.
        const configErrors = config_error_done(opts.configErrorFrame, g);
        await showStartupEvents(opts.startupEvents, opts.startupEvents.length);
        if (configErrors && !this._livesnap) await tty_wait_synch(g);

        // The rc parser owns roleplay options until u_init_misc() preserves
        // them across its source memset boundary.
        g.u = { uroleplay: { ...(opts.uroleplay ?? {}) } };
        // C zeroes the whole svc.context struct (decl.c) before newgame() or
        // dorecover() writes any of it, so every field reads as 0, FALSE or
        // NULL until a command sets it. js/context.js, generated from
        // include/context.h, builds that object with every field present:
        // a field created only when first written read as `undefined`,
        // which is not `=== 0` (hack.c lookaround()'s `svc.context.run == 0`
        // cancelled the count of a counted first command) and turns into NaN
        // under `++` (spell.c's chain lightning raises forcefight around
        // wakeup()). A restored game replaces this object with the saved one
        // in js/restore.js dorestore()'s port of restore.c restgamestate(),
        // which the same factory created.
        // scripts/svc-context-state.test.mjs fails when js/ names a context
        // field the header does not declare or replaces a struct with a
        // partial object.
        g.context = zero_context_info();
        g.moves = 0;
        g._commandDispatchCount = 0;
        if (this._themeroomSelectionCollector) {
            // The collector is the single owner of this diagnostic state.
            // Level-generation producers can append through its narrow seam,
            // while this NethackGame retains the segment-local snapshot API.
            g._themeroomSelectionCollector
                = this._themeroomSelectionCollector;
        }
        // decl.c zero-initializes gs.SAVEF; js/files.js owns it. g.gs
        // already holds shk.c's sell_response and sell_how, which
        // shk_globals_init() set above, so the field is added to it.
        (g.gs ??= {}).SAVEF = '';
        g.gp = {
            // Every other member restarts from decl.c's value, as the
            // members named here do.
            ...initial_instance_globals().gp,
            plnamelen: 0,
            // decl.c zero-initializes this message flag word. set_voice()
            // raises PLINE_SPEECH for the next vpline() call, which clears it.
            pline_flags: 0,
            // C ref: decl.h instance_globals_p; dog.c:pet_type().
            preferred_pet: opts.preferred_pet ?? '',
            // cfgfiles.c cnf_line_MSGTYPE() has finished prepending the
            // per-game options.c list before any initialized vpline() call.
            plinemsg_types: opts.gp?.plinemsg_types ?? null,
        };
        // decl.c g_init_v zero-initializes gv.voice. sounds.c set_voice()
        // updates these fields together and deliberately leaves `mon` alone.
        g.gv = {
            ...initial_instance_globals().gv,
            voice: {
                serialno: 0,
                gender: 0,
                tone: 0,
                volume: 0,
                moreinfo: 0,
                mon: null,
                nameid: null,
            },
        };
        // decl.c initializes gp.prevmsg to an empty byte string. The TTY port
        // keeps that sole value here because getline.js and vpline() share it.
        g._ttyPreviousMessage = '';

        // C ref: options.c:initoptions() and symbols.c. Initialize the
        // default cmap, then layer the configured symset and S_* overrides.
        initialize_symbols_from_options(opts, g);

        // C ref: options.c:initoptions_finish() runs after the complete
        // configuration has been parsed and before player selection.
        initoptions_finish(opts, g);

        // unixmain.c:170 process_options() follows initoptions() and
        // whoami(); the recorder always passes "-u <name>", so the name it
        // parses from the nethackrc (scripts/record-session.mjs
        // recordSegment(), js/unixmain.js parseNethackrcName()) replaces the
        // one the configuration set, and an empty name clears it.
        process_options(recorderArguments(this._nethackrc), g);

        // tty_init_nhwindows() precedes plnamesuffix() and any role menus, and
        // clears the terminal over whatever the configuration read printed.
        tty_init_nhwindows(null, null, g);

        // Unix calls set_playmode() after init_nhwindows() and before
        // plnamesuffix().  Its decision changes initial inventory and dungeon
        // PRNG order, so it cannot be deferred to wd_message().
        set_playmode(g);

        // unixmain.c:195 overwrites the plnamelen that set_playmode() just set
        // for wizard mode: gp.plnamelen = exact_username ? strlen(plname) : 0.
        // exact_username is whoami()'s result (unixmain.c:157), and whoami()
        // returns TRUE only when it copies an environment name containing a
        // hyphen into an empty plname (unixmain.c:570-585); the recorder always
        // passes -u, which resets plnamelen to 0 anyway (unixmain.c:386-394).
        // So the port writes the FALSE arm unconditionally.
        //
        // The value is currently inert rather than load-bearing: plnamelen is
        // non-zero only where set_playmode() sets it beside plname 'wizard',
        // and both readers use it as the start offset of a hyphen search
        // (js/tty_startup.js and js/role_init.js), which finds none in
        // 'wizard' from either 0 or 6. The statement is here for fidelity to
        // unixmain.c:195, and the end-to-end assertion in
        // scripts/runtime-foundation.test.mjs keeps it from being dropped.
        g.gp.plnamelen = 0;

        // unixmain.c:196-198: strip role,race,&c suffix; calls askname() if
        // plname[] is empty or holds a generic user name like "player" or
        // "games".
        if (!this._livesnap) await plnamesuffix(g);

        // C ref: unixmain.c nethack_main() calls
        // init_sound_disp_gamewindows() after plnamesuffix() and before
        // player_selection().  Its first step activates the interface chosen
        // while reading options; its first window is NHW_MESSAGE.  This port
        // models the built-in nosound interface and tty_create_nhwindow()'s
        // live message-history clamp.
        activate_chosen_soundlib(g);
        tty_create_nhwindow(NHW_MESSAGE, g);
        // C ref: allmain.c init_sound_disp_gamewindows():720-721 calls
        // status_initialize(FALSE) right after creating WIN_MESSAGE, before
        // the restore-or-new-game branch, so a restored game has the status
        // banks too. gb.blinit and the banks are not in the save file.
        status_initialize(g, false);
        // allmain.c:756 display_nhwindow(WIN_MESSAGE, FALSE), the first
        // display of the new message window: wintty.c:1883 raises
        // iflags.window_inited, so pline() stops raw_print()ing from here.
        await displayPendingTtyMessageWindow(g);

        // A Livesnap import takes the place of the branch below. The importer
        // loads here, not at the top, because it reads the kit's JSON from
        // ../phase2/state/: an ordinary game then loads from js/ alone, as
        // index.html and any host serving only js/ need.
        if (this._livesnap) {
            const { import_livesnap } = await import('./livesnap_import.js');
            return import_livesnap(this._livesnap, g);
        }

        // ── Branch: restore saved game or start new one ──
        // C ref: unixmain.c nethack_main() checks for a save file between
        // init_sound_disp_gamewindows() and player_selection(). If a save
        // exists, it calls restgame() -> dorecover() (restore.c:789-951)
        // which restores the game state, redraws the map, and prints
        // welcome(FALSE). moveloop(TRUE) then follows with resuming=true.
        //
        // unixmain.c:242 restore_saved_game() answers whether a save file
        // could be opened. It opens only the file set_savefile_name() names
        // for the current svp.plname, which set_playmode() has already made
        // "wizard" in debug mode, so another hero's save starts a new game.
        //
        // unixmain.c:221 `attempt_restore:`. "We'll return here if new game
        // player_selection() renames the hero." getlock() (unixmain.c:234-239)
        // and the lock file it would replace after a rename (296-299) are not
        // modelled: the recorder clears the lock files before every segment.
        let plsel_once = false;
        for (;;) {
            const haveSaveFile = !!g.plname && restore_saved_game(g) != null;
            if (haveSaveFile) {
                chmod_savefile(false, g); /* disallow parallel restores */
                // C ref: unixmain.c:255-262. A configuration raw_printf() leaves
                // its text on the screen, so the notice is raw output too rather
                // than a top-line message. pline() also files it in the message
                // history, where tty_putmsghistory() keeps it after the restored
                // messages. mark_synch() is tty_mark_synch(), an fflush() with no
                // JS counterpart.
                if (g.ge.early_raw_messages)
                    tty_raw_print(g, 'Restoring save file...');
                else
                    await ttyPline('Restoring save file...', g);
            }
            if (haveSaveFile && await dorestore(g)) {
                // Restore succeeded. The new segment's datetime and recorder
                // state override whatever the save carried, so moveloop_preamble
                // picks up the current segment's calendar.
                g.fixedDatetime = this._datetime;
                g.recorderIsDst = this._recorderIsDst;
                g.tzOffset = this._tzOffset;

                // C ref: dorecover():926-927 reglyph_darkroom(), vision_reset().
                // Vision globals were not saved; rebuild them from the restored
                // level data.
                init_vision_globals();
                reglyph_darkroom(g);
                vision_reset();

                // C ref: dorecover():930 run_timers(), "expire all timers that
                // have gone off while away". A timer can be due at the save: a
                // corpse taken out of an ice box when about ROT_AGE turns old
                // gets a ROT_CORPSE delay of zero or less, and a fast hero can
                // save before the next nh_timeout(). program_state.restoring is
                // still REST_CURRENT_LEVEL here, so newsym() and bot() stay
                // suppressed while messages still print.
                g.program_state.restoring = REST_CURRENT_LEVEL;
                await run_timers(g, {
                    newsym,
                    message: ttyPline,
                    site: "dorecover()'s run_timers()",
                });

                // C ref: dorecover():931 program_state.restoring = 0 (before
                // docrt). Set up display for the restored game.
                g.program_state.restoring = 0;
                // C ref: dorecover() save_currentstate(), "first checkpoint
                // of the restored session" (restore.c:961-966).
                save_currentstate(g);

                // C ref: dorecover():933-940. Before docrt() erases the screen,
                // a raw configuration message waits for the player to see it.
                if (g.ge.early_raw_messages
                    && !g.program_state.beyond_savefile_load) {
                    g.ge.early_raw_messages = 0;
                    await tty_wait_synch(g);
                }
                g.program_state.beyond_savefile_load = 1;
                g.program_state.in_moveloop = 1;

                // C's command-dispatch state (gc.Cmd.key and related fields) is
                // NOT part of context_info and is NOT saved or restored. After
                // restore, gc.Cmd.key is 0 (its initial value), so the first
                // rhack(0) reads fresh input. The JS port's equivalent,
                // context.pendingCommand, IS serialized because it lives on the
                // saved context struct. Clear it so the first command dispatch
                // after restore reads from the input queue instead of re-executing
                // the command that was in progress when the game was saved.
                delete g.context.pendingCommand;

                // C ref: dorecover():944-945 docrt() + clear_nhwindow(WIN_MSG).
                // docrt() does the vision pass that restore.js's
                // vision_full_recalc = 1 requests; a separate vision_recalc(0)
                // here would draw each hallucinated monster an extra time on
                // the display RNG before docrt() redraws it.
                // docrt() only sets disp.botlx. dorecover() calls neither
                // flush_screen() nor bot() here, so the first status pass of a
                // restored game is the one welcome()'s pline() reaches through
                // flush_screen(). The count matters: every bot() toggles
                // gn.now_or_before_idx (botl.c:973-974), and a status highlight
                // compares a new percentage with the other bank's.
                await cls();
                await docrt();
                clearTtyMessageWindow(g);

                // C ref: dorecover():948 welcome(FALSE). allmain.c:863-867
                // skips "welcome back" for a restored hero whose own species
                // was genocided while polymorphed; that death is pending.
                const doomedRestore = Upolyd(g.u) && ugenocided(g);
                if (!doomedRestore) {
                    const hallucinationWelcome = welcomeHallucinationMessage(g);
                    if (hallucinationWelcome)
                        await ttyPline(hallucinationWelcome, g);
                }
                if (doomedRestore)
                    await ttyPline(
                        `You're back, but you still feel ${udeadinside(g)} inside.`,
                        g,
                    );
                else {
                    await ttyPline(welcomeBackMessage(g), g);
                    // C ref: allmain.c welcome(FALSE) 922-927: the Gehennom
                    // smoke message and the level annotation, as goto_level()
                    // gives them on arrival.
                    const { hellish_smoke_mesg } = await import('./do.js');
                    const { print_level_annotation } = await import('./dungeon.js');
                    await hellish_smoke_mesg(g);
                    await print_level_annotation(g);
                }

                // C ref: restore.c:dorecover() calls check_special_room(FALSE)
                // immediately after welcome(FALSE) on a successful restore.
                const { check_special_room } = await import('./rooms.js');
                await check_special_room(false, g);

                // C ref: unixmain.c:265 wd_message() after a successful
                // dorecover(), before the keep-save question.
                await wd_message(g);

                // C ref: unixmain.c:266-272. Debug/explore restores ask whether
                // to retain the save. VFS needs no compression operation.
                if (g.discover || g.wizard) {
                    if (await yn_function('Do you want to keep the save file?',
                        'yn', 'n', true, g) === 'n') {
                        delete_savefile(g);
                    } else {
                        chmod_savefile(true, g); /* back to readable */
                    }
                }

                // C ref: allmain.c moveloop(TRUE):589. The preamble with
                // resuming=true applies new date-dependent effects (moon phase,
                // Friday the 13th) but skips gear-equip, pickup, and seer_turn.
                await runMoveloopPreambleAtStartupBoundary(true, g);
                // allmain.c moveloop(): the one deferred option.
                await rcfile_only_this_option(g);
                return true;
            }

            // unixmain.c:281-304, under `if (!resuming)`. new game: start by
            // choosing role, race, etc; player might change the hero's name
            // while doing that, in which case we try to restore under the new
            // name and skip selection this time if that didn't succeed.
            const neednewlock = !g.plname;
            if (!g.iflags.renameinprogress || g.iflags.defer_plname
                || neednewlock) {
                if (!plsel_once)
                    await tty_player_selection(g);
                plsel_once = true;
                if (neednewlock && g.plname)
                    continue; /* goto attempt_restore */
                if (g.iflags.renameinprogress)
                    continue; /* goto attempt_restore */
            }
            break;
        }

        // C ref: unixmain.c:306-311. With no save file to restore, a panic
        // save file left by an earlier segment's panic() makes C ask whether
        // to start a new game; any other answer ends the program there.
        if (check_panic_save(g))
            await ask_about_panic_save(g);

        // phase2/extensions/API.md, "Loading", step 3: the selection is
        // final once character creation is done, and the enabled modules
        // are loaded before newgame() sets up the dungeon.
        await load_enabled_extensions(g);

        // Run game startup
        await newgame();
        // C ref: sys/unix/unixmain.c nethack_main().  This boundary must
        // precede moveloop(): an existing welcome message can force More
        // before the explore-mode notice and preamble RNG effects.
        await wd_message(g);
        // C ref: allmain.c moveloop(FALSE):589.  The preamble's messages and
        // RNG effects precede the optional tutorial query.  The wrapper turns
        // a refusal raised inside it into the boundary runSegment() below ends
        // the segment on.
        await runMoveloopPreambleAtStartupBoundary(false, g);
        await maybe_do_tutorial(g);
        // allmain.c moveloop(): the one deferred option, after the tutorial.
        await rcfile_only_this_option(g);
        return true;
    }

    _installCaptureHook() {
        const nhGame = this;
        // hack.c nh_delay_output() is where the recorder's patched tty
        // captures an intermediate frame, so js/hack.js calls this hook from
        // its port of that function.
        game._animationFrameHook = () => nhGame.animationFrame();
        game._preNhgetchHook = async () => {
            // Capture RNG slice since last capture
            const fullLog = getRngLog() || [];
            const slice = fullLog.slice(nhGame._lastRngIdx);
            nhGame._lastRngIdx = fullLog.length;

            // Capture the screen from the terminal grid. The judge decodes
            // each getScreens() string and compares it with the C session's
            // recorded screen; GameDisplay.serialize() says why this does not
            // call the frozen Terminal's serialize().
            // The judge keeps a recorded screen and its cursor only when the
            // screen is non-empty (frozen/ps_test_runner.mjs `if
            // (step.screen)`), but keeps every JS screen. The recorder saves
            // an all-blank terminal, such as the one nh_terminate() leaves
            // after a quit, as "", so a blank boundary is left out of both
            // streams here too; otherwise a blank that ends one segment would
            // shift every screen of the next.
            const disp = game?.nhDisplay;
            const screen = disp ? disp.serialize() : '';
            nhGame._rngSlices.push(slice);

            // Recorder patch 006 reads the cursor through nomux_get_cursor(),
            // which answers with its raw-print row and column once
            // tty_raw_print() has been used -- and nothing turns that back off
            // for the rest of the segment.
            if (screen) {
                nhGame._screens.push(screen);
                nhGame._cursors.push(disp ? [...nomux_get_cursor(disp), 1] : null);
            }

            // Commit animation frames accumulated since the previous
            // input boundary as belonging to this step.  Frames are
            // captured by animationFrame() into _pendingAnimFrames; we
            // snapshot and reset here so the next step starts empty.
            nhGame._animFramesByStep.push(nhGame._pendingAnimFrames);
            nhGame._pendingAnimFrames = [];
        };
    }

    getScreens() { return this._screens; }
    getCursors() { return this._cursors; }
    getRngLog() { return this._rngLogStarted ? getRngLog() : []; }
    // Per-step PRNG slices, parallel to getScreens(). Each entry is the
    // log of PRNG calls that fired since the previous capture (i.e.
    // since the previous nhgetch). Useful for tooling like the PS
    // visualizer that wants to attribute calls to individual keystrokes;
    // the judge ignores this and uses getRngLog() flat.
    getRngSlices() { return this._rngSlices; }
    // Per-step animation frames, parallel to getScreens().  Each entry
    // is the array of frames captured (via animationFrame()) between
    // the previous input boundary and this one — i.e. the intermediate
    // display states for that step's animation.  Empty inner arrays
    // for steps that didn't animate.  SUPPLEMENTAL metric — not part
    // of the official ranking; see API.md.
    getAnimationFramesByStep() { return this._animFramesByStep; }
    getUnported() { return game.unported ? [...game.unported] : []; }
    getInputExhausted() { return Boolean(this._inputExhausted); }
    getThemeroomSelections() {
        return this._themeroomSelectionCollector?.snapshot() ?? null;
    }
}

// Startup parsing allocates ga.apelist nodes and their compiled regex objects.
// C installs that list by global identity; this shallow struct copy preserves
// the same nodes and regex objects instead of rebuilding either one.
export function installParsedGa(state, parsedOptions) {
    state.ga = { ...parsedOptions.ga };
}

function createThemeroomSelectionCollector() {
    const selections = [];
    return Object.freeze({
        record(kind, id) {
            selections.push(Object.freeze({ kind, id }));
        },
        snapshot() {
            return selections.map((entry) => ({ ...entry }));
        },
    });
}

// The input codes the recorded C game read, in order, from a replay's moves:
// one per UTF-16 code unit, its charCodeAt(), as frozen/playability_runner.mjs
// queues them. The judge's held-out sessions were recorded with one byte per
// key and one input boundary per key, and scripts/record-session.mjs writes
// the same byte, keyByte(), for every key up to U+00FF; it refuses a higher
// one. tty_nhgetch() reads that byte, so 'é' (0xE9) is the key M-i, #invoke.
// A carriage return arrives as a newline, as a pty's ICRNL line discipline
// delivers it; the recorder makes the same translation.
export function recordedInputCodes(moves) {
    const codes = [];
    for (let i = 0; i < moves.length; i++) {
        const unit = moves.charCodeAt(i);
        codes.push(unit === 0x0d ? 0x0a : unit);
    }
    return codes;
}

export function segmentIterationLimit(movesLength) {
    return Math.max(
        movesLength * (MAX_COMMAND_COUNT + 1) + 1,
        1024,
    );
}

// ── Per-segment runner — the contest contract ──
//
// The judge calls runSegment() once per segment. Input is a clean replay
// descriptor with up to six fields (NO recorded answers):
//
//   { seed: number,           // PRNG seed
//     datetime: string,       // fixed datetime "YYYYMMDDHHMMSS"
//     nethackrc: string,      // game-options rc text
//     moves: string,          // raw key sequence to replay from launch
//     recorderIsDst: boolean, // recorder tm_isdst bit; the judge never
//                             //   passes it, so it defaults to
//                             //   JUDGE_RECORDER_IS_DST (true)
//     storage: object }       // Web-Storage-shaped (getItem/setItem/...)
//                             //   handle for cross-segment persistence —
//                             //   shared across all segments of a
//                             //   session. The browser passes a
//                             //   localStorage-backed view so save files
//                             //   survive page reload too.
//
// Each call returns a self-contained game whose getScreens() /
// getRngLog() / getCursors() / getAnimationFramesByStep() cover ONLY
// this segment. The harness concatenates them itself. Cross-segment
// C-side state (bones, record file, save) lives in `input.storage`.
// The optional second argument enables local diagnostics and is never part of
// a replay recipe or the judge contract. onBoundary, when supplied, receives
// the fail-closed boundary error that ended the segment; the loop below
// swallows it, so an observer has no other way to learn which unported path
// the segment reached.
//
// Two entry points share playSegment() and differ only in what an error that
// is neither a boundary refusal nor input exhaustion does:
//
// - runSegment() is the judge's. frozen/ps_test_runner.mjs discards a
//   segment's output, and every later segment's, when the call throws, so a
//   crash here ends the segment the way a refusal does: the returned game
//   keeps every screen, cursor, animation frame and RNG call captured before
//   the crash, records the error as game.segmentError, and passes it to
//   options.onError.
// - runSegmentStrict() rethrows the error. Every local test and tool uses it,
//   so a crash fails them instead of passing as a short replay;
//   scripts/run-segment-imports.test.mjs fails when a file imports the
//   judge's entry point instead.
//
// Both record and drop the same way after the segment terminates: an RNG log
// append or a key read by a chain some caller discarded (js/rng.js, "Segment
// termination"). runSegment() keeps the scores the judge computes and passes
// the violations to the reporter below; runSegmentStrict() throws after the
// segment, with the game attached as `segmentGame` for diagnosis.
//
// A js/youprop.js macro given the wrong argument differs the same way
// (js/gstate.js recordArgumentMisuse()): it throws under runSegmentStrict(),
// and under runSegment() it is recorded, with the answer recovered; the uses
// are kept as game.argumentMisuses and passed to the reporter below.
export async function runSegment(input, options = {}) {
    const nhGame = createSegmentGame(input, options);
    resetArgumentMisuses();
    const previousRecording = setArgumentMisuseRecording(true);
    try {
        await playSegment(nhGame, input, options);
    } catch (error) {
        nhGame.segmentError = {
            name: error instanceof Error ? error.name : typeof error,
            message: String(error instanceof Error ? error.message : error),
            stack: error instanceof Error ? error.stack ?? null : null,
        };
        options.onError?.(error);
        segmentErrorReporter?.(nhGame.segmentError);
    } finally {
        setArgumentMisuseRecording(previousRecording);
    }
    nhGame.terminationViolations = terminationViolations();
    if (nhGame.terminationViolations.length)
        terminationViolationReporter?.(nhGame.terminationViolations);
    nhGame.queuedOutput = queuedOutputViolations();
    if (nhGame.queuedOutput.count)
        queuedOutputReporter?.(nhGame.queuedOutput);
    nhGame.argumentMisuses = recordedArgumentMisuses();
    if (nhGame.argumentMisuses.length)
        argumentMisuseReporter?.(nhGame.argumentMisuses);
    rngSlicesReporter?.(nhGame.getRngSlices());
    return nhGame;
}

export async function runSegmentStrict(input, options = {}) {
    const nhGame = createSegmentGame(input, options);
    const previousRecording = setArgumentMisuseRecording(false);
    try {
        await playSegment(nhGame, input, options);
    } finally {
        setArgumentMisuseRecording(previousRecording);
    }
    nhGame.terminationViolations = terminationViolations();
    if (nhGame.terminationViolations.length) {
        const error = new Error('the segment terminated, then '
            + nhGame.terminationViolations
                .map(({ kind, detail }) => `${kind}: ${detail}`).join('; '));
        error.name = 'TerminationViolationError';
        error.segmentGame = nhGame;
        throw error;
    }
    // js/rng.js, "Queued output": a draw or key read while a line waited in
    // the notice queue happened before that line in this port, after it in C.
    nhGame.queuedOutput = queuedOutputViolations();
    if (nhGame.queuedOutput.count) {
        const error = new Error(`${nhGame.queuedOutput.count} random-number `
            + 'draws or key reads happened while a line was queued; first: '
            + nhGame.queuedOutput.kept
                .slice(0, 3).map(({ kind, detail }) => `${kind}: ${detail}`).join('; '));
        error.name = 'QueuedOutputError';
        error.segmentGame = nhGame;
        throw error;
    }
    return nhGame;
}

// Local scoring runs the unmodified judge in a child process, which keeps no
// returned game, so scripts/segment-error-preload.mjs registers here to
// receive each game.segmentError that runSegment() records. The judge never
// registers one.
let segmentErrorReporter = null;
export function setSegmentErrorReporter(reporter) {
    segmentErrorReporter = reporter;
}

// The same, for the termination violations runSegment() recorded in a
// segment: one call per segment that has any, with an array of
// { kind, detail }. The judge never registers one.
let terminationViolationReporter = null;
export function setTerminationViolationReporter(reporter) {
    terminationViolationReporter = reporter;
}

// The same, for the draws and key reads js/rng.js checkQueuedOutput() found
// while a line was queued: one call per segment that has any, with
// { count, kept }. The judge never registers one.
let queuedOutputReporter = null;
export function setQueuedOutputReporter(reporter) {
    queuedOutputReporter = reporter;
}

// The same, for the js/youprop.js argument uses that runSegment() recorded in
// a segment (js/gstate.js): one call per segment that has any,
// with an array of { kind, detail, count }. The judge never registers one.
let argumentMisuseReporter = null;
export function setArgumentMisuseReporter(reporter) {
    argumentMisuseReporter = reporter;
}

// The same, for the random-number calls of each input step: one call per
// segment, crashed or not, with getRngSlices(). scripts/rng-step-compare.mjs
// compares them with the recording's steps. The judge never registers one.
let rngSlicesReporter = null;
export function setRngSlicesReporter(reporter) {
    rngSlicesReporter = reporter;
}

function createSegmentGame(input, { traceThemeroomSelections = false } = {}) {
    const { seed, datetime, nethackrc, recorderIsDst, storage } = input;
    return new NethackGame({
        seed,
        datetime,
        nethackrc,
        recorderIsDst,
        storage,
        themeroomSelectionCollector: traceThemeroomSelections
            ? createThemeroomSelectionCollector()
            : null,
    });
}

async function playSegment(nhGame, input, { onBoundary = null } = {}) {
    const moves = input.moves || '';

    const display = new GameDisplay(null);
    display.onEmptyQueue = () => { throw new Error('Input queue empty - test may be missing keystrokes'); };
    nhGame._pendingDisplay = display;

    const keys = recordedInputCodes(moves);
    for (const code of keys)
        display.pushKey(code);

    let started;
    try {
        started = await nhGame.start();
    } catch (error) {
        // A recording may deliberately end at any startup input boundary.
        // nhgetch() has already captured that boundary before discovering
        // that the replay recipe has no next key.
        if (String(error?.message || '').includes('Input queue empty'))
            return;
        if (isUnportedBoundary(error)) {
            onBoundary?.(error);
            return;
        }
        throw error;
    }
    // start() returns false when the segment terminated during start-up.
    if (!started) return;

    // Drive the game loop until input is exhausted. The judge looks
    // at game.getScreens() afterwards; whatever the contestant
    // captured is what gets compared.
    // A single legal count can repeat through MAX_COMMAND_COUNT turns before
    // the next input boundary.  Keep a finite runaway guard, but size it from
    // the portable source limit rather than truncating valid counted commands.
    const maxIter = segmentIterationLimit(keys.length);
    for (let iter = 0; iter < maxIter; iter++) {
        // Once terminated, moveloop_core() would only read a raw key, and an
        // empty queue here would be misread as input exhaustion below.
        if (isTerminated()) break;
        try {
            await moveloop_core();
        } catch (e) {
            if (String(e?.message || '').includes('Input queue empty')) {
                nhGame._inputExhausted = true;
                break;
            }
            if (isUnportedBoundary(e)) {
                onBoundary?.(e);
                break;
            }
            throw e;
        }
        // C's moveloop() never returns: nh_terminate() exits the process.
        // Here nh_terminate() takes the final capture, sets gameover, and
        // moveloop_core() returns once its termination notice settles.
        if (game.program_state?.gameover) break;
    }
}
