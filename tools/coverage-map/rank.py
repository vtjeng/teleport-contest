#!/usr/bin/env python3
"""Rank gameplay gaps from analyze.py's coverage-functions.json.

  python3 tools/coverage-map/rank.py <mapdir> --recorder <dir>

<dir> is the coverage build analyze.py read; its source tree gives the text
of the unexecuted lines.

Adds a category to every src/*.c function and writes:
  gaps-ranked.json   gameplay functions, never entered or entered with
                     unexecuted lines, ranked by unexecuted lines
  categories.json    unexecuted lines per category (what the ranking leaves out)
"""
import json, re, sys, collections

if len(sys.argv) != 4 or sys.argv[2] != '--recorder':
    sys.exit('usage: rank.py <mapdir> --recorder <dir>')
mapdir = sys.argv[1]
funcs = json.load(open(f'{mapdir}/coverage-functions.json'))

FILE_CAT = {
    # Byte encoding of save, bones and level files; the port keeps that state
    # in input.storage.  What is saved is decided in save.c and restore.c.
    'sfbase.c': 'savefile-format', 'sfstruct.c': 'savefile-format', 'nhmd4.c': 'savefile-format',
    # argv, sysconf, build date and file plumbing: fixed by the recorder
    # install, identical in every game.  GAMEPLAY lists the exceptions.
    'earlyarg.c': 'config-startup', 'files.c': 'config-startup', 'report.c': 'config-startup',
    'version.c': 'config-startup', 'date.c': 'config-startup', 'sys.c': 'config-startup',
    # Memory allocation; the generator the scorer replaces (js/isaac64.js).
    'alloc.c': 'library', 'isaac64.c': 'library',
    # Needs a mail spool; the recorder delivers no mail.
    'mail.c': 'platform',
}

# Judged input reaches these, and the screen shows their effect.
GAMEPLAY = {
    # v and #version, the status line's versinfo field, the copyright lines
    # of the restore menu, and suppress_alert's feature-notice test.
    'version.c': {'doversion', 'doextversion', 'getversionstring', 'status_version',
                  'copyright_banner_line', 'insert_rtoption', 'get_feature_notice_ver',
                  'get_current_feature_ver'},
    # Bones names decide which level loads bones in a later segment; a saved
    # game decides restore versus new game; novels, Death's quotes, the
    # #chronicle log, WIZKIT= and symset files.
    'files.c': {'nh_basename', 'set_bonesfile_name', 'set_bonestemp_name', 'create_bonesfile',
                'commit_bonesfile', 'open_bonesfile', 'delete_bonesfile', 'set_savefile_name',
                'restore_saved_game', 'get_saved_games', 'free_saved_games', 'plname_from_file',
                'delete_levelfile', 'fopen_wizkit_file', 'wizkit_addinv', 'proc_wizkit_line',
                'read_wizkit', 'fopen_sym_file', 'read_sym_file', 'choose_passage',
                'read_tribute', 'Death_quote', 'livelog_add'},
    # #bugreport prints "Unable to send bug report" (no CRASHREPORTURL in sysconf).
    'report.c': {'dobugreport'},
}

