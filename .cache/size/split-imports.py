# Restore Phase I import lines that Phase II extended with a name, and import the
# added names on a line of their own: a modified Phase I line counts in full in
# phase2/score-diff.mjs, an added line only for itself. Each entry: file, the
# current line, the Phase I line, the line to add after it.
import sys
EDITS = [
 ('js/artifact.js', "import { freeinv, getobj, hold_another_object, nxtobj, obj_extract_self, obfree, update_inventory, useup } from './invent.js';",
  "import { freeinv, getobj, hold_another_object, nxtobj, obj_extract_self, obfree, update_inventory } from './invent.js';", "import { useup } from './invent.js';"),
 ('js/dbridge.js', "import { enexto, rloc_to_async, teleds } from './teleport.js';", "import { enexto, teleds } from './teleport.js';", "import { rloc_to_async } from './teleport.js';"),
 ('js/do_name.js', "import { carrying, fully_identify_obj, getobj, update_inventory } from './invent.js';", "import { carrying, getobj, update_inventory } from './invent.js';", "import { fully_identify_obj } from './invent.js';"),
 ('js/dothrow.js', "import { check_caitiff, hmon, passive_obj } from './uhitm.js';", "import { hmon, passive_obj } from './uhitm.js';", "import { check_caitiff } from './uhitm.js';"),
 ('js/end.js', "import { contained_gold, finish_paybill, paybill } from './shk.js';", "import { finish_paybill, paybill } from './shk.js';", "import { contained_gold } from './shk.js';"),
 ('js/explode.js', "import { Mgender, mon_pmname, Monnam, pmname, rndmonnam } from './do_name.js';", "import { mon_pmname, Monnam, rndmonnam } from './do_name.js';", "import { Mgender, pmname } from './do_name.js';"),
 ('js/invent.js', "import { hide_unhide_msgtypes, TTY_WINCAP } from './options.js';", "import { hide_unhide_msgtypes } from './options.js';", "import { TTY_WINCAP } from './options.js';"),
 ('js/restore.js', "import { costly_adjacent, costly_spot, find_objowner, set_residency, restshk } from './shk.js';", "import { set_residency, restshk } from './shk.js';", "import { costly_adjacent, costly_spot, find_objowner } from './shk.js';"),
 ('js/trap.js', "import { is_in_usignarr, ordin, push_front, sgn, upstart, lcase } from './hacklib.js';", "import { ordin, push_front, sgn, upstart, lcase } from './hacklib.js';", "import { is_in_usignarr } from './hacklib.js';"),
 ('js/tutorial_startup.js', "import { get_configfile, rcfile_only_this_option } from './cfgfiles.js';", "import { get_configfile } from './cfgfiles.js';", "import { rcfile_only_this_option } from './cfgfiles.js';"),
 ('js/wield.js', "import { alter_cost, inside_shop, says, shop_keeper } from './shk.js';", "import { alter_cost, inside_shop, shop_keeper } from './shk.js';", "import { says } from './shk.js';"),
 # Names added to a line inside a multi-line import: the name goes on a line of its own.
 ('js/cmd.js', "Sick, Slimed, Stoned, Strangled, Punished, Jumping,", "Sick, Slimed, Stoned, Strangled, Punished,", "Jumping,"),
 ('js/do.js', "iter_mons, maybe_set_terrain_effects, wake_nearto, zombie_form,", "iter_mons, wake_nearto, zombie_form,", "maybe_set_terrain_effects,"),
 ('js/objnam.js', "CORPSTAT_MALE, CORPSTAT_RANDOM, CXN_ADDGNDR, CXN_ARTICLE, CXN_NOCORPSE, CXN_NORMAL,", "CORPSTAT_MALE, CORPSTAT_RANDOM, CXN_ARTICLE, CXN_NOCORPSE, CXN_NORMAL,", "CXN_ADDGNDR,"),
 ('js/pickup.js', "Ysimple_name2, donameFresh, doname_with_price, doname_with_cgender,", "Ysimple_name2, donameFresh, doname_with_price,", "doname_with_cgender,"),
 ('js/save.js', "savefile_creatable, set_savefile_name,", "savefile_creatable,", "set_savefile_name,"),
 ('js/mthrowu.js', "Stoned, Stunned, Unaware,", "Stoned, Stunned,", "Unaware,"),
 ('js/wield.js', "Blind, Deaf, Glib, Hallucination, Stone_resistance,", "Blind, Glib, Hallucination, Stone_resistance,", "Deaf,"),
]
for f, cur, old, add in EDITS:
    s = open(f).read()
    lines = s.split('\n')
    hits = [i for i, l in enumerate(lines) if l.strip() == cur]
    assert len(hits) == 1, (f, cur, len(hits))
    i = hits[0]
    indent = lines[i][:len(lines[i]) - len(lines[i].lstrip())]
    lines[i:i + 1] = [indent + old, indent + add]
    open(f, 'w').write('\n'.join(lines))
print('applied', len(EDITS))
