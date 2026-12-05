// const.js — game constants imported from upstream NetHack 5.0 headers.
// Edit freely; the contest only freezes isaac64.js and terminal.js.
const MAXPCHARS = 105; // from symbols.js
// Mirrors constants from include/hack.h, include/global.h, include/rm.h
//
// Constant file DAG (must remain acyclic for initialization order):
//   gstate.js (game state singleton, no imports from this DAG)
//   terminal.js (leaf: ANSI color constants)
//   hacklib.js (leaf: string utilities)
//   const.js (this file) <- imports: terminal.js, hacklib.js, gstate.js
//   mdlib.js (build text) <- imports: const.js
//   version.js (build version) <- imports: const.js, mdlib.js, nhlua.js
//   objects.js <- imports: const.js
//   monsters.js <- imports: const.js, objects.js
//   symbols.js <- imports: const.js, monsters.js
//
// IMPORTANT: const.js imports gstate.js for the game object (used by
// u_at, OBJ_AT, etc.). This is safe because gstate.js has no imports
// from this DAG. Do NOT add imports from objects.js, monsters.js, or
// symbols.js into const.js — that would create a cycle. mdlib.js and
// version.js read the patchlevel.h constants here, so const.js must not
// import them either.

// No imports from non-constant files — const.js is a leaf in the DAG
import { game } from './gstate.js';
import { NUMMONS } from './monsters.js';
// role.c genders[], read by the you.h pronoun macro below. roles.js imports
// nothing, so this edge cannot close a cycle.
import { genders } from './roles.js';
import {
    CLR_BLACK,
    CLR_BRIGHT_BLUE,
    CLR_BRIGHT_CYAN,
    CLR_BRIGHT_MAGENTA,
    CLR_BROWN,
    CLR_CYAN,
    CLR_GRAY,
    CLR_MAGENTA,
    CLR_ORANGE,
    CLR_RED,
    CLR_WHITE,
    CLR_YELLOW,
} from './terminal.js';
import { dungeon_at } from './dungeon_table.js';
import { lcase } from './hacklib.js';

// C ref: hack.h FEATURE_NOTICE_VER() (1504-1506). The recorder ABI uses a
// 64-bit unsigned long. Cast each int before shifting, as the macro does;
// shifting a negative patch after a signed JavaScript bitwise conversion would
// produce a different value. It is here, not in js/version.js, because
// js/cfgfiles.js reads it and must not import that module: version.js reaches
// js/symbols.js through tty_message.js and display.js.
export function FEATURE_NOTICE_VER(major, minor, patch) {
    const packed = (BigInt.asUintN(64, BigInt(major)) << 24n)
        | (BigInt.asUintN(64, BigInt(minor)) << 16n)
        | (BigInt.asUintN(64, BigInt(patch)) << 8n);
    return BigInt.asUintN(64, packed);
}

// C macro: SIZE(arr) = sizeof(arr)/sizeof(arr[0]) → JS: arr.length
export function SIZE(arr) { return arr.length; }

// Version (patchlevel.h)
export const VERSION_MAJOR = 5;
export const VERSION_MINOR = 0;
export const PATCHLEVEL = 1;

// AUTO-IMPORT-BEGIN: CONST_GLOBAL_RM
// Auto-imported global/rm constants from C headers
// Sources: global.h, rm.h

// Map dimensions — cf. global.h

export const COLNO = 80;
export const ROWNO = 21;

// Level location types — cf. rm.h enum levl_typ_types
export const STONE = 0;
export const VWALL = STONE + 1;
export const HWALL = VWALL + 1;
export const TLCORNER = HWALL + 1;
export const TRCORNER = TLCORNER + 1;
export const BLCORNER = TRCORNER + 1;
export const BRCORNER = BLCORNER + 1;
export const CROSSWALL = BRCORNER + 1;
export const TUWALL = CROSSWALL + 1;
export const TDWALL = TUWALL + 1;
export const TLWALL = TDWALL + 1;
export const TRWALL = TLWALL + 1;
export const DBWALL = TRWALL + 1;
export const TREE = DBWALL + 1;
export const SDOOR = TREE + 1;
export const SCORR = SDOOR + 1;
export const POOL = SCORR + 1;
export const MOAT = POOL + 1;
export const WATER = MOAT + 1;
export const DRAWBRIDGE_UP = WATER + 1;
export const LAVAPOOL = DRAWBRIDGE_UP + 1;
export const LAVAWALL = LAVAPOOL + 1;
export const IRONBARS = LAVAWALL + 1;
export const DOOR = IRONBARS + 1;
export const CORR = DOOR + 1;
export const ROOM = CORR + 1;
export const STAIRS = ROOM + 1;
export const LADDER = STAIRS + 1;
export const FOUNTAIN = LADDER + 1;
export const THRONE = FOUNTAIN + 1;
export const SINK = THRONE + 1;
export const GRAVE = SINK + 1;
export const ALTAR = GRAVE + 1;
export const ICE = ALTAR + 1;
export const DRAWBRIDGE_DOWN = ICE + 1;
export const AIR = DRAWBRIDGE_DOWN + 1;
export const CLOUD = AIR + 1;
export const MAX_TYPE = CLOUD + 1;

// Door states — cf. rm.h
export const D_NODOOR = 0x00;
export const D_BROKEN = 0x01;
export const D_ISOPEN = 0x02;
export const D_CLOSED = 0x04;
export const D_LOCKED = 0x08;
export const D_TRAPPED = 0x10;
export const D_SECRET = 0x20;
// AUTO-IMPORT-END: CONST_GLOBAL_RM


// Direction arrays (decl.c:77-78 and decl.c's zdir[])
// Index: 0=W, 1=NW, 2=N, 3=NE, 4=E, 5=SE, 6=S, 7=SW, 8=down, 9=up
export const xdir = [-1, -1,  0,  1,  1,  1,  0, -1, 0,  0];
export const ydir = [ 0, -1, -1, -1,  0,  1,  1,  1, 0,  0];
export const zdir = [0, 0, 0, 0, 0, 0, 0, 0, 1, -1];
// decl.c dirs_ord[]: cardinals first, then diagonals. confdir() uses its
// first half for forms that cannot move diagonally.
export const dirs_ord = [0, 2, 4, 6, 1, 3, 5, 7];

// Direction constants
export const DIR_W = 0;
export const DIR_NW = DIR_W + 1;
export const DIR_N = DIR_NW + 1;
export const DIR_NE = DIR_N + 1;
export const DIR_E = DIR_NE + 1;
export const DIR_SE = DIR_E + 1;
export const DIR_S = DIR_SE + 1;
export const DIR_SW = DIR_S + 1;
// hack.h:640-652 lists DIR_DOWN before DIR_UP, which is what pairs each name
// with its zdir[] entry above: zdir[DIR_DOWN] is +1 and zdir[DIR_UP] is -1.
export const DIR_DOWN = DIR_SW + 1;
export const DIR_UP = DIR_DOWN + 1;
export const N_DIRS = 8;
export const N_DIRS_Z = 10;
export function DIR_180(dir) { return (dir + 4) % N_DIRS; }

// Encumbrance levels (hack.h)
export const UNENCUMBERED = 0;
export const SLT_ENCUMBER = UNENCUMBERED + 1;
export const MOD_ENCUMBER = SLT_ENCUMBER + 1;
export const HVY_ENCUMBER = MOD_ENCUMBER + 1;
export const EXT_ENCUMBER = HVY_ENCUMBER + 1;
export const OVERLOADED = EXT_ENCUMBER + 1;

// Alignment (align.h)
export const A_NONE = -128;
export const A_CHAOTIC = -1;
export const A_NEUTRAL = 0;
export const A_LAWFUL = 1;

// Altar mask bits (C ref: align.h:29-37, rm.h:179)
export const AM_NONE = 0x00;
export const AM_CHAOTIC = 0x01;
export const AM_NEUTRAL = 0x02;
export const AM_LAWFUL = 0x04;
export const AM_MASK = 0x07;
export const AM_SHRINE = 0x08;
export const AM_SANCTUM = 0x10;

// C ref: align.h Align2amask / Amask2align
export function Align2amask(x) {
    if (x === A_NONE) return AM_NONE;
    if (x === A_LAWFUL) return AM_LAWFUL;
    return (x + 2) & 0xff; // A_NEUTRAL(0)->2, A_CHAOTIC(-1)->1
}
export function Amask2align(x) {
    const masked = x & AM_MASK;
    if (masked === 0) return A_NONE;
    if (masked === AM_LAWFUL) return A_LAWFUL;
    return masked - 2; // 2->0 (NEUTRAL), 1->-1 (CHAOTIC)
}

// Gender. The third member of monflag.h:214 `enum mgender` is exported as
// NEUTRAL under the monflag.h heading below.
export const MALE = 0;
export const FEMALE = 1;

// PM_* role constants removed — use real C monster-table PM_* from monsters.js
// player.roleMnum stores the monster-table index (matching C's urole.mnum)
// player.roleIndex remains as the roles[] array index (0-12) for chargen/iteration

// Achievements enum (include/you.h, used by src/insight.c)
export const ACH_BELL = 1;
export const ACH_HELL = ACH_BELL + 1;
export const ACH_CNDL = ACH_HELL + 1;
export const ACH_BOOK = ACH_CNDL + 1;
export const ACH_INVK = ACH_BOOK + 1;
export const ACH_AMUL = ACH_INVK + 1;
export const ACH_ENDG = ACH_AMUL + 1;
export const ACH_ASTR = ACH_ENDG + 1;
export const ACH_UWIN = ACH_ASTR + 1;
export const ACH_MINE_PRIZE = ACH_UWIN + 1;
export const ACH_SOKO_PRIZE = ACH_MINE_PRIZE + 1;
export const ACH_MEDU = ACH_SOKO_PRIZE + 1;
export const ACH_BLND = ACH_MEDU + 1;
export const ACH_NUDE = ACH_BLND + 1;
export const ACH_MINE = ACH_NUDE + 1;
export const ACH_TOWN = ACH_MINE + 1;
export const ACH_SHOP = ACH_TOWN + 1;
export const ACH_TMPL = ACH_SHOP + 1;
export const ACH_ORCL = ACH_TMPL + 1;
export const ACH_NOVL = ACH_ORCL + 1;
export const ACH_SOKO = ACH_NOVL + 1;
export const ACH_BGRM = ACH_SOKO + 1;
export const ACH_RNK1 = ACH_BGRM + 1;
export const ACH_RNK2 = ACH_RNK1 + 1;
export const ACH_RNK3 = ACH_RNK2 + 1;
export const ACH_RNK4 = ACH_RNK3 + 1;
export const ACH_RNK5 = ACH_RNK4 + 1;
export const ACH_RNK6 = ACH_RNK5 + 1;
export const ACH_RNK7 = ACH_RNK6 + 1;
export const ACH_RNK8 = ACH_RNK7 + 1;
export const ACH_TUNE = ACH_RNK8 + 1;
export const N_ACH = ACH_TUNE + 1;

// Attributes (attrib.h)
export const A_STR = 0;
export const A_INT = A_STR + 1;
export const A_WIS = A_INT + 1;
export const A_DEX = A_WIS + 1;
export const A_CON = A_DEX + 1;
export const A_CHA = A_CON + 1;
export const NUM_ATTRS = A_CHA + 1;

// C ref: attrib.h — strength encoding helpers
export function STR18(x) { return 18 + x; }  // 18/xx
export function STR19(x) { return 100 + x; } // 19 and above

// C ref: zap.h — BZ_OFS_AD(x) = (x) - 1
export function BZ_OFS_AD(adtyp) { return adtyp - 1; }

// C ref: hack.h:1474 — BZ_VALID_ADTYP checks adtyp is in the valid buzz range
// AD_MAGM(1) through AD_SPC2(10).
export function BZ_VALID_ADTYP(adtyp) { return adtyp >= 1 && adtyp <= 10; }

// C ref: hack.h:1484 — BZ_U_BREATH(bztyp) = 20 + (bztyp), types 20..29
export function BZ_U_BREATH(bztyp) { return 20 + bztyp; }

// C ref: hack.h:1486 — BZ_M_SPELL(bztyp) = -10 - (bztyp), types -19..-10
export function BZ_M_SPELL(bztyp) { return -10 - bztyp; }

// C ref: hack.h:1488 — BZ_M_BREATH(bztyp) = -20 - (bztyp), types -29..-20
export function BZ_M_BREATH(bztyp) { return -20 - bztyp; }

// C ref: hack.h:1490 — BZ_M_WAND(bztyp) = -30 - (bztyp), types -39..-30
export function BZ_M_WAND(bztyp) { return -30 - bztyp; }

// C ref: hack.h:1477 — BZ_OFS_WAN(otyp) = abs(otyp - WAN_MAGIC_MISSILE) % 10
// WAN_MAGIC_MISSILE is imported from objects.js by callers; the constant value
// is 429 in the generated catalog.
export function BZ_OFS_WAN(otyp) { return Math.abs(otyp - 429) % 10; }

// Room types (mkroom.h)
export const OROOM = 0;
export const THEMEROOM = OROOM + 1;
export const COURT = THEMEROOM + 1;
export const SWAMP = COURT + 1;
export const VAULT = SWAMP + 1;
export const BEEHIVE = VAULT + 1;
export const MORGUE = BEEHIVE + 1;
export const BARRACKS = MORGUE + 1;
export const ZOO = BARRACKS + 1;
export const DELPHI = ZOO + 1;
export const TEMPLE = DELPHI + 1;
export const LEPREHALL = TEMPLE + 1;
export const COCKNEST = LEPREHALL + 1;
export const ANTHOLE = COCKNEST + 1;
export const SHOPBASE = ANTHOLE + 1;

// Window/UI constants (wintype.h, winprocs.h, color.h)
// Runtime fields:
// - windows.WinDesc.type / .how / .mbehavior
// - windows.putstr attr bitmask (ATR_*)
export const NHW_MESSAGE = 1;
export const NHW_STATUS = NHW_MESSAGE + 1;
export const NHW_MAP = NHW_STATUS + 1;
export const NHW_MENU = NHW_MAP + 1;
export const NHW_TEXT = NHW_MENU + 1;
export const NHW_PERMINVENT = NHW_TEXT + 1;
export const PICK_NONE = 0;
export const PICK_ONE = 1;
export const PICK_ANY = 2;
export const MENU_BEHAVE_STANDARD = 0;
export const MENU_BEHAVE_PERMINV = 1;
export const ATR_ULINE = 4;
export const ATR_BLINK = 5;
export const ATR_URGENT = 16;
export const ATR_NOHISTORY = 32;

// Name formatting article selectors and suppression flags (src/do_name.c and include/flag.h)
// Runtime fields:
// - Naming function args/locals in do_name.js (article, suppress)
// - pickup/music callers choosing article/suppress behavior for message text
export const ARTICLE_NONE = 0;
export const ARTICLE_THE = 1;
export const ARTICLE_A = 2;
export const ARTICLE_YOUR = 3;
export const SUPPRESS_IT = 0x01;
export const SUPPRESS_INVISIBLE = 0x02;
export const SUPPRESS_HALLUCINATION = 0x04;
export const SUPPRESS_SADDLE = 0x08;
export const SUPPRESS_MAPPEARANCE = 0x10;
export const SUPPRESS_NAME = 0x20;
export const AUGMENT_IT = 0x40;
export const EXACT_NAME = (SUPPRESS_IT | SUPPRESS_INVISIBLE
    | SUPPRESS_HALLUCINATION | SUPPRESS_SADDLE | SUPPRESS_MAPPEARANCE);

// Game end type constants (include/hack.h enum game_end_types; src/end.c)
// Runtime fields:
// - end.done(how) / end.really_done(how) `how` values
// - death cause checks for game-over handling
export const DIED = 0;
export const CHOKING = DIED + 1;
export const POISONING = CHOKING + 1;
export const STARVING = POISONING + 1;
export const DROWNING = STARVING + 1;
export const BURNING = DROWNING + 1;
export const DISSOLVED = BURNING + 1;
export const CRUSHING = DISSOLVED + 1;
export const STONING = CRUSHING + 1;
export const TURNED_SLIME = STONING + 1;
export const GENOCIDED = TURNED_SLIME + 1;
export const PANICKED = GENOCIDED + 1;
export const TRICKED = PANICKED + 1;
export const QUIT = TRICKED + 1;
export const ESCAPED = QUIT + 1;
export const ASCENDED = ESCAPED + 1;

// Killer name prefix selectors (include/hack.h; src/end.c killer.format)
// Runtime fields: end.killer.format and delayed killer records.
export const KILLED_BY_AN = 0;
export const KILLED_BY = 1;
export const NO_KILLER_PREFIX = 2;

// C ref: decl.c materialnm[] (90-95). Its own comment: "the order of these
// words exactly corresponds to the order of oc_material values #define'd in
// objclass.h". trap.c burnarmor() is the port's only reader, naming the
// material of the helmet it burns.
export const materialnm = Object.freeze([
    'mysterious', 'liquid', 'wax', 'organic',
    'flesh', 'paper', 'cloth', 'leather',
    'wooden', 'bone', 'dragonhide', 'iron',
    'metal', 'copper', 'silver', 'gold',
    'platinum', 'mithril', 'plastic', 'glass',
    'gemstone', 'stone',
]);

// cf. decl.c c_common_strings — frequently used string constants
export const nothing_happens = "Nothing happens.";
export const nothing_seems_to_happen = "Nothing seems to happen.";
export const thats_enough_tries = "That's enough tries!";
// A pline() format rather than a finished line: invent.c silly_thing() and
// read.c:559 both substitute the verb the command prompted with.
export const silly_thing_to = 'That is a silly thing to %s.';
export const something = "something";
export const Never_mind = "Never mind.";
// Every C site prints it through Your1(vision_clears).
export const vision_clears = "vision quickly clears.";

// Command queue type IDs and queue selectors (include/hack.h cmdq_cmdtypes/CQ_*)
// Runtime fields:
// - input cmdq node fields: node.typ/node.key/node.dir*/node.intval
// - queue selector passed to cmdq_* helpers (CQ_CANNED/CQ_REPEAT)
export const CMDQ_KEY = 0;
export const CMDQ_EXTCMD = CMDQ_KEY + 1;
export const CMDQ_DIR = CMDQ_EXTCMD + 1;
export const CMDQ_USER_INPUT = CMDQ_DIR + 1;
export const CMDQ_INT = CMDQ_USER_INPUT + 1;
export const CQ_CANNED = 0;
export const CQ_REPEAT = 1;

// Transient animation style/opcode constants (include/display.h DISP_*; src/display.c tmp_at)
// Runtime fields:
// - animation tmp_at(x, y): x opcode selector, y style/flush mode
// - temporary glyph path logic for beams/flash/tether and cleanup
export const DISP_BEAM = -1;
export const DISP_ALL = -2;
export const DISP_TETHER = -3;
export const DISP_FLASH = -4;
export const DISP_ALWAYS = -5;
export const DISP_CHANGE = -6;
export const DISP_END = -7;
export const DISP_FREEMEM = -8;
export const BACKTRACK = -1;

// Body-part selector enum (include/hack.h enum bodypart_types; src/polyself.c)
// Runtime fields:
// - body_part(partId) and mbodypart(mon, partId) selector args
// - message formatting for anatomy-dependent text
export const ARM = 0;
export const EYE = ARM + 1;
export const FACE = EYE + 1;
export const FINGER = FACE + 1;
export const FINGERTIP = FINGER + 1;
export const FOOT = FINGERTIP + 1;
export const HAND = FOOT + 1;
export const HANDED = HAND + 1;
export const HEAD = HANDED + 1;
export const LEG = HEAD + 1;
export const LIGHT_HEADED = LEG + 1;
export const NECK = LIGHT_HEADED + 1;
export const SPINE = NECK + 1;
export const TOE = SPINE + 1;
export const HAIR = TOE + 1;
export const BLOOD = HAIR + 1;
export const LUNG = BLOOD + 1;
export const NOSE = LUNG + 1;
export const STOMACH = NOSE + 1;