NAME_CAT = [
    # Command-line dumps (--dumpenums, --dumpglyphids and the like), the
    # fuzzer, which never returns control to the session's keys,
    # and the abort after a panic.
    (r'^debug_fields$|^dump_enums$|^dump_glyphids$|^dump_all_glyphids$|^dump_weights$'
     r'|^dump_mongen$|^dump_version_info$|^fuzzer_savelife$|^randomkey$|^NH_abort$',
     'debug-check'),
    # DUMPLOG window procedures and the end-of-game dump: DUMPLOG is off
    # (config.h:669), and with it on they write only a file.
    (r'^dump_(open_log|close_log|putstr|create_nhwindow|clear_nhwindow|display_nhwindow'
     r'|destroy_nhwindow|start_menu|add_menu|end_menu|select_menu|redirect|everything)$',
     'dumplog'),
    # nethack -s.
    (r'^prscore$|^score_wanted$', 'config-startup'),
    # sysconf-only statements (CNFL_S): a user nethackrc gets "Unknown config
    # statement" from parse_config_line, which is gameplay.
    (r'^cnf_line_(WIZARDS|SHELLERS|MSGHANDLER|EXPLORERS|DEBUGFILES|DUMPLOGFILE|GENERICUSERS'
     r'|BONES_POOLS|SUPPORT|RECOVER|CHECK_SAVE_UID|CHECK_PLNAME|SEDUCE|HIDEUSAGE|MAXPLAYERS'
     r'|PERSMAX|PERS_IS_UID|ENTRYMAX|POINTSMIN|MAX_STATUENAME_RANK|LIVELOG|PANICTRACE_LIBC'
     r'|PANICTRACE_GDB|CRASHREPORTURL|GDBPATH|GREPPATH|ACCESSIBILITY|PORTABLE_DEVICE_PATHS)$'
     r'|^assure_syscf_file$|^fopen_config_file$|^get_default_configfile$', 'config-startup'),
    # The #saveoptions file body: written to a file, never shown.
    (r'^all_options_|^savedsym_strbuf$|^strbuf_', 'options-ui'),
    # A mouse click, which tty_nh_poskey never reports.
    (r'^domouseaction$', 'options-ui'),
    # Window-port plumbing tty does not use: hangup procedures, other ports'
    # selection and status code, TTY_PERM_INVENT (off in config.h).
    (r'^hup_|^nhwindows_hangup$|^def_raw_print$|^def_wait_synch$|^check_tty_wincap2?$'
     r'|^win_choices_find$|^glyph2ttychar$|^glyph2symidx$|^mixed_to_glyphinfo$'
     r'|^genl_(player_selection|status_update|message_menu|getmsghistory|putmsghistory'
     r'|putmixed|display_file|can_suspend_no)$|^role_selection_prolog$'
     r'|^do_statusline[12]$|^sync_perminvent$', 'window-glue'),
    # SIGWINCH and resume after suspend.
    (r'^resize_tty$|^winch_handler$|^tty_resume_nhwindows$', 'tty'),
    # Lua bindings no game enters, while every shipped Lua line runs except
    # the 111 in lua-unreachable.json (so only #wizloadlua of a user file
    # could call them), and interpreter plumbing with no output.
    (r'^l_obj_(getcontents|at|nextobj|container|isnull|timer_has|timer_peek|bury|gc|check)$'
     r'|^nhl_obj_u_giveobj$|^l_selection_(getpoint|xor|circle|ellipse|gradient|size_description)$'
     r'|^selection_do_(ellipse|gradient)$|^line_dist_coord$|^l_get_config_errors$'
     r'|^nhl_(gettrap|deltrap|getmap|impossible|verbalize|get_config|getlin|menu|makeplural'
     r'|makesingular|s_suffix|ing_suffix|an|dnum_name|int_to_pm_name|int_to_obj_name|variable'
     r'|stairways|test|pushkey|doturn|debug_flags|flip_level|timer_has_at|timer_peek_at'
     r'|timer_stop_at|meta_u_newindex|u_clear_inventory|u_giveobj|panic|warn|hookfn'
     r'|pushhooked_open_table)$|^splev_typ2chr$|^nhlL_newstate$',
     'lua-binding'),
    # Save-file copying and version validation.
    (r'^copy_bytes$|^what_datamodel_is_this$', 'savefile-format'),
    # No reference anywhere in src/, win/tty/ or include/ besides the
    # prototype; the heed_/disregard_ and *_ignore_errors_ helpers are called
    # only from rcfile_interface_options, which itself has no caller.
    (r'^sitoa$|^collect_menu_keys$|^symset_is_compatible$|^get_nhcolor_from_256_index$'
     r'|^rcfile_interface_options$|^(heed|disregard)_(all|this)_config_statements?$'
     r'|^disregard_all_options$|^(heed|disregard)_this_option$'
     r'|^(clear|set)_ignore_errors_on_unmatched$',
     'dead-code'),
]