// RANDOM_CLASS is exported from objects.js (canonical home for _CLASS constants)

// Room fill policy enum for mkroom/mklev generation (src/mkroom.c)
// Runtime fields: room.needfill on room structs.
export const FILL_NONE = 0;
export const FILL_NORMAL = 1;


// Pet migration mode string token (src/dog.c mon_arrive)
// Runtime field: migrating monster `mon_arrive(..., with_you, ...)` argument.
export const MON_ARRIVE_WITH_YOU = 'With_you';

// Input direction maps for command parsing/running (src/cmd.c/hack.c key semantics)
// Runtime fields:
// - command handlers: direction dispatch and movement vectors
// - travel/run logic in cmd/hack/lock/kick/dokick
export const DIRECTION_KEYS = {
    h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0],
    y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1],
};
export const RUN_KEYS = {
    H: [-1, 0], J: [0, 1], K: [0, -1], L: [1, 0],
    Y: [-1, -1], U: [1, -1], B: [-1, 1], N: [1, 1],
};

// Movement/travel mode enums (src/hack.c domove()/test_move()/findtravelpath())
// Runtime fields:
// - `test_move(..., mode)` behavior selector
// - `findtravelpath(mode)` travel-path mode selector
export const DO_MOVE = 0;
export const TEST_MOVE = 1;
export const TEST_TRAV = 2;
export const TEST_TRAP = 3;
export const TRAVP_TRAVEL = 0;
export const TRAVP_GUESS = 1;
export const TRAVP_VALID = 2;

// Shared monster/pathing distance constants (include/monst.h, include/hack.h, src/dogmove.c)
// Runtime fields:
// - monster mtrack ring size and object-search radius in dog/monmove logic
export const MTSZ = 4;
export const SQSRCHRADIUS = 5;

// AUTO-IMPORT-BEGIN: CONST_ALL_HEADERS
// Auto-imported header constants (pre-symbol pass)
// Source dir: nethack-c/upstream/include
//
// Rules:
// - include object-like #define macros (not function-like) and enum constants
// - include only const-style expressions (no runtime/lowercase identifiers)
// - preserve include dependency order and in-header declaration order
// - emit only when dependencies are resolvable at this marker location
// - non-emittable blacklist count: 16

// Platform fallback constants (Ubuntu/ncurses-style defaults)
// FROM_LEFT_1ST_BUTTON_PRESSED fallback
export const LEFTBUTTON = 0x2;
// FROM_LEFT_2ND_BUTTON_PRESSED fallback
export const MIDBUTTON = 0x80;
// RIGHTMOST_BUTTON_PRESSED fallback
export const RIGHTBUTTON = 0x800;
// mouse button mask fallback
export const MOUSEMASK = (LEFTBUTTON | RIGHTBUTTON | MIDBUTTON);
// A_LEFT fallback disabled in web renderer
export const A_LEFTLINE = 0;
// A_RIGHT fallback disabled in web renderer
export const A_RIGHTLINE = 0;
// A_UNDERLINE fallback disabled in web renderer
export const A_ITALIC = 0;

// Added direct exports: 1229
// Deferred unresolved const-style macros: 40
// ===== align.h =====
export const A_COALIGNED = 1;
export const A_OPALIGNED = (-1);
export const AM_SPLEV_CO = 0x20;
export const AM_SPLEV_NONCO = 0x40;
export const AM_SPLEV_RANDOM = 0x80;
export const MSA_NONE = 0;

// ===== pcconf.h =====
export const CONFIG_FILE = "defaults.nh";
export const GUIDEBOOK_FILE = "Guidebook.txt";
export const PATHLEN = 64;
export const FILENAME = 80;
export const STKSIZ = 5 * 1024;
export const HLOCK = "NHPERM";
export const FCMASK = 0o660;
export const PORT_HELP = "msdoshlp.txt";

// ===== amiconf.h =====
export const O_BINARY = 0;
export const INTUI_NEW_LOOK = 1;
export const DEFAULT_ICON = "NetHack:default.icon";
export const CHANGE_COLOR = 1;
export const DEPTH = 6;
export const AMII_MAXCOLORS = (1 << DEPTH);
export const AMII_MUFFLED_VOLUME = 40;
export const AMII_SOFT_VOLUME = 50;
export const AMII_OKAY_VOLUME = 60;
export const AMII_LOUDER_VOLUME = 80;

// ===== monflag.h =====
// monflag.h:10-60 `enum ms_sounds`, the permonst msound field. The auto-import
// above emits object-like macros and anonymous enum members, so the named
// enums of this header arrive here by hand. MS_ANIMAL is the last animal
// noise, which is why shk.c muteshk() compares against it with `<=`.
export const MS_SILENT = 0;
export const MS_BARK = MS_SILENT + 1;
export const MS_MEW = MS_BARK + 1;
export const MS_ROAR = MS_MEW + 1;
export const MS_BELLOW = MS_ROAR + 1;
export const MS_GROWL = MS_BELLOW + 1;
export const MS_SQEEK = MS_GROWL + 1;
export const MS_SQAWK = MS_SQEEK + 1;
export const MS_CHIRP = MS_SQAWK + 1;
export const MS_HISS = MS_CHIRP + 1;
export const MS_BUZZ = MS_HISS + 1;
export const MS_GRUNT = MS_BUZZ + 1;
export const MS_NEIGH = MS_GRUNT + 1;
export const MS_MOO = MS_NEIGH + 1;
export const MS_WAIL = MS_MOO + 1;
export const MS_GURGLE = MS_WAIL + 1;
export const MS_BURBLE = MS_GURGLE + 1;
export const MS_ANIMAL = MS_BURBLE + 1;
export const MS_SHRIEK = MS_ANIMAL + 1;
export const MS_BONES = MS_SHRIEK + 1;
export const MS_LAUGH = MS_BONES + 1;
export const MS_MUMBLE = MS_LAUGH + 1;
export const MS_IMITATE = MS_MUMBLE + 1;
export const MS_WERE = MS_IMITATE + 1;
export const MS_ORC = MS_WERE + 1;
export const MS_HUMANOID = MS_ORC + 1;
export const MS_ARREST = MS_HUMANOID + 1;
export const MS_SOLDIER = MS_ARREST + 1;
export const MS_GUARD = MS_SOLDIER + 1;
export const MS_DJINNI = MS_GUARD + 1;
export const MS_NURSE = MS_DJINNI + 1;
export const MS_SEDUCE = MS_NURSE + 1;
export const MS_VAMPIRE = MS_SEDUCE + 1;
export const MS_BRIBE = MS_VAMPIRE + 1;
export const MS_CUSS = MS_BRIBE + 1;
export const MS_RIDER = MS_CUSS + 1;
export const MS_LEADER = MS_RIDER + 1;
export const MS_NEMESIS = MS_LEADER + 1;
export const MS_GUARDIAN = MS_NEMESIS + 1;
export const MS_SELL = MS_GUARDIAN + 1;
export const MS_ORACLE = MS_SELL + 1;
export const MS_PRIEST = MS_ORACLE + 1;
export const MS_SPELL = MS_PRIEST + 1;
export const MS_BOAST = MS_SPELL + 1;
export const MS_GROAN = MS_BOAST + 1;
export const NEUTRAL = (FEMALE + 1);
export const NUM_MGENDERS = (NEUTRAL + 1);
export const G_KNOWN = 0x04;
export const G_GENOD = 0x02;
export const G_EXTINCT = 0x01;
export const G_GONE = (G_GENOD | G_EXTINCT);
export const MV_KNOWS_EGG = 0x08;

// ===== prop.h =====
export const W_ART = 0x00001000;
export const W_ARTI = 0x00002000;
export const FROMFORM = 0x10000000;

// ===== attrib.h =====
export const A_MAX = (A_CHA + 1);

// ===== botl.h =====
export const BL_CHARACTERISTICS = -3;
export const BL_RESET = -2;
export const BL_FLUSH = -1;
export const BL_TITLE = 0;
export const BL_STR = (BL_TITLE + 1);
export const BL_DX = (BL_STR + 1);
export const BL_CO = (BL_DX + 1);
export const BL_IN = (BL_CO + 1);
export const BL_WI = (BL_IN + 1);
export const BL_CH = (BL_WI + 1);
export const BL_ALIGN = (BL_CH + 1);
export const BL_SCORE = (BL_ALIGN + 1);
export const BL_CAP = (BL_SCORE + 1);
export const BL_GOLD = (BL_CAP + 1);
export const BL_ENE = (BL_GOLD + 1);
export const BL_ENEMAX = (BL_ENE + 1);
export const BL_XP = (BL_ENEMAX + 1);
export const BL_AC = (BL_XP + 1);
export const BL_HD = (BL_AC + 1);
export const BL_TIME = (BL_HD + 1);
export const BL_HUNGER = (BL_TIME + 1);
export const BL_HP = (BL_HUNGER + 1);
export const BL_HPMAX = (BL_HP + 1);
export const BL_LEVELDESC = (BL_HPMAX + 1);
export const BL_EXP = (BL_LEVELDESC + 1);
export const BL_CONDITION = (BL_EXP + 1);
export const BL_WEAPON = (BL_CONDITION + 1);
export const BL_ARMOR = (BL_WEAPON + 1);
export const BL_TERRAIN = (BL_ARMOR + 1);
export const BL_VERS = (BL_TERRAIN + 1);
export const MAXBLSTATS = (BL_VERS + 1);
export const NO_LTEQGT = -1;
export const EQ_VALUE = (NO_LTEQGT + 1);
export const LT_VALUE = (EQ_VALUE + 1);
export const LE_VALUE = (LT_VALUE + 1);
export const GE_VALUE = (LE_VALUE + 1);
export const GT_VALUE = (GE_VALUE + 1);
export const TXT_VALUE = (GT_VALUE + 1);
export const CONDITION_COUNT = 30; // botl.h enum blconditions, bl_bareh..bl_holding
export const HL_UNDEF = 0x00;
export const HL_NONE = 0x01;
export const HL_BOLD = 0x02;
export const HL_DIM = 0x04;
export const HL_ITALIC = 0x08;
export const HL_ULINE = 0x10;
export const HL_BLINK = 0x20;
export const HL_INVERSE = 0x40;
export const MAXCO = 200;
export const BOTL_NSIZ = 16;
export const BL_MASK_BAREH = 0x00000001;
export const BL_MASK_BLIND = 0x00000002;
export const BL_MASK_BUSY = 0x00000004;
export const BL_MASK_CONF = 0x00000008;
export const BL_MASK_DEAF = 0x00000010;
export const BL_MASK_ELF_IRON = 0x00000020;
export const BL_MASK_FLY = 0x00000040;
export const BL_MASK_FOODPOIS = 0x00000080;
export const BL_MASK_GLOWHANDS = 0x00000100;
export const BL_MASK_GRAB = 0x00000200;
export const BL_MASK_HALLU = 0x00000400;
export const BL_MASK_HELD = 0x00000800;
export const BL_MASK_ICY = 0x00001000;
export const BL_MASK_INLAVA = 0x00002000;
export const BL_MASK_LEV = 0x00004000;
export const BL_MASK_PARLYZ = 0x00008000;
export const BL_MASK_RIDE = 0x00010000;
export const BL_MASK_SLEEPING = 0x00020000;
export const BL_MASK_SLIME = 0x00040000;
export const BL_MASK_SLIPPERY = 0x00080000;
export const BL_MASK_STONE = 0x00100000;
export const BL_MASK_STRNGL = 0x00200000;
export const BL_MASK_STUN = 0x00400000;
export const BL_MASK_SUBMERGED = 0x00800000;
export const BL_MASK_TERMILL = 0x01000000;
export const BL_MASK_TETHERED = 0x02000000;
export const BL_MASK_TRAPPED = 0x04000000;
export const BL_MASK_UNCONSC = 0x08000000;
export const BL_MASK_WOUNDEDL = 0x10000000;
export const BL_MASK_HOLDING = 0x20000000;
export const BL_MASK_BITS = 30;
export const BEFORE = 0;
export const NOW = 1;
export const BL_HILITE_NONE = -1;
export const BL_HILITE_BOLD = -2;
export const BL_HILITE_DIM = -3;
export const BL_HILITE_ITALIC = -4;
export const BL_HILITE_ULINE = -5;
export const BL_HILITE_BLINK = -6;
export const BL_HILITE_INVERSE = -7;
export const BL_TH_NONE = 0;
export const BL_TH_VAL_PERCENTAGE = 100;
export const BL_TH_VAL_ABSOLUTE = BL_TH_VAL_PERCENTAGE + 1;
export const BL_TH_UPDOWN = BL_TH_VAL_ABSOLUTE + 1;
export const BL_TH_CONDITION = BL_TH_UPDOWN + 1;
export const BL_TH_TEXTMATCH = BL_TH_CONDITION + 1;
export const BL_TH_ALWAYS_HILITE = BL_TH_TEXTMATCH + 1;
export const BL_TH_CRITICALHP = BL_TH_ALWAYS_HILITE + 1;
export const MAXVALWIDTH = 80;

// ===== color.h =====
export const NH_BASIC_COLOR = 0x1000000;
export const NH_ALTPALETTE = 0x2000000;

// ===== patchlevel.h =====
export const EDITLEVEL = 0;
export const NH_STATUS_RELEASED = 0;
export const NH_STATUS_WIP = 1;
export const NH_STATUS_BETA = 2;
export const NH_STATUS_POSTRELEASE = 3;
export const NH_DEVEL_STATUS = NH_STATUS_WIP;
export const COPYRIGHT_BANNER_A = "NetHack, Copyright 1985-2026";
export const COPYRIGHT_BANNER_B = "         By Stichting Mathematisch Centrum and M. Stephenson.";
export const COPYRIGHT_BANNER_D = "         See license for details.";

// ===== tradstdc.h =====
export const NH_C = 202300;
export const NH_PRAGMA_MESSAGE = 1;

// ===== vmsconf.h =====
export const O_RDONLY = 0;
export const O_WRONLY = 1;
export const O_RDWR = 2;
export const O_CREAT = 0x200;
export const O_TRUNC = 0x400;

// ===== unixconf.h =====
export const AMS_MAILBOX = "/Mailbox";
export const DEF_MAILREADER = "/usr/bin/mail";
export const MAILCKFREQ = 50;
export const SERVER_ADMIN_MSG_CKFREQ = 25;

// ===== windconf.h =====
export const OPTIONS_USED = "options";
export const OPTIONS_FILE = OPTIONS_USED;
export const CONFIG_TEMPLATE = "nethackrc.template";
export const SYSCF_TEMPLATE = "sysconf.template";
export const SYMBOLS_TEMPLATE = "symbols.template";
export const INTERJECT_PANIC = 0;
export const INTERJECTION_TYPES = (INTERJECT_PANIC + 1);
export const MAX_LAN_USERNAME = 20;

// ===== fnamesiz.h =====
export const LOCKNAMEINIT = "1lock";
export const BONESINIT = "bonesnn.xxx.le";
export const INDEXT = ".xxxxxx";
export const SAVEX = "save/99999.e";
export const SAVE_EXTENSION = "";

// ===== global.h =====
export const HELP = "help";
export const SHELP = "hh";
export const KEYHELP = "keyhelp";
export const DEBUGHELP = "wizhelp";
export const RUMORFILE = "rumors";
export const ORACLEFILE = "oracles";
export const DATAFILE = "data";
export const CMDHELPFILE = "cmdhelp";
export const HISTORY = "history";
export const LICENSE = "license";
export const OPTIONFILE = "opthelp";
export const OPTMENUHELP = "optmenu";
export const USAGEHELP = "usagehlp";
export const SYMBOLS = "symbols";
export const EPITAPHFILE = "epitaph";
export const ENGRAVEFILE = "engrave";
export const BOGUSMONFILE = "bogusmon";
export const TRIBUTEFILE = "tribute";
export const LEV_EXT = ".lua";
export const MD_PAD_RUMORS = 60;
export const MD_PAD_BOGONS = 20;
export const TRUE = (1);
export const FALSE = (0);
export const BOOL_RANDOM = (-1);
export const LARGEST_INT = 32767;
export const PORT_ID = "Amiga";
export const PORT_SUB_ID = "djgpp";
export const EXIT_SUCCESS = 0;
export const EXIT_FAILURE = 1;
export const MAX_SUBROOMS = 24;
export const DOORINC = 20;
export const BUFSZ = 256;
export const QBUFSZ = 128;
export const TBUFSZ = 300;
export const COLBUFSZ = BUFSZ;
export const PL_NSIZ = 32;
export const PL_CSIZ = 32;
export const PL_FSIZ = 32;
export const PL_PSIZ = 63;
export const PL_NSIZ_PLUS = (PL_NSIZ + 4 * (1 + 3) + 1);
export const MAXSTAIRS = 1;
export const ALIGNWEIGHT = 4;
export const MAXULEV = 30;
export const MHPMAX = 500;
export const MAX_MSG_HISTORY = 128;
export const LL_NONE = 0x0000;
export const LL_WISH = 0x0001;
export const LL_ACHIEVE = 0x0002;
export const LL_UMONST = 0x0004;
export const LL_DIVINEGIFT = 0x0008;
export const LL_LIFESAVE = 0x0010;
export const LL_CONDUCT = 0x0020;
export const LL_ARTIFACT = 0x0040;
export const LL_GENOCIDE = 0x0080;
export const LL_KILLEDPET = 0x0100;
export const LL_ALIGNMENT = 0x0200;
export const LL_DUMP_ASC = 0x0400;
export const LL_DUMP_ALL = 0x0800;
export const LL_MINORAC = 0x1000;
export const LL_SPOILER = 0x2000;
export const LL_DUMP = 0x4000;
export const LL_DEBUG = 0x8000;
export const NHL_SB_STEPSIZE = 1000;
export const NHL_SB_SAFE = 0x80000000;
export const NHL_SB_VERSION = 0x40000000;
export const NHL_SB_DEBUGGING = 0x08000000;
export const NHL_SB_STRING = 0x00000001;
export const NHL_SB_TABLE = 0x00000002;
export const NHL_SB_COROUTINE = 0x00000004;
export const NHL_SB_MATH = 0x00000008;
export const NHL_SB_UTF8 = 0x00000010;
export const NHL_SB_IO = 0x00000020;
export const NHL_SB_OS = 0x00000040;
export const NHL_SB_BASEMASK = 0x00000f80;
export const NHL_SB_BASE_BASE = 0x00000080;
export const NHL_SB_BASE_ERROR = 0x00000100;
export const NHL_SB_BASE_META = 0x00000200;
export const NHL_SB_BASE_GC = 0x00000400;
export const NHL_SB_BASE_UNSAFE = 0x00000800;
export const NHL_SB_DBMASK = 0x00003000;
export const NHL_SB_DB_DB = 0x00001000;
export const NHL_SB_DB_SAFE = 0x00002000;
export const NHL_SB_OSMASK = 0x0000c000;
export const NHL_SB_OS_TIME = 0x00004000;
export const NHL_SB_OS_FILES = 0x00008000;
export const NHL_SB_ALL = 0x0000ffff;
export const NHL_SBRV_DENY = 1;
export const NHL_SBRV_ACCEPT = 2;
export const NHL_SBRV_FAIL = 3;
export const SFCTOOL_BIT = (1 << 30);

// ===== config.h =====
export const DEFAULT_WINDOW_SYS = "mac";
export const GDBPATH = "/usr/bin/gdb";
export const GREPPATH = "/bin/grep";
export const XLOGFILE = "xlogfile";
export const NEWS = "news";
export const PANICLOG = "paniclog";
export const PERSMAX = 3;
export const POINTSMIN = 1;
export const ENTRYMAX = 100;
export const PERS_IS_UID = 1;
export const COMPRESS = "/usr/bin/compress";
export const COMPRESS_EXTENSION = ".Z";
export const LIVELOGFILE = "livelog";
export const DUMPLOG_MSG_COUNT = 50;

// ===== context.h =====
export const TIP_ENHANCE = 0;
export const TIP_SWIM = (TIP_ENHANCE + 1);
export const TIP_UNTRAP_MON = (TIP_SWIM + 1);
export const TIP_GETPOS = (TIP_UNTRAP_MON + 1);
export const NUM_TIPS = (TIP_GETPOS + 1);
export const CONTEXTVERBSZ = 30;

// ===== date.h =====
export const IGNORED_FEATURES = 0x40080000;

// ===== decl.h =====
export const DOMOVE_WALK = 0x00000001;
export const DOMOVE_RUSH = 0x00000002;

// ===== dgn_file.h =====
export const TBR_STAIR = 0;
export const TBR_NO_UP = 1;
export const TBR_NO_DOWN = 2;
export const TBR_PORTAL = 3;
export const TOWN = 0x01;
export const HELLISH = 0x02;
export const MAZELIKE = 0x04;
export const ROGUELIKE = 0x08;
export const UNCONNECTED = 0x10;
export const D_ALIGN_NONE = 0;
export const D_ALIGN_CHAOTIC = (AM_CHAOTIC << 4);
export const D_ALIGN_NEUTRAL = (AM_NEUTRAL << 4);
export const D_ALIGN_LAWFUL = (AM_LAWFUL << 4);
export const D_ALIGN_MASK = 0x70;
export const LEV_LIMIT = 50;
export const BRANCH_LIMIT = 32;

// ===== vision.h =====
export const LS_NONE = 0;
export const LS_OBJECT = 1;
export const LS_MONSTER = 2;
export const COULD_SEE = 0x1;
export const IN_SIGHT = 0x2;
export const TEMP_LIT = 0x4;
export const MAX_RADIUS = 15;
export const MONSEEN_NORMAL = 0x0001;
export const MONSEEN_SEEINVIS = 0x0002;
export const MONSEEN_INFRAVIS = 0x0004;
export const MONSEEN_TELEPAT = 0x0008;
export const MONSEEN_XRAYVIS = 0x0010;
export const MONSEEN_DETECT = 0x0020;
export const MONSEEN_WARNMON = 0x0040;

// ===== dlb.h =====
export const MAX_DLB_FILENAME = 256;
export const DLBBASENAME = "nhdat";
export const SEEK_SET = 0;
export const SEEK_CUR = 1;
export const SEEK_END = 2;
export const RDTMODE = "r";
export const WRTMODE = "w+b";
export const RDBMODE = "rb";
export const WRBMODE = "w+b";

// ===== dungeon.h =====
export const LR_DOWNSTAIR = 0;
export const LR_UPSTAIR = (LR_DOWNSTAIR + 1);
export const LR_PORTAL = (LR_UPSTAIR + 1);
export const LR_BRANCH = (LR_PORTAL + 1);
export const LR_TELE = (LR_BRANCH + 1);
export const LR_UPTELE = (LR_TELE + 1);
export const LR_DOWNTELE = (LR_UPTELE + 1);
export const LR_MONGEN = (LR_DOWNTELE + 1);
export const BR_STAIR = 0;
export const BR_NO_END1 = 1;
export const BR_NO_END2 = 2;
export const BR_PORTAL = 3;
export const MIGR_NOWHERE = (-1);
export const MIGR_RANDOM = 0;
export const MIGR_APPROX_XY = MIGR_RANDOM + 1;
export const MIGR_EXACT_XY = MIGR_APPROX_XY + 1;
export const MIGR_STAIRS_UP = MIGR_EXACT_XY + 1;
export const MIGR_STAIRS_DOWN = MIGR_STAIRS_UP + 1;
export const MIGR_LADDER_UP = MIGR_STAIRS_DOWN + 1;
export const MIGR_LADDER_DOWN = MIGR_LADDER_UP + 1;
export const MIGR_SSTAIRS = MIGR_LADDER_DOWN + 1;
export const MIGR_PORTAL = MIGR_SSTAIRS + 1;
export const MIGR_WITH_HERO = MIGR_PORTAL + 1;
export const MIGR_NOBREAK = 1024;
export const MIGR_NOSCATTER = 2048;
export const MIGR_TO_SPECIES = 4096;
export const MIGR_LEFTOVERS = 8192;
export const VISITED = 0x01;
export const LFILE_EXISTS = 0x04;

// ===== engrave.h =====
export const DUST = 1;
export const ENGRAVE = DUST + 1;
export const BURN = ENGRAVE + 1;
export const MARK = BURN + 1;
export const ENGR_BLOOD = MARK + 1;
export const HEADSTONE = ENGR_BLOOD + 1;
export const N_ENGRAVE = 6;

// ===== flag.h =====
export const GFILTER_NONE = 0;
export const GFILTER_VIEW = (GFILTER_NONE + 1);
export const GFILTER_AREA = (GFILTER_VIEW + 1);
export const NUM_GFILTER = (GFILTER_AREA + 1);
export const WC_COUNT = 4; // flag.h enum windowcolors_windows
// flag.h enum debug_fuzzer_states, the values of iflags.debug_fuzzer
export const FUZZER_OFF = 0;
export const FUZZER_IMPOSSIBLE_PANIC = (FUZZER_OFF + 1);
export const FUZZER_IMPOSSIBLE_CONTINUE = (FUZZER_IMPOSSIBLE_PANIC + 1);
export const PLNMSG_UNKNOWN = 0;
export const PLNMSG_ONE_ITEM_HERE = (PLNMSG_UNKNOWN + 1);
export const PLNMSG_TOWER_OF_FLAME = (PLNMSG_ONE_ITEM_HERE + 1);
export const PLNMSG_CAUGHT_IN_EXPLOSION = (PLNMSG_TOWER_OF_FLAME + 1);
export const PLNMSG_ENVELOPED_IN_GAS = (PLNMSG_CAUGHT_IN_EXPLOSION + 1);
export const PLNMSG_OBJ_GLOWS = (PLNMSG_ENVELOPED_IN_GAS + 1);
export const PLNMSG_OBJNAM_ONLY = (PLNMSG_OBJ_GLOWS + 1);
export const PLNMSG_OK_DONT_DIE = (PLNMSG_OBJNAM_ONLY + 1);
export const PLNMSG_BACK_ON_GROUND = (PLNMSG_OK_DONT_DIE + 1);
export const PLNMSG_GROWL = (PLNMSG_BACK_ON_GROUND + 1);
export const PLNMSG_HIDE_UNDER = (PLNMSG_GROWL + 1);
export const PLNMSG_MON_TAKES_OFF_ITEM = (PLNMSG_HIDE_UNDER + 1);
// include/flag.h's final enum member used when last_msg is deliberately
// cleared before a source call that may emit an intervening message.
export const PLNMSG_enum = (PLNMSG_MON_TAKES_OFF_ITEM + 1);
export const RUN_TPORT = 0;
export const RUN_LEAP = (RUN_TPORT + 1);
export const RUN_STEP = (RUN_LEAP + 1);
export const RUN_CRAWL = (RUN_STEP + 1);
export const GLOC_MONS = 0;
export const GLOC_OBJS = (GLOC_MONS + 1);
export const GLOC_DOOR = (GLOC_OBJS + 1);
export const GLOC_EXPLORE = (GLOC_DOOR + 1);
export const GLOC_INTERESTING = (GLOC_EXPLORE + 1);
export const GLOC_VALID = (GLOC_INTERESTING + 1);
export const NUM_GLOCS = (GLOC_VALID + 1);
export const AUTOUNLOCK_UNTRAP = 1;
export const AUTOUNLOCK_APPLY_KEY = 2;
export const AUTOUNLOCK_KICK = 4;
export const AUTOUNLOCK_FORCE = 8;
export const NEW_MOON = 0;
export const FULL_MOON = 4;
export const PARANOID_CONFIRM = 0x0001;
export const PARANOID_QUIT = 0x0002;
export const PARANOID_DIE = 0x0004;
export const PARANOID_BONES = 0x0008;
export const PARANOID_HIT = 0x0010;
export const PARANOID_PRAY = 0x0020;
export const PARANOID_REMOVE = 0x0040;
export const PARANOID_BREAKWAND = 0x0080;
export const PARANOID_WERECHANGE = 0x0100;
export const PARANOID_EATING = 0x0200;
export const PARANOID_SWIM = 0x0400;
export const PARANOID_TRAP = 0x0800;
export const PARANOID_AUTOALL = 0x1000;
export const VI_NUMBER = 1;
export const VI_NAME = 2;
export const VI_BRANCH = 4;
export const NUM_DISCLOSURE_OPTIONS = 6;
export const DISCLOSE_PROMPT_DEFAULT_YES = 'y';
export const DISCLOSE_PROMPT_DEFAULT_NO = 'n';
export const DISCLOSE_PROMPT_DEFAULT_SPECIAL = '?';
export const DISCLOSE_YES_WITHOUT_PROMPT = '+';
export const DISCLOSE_NO_WITHOUT_PROMPT = '-';
export const DISCLOSE_SPECIAL_WITHOUT_PROMPT = '#';
export const GPCOORDS_NONE = 'n';
export const GPCOORDS_MAP = 'm';
export const GPCOORDS_COMPASS = 'c';
export const GPCOORDS_COMFULL = 'f';
export const GPCOORDS_SCREEN = 's';
export const TER_MAP = 0x01;
export const TER_TRP = 0x02;
export const TER_OBJ = 0x04;
export const TER_MON = 0x08;
export const TER_FULL = 0x10;
export const TER_DETECT = 0x20;
export const MAX_ALTKEYHANDLING = 25;

// ===== func_tab.h =====
export const IFBURIED = 0x0001;
export const AUTOCOMPLETE = 0x0002;
export const WIZMODECMD = 0x0004;
export const GENERALCMD = 0x0008;
export const CMD_NOT_AVAILABLE = 0x0010;
export const NOFUZZERCMD = 0x0020;
export const INTERNALCMD = 0x0040;
export const CMD_M_PREFIX = 0x0080;
export const PREFIXCMD = 0x0200;
export const MOVEMENTCMD = 0x0400;
export const MOUSECMD = 0x0800;
export const CMD_INSANE = 0x1000;
export const AUTOCOMP_ADJ = 0x2000;
export const CMD_PARAM = 0x4000;
export const ECM_NOFLAGS = 0;
export const ECM_IGNOREAC = 0x01;
export const ECM_EXACTMATCH = 0x02;
export const ECM_NO1CHARCMD = 0x04;

// ===== weight.h =====
export const WT_ETHEREAL = 0;
export const WT_SPLASH_THRESHOLD = 9;
export const WT_WEIGHTCAP_STRCON = 25;
export const WT_WEIGHTCAP_SPARE = 50;
export const WT_JELLY = 50;
export const WT_WOUNDEDLEG_REDUCT = 100;
export const WT_TO_DMG = 100;
export const WT_IRON_BALL_INCR = 160;
export const WT_IRON_BALL_BASE = 480;
export const WT_NOISY_INV = 500;
export const WT_NYMPH = 600;
export const WT_TOOMUCH_DIAGONAL = 600;
export const WT_ELF = 800;
export const WT_SQUEEZABLE_INV = 850;
export const MAX_CARR_CAP = 1000;
export const WT_HUMAN = 1450;
export const WT_BABY_DRAGON = 1500;
export const WT_DRAGON = 4500;

// ===== wintype.h =====
export const ANY_VOID = 1;
export const ANY_OBJ = (ANY_VOID + 1);
export const ANY_MONST = (ANY_OBJ + 1);
export const ANY_INT = (ANY_MONST + 1);
export const ANY_CHAR = (ANY_INT + 1);
export const ANY_UCHAR = (ANY_CHAR + 1);
export const ANY_SCHAR = (ANY_UCHAR + 1);
export const ANY_UINT = (ANY_SCHAR + 1);
export const ANY_LONG = (ANY_UINT + 1);
export const ANY_ULONG = (ANY_LONG + 1);
export const ANY_IPTR = (ANY_ULONG + 1);
export const ANY_UPTR = (ANY_IPTR + 1);
export const ANY_LPTR = (ANY_UPTR + 1);
export const ANY_ULPTR = (ANY_LPTR + 1);
export const ANY_STR = (ANY_ULPTR + 1);
export const ANY_NFUNC = (ANY_STR + 1);
export const ANY_MASK32 = (ANY_NFUNC + 1);
export const NHW_LAST_TYPE = NHW_PERMINVENT;
export const ATR_DIM = 2;
export const ATR_ITALIC = 3;
// wintype.h enum inv_mode_bits and enum inv_modes.  Values 5 and 6 need
// TTY_PERM_INVENT; this build does not expose those two modes.
export const INV_NORMAL = 1;
export const INV_SHOW_GOLD = 2;
export const INV_SPARSE = 4;
export const INV_IN_USE = 8;
export const INVOPT_NONE = 0;
export const INVOPT_ON = INV_NORMAL;
export const INVOPT_FULL = INV_SHOW_GOLD;
export const INVOPT_ON_GRID = INV_NORMAL | INV_SPARSE;
export const INVOPT_FULL_GRID = INV_SHOW_GOLD | INV_SPARSE;
export const INVOPT_IN_USE = INV_IN_USE;
export const CLICK_1 = 1;
export const CLICK_2 = 2;
export const NUM_MOUSE_BUTTONS = 2;
export const WIN_ERR = (-1);
export const MENU_FIRST_PAGE = '^';
export const MENU_LAST_PAGE = '|';
export const MENU_NEXT_PAGE = '>';
export const MENU_PREVIOUS_PAGE = '<';
export const MENU_SELECT_ALL = '.';
export const MENU_UNSELECT_ALL = '-';
export const MENU_INVERT_ALL = '@';
export const MENU_SELECT_PAGE = ',';
export const MENU_UNSELECT_PAGE = '\\';
export const MENU_INVERT_PAGE = '~';
export const MENU_SEARCH = ':';
export const MENU_ITEMFLAGS_NONE = 0x0000000;
export const MENU_ITEMFLAGS_SELECTED = 0x0000001;
export const MENU_ITEMFLAGS_SKIPINVERT = 0x0000002;
export const MENU_ITEMFLAGS_SKIPMENUCOLORS = 0x0000004;

// ===== sym.h =====
export const H_UNK = 0;
export const H_IBM = H_UNK + 1;
export const H_DEC = H_IBM + 1;
export const H_CURS = H_DEC + 1;
export const H_MAC = H_CURS + 1;
export const H_UTF8 = H_MAC + 1;
export const PRIMARYSET = 0;
export const ROGUESET = 1;
export const NUM_GRAPHICS = (ROGUESET + 1);
export const UNICODESET = NUM_GRAPHICS;
export const DEFAULT_GRAPHICS = 0;

// ===== trap.h =====
export const TRAP_NOT_IMMUNE = 0;
export const TRAP_CLEARLY_IMMUNE = 1;
export const TRAP_HIDDEN_IMMUNE = 2;
export const ANIMATE_NORMAL = 0;
export const ANIMATE_SHATTER = 1;
export const ANIMATE_SPELL = 2;
export const AS_OK = 0;
export const AS_NO_MON = 1;
export const AS_MON_IS_UNIQUE = 2;

// ===== mkroom.h =====
export const ARMORSHOP = 15;
export const SCROLLSHOP = ARMORSHOP + 1;
export const POTIONSHOP = SCROLLSHOP + 1;
export const WEAPONSHOP = POTIONSHOP + 1;
export const FOODSHOP = WEAPONSHOP + 1;
export const RINGSHOP = FOODSHOP + 1;
export const WANDSHOP = RINGSHOP + 1;
export const TOOLSHOP = WANDSHOP + 1;
export const BOOKSHOP = TOOLSHOP + 1;
export const FODDERSHOP = BOOKSHOP + 1;
export const CANDLESHOP = FODDERSHOP + 1;
export const D_SCATTER = 0;
export const D_SHOP = 1;
export const D_TEMPLE = 2;
export const MAXRTYPE = (CANDLESHOP);
export const UNIQUESHOP = (CANDLESHOP);
export const ANY_TYPE = (-1);
export const ANY_SHOP = (-2);
export const NO_ROOM = 0;
export const SHARED = 1;
export const SHARED_PLUS = 2;
export const FILL_LVFLAGS = 2;

// ===== obj.h =====
export const SPE_LIM = 99;
export const OBJ_FREE = 0;
export const OBJ_FLOOR = OBJ_FREE + 1;
export const OBJ_CONTAINED = OBJ_FLOOR + 1;
export const OBJ_INVENT = OBJ_CONTAINED + 1;
export const OBJ_MINVENT = OBJ_INVENT + 1;
export const OBJ_MIGRATING = OBJ_MINVENT + 1;
export const OBJ_BURIED = OBJ_MIGRATING + 1;
export const OBJ_ONBILL = OBJ_BURIED + 1;
export const OBJ_LUAFREE = OBJ_ONBILL + 1;
export const OBJ_DELETED = OBJ_LUAFREE + 1;
export const NOBJ_STATES = OBJ_DELETED + 1;
export const MAX_ERODE = 3;
export const MAX_EGG_HATCH_TIME = 200;
export const MAX_OIL_IN_FLASK = 400;
export const CONTAINED_TOO = 0x1;
export const BURIED_TOO = 0x2;
export const ERODE_NONE = -1;
export const POTHIT_HERO_BASH = 0;
export const POTHIT_HERO_THROW = POTHIT_HERO_BASH + 1;
export const POTHIT_MONST_THROW = POTHIT_HERO_THROW + 1;
export const POTHIT_OTHER_THROW = POTHIT_MONST_THROW + 1;
export const LOST_NONE = 0;
export const LOST_THROWN = 1;
export const LOST_DROPPED = 2;
export const LOST_STOLEN = 3;
export const LOSTOVERRIDEMASK = 0x3;
export const LOST_EXPLODING = 4;
export const NAMED_PLAIN = 0;
export const NAMED_KEEP = 1;

// ===== quest.h =====
export const MIN_QUEST_ALIGN = 20;
export const MIN_QUEST_LEVEL = 14;

// ===== region.h =====
export const REG_HERO_INSIDE = 0x01;
export const REG_NOT_HEROS = 0x02;
export const MONST_INC = 5;

// ===== rm.h =====
export const T_LOOTED = 1;
export const TREE_LOOTED = 1;
export const TREE_SWARM = 2;
export const F_LOOTED = 1;
export const F_WARNED = 2;
export const D_WARNED = 16;
export const S_LPUDDING = 1;
export const S_LDWASHER = 2;
export const S_LRING = 4;
export const W_NONDIGGABLE = 0x08;
export const W_NONPASSWALL = 0x10;
export const LA_UP = 1;
export const LA_DOWN = 2;
export const ICED_POOL = 8;
export const ICED_MOAT = 16;
export const SET_LIT_RANDOM = -1;
export const SET_LIT_NOCHANGE = -2;
export const WM_W_LEFT = 1;
export const WM_W_RIGHT = 2;
export const WM_W_TOP = WM_W_LEFT;
export const WM_W_BOTTOM = WM_W_RIGHT;
export const WM_T_LONG = 1;
export const WM_T_BL = 2;
export const WM_T_BR = 3;
export const WM_X_TL = 1;
export const WM_X_TR = WM_X_TL + 1;
export const WM_X_BL = WM_X_TR + 1;
export const WM_X_BR = WM_X_BL + 1;
export const WM_X_TLBR = WM_X_BR + 1;
export const WM_X_BLTR = WM_X_TLBR + 1;
export const SVALL = (0xFF);

// ===== sndprocs.h =====
export const SOUND_TRIGGER_USERSOUNDS = 0x0001;
export const SOUND_TRIGGER_HEROMUSIC = 0x0002;
export const SOUND_TRIGGER_ACHIEVEMENTS = 0x0004;
export const SOUND_TRIGGER_SOUNDEFFECTS = 0x0008;
export const SOUND_TRIGGER_AMBIENCE = 0x0010;
export const SOUND_TRIGGER_VERBAL = 0x0020;
export const sff_default = 0;
export const sff_base_only = 1;
export const sff_havedir_append_rest = 2;
export const sff_baseknown_add_rest = 3;
export const voice_nothing_special = 0;
export const voice_audioassistant = 0x0001;
export const voice_talking_artifact = 0x0002;
export const voice_deity = 0x0004;
export const voice_oracle = 0x0008;
export const voice_throne = 0x0010;
export const voice_death = 0x0020;