def category(f):
    base = f['file'].split('/')[-1]
    if f['file'].startswith('win/tty/') and base == 'termcap.c':
        return 'tty'  # escape output; scoring compares the rendered grid
    if not f['file'].startswith(('src/', 'win/tty/')):
        return 'tty'
    if f['patchAdded']:
        # The RNG log and its caller annotations record behaviour; the stable
        # sort, the fixed DST flag and the shown paths change it.
        return 'recorder-patch' if re.match(r'^(rng_log_|nhl_lua_rnglog_|nhl_rnglog_)', f['function']) else 'gameplay'
    if f['function'] in GAMEPLAY.get(base, ()):
        return 'gameplay'
    for pat, cat in NAME_CAT:
        if re.search(pat, f['function']):
            return cat
    return FILE_CAT.get(base, 'gameplay')


for f in funcs:
    f['category'] = category(f)

cats = collections.defaultdict(lambda: {'functions': 0, 'never': 0, 'lines': 0, 'uncovered': 0})
for f in funcs:
    c = cats[f['category']]
    c['functions'] += 1
    c['never'] += f['entries'] == 0
    c['lines'] += f['lines']
    c['uncovered'] += f['linesUncovered']
json.dump(cats, open(f'{mapdir}/categories.json', 'w'), indent=1)

# Does the port already carry the unexecuted code's text? For each function,
# take the string literals (8+ characters, no format directives split out) on
# its unexecuted lines and count how many occur verbatim in js/. A low share
# suggests the JavaScript counterpart lacks those branches; it is a hint, not a
# proof (messages built from fragments, or moved to tables, do not match).
import glob, os
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
JSREPO = os.environ.get('JSREPO', REPO)  # whose js/ gives the port status
REC = os.path.abspath(sys.argv[3]) + '/'
jstext = '\n'.join(open(p, errors='replace').read() for p in glob.glob(JSREPO + '/js/**/*.js', recursive=True))
zero = collections.defaultdict(set)
cur = None
for l in open(f'{mapdir}/coverage.lcov'):
    if l.startswith('SF:'):
        cur = os.path.relpath(l[3:].strip(), REC)
    elif l.startswith('DA:'):
        ln, c = l[3:].split(',')[:2]
        if int(c) == 0:
            zero[cur].add(int(ln))
srccache = {}
litre = re.compile(r'"((?:[^"\\\n]|\\.){8,})"')
for f in funcs:
    if f['linesUncovered'] == 0 or not f['file'].startswith('src/'):
        continue
    if f['file'] not in srccache:
        srccache[f['file']] = open(REC + f['file'], errors='replace').read().splitlines()
    src = srccache[f['file']]
    lits = []
    for ln in sorted(zero[f['file']]):
        if f['start'] <= ln <= f['end']:
            lits += litre.findall(src[ln - 1])
    # Compare the longest piece between format directives.
    pieces = [max(re.split(r'%[-+ #0-9.]*l?[a-zA-Z]', x), key=len) for x in lits]
    pieces = [x.replace('\\"', '"') for x in pieces if len(x) >= 8]
    f['uncoveredStrings'] = len(pieces)
    f['uncoveredStringsInJs'] = sum(1 for x in pieces if x in jstext)

game = [f for f in funcs if f['category'] == 'gameplay' and f['linesUncovered'] > 0]
game.sort(key=lambda f: (-f['linesUncovered'], -f['largestUncoveredBlock']['lines']))
json.dump(game, open(f'{mapdir}/gaps-ranked.json', 'w'), indent=0)
json.dump(funcs, open(f'{mapdir}/coverage-functions.json', 'w'), indent=0)
for k, v in sorted(cats.items(), key=lambda kv: -kv[1]['uncovered']):
    print(k, v)
print('ranked gameplay gaps', len(game))

# Rewrite analyze.py's two lists with the category and string-hint fields.
src = [f for f in funcs if f['file'].startswith('src/') and not f['patchAdded']]
json.dump(sorted([f for f in src if f['entries'] == 0], key=lambda f: -f['lines']),
          open(f'{mapdir}/uncovered-functions.json', 'w'), indent=0)
json.dump(sorted([f for f in src if f['entries'] > 0 and f['linesUncovered'] > 0],
                 key=lambda f: (-f['linesUncovered'], -f['largestUncoveredBlock']['lines'])),
          open(f'{mapdir}/thin-functions.json', 'w'), indent=0)