// ===== spell.h =====
export const NO_SPELL = 0;
export const UNKNOWN_SPELL = (-1);
export const MAX_SPELL_STUDY = 3;
export const ALL_MAP = 0x1;
export const ALL_SPELLS = 0x2;

// ===== timeout.h =====
export const TIMER_NONE = 0;
export const TIMER_LEVEL = TIMER_NONE + 1;
export const TIMER_GLOBAL = TIMER_LEVEL + 1;
export const TIMER_OBJECT = TIMER_GLOBAL + 1;
export const TIMER_MONSTER = TIMER_OBJECT + 1;
export const NUM_TIMER_KINDS = (TIMER_MONSTER + 1);
export const ROT_ORGANIC = 0;
export const ROT_CORPSE = (ROT_ORGANIC + 1);
export const REVIVE_MON = (ROT_CORPSE + 1);
export const ZOMBIFY_MON = (REVIVE_MON + 1);
export const BURN_OBJECT = (ZOMBIFY_MON + 1);
export const HATCH_EGG = (BURN_OBJECT + 1);
export const FIG_TRANSFORM = (HATCH_EGG + 1);
export const SHRINK_GLOB = (FIG_TRANSFORM + 1);
export const MELT_ICE_AWAY = (SHRINK_GLOB + 1);
export const RANGE_LEVEL = 0;
export const RANGE_GLOBAL = 1;

// ===== winprocs.h =====
export const WC_COLOR = 0x00000001;
export const WC_HILITE_PET = 0x00000002;
export const WC_ASCII_MAP = 0x00000004;
export const WC_TILED_MAP = 0x00000008;
export const WC_PRELOAD_TILES = 0x00000010;
export const WC_TILE_WIDTH = 0x00000020;
export const WC_TILE_HEIGHT = 0x00000040;
export const WC_TILE_FILE = 0x00000080;
export const WC_INVERSE = 0x00000100;
export const WC_ALIGN_MESSAGE = 0x00000200;
export const WC_ALIGN_STATUS = 0x00000400;
export const WC_VARY_MSGCOUNT = 0x00000800;
export const WC_FONT_MAP = 0x00001000;
export const WC_FONT_MESSAGE = 0x00002000;
export const WC_FONT_STATUS = 0x00004000;
export const WC_FONT_MENU = 0x00008000;
export const WC_FONT_TEXT = 0x00010000;
export const WC_FONTSIZ_MAP = 0x00020000;
export const WC_FONTSIZ_MESSAGE = 0x040000;
export const WC_FONTSIZ_STATUS = 0x0080000;
export const WC_FONTSIZ_MENU = 0x00100000;
export const WC_FONTSIZ_TEXT = 0x00200000;
export const WC_SCROLL_MARGIN = 0x00400000;
export const WC_SPLASH_SCREEN = 0x00800000;
export const WC_POPUP_DIALOG = 0x01000000;
export const WC_SCROLL_AMOUNT = 0x02000000;
export const WC_EIGHT_BIT_IN = 0x04000000;
export const WC_PERM_INVENT = 0x08000000;
export const WC_MAP_MODE = 0x10000000;
export const WC_WINDOWCOLORS = 0x20000000;
export const WC_PLAYER_SELECTION = 0x40000000;
export const WC_MOUSE_SUPPORT = 0x80000000;
export const WC2_FULLSCREEN = 0x0001;
export const WC2_SOFTKEYBOARD = 0x0002;
export const WC2_WRAPTEXT = 0x0004;
export const WC2_HILITE_STATUS = 0x0008;
export const WC2_SELECTSAVED = 0x0010;
export const WC2_DARKGRAY = 0x0020;
export const WC2_HITPOINTBAR = 0x0040;
export const WC2_FLUSH_STATUS = 0x0080;
export const WC2_RESET_STATUS = 0x0100;
export const WC2_TERM_SIZE = 0x0200;
export const WC2_STATUSLINES = 0x0400;
export const WC2_WINDOWBORDERS = 0x0800;
export const WC2_PETATTR = 0x1000;
export const WC2_GUICOLOR = 0x2000;
export const WC2_URGENT_MESG = 0x4000;
export const WC2_SUPPRESS_HIST = 0x8000;
export const WC2_MENU_SHIFT = 0x010000;
export const WC2_U_UTF8STR = 0x020000;
export const WC2_EXTRACOLORS = 0x040000;
export const ALIGN_LEFT = 1;
export const ALIGN_RIGHT = 2;
export const ALIGN_TOP = 3;
export const ALIGN_BOTTOM = 4;
export const VIA_DIALOG = 0;
export const VIA_PROMPTS = 1;
export const MAP_MODE_TILES = 0;
export const MAP_MODE_ASCII4x6 = 1;
export const MAP_MODE_ASCII6x8 = 2;
export const MAP_MODE_ASCII8x8 = 3;
export const MAP_MODE_ASCII16x8 = 4;
export const MAP_MODE_ASCII7x12 = 5;
export const MAP_MODE_ASCII8x12 = 6;
export const MAP_MODE_ASCII16x12 = 7;
export const MAP_MODE_ASCII12x16 = 8;
export const MAP_MODE_ASCII10x18 = 9;
export const MAP_MODE_ASCII_FIT_TO_SCREEN = 10;
export const MAP_MODE_TILES_FIT_TO_SCREEN = 11;
export const RS_NAME = 0;
export const RS_ROLE = RS_NAME + 1;
export const RS_RACE = RS_ROLE + 1;
export const RS_GENDER = RS_RACE + 1;
export const RS_ALGNMNT = RS_GENDER + 1;
export const WININIT = 0;
export const WININIT_UNDO = 1;
export const WINCHAIN_ALLOC = 0;
export const WINCHAIN_INIT = 1;

// ===== mextra.h =====
export const FCSIZ = (ROWNO + COLNO);
export const REPAIR_DELAY = 5;
export const BILLSZ = 200;

// ===== monst.h =====
export const M_AP_NOTHING = 0;
export const M_AP_FURNITURE = 1;
export const M_AP_OBJECT = 2;
export const M_AP_MONSTER = 3;
export const M_SEEN_NOTHING = 0x0000;
export const M_SEEN_MAGR = 0x0001;
export const M_SEEN_FIRE = 0x0002;
export const M_SEEN_COLD = 0x0004;
export const M_SEEN_SLEEP = 0x0008;
export const M_SEEN_DISINT = 0x0010;
export const M_SEEN_ELEC = 0x0020;
export const M_SEEN_POISON = 0x0040;
export const M_SEEN_ACID = 0x0080;
export const M_SEEN_REFL = 0x0100;
export const MINV_PICKMASK = 0x03;
export const MINV_NOLET = 0x04;
export const MINV_ALL = 0x08;
export const MON_FLOOR = 0x00;
export const MON_OFFMAP = 0x01;
export const MON_DETACH = 0x02;
export const MON_MIGRATING = 0x04;
export const MON_LIMBO = 0x08;
export const MON_BUBBLEMOVE = 0x10;
export const MON_ENDGAME_FREE = 0x20;
export const MON_ENDGAME_MIGR = 0x40;
export const MON_OBLITERATE = 0x80;
export const MON_STILL_ARRIVING = 0x100;
export const MON_PARKED = 0x200;
// hack.h enum mon_terrain_effects, kept on mon->mstate
export const no_terrain_effects = 0;
export const nonflyer_vs_liquid = 0x10000000;
export const candrown_vs_liquid = 0x20000000;
// monst.h: bits that match hack.h enum mon_terrain_effects on mstate.
export const TERRAIN_FALLOUT_MASK = 0x70000000;
// monst.h: the bits that take a monster off the map; MON_OBLITERATE and
// MON_STILL_ARRIVING are not among them.
export const MON_OFF_MAP_BITS = MON_OFFMAP | MON_DETACH | MON_LIMBO
    | MON_MIGRATING | MON_ENDGAME_FREE | MON_ENDGAME_MIGR | MON_BUBBLEMOVE
    | MON_PARKED;
// monst.h PARKEDMONSTER(): a vault guard parked at <0,0> by vault.c parkguard()
// while it waits off the map.
export const PARKEDMONSTER = (mon) => mon.isgd && mon.mx === 0;
export const M_AP_TYPMASK = 0x7;
export const M_AP_F_DKNOWN = 0x8;
export const MAX_NUM_WORMS = 32;
export const STRAT_APPEARMSG = 0x80000000;
export const STRAT_ARRIVE = 0x40000000;
export const STRAT_WAITFORU = 0x20000000;
export const STRAT_CLOSE = 0x10000000;
export const STRAT_WAITMASK = (STRAT_CLOSE | STRAT_WAITFORU);
export const STRAT_HEAL = 0x08000000;
export const STRAT_GROUND = 0x04000000;
export const STRAT_MONSTR = 0x02000000;
export const STRAT_PLAYER = 0x01000000;
export const STRAT_NONE = 0x00000000;
export const STRAT_STRATMASK = 0x0f000000;
export const STRAT_GOAL = 0x000000ff;
export const MSLOW = 1;
export const MFAST = 2;

// ===== you.h =====
export const UTOTYPE_NONE = 0x00;
export const UTOTYPE_ATSTAIRS = 0x01;
export const UTOTYPE_FALLING = 0x02;
export const UTOTYPE_PORTAL = 0x04;
export const UTOTYPE_RMPORTAL = 0x10;
export const UTOTYPE_DEFERRED = 0x20;
export const ROLE_RACEMASK = 0x0ff8;
export const ROLE_GENDMASK = 0xf000;
export const ROLE_MALE = 0x1000;
export const ROLE_FEMALE = 0x2000;
export const ROLE_NEUTER = 0x4000;
export const ROLE_ALIGNMASK = AM_MASK;
export const ROLE_LAWFUL = AM_LAWFUL;
export const ROLE_NEUTRAL = AM_NEUTRAL;
export const ROLE_CHAOTIC = AM_CHAOTIC;
export const ROLE_NONE = (-1);
export const ROLE_RANDOM = (-2);
export const ROLE_GENDERS = 2;
export const PRONOUN_NORMAL = 0;
export const PRONOUN_NO_IT = 1;
export const PRONOUN_HALLU = 2;
export const ROLE_ALIGNS = 3;
export const SICK_ALL = 0x03;
export const RIGHT_HANDED = 0x00;
export const LEFT_HANDED = 0x01;
export const CONVERT = 2;
export const A_ORIGINAL = 1;
export const A_CURRENT = 0;
export const LUCKADD = 3;
export const LUCKMAX = 10;
export const LUCKMIN = (-10);
export const AC_MAX = 99;

// ===== hack.h =====
// C ref: hack.h plur(). The plural suffix for a count.
export function plur(x) { return x === 1 ? '' : 's'; }
export const ZAPPED_WAND = 0;
export const THROWN_WEAPON = ZAPPED_WAND + 1;
export const THROWN_TETHERED_WEAPON = THROWN_WEAPON + 1;
export const KICKED_WEAPON = THROWN_TETHERED_WEAPON + 1;
export const FLASHED_LIGHT = KICKED_WEAPON + 1;
export const INVIS_BEAM = FLASHED_LIGHT + 1;
export const NO_PART = -1;
export const CONS_OBJ = 0;
export const CONS_MON = (CONS_OBJ + 1);
export const CONS_HERO = (CONS_MON + 1);
export const CONS_TRAP = (CONS_HERO + 1);
export const NUM_CQS = (CQ_REPEAT + 1);
export const NHKF_ESC = 0;
export const NHKF_GETDIR_SELF = (NHKF_ESC + 1);
export const NHKF_GETDIR_SELF2 = (NHKF_GETDIR_SELF + 1);
export const NHKF_GETDIR_HELP = (NHKF_GETDIR_SELF2 + 1);
export const NHKF_GETDIR_MOUSE = (NHKF_GETDIR_HELP + 1);
export const NHKF_COUNT = (NHKF_GETDIR_MOUSE + 1);
export const NHKF_GETPOS_SELF = (NHKF_COUNT + 1);
export const NHKF_GETPOS_PICK = (NHKF_GETPOS_SELF + 1);
export const NHKF_GETPOS_PICK_Q = (NHKF_GETPOS_PICK + 1);
export const NHKF_GETPOS_PICK_O = (NHKF_GETPOS_PICK_Q + 1);
export const NHKF_GETPOS_PICK_V = (NHKF_GETPOS_PICK_O + 1);
export const NHKF_GETPOS_SHOWVALID = (NHKF_GETPOS_PICK_V + 1);
export const NHKF_GETPOS_AUTODESC = (NHKF_GETPOS_SHOWVALID + 1);
export const NHKF_GETPOS_MON_NEXT = (NHKF_GETPOS_AUTODESC + 1);
export const NHKF_GETPOS_MON_PREV = (NHKF_GETPOS_MON_NEXT + 1);
export const NHKF_GETPOS_OBJ_NEXT = (NHKF_GETPOS_MON_PREV + 1);
export const NHKF_GETPOS_OBJ_PREV = (NHKF_GETPOS_OBJ_NEXT + 1);
export const NHKF_GETPOS_DOOR_NEXT = (NHKF_GETPOS_OBJ_PREV + 1);
export const NHKF_GETPOS_DOOR_PREV = (NHKF_GETPOS_DOOR_NEXT + 1);
export const NHKF_GETPOS_UNEX_NEXT = (NHKF_GETPOS_DOOR_PREV + 1);
export const NHKF_GETPOS_UNEX_PREV = (NHKF_GETPOS_UNEX_NEXT + 1);
export const NHKF_GETPOS_INTERESTING_NEXT = (NHKF_GETPOS_UNEX_PREV + 1);
export const NHKF_GETPOS_INTERESTING_PREV = (NHKF_GETPOS_INTERESTING_NEXT + 1);
export const NHKF_GETPOS_VALID_NEXT = (NHKF_GETPOS_INTERESTING_PREV + 1);
export const NHKF_GETPOS_VALID_PREV = (NHKF_GETPOS_VALID_NEXT + 1);
export const NHKF_GETPOS_HELP = (NHKF_GETPOS_VALID_PREV + 1);
export const NHKF_GETPOS_MENU = (NHKF_GETPOS_HELP + 1);
export const NHKF_GETPOS_LIMITVIEW = (NHKF_GETPOS_MENU + 1);
export const NHKF_GETPOS_MOVESKIP = (NHKF_GETPOS_LIMITVIEW + 1);
export const NUM_NHKF = (NHKF_GETPOS_MOVESKIP + 1);
export const COST_CANCEL = 0;
export const COST_DRAIN = COST_CANCEL + 1;
export const COST_UNCHRG = COST_DRAIN + 1;
export const COST_UNBLSS = COST_UNCHRG + 1;
export const COST_UNCURS = COST_UNBLSS + 1;
export const COST_DECHNT = COST_UNCURS + 1;
export const COST_DEGRD = COST_DECHNT + 1;
export const COST_DILUTE = COST_DEGRD + 1;
export const COST_ERASE = COST_DILUTE + 1;
export const COST_BURN = COST_ERASE + 1;
export const COST_NUTRLZ = COST_BURN + 1;
export const COST_DSTROY = COST_NUTRLZ + 1;
export const COST_SPLAT = COST_DSTROY + 1;
export const COST_BITE = COST_SPLAT + 1;
export const COST_OPEN = COST_BITE + 1;
export const COST_BRKLCK = COST_OPEN + 1;
export const COST_RUST = COST_BRKLCK + 1;
export const COST_ROT = COST_RUST + 1;
export const COST_CORRODE = COST_ROT + 1;
export const COST_CRACK = COST_CORRODE + 1;
export const COST_NOCONTENTS = 0;
export const COST_CONTENTS = 1;
export const COST_SINGLEOBJ = 2;
export const ARG_DEBUG = 0;
export const ARG_VERSION = (ARG_DEBUG + 1);
export const ARG_SHOWPATHS = (ARG_VERSION + 1);
// The recorder build leaves NODUMPENUMS undefined, so hack.h keeps this one.
export const ARG_DUMPENUMS = (ARG_SHOWPATHS + 1);
export const ARG_DUMPGLYPHIDS = (ARG_DUMPENUMS + 1);
export const ARG_DUMPMONGEN = (ARG_DUMPGLYPHIDS + 1);
export const LOOK_TRADITIONAL = 0;
export const LOOK_QUICK = 1;
export const LOOK_ONCE = 2;
export const LOOK_VERBOSE = 3;
export const HMON_MELEE = 0;
export const HMON_THROWN = HMON_MELEE + 1;
export const HMON_KICKED = HMON_THROWN + 1;
export const HMON_APPLIED = HMON_KICKED + 1;
export const HMON_DRAGGED = HMON_APPLIED + 1;
export const SATIATED = 0;
export const NOT_HUNGRY = SATIATED + 1;
export const HUNGRY = NOT_HUNGRY + 1;
export const WEAK = HUNGRY + 1;
export const FAINTING = WEAK + 1;
export const FAINTED = FAINTING + 1;
export const STARVED = FAINTED + 1;
export const MV_ANY = -1;
export const MV_WALK = (MV_ANY + 1);
export const MV_RUN = (MV_WALK + 1);
export const MV_RUSH = (MV_RUN + 1);
export const N_MOVEMODES = (MV_RUSH + 1);
export const DIR_ERR = -1;
export const NHCORE_START_NEW_GAME = 0;
export const NHCORE_RESTORE_OLD_GAME = (NHCORE_START_NEW_GAME + 1);
export const NHCORE_MOVELOOP_TURN = (NHCORE_RESTORE_OLD_GAME + 1);
export const NHCORE_GAME_EXIT = (NHCORE_MOVELOOP_TURN + 1);
export const NHCORE_GETPOS_TIP = (NHCORE_GAME_EXIT + 1);
export const NHCORE_ENTER_TUTORIAL = (NHCORE_GETPOS_TIP + 1);
export const NHCORE_LEAVE_TUTORIAL = (NHCORE_ENTER_TUTORIAL + 1);
export const NUM_NHCORE_CALLS = (NHCORE_LEAVE_TUTORIAL + 1);
export const NHCB_CMD_BEFORE = 0;
export const NHCB_LVL_ENTER = (NHCB_CMD_BEFORE + 1);
export const NHCB_LVL_LEAVE = (NHCB_LVL_ENTER + 1);
export const NHCB_END_TURN = (NHCB_LVL_LEAVE + 1);
export const NUM_NHCB = (NHCB_END_TURN + 1);
export const POLY_NOFLAGS = 0x00;
export const POLY_CONTROLLED = 0x01;
export const POLY_MONSTER = 0x02;
export const POLY_REVERT = 0x04;
export const POLY_LOW_CTRL = 0x08;
export const REST_GSTATE = 1;
export const REST_LEVELS = 2;
export const REST_CURRENT_LEVEL = 3;
// hack.h enum InputState, the values of program_state.input_state.
export const otherInp = 0;
export const commandInp = 1;
export const getposInp = 2;
export const getdirInp = 3;
export const VANQ_MLVL_MNDX = 0;
export const VANQ_MSTR_MNDX = (VANQ_MLVL_MNDX + 1);
export const VANQ_ALPHA_SEP = (VANQ_MSTR_MNDX + 1);
export const VANQ_ALPHA_MIX = (VANQ_ALPHA_SEP + 1);
export const VANQ_MCLS_HTOL = (VANQ_ALPHA_MIX + 1);
export const VANQ_MCLS_LTOH = (VANQ_MCLS_HTOL + 1);
export const VANQ_COUNT_H_L = (VANQ_MCLS_LTOH + 1);
export const VANQ_COUNT_L_H = (VANQ_COUNT_H_L + 1);
export const NUM_VANQ_ORDER_MODES = (VANQ_COUNT_L_H + 1);
export const NUM_SAVEFORMATS = 3; // hack.h enum saveformats, invalid..exportascii
export const TELL = 1;
export const NOTELL = 0;
export const ON = 1;
export const OFF = 0;
export const DEF_NOTHING = ' ';
export const BY_ORACLE = 0;
export const BY_COOKIE = 1;
export const BY_PAPER = 2;
export const BY_OTHER = 9;
export const CXN_NORMAL = 0;
export const CXN_SINGULAR = 1;
export const CXN_NO_PFX = 2;
export const CXN_PFX_THE = 4;
export const CXN_ARTICLE = 8;
export const CXN_NOCORPSE = 16;
export const CXN_ADDGNDR = 32;
export const SELL_NORMAL = (0);
export const SELL_DELIBERATE = (1);
export const SELL_DONTSELL = (2);
export const SHOP_DOOR_COST = 400;
export const SHOP_BARS_COST = 300;
export const SHOP_HOLE_COST = 200;
export const SHOP_WALL_COST = 200;
export const SHOP_PIT_COST = 100;
export const SHOP_WEB_COST = 30;
export const LOOKHERE_NOFLAGS = 0;
export const LOOKHERE_PICKED_SOME = 1;
export const LOOKHERE_SKIP_DFEATURE = 2;
export const WINTYPELEN = 16;
export const MAX_BMASK = 4;
export const CONTAINED_SYM = '>';
// C ref: defsym.h:479, the OBJCLASS2() row that names COIN_CLASS's symbol.
// assigninvlet() gives it to every coin stack; getobj() and hack.c inv_cnt()
// each test an inventory letter against it.
export const GOLD_SYM = '$';
export const HANDS_SYM = '-';
export const MSGTYP_NORMAL = 0;
export const MSGTYP_NOREP = 1;
export const MSGTYP_NOSHOW = 2;
export const MSGTYP_STOP = 3;
export const MSGTYP_MASK_REP_SHOW = ((1 << MSGTYP_NOREP) | (1 << MSGTYP_NOSHOW));
export const NUM_ROLES = (13);
export const NUM_RACES = (5);
export const UTD_CHECKSIZES = 0x01;
export const UTD_CHECKFIELDCOUNTS = 0x02;
export const UTD_SKIP_SANITY1 = 0x04;
export const UTD_SKIP_SAVEFILEINFO = 0x08;
export const UTD_WITHOUT_WAITSYNCH_PERFILE = 0x10;
export const UTD_QUIETLY = 0x20;
export const SF_UPTODATE = 0;
export const SF_OUTDATED = SF_UPTODATE + 1;
export const SF_CRITICAL_BYTE_COUNT_MISMATCH = SF_OUTDATED + 1;
export const SF_DM_IL32LLP64_ON_ILP32LL64 = SF_CRITICAL_BYTE_COUNT_MISMATCH + 1;
export const SF_DM_I32LP64_ON_ILP32LL64 = SF_DM_IL32LLP64_ON_ILP32LL64 + 1;
export const SF_DM_ILP32LL64_ON_I32LP64 = SF_DM_I32LP64_ON_ILP32LL64 + 1;
export const SF_DM_ILP32LL64_ON_IL32LLP64 = SF_DM_ILP32LL64_ON_I32LP64 + 1;
export const SF_DM_I32LP64_ON_IL32LLP64 = SF_DM_ILP32LL64_ON_IL32LLP64 + 1;
export const SF_DM_IL32LLP64_ON_I32LP64 = SF_DM_I32LP64_ON_IL32LLP64 + 1;
export const SF_DM_MISMATCH = SF_DM_IL32LLP64_ON_I32LP64 + 1;
export const ENTITIES = 2;
export const NHF_LEVELFILE = 1;
export const NHF_SAVEFILE = 2;
export const NHF_BONESFILE = 3;
export const READING = 0x0;
export const COUNTING = 0x01;
export const WRITING = 0x02;
export const FREEING = 0x04;
export const CONVERTING = 0x08;
export const UNCONVERTING = 0x10;
export const HACKPREFIX = 0;
export const LEVELPREFIX = HACKPREFIX + 1;
export const SAVEPREFIX = LEVELPREFIX + 1;
export const BONESPREFIX = SAVEPREFIX + 1;
export const DATAPREFIX = BONESPREFIX + 1;
export const SCOREPREFIX = DATAPREFIX + 1;
export const LOCKPREFIX = SCOREPREFIX + 1;
export const SYSCONFPREFIX = LOCKPREFIX + 1;
export const CONFIGPREFIX = SYSCONFPREFIX + 1;
export const TROUBLEPREFIX = CONFIGPREFIX + 1;
export const PREFIX_COUNT = TROUBLEPREFIX + 1;
export const FQN_MAX_FILENAME = 512;
export const MAX_MENU_MAPPED_CMDS = 32;
export const BP_ALIGN = 0;
export const BP_GEND = BP_ALIGN + 1;
export const BP_RACE = BP_GEND + 1;
export const BP_ROLE = BP_RACE + 1;
export const NUM_BP = BP_ROLE + 1;
export const WIZKIT_MAX = 128;
export const CVT_BUF_SIZE = 64;
export const LUA_VER_BUFSIZ = 20;
export const LUA_COPYRIGHT_BUFSIZ = 120;
export const SYM_OFF_P = (0);
export const UNDEFINED_VALUE = 0;
export const MM_ANGRY = 0x00000020;
export const MM_EGD = 0x00000080;
export const MM_EPRI = 0x00000100;
export const MM_ESHK = 0x00000200;
export const MM_EMIN = 0x00000400;
export const MM_NOTAIL = 0x00004000;
export const MM_MINVIS = 0x00100000;
export const MHID_PREFIX = 1;
export const MHID_ARTICLE = 2;
export const MHID_ALTMON = 4;
export const MHID_REGION = 8;
export const MIM_REVEAL = 1;
export const MIM_OMIT_WAIT = 2;
export const CORPSTAT_NONE = 0x00;
export const CORPSTAT_GENDER = 0x03;
export const CORPSTAT_HISTORIC = 0x04;
export const CORPSTAT_SPE_VAL = 0x07;
export const CORPSTAT_INIT = 0x08;
export const CORPSTAT_BURIED = 0x10;
export const CORPSTAT_RANDOM = 0;
export const CORPSTAT_FEMALE = 1;
export const CORPSTAT_MALE = 2;
export const CORPSTAT_NEUTER = 3;
export const CC_NO_FLAGS = 0x00;
export const CC_INCL_CENTER = 0x01;
export const CC_UNSHUFFLED = 0x02;
export const CC_RING_PAIRS = 0x04;
export const CC_SKIP_MONS = 0x08;
export const CC_SKIP_INACCS = 0x10;
export const SHIFT_SEENMSG = 0x01;
export const SHIFT_MSG = 0x02;
export const DF_NONE = 0x00;
export const DF_RANDOM = 0x01;
export const DF_ALL = 0x04;
export const DEFUNCT_MONSTER = (-100);
export const ALL_FINISHED = 0x01;
export const BY_NEXTHERE = 0x0001;
export const INCLUDE_VENOM = 0x0002;
export const AUTOSELECT_SINGLE = 0x0004;
export const USE_INVLET = 0x0008;
export const INVORDER_SORT = 0x0010;
export const SIGNAL_NOMENU = 0x0020;
export const SIGNAL_ESCAPE = 0x0040;
export const FEEL_COCKATRICE = 0x0080;
export const INCLUDE_HERO = 0x0100;

// C ref: hack.h:856-862 enum stoning_checks, the `tests` argument of
// u_safe_from_fatal_corpse().
export const st_gloves = 0x1;
export const st_corpse = 0x2;
export const st_petrifies = 0x4;
export const st_resists = 0x8;
export const st_all = st_gloves | st_corpse | st_petrifies | st_resists;
export const UNPAID_TYPES = 0x0004;
export const GOLD_TYPES = 0x0008;
export const WORN_TYPES = 0x0010;
export const ALL_TYPES = 0x0020;
export const BILLED_TYPES = 0x0040;
export const CHOOSE_ALL = 0x0080;
export const JUSTPICKED = 0x1000;
export const ALL_TYPES_SELECTED = -2;
export const FM_FMON = 0x01;
export const FM_MIGRATE = 0x02;
export const FM_MYDOGS = 0x04;
export const FM_YOU = 0x08;
export const FM_EVERYWHERE = (FM_YOU | FM_FMON | FM_MIGRATE | FM_MYDOGS);
export const PICK_RANDOM = 0;
export const PICK_RIGID = 1;
export const NO_TRAP_FLAGS = 0x00;
export const HURTLING = 0x80;
export const MMOVE_NOTHING = 0;
export const MMOVE_MOVED = MMOVE_NOTHING + 1;
export const MMOVE_DIED = MMOVE_MOVED + 1;
export const MMOVE_DONE = MMOVE_DIED + 1;
export const MMOVE_NOMOVES = MMOVE_DONE + 1;
export const VIS_EFFECTS = 0x01;
export const ROLL = 0x01;
export const FLING = 0x02;
export const LAUNCH_UNSEEN = 0x40;
export const LAUNCH_KNOWN = 0x80;
export const BASICENLIGHTENMENT = 1;
export const MAGICENLIGHTENMENT = 2;
export const ENL_GAMEINPROGRESS = 0;
export const ENL_GAMEOVERALIVE = 1;
export const ENL_GAMEOVERDEAD = 2;
export const SORTLOOT_PACK = 0x01;
export const SORTLOOT_INVLET = 0x02;
export const SORTLOOT_LOOT = 0x04;
export const SORTLOOT_INUSE = 0x08;
export const SORTLOOT_PETRIFY = 0x20;
export const PLINE_NOREPEAT = 1;
export const OVERRIDE_MSGTYPE = 2;
export const SUPPRESS_HISTORY = 4;
export const URGENT_MESSAGE = 8;
export const PLINE_VERBALIZE = 16;
export const PLINE_SPEECH = 32;
export const NO_CURS_ON_U = 64;
export const GC_NOFLAGS = 0;
export const GC_SAVEHIST = 1;
export const GC_CONDHIST = 2;
export const GC_ECHOFIRST = 4;
export const ROTTEN_TIN = 0;
export const HOMEMADE_TIN = 1;
export const SPINACH_TIN = (-1);
export const RANDOM_TIN = (-2);
export const HEALTHY_TIN = (-3);
export const TROLL_REVIVE_CHANCE = 37;
export const ROT_AGE = (250);
export const WAND_BACKFIRE_CHANCE = 100;
export const WAND_WREST_CHANCE = 121;
export const MENU_TRADITIONAL = 0;
export const MENU_COMBINATION = 1;
export const MENU_FULL = 2;
export const MENU_PARTIAL = 3;
export const MON_POLE_DIST = 5;
export const PET_MISSILE_RANGE2 = 36;
export const BRK_BY_HERO = 0x01;
export const BRK_FROM_INV = 0x02;
export const BRK_KNOWN2BREAK = 0x04;
export const BRK_KNOWN2NOTBREAK = 0x08;
export const BRK_KNOWN_OUTCOME = (BRK_KNOWN2BREAK | BRK_KNOWN2NOTBREAK);
export const BRK_MELEE = 0x10;
export const ECMD_OK = 0x00;
export const ECMD_TIME = 0x01;
export const ECMD_CANCEL = 0x02;
export const ECMD_FAIL = 0x04;
export const NO_NC_FLAGS = 0;
export const NC_SHOW_MSG = 0x01;
export const NC_VIA_WAND_OR_SPELL = 0x02;
export const PHYS_EXPL_TYPE = -1;
export const DEVTEAM_EMAIL = "devteam@nethack.org";
export const DEVTEAM_URL = "https://www.nethack.org/";

// ===== isaac64.h =====
// isaac64.h
export const ISAAC64_SZ_LOG = (8);
// isaac64.h
export const ISAAC64_SZ = (1<<ISAAC64_SZ_LOG);
// isaac64.h
export const ISAAC64_SEED_SZ_MAX = (ISAAC64_SZ<<3);

// ===== mail.h =====
export const MSG_OTHER = 0;
export const MSG_MAIL = 1;
export const MSG_CALL = 2;

// ===== mcastu.h =====
export const MCF_NONE = 0x0000;
export const MCF_INDIRECT = 0x0001;
export const MCF_SIGHT = 0x0002;
export const MCF_HOSTILE = 0x0004;

// ===== nhmd4.h =====
// nhmd4.h
export const NHMD4_DIGEST_LENGTH = 128;
// nhmd4.h
export const NHMD4_RESULTLEN = (128 / 8);

// ===== sfprocs.h =====
export const NHTYPE_SIMPLE = 1;
export const NHTYPE_COMPLEX = 2;

// ===== sp_lev.h =====
export const LVLINIT_NONE = 0;
export const LVLINIT_SOLIDFILL = (LVLINIT_NONE + 1);
export const LVLINIT_MAZEGRID = (LVLINIT_SOLIDFILL + 1);
export const LVLINIT_MAZE = (LVLINIT_MAZEGRID + 1);
export const LVLINIT_MINES = (LVLINIT_MAZE + 1);
export const LVLINIT_ROGUE = (LVLINIT_MINES + 1);
export const LVLINIT_SWAMP = (LVLINIT_ROGUE + 1);
export const W_RANDOM = -1;
export const W_NORTH = 1;
export const W_SOUTH = 2;
export const W_EAST = 4;
export const W_WEST = 8;
export const W_ANY = (W_NORTH | W_SOUTH | W_EAST | W_WEST);
export const MAP_X_LIM = 76;
export const MAP_Y_LIM = 21;
export const NOTELEPORT = 0x00000001;
export const HARDFLOOR = 0x00000002;
export const NOMMAP = 0x00000004;
export const SHORTSIGHTED = 0x00000008;
export const ARBOREAL = 0x00000010;
export const MAZELEVEL = 0x00000020;
export const PREMAPPED = 0x00000040;
export const SHROUD = 0x00000080;
export const GRAVEYARD = 0x00000100;
export const ICEDPOOLS = 0x00000200;
export const SOLIDIFY = 0x00000400;
export const CORRMAZE = 0x00000800;
export const CHECK_INACCESSIBLES = 0x00001000;
export const MAX_NESTED_ROOMS = 5;
export const SP_OBJ_CONTENT = 0x1;
export const SP_OBJ_CONTAINER = 0x2;
export const SPOFILTER_PERCENT = 0;
export const SPOFILTER_SELECTION = 1;
export const SPOFILTER_MAPCHAR = 2;
export const SEL_GRADIENT_RADIAL = 0;
export const SEL_GRADIENT_SQUARE = 1;
export const SP_COORD_IS_RANDOM = 0x01000000;
// C ref: sp_lev.h SP_COORD_X(), SP_COORD_Y(), SP_COORD_PACK() and
// SP_COORD_PACK_RANDOM(). A packed coordinate keeps x in the low byte and y
// in bits 16-23; a random one sets SP_COORD_IS_RANDOM over its humidity flags.
export function SP_COORD_X(l) { return l & 0xff; }
export function SP_COORD_Y(l) { return (l >> 16) & 0xff; }
export function SP_COORD_PACK(x, y) { return ((x & 0xff) + ((y & 0xff) << 16)); }
export function SP_COORD_PACK_RANDOM(f) { return SP_COORD_IS_RANDOM | f; }
export const DRY = 0x01;
export const WET = 0x02;
export const HOT = 0x04;
export const SOLID = 0x08;
export const ANY_LOC = 0x10;
export const NO_LOC_WARN = 0x20;
export const SPACELOC = 0x40;
export const NO_INVENT = 0;
export const CUSTOM_INVENT = 0x01;
export const DEFAULT_INVENT = 0x02;

// ===== tile2x11.h =====
// tile2x11.h
export const TILES_PER_ROW = (40);

// ===== winX.h =====
// winX.h
export const START_SIZE = 512;
// winX.h
export const MAX_WINDOWS = 20;
// winX.h
export const NHW_NONE = 0;
// winX.h
export const NO_CLICK = 0;
// winX.h
export const DEFAULT_MESSAGE_WIDTH = 60;
// winX.h
export const DISPLAY_FILE_SIZE = 35;
// winX.h
export const MAX_KEY_STRING = 64;
// winX.h
export const DEFAULT_LINES_DISPLAYED = 12;
// winX.h
export const YN_NORMAL = 0;
// winX.h
export const YN_NO_LOGMESG = 1;
// winX.h
export const YN_NO_DEFAULT = 2;
// winX.h
export const EXIT_ON_KEY_PRESS = 0;
// winX.h
export const EXIT_ON_KEY_OR_BUTTON_PRESS = 1;
// winX.h
export const EXIT_ON_EXIT = 2;
// winX.h
export const EXIT_ON_SENT_EVENT = 3;

// ===== winami.h =====
export const WEUNK = 0;
export const WEKEY = (WEUNK + 1);
export const WEMOUSE = (WEKEY + 1);
export const WEMENU = (WEMOUSE + 1);
export const MAXWINTAGS = 5;
export const FLMAP_INGLYPH = 1;
export const FLMAP_CURSUP = 2;
export const FLMAP_SKIP = 4;
export const FLMSG_FIRST = 1;
export const MAXWIN = 20;
export const NHW_BASE = (NHW_LAST_TYPE + 1); // wintty.h; winami.h's 6 is the Amiga port's
export const NHW_OVER = 7;

// ===== wincurs.h =====
export const CENTER = 0;
export const UP = (CENTER + 1);
export const DOWN = (UP + 1);
export const RIGHT = (DOWN + 1);
export const LEFT = (RIGHT + 1);
export const UNDEFINED = (LEFT + 1);
export const NHW_END = 19;
export const NONE = -1;
export const KEY_ESC = 0x1b;
export const MESSAGE_WIN = 1;
export const STATUS_WIN = MESSAGE_WIN + 1;
export const MAP_WIN = STATUS_WIN + 1;
export const INV_WIN = MAP_WIN + 1;
export const TEXT_WIN = INV_WIN + 1;
export const MENU_WIN = TEXT_WIN + 1;
export const NHWIN_MAX = MENU_WIN + 1;
export const CURSES_DARK_GRAY = 17;

// ===== wintty.h =====
export const WIN_CANCELLED = 1;
export const WIN_STOP = 1;
export const WIN_LOCKHISTORY = 2;
export const WIN_NOSTOP = 4;
export const TOPLINE_EMPTY = 0;
export const TOPLINE_NEED_MORE = 1;
export const TOPLINE_NON_EMPTY = 2;
export const TOPLINE_SPECIAL_PROMPT = 3;

// ===== botl.h =====
export const REASSESS_ONLY = TRUE;

// ===== fnamesiz.h =====
export const LOCKNAMESIZE = (PL_NSIZ + 14);
// AUTO-IMPORT-END: CONST_ALL_HEADERS

// Digging target classification and digcheck return codes (src/dig.c)
// Runtime fields:
// - dig target classification from dig_typ()
// - dig viability/error code from dig_check()
export const DIGTYP_UNDIGGABLE = 0;
export const DIGTYP_ROCK = DIGTYP_UNDIGGABLE + 1;
export const DIGTYP_STATUE = DIGTYP_ROCK + 1;
export const DIGTYP_BOULDER = DIGTYP_STATUE + 1;
export const DIGTYP_DOOR = DIGTYP_BOULDER + 1;
export const DIGTYP_TREE = DIGTYP_DOOR + 1;
// C ref: hack.h enum digcheck_result. Keep the aliases and enum ordering
// source-valued because callers compare results across DIGCHECK_FAILED.
export const DIGCHECK_PASSED = 1;
export const DIGCHECK_PASSED_DESTROY_TRAP = 2;
export const DIGCHECK_PASSED_PITONLY = 3;
export const DIGCHECK_FAILED = 4;
export const DIGCHECK_FAIL_ONSTAIRS = DIGCHECK_FAILED;
export const DIGCHECK_FAIL_ONLADDER = 5;
export const DIGCHECK_FAIL_THRONE = DIGCHECK_FAIL_ONLADDER + 1;
export const DIGCHECK_FAIL_ALTAR = DIGCHECK_FAIL_THRONE + 1;
export const DIGCHECK_FAIL_AIRLEVEL = DIGCHECK_FAIL_ALTAR + 1;
export const DIGCHECK_FAIL_WATERLEVEL = DIGCHECK_FAIL_AIRLEVEL + 1;
export const DIGCHECK_FAIL_TOOHARD = DIGCHECK_FAIL_WATERLEVEL + 1;
export const DIGCHECK_FAIL_UNDESTROYABLETRAP = DIGCHECK_FAIL_TOOHARD + 1;
export const DIGCHECK_FAIL_CANTDIG = DIGCHECK_FAIL_UNDESTROYABLETRAP + 1;
export const DIGCHECK_FAIL_BOULDER = DIGCHECK_FAIL_CANTDIG + 1;
export const DIGCHECK_FAIL_OBJ_POOL_OR_TRAP = DIGCHECK_FAIL_BOULDER + 1;

// Explosion type/source/flag constants (src/explode.c)
// Runtime fields:
// - explode(..., expltype/olet) rendering and source class
// - scatter/explosion hit+destroy flag masks
export const EXPL_DARK = 0;
export const EXPL_NOXIOUS = EXPL_DARK + 1;
export const EXPL_MUDDY = EXPL_NOXIOUS + 1;
export const EXPL_WET = EXPL_MUDDY + 1;
export const EXPL_MAGICAL = EXPL_WET + 1;
export const EXPL_FIERY = EXPL_MAGICAL + 1;
export const EXPL_FROSTY = EXPL_FIERY + 1;
export const EXPL_MAX = EXPL_FROSTY + 1;
// objclass.h defines these as MAXOCLASSES + 1, + 2 and + 3. MAXOCLASSES (18)
// lives in objects.js, which const.js cannot import, so the values are
// written out; scripts/check-c-constants.mjs compares them with the C.
export const BURNING_OIL = 19;
export const MON_EXPLODE = 20;
export const TRAP_EXPLODE = 21;
export const MAY_HITMON = 0x02;
export const MAY_HITYOU = 0x04;
export const MAY_HIT = (MAY_HITMON | MAY_HITYOU);
export const MAY_DESTROY = 0x08;
export const MAY_FRACTURE = 0x10;

// Steed dismount reason enum (hack.h:347-356 `enum dismount_types`)
// Runtime fields: dismount_steed(reason) reason selector.
// dismount_steed()'s switch reads these as ordered cases and landing_spot()
// compares `reason` against DISMOUNT_KNOCKED, DISMOUNT_POLY and
// DISMOUNT_BYCHOICE, so the numbering has to match the enum rather than merely
// be distinct.
export const DISMOUNT_GENERIC = 0;
export const DISMOUNT_FELL = DISMOUNT_GENERIC + 1;
export const DISMOUNT_THROWN = DISMOUNT_FELL + 1;
export const DISMOUNT_KNOCKED = DISMOUNT_THROWN + 1;
export const DISMOUNT_POLY = DISMOUNT_KNOCKED + 1;
export const DISMOUNT_ENGULFED = DISMOUNT_POLY + 1;
export const DISMOUNT_BONES = DISMOUNT_ENGULFED + 1;
export const DISMOUNT_BYCHOICE = DISMOUNT_BONES + 1;

// Vault guard constants (src/vault.c)
// Runtime fields: guard timers and guard activity/witness bits.
export const VAULT_GUARD_TIME = 30;
export const GD_EATGOLD = 0x01;
export const GD_DESTROYGOLD = 0x02;

// Attribute constitution-gain reason enum (src/attrib.c)
// Runtime fields: adjcon(reason) reason selector.
export const A_CG_CONVERT = 0;
export const A_CG_HELM_ON = 1;
export const A_CG_HELM_OFF = 2;

// Punishment control bits and rectangle split limits (src/ball.c, src/rect.c)
// Runtime fields:
// - drag_ball control mask in punishment movement
// - map rectangle generation limits in room splitting
export const BC_BALL = 0x01;
export const BC_CHAIN = 0x02;
export const XLIM = 4;
export const YLIM = 3;

// Bless/curse/unknown category filter flags (include/hack.h:1262-1268).
// These are bitmasks used by query_category()/count_buc(); the resulting
// object status is represented separately by bknown/blessed/cursed fields.
export const BUC_BLESSED = 0x0100;
export const BUC_CURSED = 0x0200;
export const BUC_UNCURSED = 0x0400;
export const BUC_UNKNOWN = 0x0800;
// C ref: hack.h:513-539. The six values are ordered, not just distinct:
// getobj() writes `obj_ok(otmp) <= GETOBJ_EXCLUDE` at invent.c:2011, which
// relies on GETOBJ_EXCLUDE being the smallest of them.
export const GETOBJ_EXCLUDE = -3;
export const GETOBJ_EXCLUDE_NONINVENT = GETOBJ_EXCLUDE + 1;
export const GETOBJ_EXCLUDE_INACCESS = GETOBJ_EXCLUDE_NONINVENT + 1;
export const GETOBJ_EXCLUDE_SELECTABLE = GETOBJ_EXCLUDE_INACCESS + 1;
export const GETOBJ_DOWNPLAY = GETOBJ_EXCLUDE_SELECTABLE + 1;
export const GETOBJ_SUGGEST = GETOBJ_DOWNPLAY + 1;
export const GETOBJ_ALLOWCNT = 0x01;
export const GETOBJ_PROMPT = 0x02;
export const GETOBJ_NOFLAGS = 0;

// Extra-level room graph bitmasks (src/extralev.c)
// Runtime fields: 3x3 room doortable directional connectivity bits.
export const XL_UP = 1;
export const XL_DOWN = 2;
export const XL_LEFT = 4;
export const XL_RIGHT = 8;

// C ref: hack.h corpse ages.
export const INEDIBLE_AGE = 50;
export const TAINT_AGE = 100;

// Artifact naming/origin flags (src/artifact.c)
// Runtime fields: oname()/artifact_origin() provenance bits.
export const ONAME_NO_FLAGS = 0;
// 0x0001 is reserved for artiexist[].exists and is not an ONAME flag.
export const ONAME_VIA_NAMING = 0x0002;
export const ONAME_WISH = 0x0004;
export const ONAME_GIFT = 0x0008;
export const ONAME_VIA_DIP = 0x0010;
export const ONAME_LEVEL_DEF = 0x0020;
export const ONAME_BONES = 0x0040;
export const ONAME_RANDOM = 0x0080;
export const ONAME_KNOW_ARTI = 0x0100;
export const ONAME_SKIP_INVUPD = 0x0200;

// seenv octants and wall-info bits (include/rm.h)
export const SV0 = 0x01;
export const SV1 = 0x02;
export const SV2 = 0x04;
export const SV3 = 0x08;
export const SV4 = 0x10;
export const SV5 = 0x20;
export const SV6 = 0x40;
export const SV7 = 0x80;
export const WM_MASK = 0x07;
export const WM_C_OUTER = 1;
export const WM_C_INNER = 2;

// Maximum values
export const MAXNROFROOMS = 40;
export const MAXDUNGEON = 16;
export const MAXLEVEL = 32;
// MAXOCLASSES: canonical home is objects.js; MAXMCLASSES: canonical home is symbols.js
export const ROOMOFFSET = 3;

// C ref: decl.c:96 quitchars[]. The keys every prompt accepts as "never mind":
// space, carriage return, line feed and Escape.
export const quitchars = ' \r\n\x1B';

// Check terrain type helpers (rm.h)
// Copies: rm.h IS_WALL() is also ported as mkmaze.js iswall(). A change to it
// must reach every copy.
export function IS_WALL(typ) {
    // C ref: rm.h — IS_WALL(typ) ((typ) && (typ) <= DBWALL)
    return typ >= VWALL && typ <= DBWALL;
}
export function IS_STWALL(typ) {
    return typ <= DBWALL; // includes STONE and all wall types
}
export function IS_ROCK(typ) {
    return typ < POOL;
}
export function IS_DOOR(typ) {
    return typ === DOOR;
}
export function IS_ROOM(typ) {
    // C ref: rm.h -- #define IS_ROOM(typ) ((typ) >= ROOM)
    return typ >= ROOM;
}
export function IS_FURNITURE(typ) {
    return typ >= STAIRS && typ <= ALTAR;
}
// Copies: rm.h ACCESSIBLE() is also ported as monmove.js accessible(). A
// change to it must reach every copy.
export function ACCESSIBLE(typ) {
    // C ref: rm.h -- #define ACCESSIBLE(typ) ((typ) >= DOOR)
    return typ >= DOOR;
}
// Copies: rm.h IS_POOL() is also ported as dbridge.js is_pool(). A change to
// it must reach every copy.
export function IS_POOL(typ) {
    // C ref: rm.h — IS_POOL(typ) ((typ) >= POOL && (typ) <= DRAWBRIDGE_UP)
    return typ >= POOL && typ <= DRAWBRIDGE_UP;
}
// Copies: rm.h IS_LAVA() is also ported as dbridge.js is_lava(). A change to
// it must reach every copy.
export function IS_LAVA(typ) {
    // C ref: rm.h — IS_LAVA(typ) ((typ) == LAVAPOOL || (typ) == LAVAWALL)
    return typ === LAVAPOOL || typ === LAVAWALL;
}
export function IS_OBSTRUCTED(typ) {
    // C ref: rm.h — IS_OBSTRUCTED(typ) ((typ) < POOL)
    return typ < POOL;
}
// C ref: rm.h IS_DOORJOIN(): terrain a door can be set into a wall of.
export function IS_DOORJOIN(typ) { return IS_OBSTRUCTED(typ) || typ === IRONBARS; }
export function IS_DRAWBRIDGE(typ) {
    // C ref: rm.h — IS_DRAWBRIDGE(typ) ((typ) == DRAWBRIDGE_UP || (typ) == DRAWBRIDGE_DOWN)
    return typ === DRAWBRIDGE_UP || typ === DRAWBRIDGE_DOWN;
}
// Copies: rm.h IS_WATERWALL() is also ported as dbridge.js is_waterwall(). A
// change to it must reach every copy.
export function IS_WATERWALL(typ) {
    // C ref: rm.h — IS_WATERWALL(typ) ((typ) == WATER)
    return typ === WATER;
}

// Drawbridge mask bits (rm.h:269-282)
export const DB_NORTH = 0;
export const DB_SOUTH = 1;
export const DB_EAST = 2;
export const DB_WEST = 3;
export const DB_DIR = 3;    // mask for direction
export const DB_MOAT = 0;
export const DB_LAVA = 4;
export const DB_ICE = 8;
export const DB_FLOOR = 16;
export const DB_UNDER = 28; // mask for underneath

// Monster movement flags used by mfndpos()/mon_allowflags()
// C ref: src/mon.c (movement legality bitmask flags consumed by mfndpos)
export const ALLOW_MDISP  = 0x00001000;
export const ALLOW_TRAPS  = 0x00020000;
export const ALLOW_U      = 0x00040000;
export const ALLOW_M      = 0x00080000;
export const ALLOW_TM     = 0x00100000;
export const ALLOW_ALL    = ALLOW_U | ALLOW_M | ALLOW_TM | ALLOW_TRAPS;
export const NOTONL       = 0x00200000;
export const OPENDOOR     = 0x00400000;
export const UNLOCKDOOR   = 0x00800000;
export const BUSTDOOR     = 0x01000000;
export const ALLOW_ROCK   = 0x02000000;
export const ALLOW_WALL   = 0x04000000;
export const ALLOW_DIG    = 0x08000000;
export const ALLOW_BARS   = 0x10000000;
export const ALLOW_SANCT  = 0x20000000;
export const ALLOW_SSM    = 0x40000000;
export const NOGARLIC     = 0x80000000 | 0; // force signed 32-bit

// Monster attack result bitmask flags (src/uhitm.c and src/mhitm.c)
export const M_ATTK_MISS = 0x0;
export const M_ATTK_HIT = 0x1;
export const M_ATTK_DEF_DIED = 0x2;
export const M_ATTK_AGR_DIED = 0x4;
export const M_ATTK_AGR_DONE = 0x8;

// Monster creation flags (include/hack.h; consumed by src/makemon.c)
// Runtime fields:
// - makemon(..., mmflags) argument
// - monster instance init flow (inventory/group/sleep/name behavior)
export const NO_MM_FLAGS = 0;
export const NO_MINVENT = 0x00000001;
export const MM_NOWAIT = 0x00000002;
export const MM_NOCOUNTBIRTH = 0x00000004;
export const MM_IGNOREWATER = 0x00000008;
export const MM_ADJACENTOK = 0x00000010;
export const MM_NONAME = 0x00000040;
export const MM_EDOG = 0x00000800;
export const MM_ASLEEP = 0x00001000;
export const MM_NOGRP = 0x00002000;
export const MM_MALE = 0x00008000;
export const MM_FEMALE = 0x00010000;
export const MM_NOMSG = 0x00020000;
export const MM_NOEXCLAM = 0x00040000;
export const MM_IGNORELAVA = 0x00080000;

// Teleport target search flags (include/hack.h; src/teleport.c goodpos/enexto)
// Runtime fields: teleport goodpos/enexto entflags/gpflags args
export const GP_ALLOW_XY = 0x00200000;
export const GP_ALLOW_U = 0x00400000;
export const GP_CHECKSCARY = 0x00800000;
export const GP_AVOID_MONPOS = 0x01000000;

// Monster relocation flags (include/hack.h; src/teleport.c rloc/rloc_to)
// Runtime fields: rloc/rloc_to rlocflags args
export const RLOC_NONE = 0x00;
export const RLOC_ERR = 0x01;
export const RLOC_MSG = 0x02;
export const RLOC_NOMSG = 0x04;

// Hero teleport placement flags (include/hack.h; src/teleport.c teleds)
// Runtime fields: teleds/safe_teleds flags args
export const TELEDS_NO_FLAGS = 0;
export const TELEDS_ALLOW_DRAG = 1;
export const TELEDS_TELEPORT = 2;

// Dogfood classification enum (include/mextra.h dogfood_types; used by src/dog.c/dogmove.c)
export const DOGFOOD = 0;
export const CADAVER = DOGFOOD + 1;
export const ACCFOOD = CADAVER + 1;
export const MANFOOD = ACCFOOD + 1;
export const APPORT = MANFOOD + 1;
export const POISON = APPORT + 1;
export const UNDEF = POISON + 1;
export const TABU = UNDEF + 1;

// Hero-kill/xkilled flag bits (include/hack.h; used by src/mon.c xkilled())
export const XKILL_GIVEMSG = 0x0;
export const XKILL_NOMSG = 0x1;
export const XKILL_NOCORPSE = 0x2;
export const XKILL_NOCONDUCT = 0x4;

// Poison gas tolerance enum (src/mon.c m_poisongas_ok())
export const M_POISONGAS_OK = 2;
export const M_POISONGAS_MINOR = 1;
export const M_POISONGAS_BAD = 0;

// C ref: include/global.h MAXMONNO
export const MAXMONNO = 120;

// Wornmask bit flags (include/prop.h and include/youprop.h)
// Runtime fields:
// - object.owornmask
// - player equipment slots (weapon/armor/rings/amulet/quiver/etc.)
// - monster.misc_worn_check
export const W_ARM = 0x00000001;
export const W_ARMC = 0x00000002;
export const W_ARMH = 0x00000004;
export const W_ARMS = 0x00000008;
export const W_ARMG = 0x00000010;
export const W_ARMF = 0x00000020;
export const W_ARMU = 0x00000040;
export const W_ARMOR = W_ARM | W_ARMC | W_ARMH | W_ARMS | W_ARMG | W_ARMF | W_ARMU;
export const W_WEP = 0x00000100;
export const W_QUIVER = 0x00000200;
export const W_SWAPWEP = 0x00000400;
export const W_WEAPONS = W_WEP | W_SWAPWEP | W_QUIVER;
export const W_AMUL = 0x00010000;
export const W_RINGL = 0x00020000;
export const W_RINGR = 0x00040000;
export const W_RING = W_RINGL | W_RINGR;
export const W_TOOL = 0x00080000;
export const W_ACCESSORY = W_RING | W_AMUL | W_TOOL;
export const W_SADDLE = 0x00100000;
export const W_BALL = 0x00200000;
export const W_CHAIN = 0x00400000;

// Hero trap state enum (include/you.h enum utraptype)
// Runtime field: player.utraptype
export const TT_NONE = 0;
export const TT_BEARTRAP = TT_NONE + 1;
export const TT_PIT = TT_BEARTRAP + 1;
export const TT_WEB = TT_PIT + 1;
export const TT_LAVA = TT_WEB + 1;
export const TT_INFLOOR = TT_LAVA + 1;
export const TT_BURIEDBALL = TT_INFLOOR + 1;

// Trap trigger flags (include/hack.h; src/trap.c trigger_trap())
// Runtime field: trigger_trap(...) tflags argument
export const FORCETRAP = 0x01;
export const NOWEBMSG = 0x02;
export const FORCEBUNGLE = 0x04;
export const RECURSIVETRAP = 0x08;
export const TOOKPLUNGE = 0x10;
export const VIASITTING = 0x20;
export const FAILEDUNTRAP = 0x40;

// Item erosion kinds/results/flags (src/trap.c erode_obj*)
// Runtime fields:
// - erode_obj / erode_obj_player type/result/ef_flags arguments
// - object erosion counters (oeroded/oeroded2) driven by these enums
export const ERODE_BURN = 0;
export const ERODE_RUST = ERODE_BURN + 1;
export const ERODE_ROT = ERODE_RUST + 1;
export const ERODE_CORRODE = ERODE_ROT + 1;
export const ERODE_CRACK = ERODE_CORRODE + 1;
export const ER_NOTHING = 0;
export const ER_GREASED = 1;
export const ER_DAMAGED = 2;
export const ER_DESTROYED = 3;
export const EF_NONE = 0;
export const EF_GREASE = 0x01;
export const EF_DESTROY = 0x02;
export const EF_VERBOSE = 0x04;
export const EF_PAY = 0x08;

// Trap types (trap.h)
export const ALL_TRAPS = -1;
export const NO_TRAP = ALL_TRAPS + 1;
export const ARROW_TRAP = NO_TRAP + 1;
export const DART_TRAP = ARROW_TRAP + 1;
export const ROCKTRAP = DART_TRAP + 1;
export const SQKY_BOARD = ROCKTRAP + 1;
export const BEAR_TRAP = SQKY_BOARD + 1;
export const LANDMINE = BEAR_TRAP + 1;
export const ROLLING_BOULDER_TRAP = LANDMINE + 1;
export const SLP_GAS_TRAP = ROLLING_BOULDER_TRAP + 1;
export const RUST_TRAP = SLP_GAS_TRAP + 1;
export const FIRE_TRAP = RUST_TRAP + 1;
export const PIT = FIRE_TRAP + 1;
export const SPIKED_PIT = PIT + 1;
export const HOLE = SPIKED_PIT + 1;
export const TRAPDOOR = HOLE + 1;
export const TELEP_TRAP = TRAPDOOR + 1;
export const LEVEL_TELEP = TELEP_TRAP + 1;
export const MAGIC_PORTAL = LEVEL_TELEP + 1;
export const WEB = MAGIC_PORTAL + 1;
export const STATUE_TRAP = WEB + 1;
export const MAGIC_TRAP = STATUE_TRAP + 1;
export const ANTI_MAGIC = MAGIC_TRAP + 1;
export const POLY_TRAP = ANTI_MAGIC + 1;
export const VIBRATING_SQUARE = POLY_TRAP + 1;
export const TRAPPED_DOOR = VIBRATING_SQUARE + 1;
export const TRAPPED_CHEST = TRAPPED_DOOR + 1;
export const TRAPNUM = TRAPPED_CHEST + 1;

// Trap function results (trap.h enum trap_result)
export const Trap_Effect_Finished = 0;
export const Trap_Is_Gone = 0;
export const Trap_Caught_Mon = 1;
export const Trap_Killed_Mon = 2;
export const Trap_Moved_Mon = 3;

// Trap helpers (trap.h)
export function is_pit(ttyp) { return ttyp === PIT || ttyp === SPIKED_PIT; }
export function is_hole(ttyp) { return ttyp === HOLE || ttyp === TRAPDOOR; }
export function undestroyable_trap(ttyp) {
    return ttyp === MAGIC_PORTAL || ttyp === VIBRATING_SQUARE;
}

// Trap flags for mktrap
export const MKTRAP_NOFLAGS = 0;
export const MKTRAP_SEEN = 0x01;
export const MKTRAP_MAZEFLAG = 0x02;
export const MKTRAP_NOSPIDERONWEB = 0x04;
export const MKTRAP_NOVICTIM = 0x08;

// Intrinsic property indices (prop.h)
// C ref: include/prop.h — enum prop_types (Property #0 unused)
export const FIRE_RES = 1;
export const COLD_RES = FIRE_RES + 1;
export const SLEEP_RES = COLD_RES + 1;
export const DISINT_RES = SLEEP_RES + 1;
export const SHOCK_RES = DISINT_RES + 1;
export const POISON_RES = SHOCK_RES + 1;
export const ACID_RES = POISON_RES + 1;
export const STONE_RES = ACID_RES + 1;
export const DRAIN_RES = STONE_RES + 1;
export const SICK_RES = DRAIN_RES + 1;
export const INVULNERABLE = SICK_RES + 1;
export const ANTIMAGIC = INVULNERABLE + 1;
export const STUNNED = ANTIMAGIC + 1;
export const CONFUSION = STUNNED + 1;
export const BLINDED = CONFUSION + 1;
export const DEAF = BLINDED + 1;
export const SICK = DEAF + 1;
export const STONED = SICK + 1;
export const STRANGLED = STONED + 1;
export const VOMITING = STRANGLED + 1;
export const GLIB = VOMITING + 1;
export const SLIMED = GLIB + 1;
export const HALLUC = SLIMED + 1;
export const HALLUC_RES = HALLUC + 1;
export const FUMBLING = HALLUC_RES + 1;
export const WOUNDED_LEGS = FUMBLING + 1;
export const SLEEPY = WOUNDED_LEGS + 1;
export const HUNGER = SLEEPY + 1;
export const SEE_INVIS = HUNGER + 1;
export const TELEPAT = SEE_INVIS + 1;
export const WARNING = TELEPAT + 1;
export const WARN_OF_MON = WARNING + 1;
export const WARN_UNDEAD = WARN_OF_MON + 1;
export const SEARCHING = WARN_UNDEAD + 1;
export const CLAIRVOYANT = SEARCHING + 1;
export const INFRAVISION = CLAIRVOYANT + 1;
export const DETECT_MONSTERS = INFRAVISION + 1;
export const BLND_RES = DETECT_MONSTERS + 1;
export const ADORNED = BLND_RES + 1;
export const INVIS = ADORNED + 1;
export const DISPLACED = INVIS + 1;
export const STEALTH = DISPLACED + 1;
export const AGGRAVATE_MONSTER = STEALTH + 1;
export const CONFLICT = AGGRAVATE_MONSTER + 1;
export const JUMPING = CONFLICT + 1;
export const TELEPORT = JUMPING + 1;
export const TELEPORT_CONTROL = TELEPORT + 1;
export const LEVITATION = TELEPORT_CONTROL + 1;
export const FLYING = LEVITATION + 1;
export const WWALKING = FLYING + 1;
export const SWIMMING = WWALKING + 1;
export const MAGICAL_BREATHING = SWIMMING + 1;
export const PASSES_WALLS = MAGICAL_BREATHING + 1;
export const SLOW_DIGESTION = PASSES_WALLS + 1;
export const HALF_SPDAM = SLOW_DIGESTION + 1;
export const HALF_PHDAM = HALF_SPDAM + 1;
export const REGENERATION = HALF_PHDAM + 1;
export const ENERGY_REGENERATION = REGENERATION + 1;
export const PROTECTION = ENERGY_REGENERATION + 1;
export const PROT_FROM_SHAPE_CHANGERS = PROTECTION + 1;
export const POLYMORPH = PROT_FROM_SHAPE_CHANGERS + 1;
export const POLYMORPH_CONTROL = POLYMORPH + 1;
export const UNCHANGING = POLYMORPH_CONTROL + 1;
export const FAST = UNCHANGING + 1;
export const REFLECTING = FAST + 1;
export const FREE_ACTION = REFLECTING + 1;
export const FIXED_ABIL = FREE_ACTION + 1;
export const LIFESAVED = FIXED_ABIL + 1;
export const LAST_PROP = LIFESAVED;

// Intrinsic bitmask constants (prop.h)
// C ref: include/prop.h — bitmask for intrinsic field
export const TIMEOUT = 0x00FFFFFF;     // timeout portion of intrinsic
export const FROMEXPER = 0x01000000;   // from role/experience
export const FROM_RACE = 0x02000000;   // C's FROMRACE, from race/experience
export const FROMOUTSIDE = 0x04000000; // from outside source (corpse, potion)
export const INTRINSIC = (FROMEXPER | FROM_RACE | FROMOUTSIDE);
export const FROM_FORM = 0x10000000;   // from polymorph form
export const I_SPECIAL = 0x20000000;   // property-specific flag
// Temporary alias used by existing imports.
export const FROM_ROLE = FROMEXPER;

// Sickness types (C ref: you.h usick_type)
export const SICK_VOMITABLE = 0x01;    // food poisoning
export const SICK_NONVOMITABLE = 0x02; // illness (from corpse, etc.)


// --------------------------------------------------------------------------
// Merged from former symbol definitions module
// --------------------------------------------------------------------------


/**
 * const.js - NetHack 5.0 symbol and color definitions
 *
 * Ported from the following C source files:
 *   - include/color.h      (color constants)
 *   - include/defsym.h     (PCHAR, MONSYMS, OBJCLASS definitions)
 *   - include/sym.h        (symbol enums, warning symbols)
 *   - include/rm.h         (level location types)
 *   - include/trap.h       (trap type constants)
 *   - src/drawing.c        (drawing arrays, warning symbols)
 */

// ==========================================================================
// 1. Color Constants (from include/color.h, lines 14-30)
// ==========================================================================

export const CLR_MAX            = 16;

export const BRIGHT             = 8;   // half-way point for tty color systems

// Color aliases (from include/color.h, lines 37-55)
// Material/object colors (moved from terminal.js — game-specific, not terminal-generic)
export const HI_METAL           = CLR_CYAN;
export const HI_WOOD            = CLR_BROWN;
export const HI_GOLD            = CLR_YELLOW;
export const HI_ZAP             = CLR_BRIGHT_BLUE;
export const HI_DOMESTIC        = CLR_WHITE;          // for player + pets
export const HI_LORD            = CLR_MAGENTA;        // for high-end monsters
export const HI_OVERLORD        = CLR_BRIGHT_MAGENTA; // for few uniques

export const HI_OBJ             = CLR_MAGENTA;
export const HI_COPPER          = CLR_YELLOW;
export const HI_SILVER          = CLR_GRAY;
export const HI_LEATHER         = CLR_BROWN;
export const HI_CLOTH           = CLR_BROWN;
export const HI_ORGANIC         = CLR_BROWN;
export const HI_PAPER           = CLR_WHITE;
export const HI_GLASS           = CLR_BRIGHT_CYAN;
export const HI_MINERAL         = CLR_GRAY;
export const DRAGON_SILVER      = CLR_BRIGHT_CYAN;
// [CONST_SYMBOLS content removed — now in symbols.js]

export const MAXEXPCHARS = 9;                               // number of explosion characters

// ==========================================================================
// 3. Level Type Constants (from include/rm.h, lines 55-97)
//    enum levl_typ_types
// ==========================================================================

export const MATCH_WALL      = 38;
export const INVALID_TYPE    = 127;

// Level type utility macros (from include/rm.h, lines 104-128)
export function IS_SDOOR(typ)      { return typ === SDOOR; }
// C ref: rm.h — IS_TREE includes STONE on arboreal levels
// C reads svl.level directly; callers holding an explicit state pass it here.
export function IS_TREE(typ, state = game) { return typ === TREE || (state?.level?.flags?.arboreal && typ === STONE); }
export function ZAP_POS(typ)       { return typ >= POOL; }
export function SPACE_POS(typ)     { return typ > DOOR; }
export function IS_THRONE(typ)     { return typ === THRONE; }
export function IS_FOUNTAIN(typ)   { return typ === FOUNTAIN; }
export function IS_SINK(typ)       { return typ === SINK; }
export function IS_GRAVE(typ)      { return typ === GRAVE; }
export function IS_ALTAR(typ)      { return typ === ALTAR; }
export function IS_AIR(typ)        { return typ === AIR || typ === CLOUD; }
export function IS_SOFT(typ)       { return typ === AIR || typ === CLOUD || IS_POOL(typ); }

// ==========================================================================
// 6. Trap Type Constants (from include/trap.h, lines 57-94)
//    enum trap_types
// ==========================================================================


// Trap utility macros (from include/trap.h)
export function is_magical_trap(ttyp) {
    return ttyp === TELEP_TRAP || ttyp === LEVEL_TELEP
        || ttyp === MAGIC_TRAP || ttyp === ANTI_MAGIC
        || ttyp === POLY_TRAP;
}
export function is_xport(ttyp) { return ttyp >= TELEP_TRAP && ttyp <= MAGIC_PORTAL; }

// trap_to_defsym/defsym_to_trap moved to symbols.js (depends on S_arrow_trap)

// MAXTCHARS: number of trap characters (from include/sym.h, line 92)
export const MAXTCHARS = TRAPNUM - 1;

// ==========================================================================
// 7. Warning Symbols (from src/drawing.c, lines 39-52)
//    6 warning levels (WARNCOUNT = 6)
// ==========================================================================

export const WARNCOUNT = 6;

export const def_warnsyms = [
    // level 0: white warning
    { ch: '0', desc: "unknown creature causing you worry",    color: CLR_WHITE },
    // level 1: pink warning
    { ch: '1', desc: "unknown creature causing you concern",  color: CLR_RED },
    // level 2: red warning
    { ch: '2', desc: "unknown creature causing you anxiety",  color: CLR_RED },
    // level 3: ruby warning
    { ch: '3', desc: "unknown creature causing you disquiet", color: CLR_RED },
    // level 4: purple warning
    { ch: '4', desc: "unknown creature causing you alarm",    color: CLR_MAGENTA },
    // level 5: black warning
    { ch: '5', desc: "unknown creature causing you dread",    color: CLR_BRIGHT_MAGENTA },
];

// ==========================================================================
// 8. CSS Color Mapping for Browser Rendering
//    Maps NetHack CLR_* constants to CSS color strings
// ==========================================================================

const cssColorMap = [
    /* CLR_BLACK          0 */ "#555",   // dark gray (pure black invisible on black bg)
    /* CLR_RED            1 */ "#a00",
    /* CLR_GREEN          2 */ "#0a0",
    /* CLR_BROWN          3 */ "#a50",
    /* CLR_BLUE           4 */ "#00a",
    /* CLR_MAGENTA        5 */ "#a0a",
    /* CLR_CYAN           6 */ "#0aa",
    /* CLR_GRAY           7 */ "#ccc",
    /* NO_COLOR           8 */ "#f80",   // bright orange (NO_COLOR / CLR_ORANGE alias)
    /* CLR_ORANGE         9 */ "#f80",
    /* CLR_BRIGHT_GREEN  10 */ "#0f0",
    /* CLR_YELLOW        11 */ "#ff0",
    /* CLR_BRIGHT_BLUE   12 */ "#55f",
    /* CLR_BRIGHT_MAGENTA 13 */ "#f5f",
    /* CLR_BRIGHT_CYAN   14 */ "#0ff",
    /* CLR_WHITE         15 */ "#fff",
];

/**
 * Convert a NetHack color constant to a CSS color string suitable
 * for browser rendering on a dark background.
 *
 * @param {number} color - A CLR_* constant (0-15) or NO_COLOR (8)
 * @returns {string} CSS color string (hex)
 */
export function colorToCSS(color) {
    if (color >= 0 && color < cssColorMap.length) {
        return cssColorMap[color];
    }
    return cssColorMap[CLR_GRAY]; // fallback to gray
}

// ==========================================================================
// Misc Symbol Constants (from include/sym.h, lines 111-118)
// ==========================================================================

export const SYM_NOTHING       = 0;
export const SYM_UNEXPLORED    = 1;
export const SYM_BOULDER       = 2;
export const SYM_INVISIBLE     = 3;
export const SYM_PET_OVERRIDE  = 4;
export const SYM_HERO_OVERRIDE = 5;
export const MAXOTHER          = 6;

// Symbol parse range (from include/sym.h, lines 58-65)
export const SYM_INVALID       = 0;
export const SYM_CONTROL       = 1;
export const SYM_PCHAR         = 2;
export const SYM_OC            = 3;
export const SYM_MON           = 4;
export const SYM_OTH           = 5;

// Cmap classification helpers — moved to drawing.js (depend on S_* from symbols.js)

// ==========================================================================
// DECgraphics Symbol Set
// C ref: dat/symbols DECgraphics symset
// These are the raw VT100 alternate-character bytes. display.js wraps them
// with SO/SI so tty output matches recorded C sessions exactly.
// ==========================================================================

export const decgraphics = [
    // Walls and corners (matching defsyms indices 1-11)
    'x',  // S_vwall (1)   - vertical rule
    'q',  // S_hwall (2)   - horizontal rule
    'l',  // S_tlcorn (3)  - top left corner
    'k',  // S_trcorn (4)  - top right corner
    'm',  // S_blcorn (5)  - bottom left
    'j',  // S_brcorn (6)  - bottom right
    'n',  // S_crwall (7)  - cross
    'v',  // S_tuwall (8)  - T up
    'w',  // S_tdwall (9)  - T down
    'u',  // S_tlwall (10) - T left
    't',  // S_trwall (11) - T right
];

// def_char_to_objclass — moved to drawing.js (depends on MAXOCLASSES, def_oc_syms)

// def_char_is_furniture: canonical version in drawing.js

// C global structs from decl.c — module-level state for symbol sets
// Note: init functions lost array indices in autotranslation; showsyms/primary_syms/rogue_syms
// are scalars here (last-write-wins) rather than arrays. Functional but imprecise.
export const gs = { showsyms: null, symset: [{ name: null, handling: 0, nocolor: 0 }, { name: null, handling: 0, nocolor: 0 }] };
export const gp = { primary_syms: null, pl_race: null, plinemsg_types: null };
const gr = { rogue_syms: null };

// init_symbols, init_showsyms, init_primary_symbols, init_rogue_symbols:
// Canonical versions in drawing.js. These were autotranslated duplicates
// that used defsyms (from symbols.js), creating a const→symbols→monsters→const
// cycle. Removed to keep the constant DAG acyclic.

// Autotranslated from symbols.c:306
export function update_primary_symset(symp, val) {
  gp.primary_syms = val;
}

// Autotranslated from symbols.c:312
export function update_rogue_symset(symp, val) {
  gr.rogue_syms = val;
}

// symset_is_compatible — moved to drawing.js

// Autotranslated from symbols.c:656
const known_handling = ["UNKNOWN", "IBM", "DEC", "UTF8", null];

export function set_symhandling(handling, which_set) {
  let i = 0;
  gs.symset[which_set].handling = H_UNK;
  while (known_handling[i]) {
    if (lcase(known_handling[i]) === lcase(handling)) { gs.symset[which_set].handling = i; return; }
    i++;
  }
}

// free_symsets, savedsym_free, savedsym_add, savedsym_strbuf, parsesymbols
// — moved to drawing.js (depend on symbols.js / hacklib.js)
// AUTO-IMPORT-BEGIN: CONST_WEAPON_SKILLS
// Auto-imported weapon/skill constants from C headers
// Sources: skills.h, monst.h

// Skill constants — cf. skills.h enum p_skills
export const P_NONE = 0;
export const P_DAGGER = P_NONE + 1;
export const P_KNIFE = P_DAGGER + 1;
export const P_AXE = P_KNIFE + 1;
export const P_PICK_AXE = P_AXE + 1;
export const P_SHORT_SWORD = P_PICK_AXE + 1;
export const P_BROAD_SWORD = P_SHORT_SWORD + 1;
export const P_LONG_SWORD = P_BROAD_SWORD + 1;
export const P_TWO_HANDED_SWORD = P_LONG_SWORD + 1;
export const P_SABER = P_TWO_HANDED_SWORD + 1;
export const P_CLUB = P_SABER + 1;
export const P_MACE = P_CLUB + 1;
export const P_MORNING_STAR = P_MACE + 1;
export const P_FLAIL = P_MORNING_STAR + 1;
export const P_HAMMER = P_FLAIL + 1;
export const P_QUARTERSTAFF = P_HAMMER + 1;
export const P_POLEARMS = P_QUARTERSTAFF + 1;
export const P_SPEAR = P_POLEARMS + 1;
export const P_TRIDENT = P_SPEAR + 1;
export const P_LANCE = P_TRIDENT + 1;
export const P_BOW = P_LANCE + 1;
export const P_SLING = P_BOW + 1;
export const P_CROSSBOW = P_SLING + 1;
export const P_DART = P_CROSSBOW + 1;
export const P_SHURIKEN = P_DART + 1;
export const P_BOOMERANG = P_SHURIKEN + 1;
export const P_WHIP = P_BOOMERANG + 1;
export const P_UNICORN_HORN = P_WHIP + 1;
export const P_ATTACK_SPELL = P_UNICORN_HORN + 1;
export const P_HEALING_SPELL = P_ATTACK_SPELL + 1;
export const P_DIVINATION_SPELL = P_HEALING_SPELL + 1;
export const P_ENCHANTMENT_SPELL = P_DIVINATION_SPELL + 1;
export const P_CLERIC_SPELL = P_ENCHANTMENT_SPELL + 1;
export const P_ESCAPE_SPELL = P_CLERIC_SPELL + 1;
export const P_MATTER_SPELL = P_ESCAPE_SPELL + 1;
export const P_BARE_HANDED_COMBAT = P_MATTER_SPELL + 1;
export const P_TWO_WEAPON_COMBAT = P_BARE_HANDED_COMBAT + 1;
export const P_RIDING = P_TWO_WEAPON_COMBAT + 1;
export const P_NUM_SKILLS = P_RIDING + 1;

export const P_FIRST_WEAPON = P_DAGGER;
export const P_LAST_WEAPON = P_UNICORN_HORN;
export const P_FIRST_SPELL = P_ATTACK_SPELL;
export const P_LAST_SPELL = P_MATTER_SPELL;
export const P_FIRST_H_TO_H = P_BARE_HANDED_COMBAT;
export const P_LAST_H_TO_H = P_RIDING;
export const P_MARTIAL_ARTS = P_BARE_HANDED_COMBAT;
export const P_SKILL_LIMIT = 60;

// Skill levels — cf. skills.h enum skill_levels
export const P_ISRESTRICTED = 0;
export const P_UNSKILLED = P_ISRESTRICTED + 1;
export const P_BASIC = P_UNSKILLED + 1;
export const P_SKILLED = P_BASIC + 1;
export const P_EXPERT = P_SKILLED + 1;
export const P_MASTER = P_EXPERT + 1;
export const P_GRAND_MASTER = P_MASTER + 1;

// Monster weapon_check states — cf. monst.h enum wpn_chk_flags
export const NO_WEAPON_WANTED = 0;
export const NEED_WEAPON = NO_WEAPON_WANTED + 1;
export const NEED_RANGED_WEAPON = NEED_WEAPON + 1;
export const NEED_HTH_WEAPON = NEED_RANGED_WEAPON + 1;
export const NEED_PICK_AXE = NEED_HTH_WEAPON + 1;
export const NEED_AXE = NEED_PICK_AXE + 1;
export const NEED_PICK_OR_AXE = NEED_AXE + 1;

// Distance limits (hack.h)
export const BOLT_LIM = 8;
export const AKLYS_LIM = BOLT_LIM / 2;
// AUTO-IMPORT-END: CONST_WEAPON_SKILLS
// AUTO-IMPORT-BEGIN: CONST_ALL_HEADERS_POST
// Auto-imported header constants (post-symbol pass)
// Source dir: nethack-c/upstream/include
//
// Rules:
// - include object-like #define macros (not function-like) and enum constants
// - include only const-style expressions (no runtime/lowercase identifiers)
// - preserve include dependency order and in-header declaration order
// - emit only when dependencies are resolvable at this marker location
// - non-emittable blacklist count: 16

// Added direct exports: 35
// Deferred unresolved const-style macros: 5
// ===== prop.h =====
export const LEFT_RING = W_RINGL;
export const RIGHT_RING = W_RINGR;
export const LEFT_SIDE = LEFT_RING;
export const RIGHT_SIDE = RIGHT_RING;
export const BOTH_SIDES = (LEFT_SIDE | RIGHT_SIDE);
export const WORN_ARMOR = W_ARM;
export const WORN_CLOAK = W_ARMC;
export const WORN_HELMET = W_ARMH;
export const WORN_SHIELD = W_ARMS;
export const WORN_GLOVES = W_ARMG;
export const WORN_BOOTS = W_ARMF;
export const WORN_AMUL = W_AMUL;
export const WORN_BLINDF = W_TOOL;
export const WORN_SHIRT = W_ARMU;

// ===== botl.h =====
export const HL_ATTCLR_NONE = CLR_MAX + 1;
export const HL_ATTCLR_BOLD = CLR_MAX + 2;
export const HL_ATTCLR_DIM = CLR_MAX + 3;
export const HL_ATTCLR_ITALIC = CLR_MAX + 4;
export const HL_ATTCLR_ULINE = CLR_MAX + 5;
export const HL_ATTCLR_BLINK = CLR_MAX + 6;
export const HL_ATTCLR_INVERSE = CLR_MAX + 7;
export const BL_ATTCLR_MAX = CLR_MAX + 8;

// ===== vision.h =====
export const NUM_LS_SOURCES = (LS_MONSTER + 1);

// ===== timeout.h =====
export const NUM_TIME_FUNCS = (MELT_ICE_AWAY + 1);

// ===== hack.h =====
export const MAXLINFO = (MAXDUNGEON * MAXLEVEL);
export const BUC_ALLBKNOWN = (BUC_BLESSED | BUC_CURSED | BUC_UNCURSED);
export const BUCX_TYPES = (BUC_ALLBKNOWN | BUC_UNKNOWN);

// ===== wincurs.h =====
export const DIALOG_BORDER_COLOR = CLR_MAGENTA;
export const ALERT_BORDER_COLOR = CLR_RED;
export const SCROLLBAR_COLOR = CLR_MAGENTA;
export const SCROLLBAR_BACK_COLOR = CLR_BLACK;
export const HIGHLIGHT_COLOR = CLR_WHITE;
export const MORECOLOR = CLR_ORANGE;

export const DEFERRED_HEADER_CONST_MACROS = Object.freeze([
    "SYM_OFF_O (hack.h)",
    "SYM_OFF_M (hack.h)",
    "SYM_OFF_W (hack.h)",
    "SYM_OFF_X (hack.h)",
    "SYM_MAX (hack.h)",
]);

export const DEFERRED_HEADER_CONST_MACRO_DETAILS = Object.freeze([
    Object.freeze({
        name: "SYM_OFF_O",
        source: "hack.h",
        missingDeps: Object.freeze(["MAXPCHARS"]),
        rootMissingDeps: Object.freeze(["MAXPCHARS"]),
        expr: "(SYM_OFF_P + MAXPCHARS)",
    }),
    Object.freeze({
        name: "SYM_OFF_M",
        source: "hack.h",
        missingDeps: Object.freeze(["MAXOCLASSES", "SYM_OFF_O"]),
        rootMissingDeps: Object.freeze(["MAXOCLASSES", "MAXPCHARS"]),
        expr: "(SYM_OFF_O + MAXOCLASSES)",
    }),
    Object.freeze({
        name: "SYM_OFF_W",
        source: "hack.h",
        missingDeps: Object.freeze(["MAXMCLASSES", "SYM_OFF_M"]),
        rootMissingDeps: Object.freeze(["MAXMCLASSES", "MAXOCLASSES", "MAXPCHARS"]),
        expr: "(SYM_OFF_M + MAXMCLASSES)",
    }),
    Object.freeze({
        name: "SYM_OFF_X",
        source: "hack.h",
        missingDeps: Object.freeze(["SYM_OFF_W"]),
        rootMissingDeps: Object.freeze(["MAXMCLASSES", "MAXOCLASSES", "MAXPCHARS"]),
        expr: "(SYM_OFF_W + WARNCOUNT)",
    }),
    Object.freeze({
        name: "SYM_MAX",
        source: "hack.h",
        missingDeps: Object.freeze(["SYM_OFF_X"]),
        rootMissingDeps: Object.freeze(["MAXMCLASSES", "MAXOCLASSES", "MAXPCHARS"]),
        expr: "(SYM_OFF_X + MAXOTHER)",
    }),
]);

export const DEFERRED_HEADER_CONST_ROOT_BLOCKERS = Object.freeze([
    Object.freeze({
        name: "MAXPCHARS",
        count: 5,
        ownerHint: "symbols.js",
    }),
    Object.freeze({
        name: "MAXOCLASSES",
        count: 4,
        ownerHint: "objects.js",
    }),
    Object.freeze({
        name: "MAXMCLASSES",
        count: 3,
        ownerHint: "symbols.js",
    }),
]);

export const HEADER_MACRO_NON_EMITTABLE = Object.freeze([
    "B: objects.h alias; owned by objects.js with objclass.h direction constants",
    "BUILD_DATE: build-time string from date.h; js/mdlib.js RECORDER_BUILD_DATE holds the recorder's",
    "BUILD_TIME: build-time integer from date.h; no reader in the port",
    "COPYRIGHT_BANNER_C: build-specific version string from date.h; js/mdlib.js bannerc_string() builds it",
    "DLBFILE: platform/filesystem path constant; not used in web runtime",
    "DUMPLOG_FILE: platform/filesystem path template; not used in web runtime",
    "HACKDIR: platform/filesystem path constant; not used in web runtime",
    "NROFARTIFACTS: owned by artifact.js (derived from AFTER_LAST_ARTIFACT)",
    "N_DIRS_Z: kept manual with direction arrays and DIR_* ordering contract",
    "P: objects.h alias; owned by objects.js with objclass.h direction constants",
    "PAPER: objects.h alias; owned by objects.js material constants",
    "S: objects.h alias; owned by objects.js with objclass.h direction constants",
    "SHOP_WALL_DMG: depends on runtime ACURRSTR (not a pure constant)",
    "SOUNDLIBONLY: macro alias to UNUSED (compile-time annotation)",
    "UNDEFINED_PTR: C pointer sentinel (NULL), not meaningful as JS const",
    "VOICEONLY: macro alias to UNUSED (compile-time annotation)",
]);
// AUTO-IMPORT-END: CONST_ALL_HEADERS_POST

// permonst.h constants (blacklisted header, manually maintained)
export const NON_PM = -1;
export const LOW_PM = 0;
export const LEAVESTATUE = NON_PM - 1;
export const NATTK = 6;
export const NORMAL_SPEED = 12;

// ========================================================================
// C macro accessors for monster/object extra fields
// C: ESHK(mtmp) → ((struct eshk *)(mtmp)->mextra->eshk)
// JS: ESHK(mtmp) → mtmp.mextra?.eshk
// ========================================================================
export function ESHK(mtmp) { return mtmp?.mextra?.eshk; }
export function EPRI(mtmp) { return mtmp?.mextra?.epri; }
export function EMIN(mtmp) { return mtmp?.mextra?.emin; }
export function EGD(mtmp) { return mtmp?.mextra?.egd; }
export function EDOG(mtmp) { return mtmp?.mextra?.edog; }
export function EBONES(mtmp) { return mtmp?.mextra?.ebones; }
export function MCORPSENM(mtmp) { return mtmp?.mextra?.mcorpsenm ?? -1; }

export function has_eshk(mtmp) { return !!mtmp?.mextra?.eshk; }
export function has_epri(mtmp) { return !!mtmp?.mextra?.epri; }
export function has_emin(mtmp) { return !!mtmp?.mextra?.emin; }
export function has_egd(mtmp) { return !!mtmp?.mextra?.egd; }
export function has_edog(mtmp) { return !!mtmp?.mextra?.edog; }
export function has_ebones(mtmp) { return !!mtmp?.mextra?.ebones; }
// mextra.h:234 pairs the record's presence with a species check, because
// newmcorpsenm() allocates the field and leaves NON_PM in it. MCORPSENM()
// above answers NON_PM for a monster carrying no mextra at all, so the
// species test alone would already be false there; the presence test is
// kept because C has it.
export function has_mcorpsenm(mtmp) {
    return !!mtmp?.mextra && MCORPSENM(mtmp) !== NON_PM;
}

// Object extra accessors
// C: ONAME(obj) → ((char *)(obj)->oextra->oname)
// Copies: obj.h ONAME() is also ported as invent.js oname(). A change to it
// must reach every copy.
export function ONAME(obj) { return obj?.oextra?.oname || ''; }
export function has_oname(obj) { return !!obj?.oextra?.oname; }
export function OMONST(obj) { return obj?.oextra?.omonst; }
// C: mextra.h MGIVENNAME(mon) ((mon)->mextra->mgivenname) and has_mgivenname().
// The name has one home, mextra.mgivenname; scripts/mgivenname-home.test.mjs
// fails when game code reads or writes a monster's top-level mgivenname.
export function MGIVENNAME(mtmp) { return mtmp?.mextra?.mgivenname || ''; }
export function has_mgivenname(mtmp) { return !!mtmp?.mextra?.mgivenname; }

// C ref: you.h:554 — #define Upolyd (u.umonnum != u.umonster). The macro reads
// the two monster indexes, not the polymorph timer: polyself.c polyman()
// restores u.umonnum (210) before it clears u.mtimedone (216), so between
// those two statements the timer still answers TRUE and the macro FALSE.
// The single argument is the hero struct, so every call site passes `state.u`.
export function Upolyd(player) {
    return player?.umonnum !== player?.umonster;
}

// C ref: you.h:555 — #define Ugender ((Upolyd ? u.mfemale : flags.female)
// ? 1 : 0). A polymorphed hero shows the gender of the form she wears, which
// polyself.c stores in u.mfemale; otherwise her own flags.female answers.
// The result is an mgender enum value, so 0 is MALE and 1 is FEMALE.
//
// Unlike Upolyd() directly above, the single argument is the whole game state
// rather than the hero struct, because C's macro reads flags.female, which
// lives outside u. The two are ported from adjacent C lines and read alike, so
// the difference is worth stating here: handing this a hero struct answers
// MALE for a female hero, silently, since neither the umonnum comparison nor
// the flags lookup finds anything on it.
export function Ugender(state = game) {
    return (Upolyd(state?.u) ? state?.u?.mfemale : state?.flags?.female)
        ? 1 : 0;
}

// C ref: you.h:315 — #define uhim() (genders[flags.female ? 1 : 0].him), the
// hero's objective pronoun, "him" or "her". Unlike Ugender() directly above it
// ignores u.mfemale, so a polymorphed hero is still named by her own gender.
// zap.c zhitu():4582 splices it into "<bolt> zapped by <uhim()>self".
export function uhim(state = game) {
    return genders[state?.flags?.female ? 1 : 0].him;
}

// C ref: you.h:316 -- #define uhis() (genders[flags.female ? 1 : 0].his),
// the hero's possessive pronoun, "his" or "her", by the same flag as uhim().
export function uhis(state = game) {
    return genders[state?.flags?.female ? 1 : 0].his;
}

// C ref: you.h:314 -- #define uhe() (genders[flags.female ? 1 : 0].he),
// the hero's subjective pronoun, "he" or "she".
export function uhe(state = game) {
    return genders[state?.flags?.female ? 1 : 0].he;
}

// Canonical macros — previously duplicated as local stubs in 15+ files
// C ref: you.h:562 u_at(). The optional state argument matches the rest of the
// port's calling convention; the module-global default preserves the reading
// every other canonical macro in this block does.
export function u_at(x, y, state = game) {
    return state?.u?.ux === x && state?.u?.uy === y;
}
// C ref: rm.h:500 OBJ_AT(). The optional state argument matches u_at() above:
// dig.c rot_corpse() asks this question about the state its timer is running
// against.
export function OBJ_AT(x, y, state = game) {
    return Boolean(state?.level?.objects?.[x]?.[y]);
}
// Copies: obj.h Has_contents() is also ported as mkobj.js hasContents(). A
// change to it must reach every copy.
export function Has_contents(obj) { return obj?.cobj != null; }
// C ref: hack.h:1538 `#define AC_VALUE(AC) ((AC) >= 0 ? (AC) : -rnd(-(AC)))`.
// "very high armor protection does not achieve invulnerability": a negative
// armor class is re-rolled rather than used, so a hero whose armor class has
// gone below zero spends a draw here and mhitu.c mattacku()'s and zap.c
// zap_hit()'s differentials stop being pure calculations. `random` is passed
// in because this file holds no game-random import.
export function AC_VALUE(ac, random) {
    return ac >= 0 ? ac : -random.rnd(-ac);
}
// C ref: monst.h:73-74. The mask matters: m_ap_type also carries M_AP_F_DKNOWN
// (0x8), so an unmasked read answers truthy for a monster whose appearance type
// is M_AP_NOTHING and whose display-known flag is set.
export function M_AP_TYPE(mon) { return (mon?.m_ap_type ?? 0) & M_AP_TYPMASK; }
// C ref: monst.h:250 engulfing_u(). The optional state argument matches
// u_at() above; C reads the one global hero, and every caller here threads the
// state it is already working on.
export function engulfing_u(mon, state = game) { return state?.u?.uswallow && state?.u?.ustuck === mon; }
// C ref: monst.h:251, `#define helpless(mon) ((mon)->msleeping ||
// !(mon)->mcanmove)`. Those two fields and no others: mfrozen, mtrapped and
// meating look related and are separate C terms, which every caller that wants
// one spells out beside this call the way C does.
//
// Both fields are written as 0/1 by some owners and as false/true by others,
// so both operands are read for truth rather than compared.
export function helpless(mon) {
    return Boolean(mon.msleeping) || !mon.mcanmove;
}
// C ref: monst.h:285, `#define ismnum(x) ((x) >= LOW_PM && (x) < NUMMONS)`.
// Both bounds matter: callers pass indices that can come from saved or
// generated data (u.ulycn, corpsenm, cham), and an index at or past NUMMONS
// answers TRUE without the upper test and then indexes past the end of
// state.mons.
//
// It also accepts a monster type an extension module added after the native
// table's terminator (phase2/extensions/API.md, "Where types go": monsters
// are numbered from NUMMONS), so every validity test on a monster index (a
// corpse's, statue's, egg's or tin's corpsenm, a monster's own species)
// admits a module species. Testing an index against NUMMONS directly would
// reject one; scripts/monster-index-range.test.mjs fails if such a test
// returns. Loops over the native table (random generation, genocide, name
// lookup) still stop at NUMMONS, as C's do.
export function ismnum(pm, state = game) {
    return Number.isInteger(pm) && pm >= LOW_PM
        && (pm < NUMMONS || Boolean(state?.mons?.[pm]?.mod_id));
}

// ── Level classification predicates (C: dungeon.h macros) ──
// Each reads the dungeon topology (C's svd.dungeon_topology, fixed for a game)
// from `state`.
export function In_quest(uz, state = game) { return (uz ?? state?.u?.uz)?.dnum === state?.quest_dnum; }
// Copies: dungeon.h In_endgame() is also ported as makemon.js inEndgame(),
// monmove.js inEndgame() and teleport.js inEndgame(). A change to it must
// reach every copy.
export function In_endgame(uz, state = game) { const lev = uz ?? state?.u?.uz; const al = state?.astral_level; return !!lev && !!al && lev.dnum === al.dnum; }
export function Is_astralevel(uz, state = game) { return In_endgame(uz, state) && (uz ?? state?.u?.uz)?.dlevel === 1; }
// dungeon.h:142. C's tutorial_dnum is always a valid dungeon number; this port
// leaves game.tutorial_dnum undefined when the topology holds no tutorial, so
// the integer test keeps an undefined dnum from matching an undefined dnum.
export function In_tutorial(uz, state = game) { const lev = uz ?? state?.u?.uz; return !!lev && Number.isInteger(state?.tutorial_dnum) && lev.dnum === state.tutorial_dnum; }
// Copies: dungeon.h Is_waterlevel() is also ported as sit.js Is_waterlevel().
// A change to it must reach every copy.
export function Is_waterlevel(uz, state = game) { const lev = uz ?? state?.u?.uz; const wl = state?.water_level; return !!lev && !!wl && lev.dnum === wl.dnum && lev.dlevel === wl.dlevel; }
export function Is_firelevel(uz, state = game) { const lev = uz ?? state?.u?.uz; const fl = state?.fire_level; return !!lev && !!fl && lev.dnum === fl.dnum && lev.dlevel === fl.dlevel; }
export function Is_earthlevel(uz, state = game) { const lev = uz ?? state?.u?.uz; const el = state?.earth_level; return !!lev && !!el && lev.dnum === el.dnum && lev.dlevel === el.dlevel; }
export function Is_airlevel(uz, state = game) { const lev = uz ?? state?.u?.uz; const al = state?.air_level; return !!lev && !!al && lev.dnum === al.dnum && lev.dlevel === al.dlevel; }
export function In_mines(uz, state = game) { return (uz ?? state?.u?.uz)?.dnum === state?.mines_dnum; }
export function In_sokoban(uz, state = game) { return (uz ?? state?.u?.uz)?.dnum === state?.sokoban_dnum; }
export function In_V_tower(uz, state = game) { return (uz ?? state?.u?.uz)?.dnum === state?.tower_dnum; }
export function Is_stronghold(uz, state = game) { const g = state; return g?.stronghold_level && (uz ?? g?.u?.uz)?.dnum === g.stronghold_level.dnum && (uz ?? g?.u?.uz)?.dlevel === g.stronghold_level.dlevel; }
// C ref: dungeon.c:1637 — Is_botlevel checks if level is the deepest
// in its dungeon branch. Each branch has its own num_dunlevs.
// Copies: dungeon.c Is_botlevel() is also ported as dungeon.js Is_botlevel().
// A change to it must reach every copy.
export function Is_botlevel(uz, state = game) {
    const lev = uz ?? state?.u?.uz;
    if (!lev) return false;
    const dun = dungeon_at(lev.dnum, state);
    return !!dun && lev.dlevel === dun.num_dunlevs;
}
// Copies: dungeon.h Is_rogue_level() is also ported as makemon_create.js
// isRogueLevel(). A change to it must reach every copy.
export function Is_rogue_level(uz, state = game) { const g = state; return g?.rogue_level && (uz ?? g?.u?.uz)?.dnum === g.rogue_level.dnum && (uz ?? g?.u?.uz)?.dlevel === g.rogue_level.dlevel; }
export function Is_oracle_level(uz, state = game) { const g = state; return g?.oracle_level && (uz ?? g?.u?.uz)?.dnum === g.oracle_level.dnum && (uz ?? g?.u?.uz)?.dlevel === g.oracle_level.dlevel; }
export function Is_bigroom(uz, state = game) { const g = state; return g?.bigroom_level && (uz ?? g?.u?.uz)?.dnum === g.bigroom_level.dnum && (uz ?? g?.u?.uz)?.dlevel === g.bigroom_level.dlevel; }
export function Is_knox_level(uz, state = game) { const g = state; return g?.knox_level && (uz ?? g?.u?.uz)?.dnum === g.knox_level.dnum && (uz ?? g?.u?.uz)?.dlevel === g.knox_level.dlevel; }
export function Is_medusa_level(uz, state = game) { const g = state; return g?.medusa_level && (uz ?? g?.u?.uz)?.dnum === g.medusa_level.dnum && (uz ?? g?.u?.uz)?.dlevel === g.medusa_level.dlevel; }
