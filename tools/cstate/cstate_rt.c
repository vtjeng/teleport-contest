/* The hidden-state oracle's runtime: the JSON writer the generated dumpers
 * call, and the dump of the game's state at each top-level command boundary.
 *
 * tools/cstate/hook.sh appends this file, after the generated dumpers
 * (cstate_gen.c), to the end of src/cmd.c, so it sees everything cmd.c
 * sees. It reads game state and never changes it: no RNG call, no message,
 * no display call, no allocation of game memory.
 *
 * When the environment names a file in NETHACK_CSTATE, the process appends
 * to it:
 *   - at its first input boundary, a header line {"cstate":1,"pid":N};
 *   - at each input boundary that parse() is waiting at for the first key of
 *     a new command (the adapter's phase 'command'), one line
 *     {"step":S,"sections":{...}}, where S is the recording's step index
 *     (step 0 is the launch screen; step k follows the k-th key) and
 *     sections holds each section whose text changed since this process's
 *     previous line. A reader carries an absent section forward.
 */

#include <stdio.h>

static FILE *cs_out;            /* the section being written */
static int cs_n[64];            /* per nesting depth: members written so far */
static int cs_depth;
static int cs_after_key;        /* a key was written; its value follows */

static void
cs_key(const char *k)
{
    if (cs_n[cs_depth]++)
        fputc(',', cs_out);
    fprintf(cs_out, "\"%s\":", k);
    cs_after_key = 1;
}
/* Before a value: a comma unless it follows a key or opens its container. */
static void
cs_value(void)
{
    if (cs_after_key)
        cs_after_key = 0;
    else if (cs_n[cs_depth]++)
        fputc(',', cs_out);
}
static void
cs_obj_begin(void)
{
    cs_value();
    fputc('{', cs_out);
    cs_n[++cs_depth] = 0;
}
static void
cs_obj_end(void)
{
    fputc('}', cs_out);
    cs_depth--;
}
static void
cs_arr_begin(void)
{
    cs_value();
    fputc('[', cs_out);
    cs_n[++cs_depth] = 0;
}
static void
cs_arr_end(void)
{
    fputc(']', cs_out);
    cs_depth--;
}
static void
cs_null(void)
{
    cs_value();
    fputs("null", cs_out);
}
static void
cs_int(long long v)
{
    cs_value();
    fprintf(cs_out, "%lld", v);
}
static void
cs_float(double v)
{
    cs_value();
    fprintf(cs_out, "%.17g", v);
}
static void
cs_strn(const char *s, int n)
{
    int i;

    cs_value();
    fputc('"', cs_out);
    for (i = 0; (n < 0 || i < n) && s[i]; i++) {
        unsigned char c = (unsigned char) s[i];
        if (c == '"' || c == '\\')
            fprintf(cs_out, "\\%c", c);
        else if (c < 0x20 || c >= 0x7f)
            fprintf(cs_out, "\\u%04x", c);
        else
            fputc(c, cs_out);
    }
    fputc('"', cs_out);
}
static void
cs_str(const char *s)
{
    if (!s)
        cs_null();
    else
        cs_strn(s, -1);
}
static void
cs_chars(const char *s, int n)
{
    cs_strn(s, n);
}
static void
cs_tag(const char *s)
{
    cs_strn(s, -1);
}

/* ── Live entities ──
 * A pointer is written as the identity of what it points at, read only
 * when the pointee is on one of the chains the dump walks; otherwise it is
 * "dangling", since a stale pointer's memory may have been reused. */
#define CS_MAXLIVE 8192
static const void *cs_live_mon[CS_MAXLIVE];
static int cs_nmon;
static const void *cs_live_obj[CS_MAXLIVE];
static int cs_nobj;

static int
cs_is_live(const void **set, int n, const void *p)
{
    int i;

    for (i = 0; i < n; i++)
        if (set[i] == p)
            return 1;
    return 0;
}
static void
cs_monref(const struct monst *m)
{
    char buf[40];

    if (!m) {
        cs_null();
    } else if (m == &gy.youmonst) {
        cs_tag("mon:you");
    } else if (!cs_is_live((const void **) cs_live_mon, cs_nmon, m)) {
        cs_tag("mon:dangling");
    } else {
        Sprintf(buf, "mon:%u", m->m_id);
        cs_tag(buf);
    }
}
static void
cs_objref(const struct obj *o)
{
    char buf[40];

    if (!o) {
        cs_null();
    } else if (!cs_is_live((const void **) cs_live_obj, cs_nobj, o)) {
        cs_tag("obj:dangling");
    } else {
        Sprintf(buf, "obj:%u", o->o_id);
        cs_tag(buf);
    }
}
static void
cs_pmref(const struct permonst *pm)
{
    if (!pm)
        cs_null();
    else if (pm >= &mons[0] && pm < &mons[NUMMONS + 1])
        cs_int((long long) (pm - &mons[0]));
    else
        cs_tag("pm:other");
}
static void
cs_roomref(const struct mkroom *r)
{
    if (!r)
        cs_null();
    else if (r >= &svr.rooms[0] && r < &svr.rooms[SIZE(svr.rooms)])
        cs_int((long long) (r - &svr.rooms[0]));
    else
        cs_tag("room:other");
}
static void
cs_trapref(const struct trap *t)
{
    char buf[40];
    const struct trap *x;

    for (x = gf.ftrap; x && x != t; x = x->ntrap)
        ;
    if (!t) {
        cs_null();
    } else if (!x) {
        cs_tag("trap:dangling");
    } else {
        Sprintf(buf, "trap:%d,%d", t->tx, t->ty);
        cs_tag(buf);
    }
}
static void
cs_branchref(const struct branch *b)
{
    if (!b)
        cs_null();
    else
        cs_int((long long) b->id);
}
/* fe.arg: an object or monster for TIMER_OBJECT / TIMER_MONSTER, else a
 * long (timeout.c). */
static void
cs_timer_arg(const struct fe *p)
{
    if (p->kind == TIMER_OBJECT)
        cs_objref(p->arg.a_obj);
    else if (p->kind == TIMER_MONSTER)
        cs_monref(p->arg.a_monst);
    else
        cs_int((long long) p->arg.a_long);
}
/* ls_t.id: the object or monster that carries the light (light.c). */
static void
cs_light_id(const struct ls_t *p)
{
    if (p->type == LS_OBJECT)
        cs_objref(p->id.a_obj);
    else if (p->type == LS_MONSTER)
        cs_monref(p->id.a_monst);
    else
        cs_int((long long) p->id.a_long);
}

#include "cstate_gen.c"

/* ── Collecting the live entities ── */
static void
cs_collect_objs(struct obj *o)
{
    for (; o; o = o->nobj) {
        if (cs_nobj < CS_MAXLIVE)
            cs_live_obj[cs_nobj++] = o;
        if (o->cobj)
            cs_collect_objs(o->cobj);
    }
}
static void
cs_collect_mons(struct monst *m)
{
    for (; m; m = m->nmon) {
        if (cs_nmon < CS_MAXLIVE)
            cs_live_mon[cs_nmon++] = m;
        cs_collect_objs(m->minvent);
    }
}
static void
cs_collect(void)
{
    cs_nmon = cs_nobj = 0;
    cs_collect_mons(fmon);
    cs_collect_mons(gm.migrating_mons);
    cs_collect_mons(gm.mydogs);
    cs_collect_objs(gi.invent);
    cs_collect_objs(fobj);
    cs_collect_objs(svl.level.buriedobjlist);
    cs_collect_objs(gm.migrating_objs);
    cs_collect_objs(gb.billobjs);
    if (uball && !cs_is_live((const void **) cs_live_obj, cs_nobj, uball))
        cs_live_obj[cs_nobj++] = uball;
    if (uchain && !cs_is_live((const void **) cs_live_obj, cs_nobj, uchain))
        cs_live_obj[cs_nobj++] = uchain;
}

/* ── Sections ── */

/* One object per entry: its chain (_at), its index in that chain (_i), and
 * its members; then its contents, each _at "in:<o_id>". */
static void
cs_obj_chain(struct obj *o, const char *at)
{
    int i;
    char buf[40];

    for (i = 0; o; o = o->nobj, i++) {
        cs_obj_begin();
        cs_key("_at"); cs_tag(at);
        cs_key("_i"); cs_int(i);
        cs_key("_"); cs_struct_obj(o);
        cs_obj_end();
        if (o->cobj) {
            Sprintf(buf, "in:%u", o->o_id);
            cs_obj_chain(o->cobj, buf);
        }
    }
}
static void
cs_mon_chain(struct monst *m, const char *at)
{
    int i;

    for (i = 0; m; m = m->nmon, i++) {
        cs_obj_begin();
        cs_key("_at"); cs_tag(at);
        cs_key("_i"); cs_int(i);
        cs_key("_"); cs_struct_monst(m);
        cs_obj_end();
    }
}
static void
cs_minvents(struct monst *m)
{
    char buf[40];

    for (; m; m = m->nmon)
        if (m->minvent) {
            Sprintf(buf, "minvent:%u", m->m_id);
            cs_obj_chain(m->minvent, buf);
        }
}
static void
sec_monsters(void)
{
    cs_arr_begin();
    cs_mon_chain(fmon, "fmon");
    cs_mon_chain(gm.migrating_mons, "migrating_mons");
    cs_mon_chain(gm.mydogs, "mydogs");
    cs_arr_end();
}
static void
sec_objects(void)
{
    cs_arr_begin();
    cs_obj_chain(gi.invent, "invent");
    cs_obj_chain(fobj, "fobj");
    cs_obj_chain(svl.level.buriedobjlist, "buriedobjlist");
    cs_obj_chain(gm.migrating_objs, "migrating_objs");
    cs_obj_chain(gb.billobjs, "billobjs");
    cs_minvents(fmon);
    cs_minvents(gm.migrating_mons);
    cs_minvents(gm.mydogs);
    cs_arr_end();
}
/* The objects at each square, top first (svl.level.objects[][] and
 * nexthere), as "x,y" -> [o_id...]. */
static void
sec_piles(void)
{
    int x, y;
    char buf[20];
    struct obj *o;

    cs_obj_begin();
    for (y = 0; y < ROWNO; y++)
        for (x = 0; x < COLNO; x++)
            if (svl.level.objects[x][y]) {
                Sprintf(buf, "%d,%d", x, y);
                cs_key(buf);
                cs_arr_begin();
                for (o = svl.level.objects[x][y]; o; o = o->nexthere)
                    cs_int(o->o_id);
                cs_arr_end();
            }
    cs_obj_end();
}
/* The monster at each square (svl.level.monsters[][]), "x,y" -> m_id. */
static void
sec_mongrid(void)
{
    int x, y;
    char buf[20];

    cs_obj_begin();
    for (y = 0; y < ROWNO; y++)
        for (x = 0; x < COLNO; x++)
            if (svl.level.monsters[x][y]) {
                Sprintf(buf, "%d,%d", x, y);
                cs_key(buf);
                cs_monref(svl.level.monsters[x][y]);
            }
    cs_obj_end();
}
static void
sec_rooms(void)
{
    int i;

    cs_obj_begin();
    cs_key("nroom"); cs_int(svn.nroom);
    cs_key("nsubroom"); cs_int(gn.nsubroom);
    cs_key("rooms");
    cs_arr_begin();
    for (i = 0; i < svn.nroom; i++)
        cs_struct_mkroom(&svr.rooms[i]);
    cs_arr_end();
    cs_key("subrooms");
    cs_arr_begin();
    for (i = 0; i < gn.nsubroom; i++)
        cs_struct_mkroom(&gs.subrooms[i]);
    cs_arr_end();
    cs_obj_end();
}
static void
sec_traps(void)
{
    struct trap *t;

    cs_arr_begin();
    for (t = gf.ftrap; t; t = t->ntrap)
        cs_struct_trap(t);
    cs_arr_end();
}
static void
sec_engr(void)
{
    struct engr *e;

    cs_arr_begin();
    for (e = head_engr; e; e = e->nxt_engr)
        cs_struct_engr(e);
    cs_arr_end();
}
static void
sec_timers(void)
{
    struct fe *t;

    cs_arr_begin();
    for (t = gt.timer_base; t; t = t->next)
        cs_struct_fe(t);
    cs_arr_end();
}
static void
sec_lights(void)
{
    struct ls_t *l;

    cs_arr_begin();
    for (l = gl.light_base; l; l = l->next)
        cs_struct_ls_t(l);
    cs_arr_end();
}
static void
sec_level(void)
{
    struct stairway *s;
    struct exclusion_zone *z;
    struct damage *d;
    struct cemetery *c;
    int i;

    cs_obj_begin();
    cs_key("flags"); cs_struct_levelflags(&svl.level.flags);
    cs_key("stairs");
    cs_arr_begin();
    for (s = gs.stairs; s; s = s->next)
        cs_struct_stairway(s);
    cs_arr_end();
    cs_key("updest"); cs_struct_dest_area(&svu.updest);
    cs_key("dndest"); cs_struct_dest_area(&svd.dndest);
    cs_key("exclusion_zones");
    cs_arr_begin();
    for (z = sve.exclusion_zones; z; z = z->next)
        cs_struct_exclusion_zone(z);
    cs_arr_end();
    cs_key("damagelist");
    cs_arr_begin();
    for (d = svl.level.damagelist; d; d = d->next)
        cs_struct_damage(d);
    cs_arr_end();
    cs_key("bonesinfo");
    cs_arr_begin();
    for (c = svl.level.bonesinfo; c; c = c->next)
        cs_struct_cemetery(c);
    cs_arr_end();
    cs_key("doorindex"); cs_int(gd.doorindex);
    cs_key("doors");
    cs_arr_begin();
    for (i = 0; i < gd.doorindex; i++)
        cs_struct_nhcoord(&svd.doors[i]);
    cs_arr_end();
    cs_key("xmin"); cs_int(svx.xmin);
    cs_key("xmax"); cs_int(svx.xmax);
    cs_key("ymin"); cs_int(svy.ymin);
    cs_key("ymax"); cs_int(svy.ymax);
    cs_key("n_regions"); cs_int(svn.n_regions);
    cs_obj_end();
}
/* One member of every map square, as run-length pairs [value, count, ...]
 * over the squares in column-major order (x outer, y inner, as
 * svl.level.locations[x][y] is laid out). */
#define CS_RLE(name, expr) \
    static void sec_loc_##name(void) { \
        int x, y, n = 0; long long v, cur = 0; \
        cs_arr_begin(); \
        for (x = 0; x < COLNO; x++) for (y = 0; y < ROWNO; y++) { \
            v = (long long) (expr); \
            if (n && v == cur) { n++; continue; } \
            if (n) { cs_int(cur); cs_int(n); } \
            cur = v; n = 1; \
        } \
        cs_int(cur); cs_int(n); \
        cs_arr_end(); \
    }
CS_RLE(glyph, svl.level.locations[x][y].glyph)
CS_RLE(typ, svl.level.locations[x][y].typ)
CS_RLE(seenv, svl.level.locations[x][y].seenv)
CS_RLE(flags, svl.level.locations[x][y].flags)
CS_RLE(horizontal, svl.level.locations[x][y].horizontal)
CS_RLE(lit, svl.level.locations[x][y].lit)
CS_RLE(waslit, svl.level.locations[x][y].waslit)
CS_RLE(roomno, svl.level.locations[x][y].roomno)
CS_RLE(edge, svl.level.locations[x][y].edge)
CS_RLE(candig, svl.level.locations[x][y].candig)
CS_RLE(lastseentyp, svl.lastseentyp[x][y])

static void
sec_dungeon(void)
{
    int i;
    struct branch *b;
    s_level *s;

    cs_obj_begin();
    cs_key("n_dgns"); cs_int(svn.n_dgns);
    cs_key("dungeons");
    cs_arr_begin();
    for (i = 0; i < svn.n_dgns; i++)
        cs_struct_dungeon(&svd.dungeons[i]);
    cs_arr_end();
    cs_key("branches");
    cs_arr_begin();
    for (b = svb.branches; b; b = b->next)
        cs_struct_branch(b);
    cs_arr_end();
    cs_key("sp_levchn");
    cs_arr_begin();
    for (s = svs.sp_levchn; s; s = s->next)
        cs_struct_s_level(s);
    cs_arr_end();
    cs_key("level_info");
    cs_arr_begin();
    for (i = 0; i < MAXLINFO; i++)
        cs_struct_linfo(&svl.level_info[i]);
    cs_arr_end();
    cs_obj_end();
}
static void
sec_mapseen(void)
{
    mapseen *m;

    cs_arr_begin();
    for (m = svm.mapseenchn; m; m = m->next)
        cs_struct_mapseen(m);
    cs_arr_end();
}
static void
sec_mvitals(void)
{
    int i;

    cs_arr_begin();
    for (i = 0; i < NUMMONS; i++)
        cs_struct_mvitals(&svm.mvitals[i]);
    cs_arr_end();
}
/* objects[] (shuffled descriptions, discovery, naming) and disco[]. */
static void
sec_objknow(void)
{
    int i;

    cs_obj_begin();
    cs_key("disco");
    cs_arr_begin();
    for (i = 0; i < NUM_OBJECTS; i++)
        cs_int(svd.disco[i]);
    cs_arr_end();
    cs_key("objects");
    cs_arr_begin();
    for (i = 0; i < NUM_OBJECTS; i++)
        cs_struct_objclass(&objects[i]);
    cs_arr_end();
    cs_obj_end();
}
static void
sec_misc(void)
{
    cs_obj_begin();
    cs_key("moves"); cs_int(svm.moves);
    cs_key("hero_seq"); cs_int(gh.hero_seq);
    cs_key("multi"); cs_int(gm.multi);
    cs_key("omoves"); cs_int(svo.omoves);
    cs_key("timer_id"); cs_int((long long) svt.timer_id);
    cs_key("tune"); cs_chars(svt.tune, 6);
    cs_key("inv_pos"); cs_struct_nhcoord(&svi.inv_pos);
    cs_key("plname"); cs_chars(svp.plname, PL_NSIZ);
    cs_key("pl_character"); cs_chars(svp.pl_character, PL_CSIZ);
    cs_key("pl_fruit"); cs_chars(svp.pl_fruit, PL_FSIZ);
    cs_key("oracle_cnt"); cs_int(svo.oracle_cnt);
    cs_key("wreserve"); cs_int(svw.wreserve);
    cs_key("wtreserved"); cs_int(svw.wtreserved);
    cs_key("bases");
    cs_arr_begin();
    for (int i = 0; i < MAXOCLASSES + 2; i++)
        cs_int(svb.bases[i]);
    cs_arr_end();
    cs_key("uball"); cs_objref(uball);
    cs_key("uchain"); cs_objref(uchain);
    cs_key("uwep"); cs_objref(uwep);
    cs_key("uswapwep"); cs_objref(uswapwep);
    cs_key("uquiver"); cs_objref(uquiver);
    cs_key("uarm"); cs_objref(uarm);
    cs_key("uarmc"); cs_objref(uarmc);
    cs_key("uarmh"); cs_objref(uarmh);
    cs_key("uarms"); cs_objref(uarms);
    cs_key("uarmg"); cs_objref(uarmg);
    cs_key("uarmf"); cs_objref(uarmf);
    cs_key("uarmu"); cs_objref(uarmu);
    cs_key("uamul"); cs_objref(uamul);
    cs_key("uleft"); cs_objref(uleft);
    cs_key("uright"); cs_objref(uright);
    cs_key("ublindf"); cs_objref(ublindf);
    cs_key("unweapon"); cs_int(gu.unweapon);
    cs_key("xlock"); cs_struct_xlock_s(&gx.xlock);
    cs_key("killer"); cs_struct_kinfo(&svk.killer);
    cs_key("quest_status"); cs_struct_q_score(&svq.quest_status);
    cs_key("spl_book");
    cs_arr_begin();
    for (int i = 0; i < MAXSPELL + 1; i++)
        cs_struct_spell(&svs.spl_book[i]);
    cs_arr_end();
    cs_obj_end();
}

/* Function-local statics the export reads, which hook.sh exposes through
 * these pointers: each is set the first time its function runs, and until
 * then the static still holds its initial value (0 / NULL / FALSE). */
long *cstate_align_oldmoves;      /* makemon.c align_shift() oldmoves */
s_level **cstate_align_lev;       /* makemon.c align_shift() lev */
unsigned *cstate_save_hs;         /* eat.c newuhs() save_hs */
boolean *cstate_saved_hs;         /* eat.c newuhs() saved_hs */
long *cstate_pickmovetime;        /* shk.c pick_pick() pickmovetime */
/* artifact.c's file statics, through accessors hook.sh appends there. */
const struct arti_info *cstate_artiexist(void);
const xint16 *cstate_artidisco(void);

/* The cross-command globals and statics FIELDS 12.1 names (js/livesnap.js
 * commandContext()). */
static void
sec_cmdctx(void)
{
    cs_obj_begin();
    cs_key("bldrpush_oid"); cs_int(gb.bldrpush_oid);
    cs_key("bldrpushtime"); cs_int(gb.bldrpushtime);
    cs_key("noisetime"); cs_int(gn.noisetime);
    cs_key("far_noise"); cs_int(gf.far_noise);
    cs_key("wailmsg"); cs_int(gw.wailmsg);
    cs_key("followmsg"); cs_int(gf.followmsg);
    cs_key("oldcap"); cs_int(go.oldcap);
    cs_key("lastinvnr"); cs_int(gl.lastinvnr);
    cs_key("did_nothing_flag"); cs_int(gd.did_nothing_flag);
    cs_key("already_found_flag"); cs_int(ga.already_found_flag);
    cs_key("bhitpos"); cs_struct_nhcoord(&gb.bhitpos);
    cs_key("disintegested"); cs_int(gd.disintegested);
    cs_key("last_hider"); cs_int(gl.last_hider);
    cs_key("align_oldmoves"); cs_int(cstate_align_oldmoves ? *cstate_align_oldmoves : 0);
    cs_key("align_lev");
    if (cstate_align_lev && *cstate_align_lev)
        cs_struct_d_level(&(*cstate_align_lev)->dlevel);
    else
        cs_null();
    cs_key("save_hs"); cs_int(cstate_save_hs ? *cstate_save_hs : 0);
    cs_key("saved_hs"); cs_int(cstate_saved_hs ? *cstate_saved_hs : 0);
    cs_key("pickmovetime"); cs_int(cstate_pickmovetime ? *cstate_pickmovetime : 0);
    cs_obj_end();
}

/* Globals and statics js/livesnap.js exports that no other section holds,
 * found by export-reads.mjs. The statics come through the pointers and
 * accessors hook.sh adds, as for sec_cmdctx(). */
long *cstate_do_not_annoy;        /* mthrowu.c m_throw() do_not_annoy */
long *cstate_ate_brains;          /* eat.c maybe_cannibal() ate_brains */
long *cstate_msgmv;               /* mon.c elemental_clog() msgmv */
boolean *cstate_clockwise;        /* uhitm.c hitum_cleave() clockwise */
boolean *cstate_whatdoes_once;    /* pager.c dowhatdoes() once */
int cstate_mvl_change(void);      /* allmain.c mvl_change */
const char *cstate_wish_history(int); /* zap.c wish_history[] */
int cstate_wish_history_idx(void);
static void
sec_statics(void)
{
    int i;

    cs_obj_begin();
    cs_key("do_not_annoy"); cs_int(cstate_do_not_annoy ? *cstate_do_not_annoy : 0);
    cs_key("ate_brains"); cs_int(cstate_ate_brains ? *cstate_ate_brains : 0);
    cs_key("msgmv"); cs_int(cstate_msgmv ? *cstate_msgmv : 0);
    cs_key("clockwise"); cs_int(cstate_clockwise ? *cstate_clockwise : 0);
    cs_key("whatdoes_once"); cs_int(cstate_whatdoes_once ? *cstate_whatdoes_once : 0);
    cs_key("mvl_change"); cs_int(cstate_mvl_change());
    cs_key("wish_history");
    cs_arr_begin();
    for (i = 0; cstate_wish_history(i) != (const char *) -1; i++)
        cs_str(cstate_wish_history(i));
    cs_arr_end();
    cs_key("wish_history_idx"); cs_int(cstate_wish_history_idx());
    cs_key("A_first_hint"); cs_int(ga.A_first_hint);
    cs_key("A_second_hint"); cs_int(ga.A_second_hint);
    cs_key("lua_ver_set"); cs_int(gl.lua_ver[0] != '\0');
    cs_key("mkot_trap_warn_count"); cs_int(gm.mkot_trap_warn_count);
    cs_key("oracle_flg"); cs_int(go.oracle_flg);
    cs_key("simple_options_help"); cs_int(gs.simple_options_help);
    cs_key("warn_obj_cnt"); cs_int(gw.warn_obj_cnt);
    cs_key("max_regions"); cs_int(gm.max_regions);
    cs_key("catname"); cs_str(gc.catname);
    cs_key("dogname"); cs_str(gd.dogname);
    cs_key("horsename"); cs_str(gh.horsename);
    cs_key("preferred_pet"); cs_int(gp.preferred_pet);
    cs_key("ubirthday"); cs_int((long long) ubirthday);
    cs_key("uskin"); cs_objref(uskin);
    cs_key("a11y");
    cs_obj_begin();
    cs_key("accessiblemsg"); cs_int(a11y.accessiblemsg);
    cs_key("mon_notices"); cs_int(a11y.mon_notices);
    cs_key("mon_movement"); cs_int(a11y.mon_movement);
    cs_key("glyph_updates"); cs_int(a11y.glyph_updates);
    cs_obj_end();
    /* gx.xlock.door points into levl[][] (COLNO columns of ROWNO). */
    cs_key("xlock_door");
    if (gx.xlock.door) {
        long d = (long) (gx.xlock.door - &levl[0][0]);
        cs_obj_begin();
        cs_key("x"); cs_int(d / ROWNO);
        cs_key("y"); cs_int(d % ROWNO);
        cs_obj_end();
    } else
        cs_null();
    cs_obj_end();
}
/* artiexist[] (bit-fields per artifact) and artidisco[]; svk.killer's
 * chain, the immediate killer first, then the delayed ones; gg.gamelog. */
static void
sec_progress(void)
{
    int i;
    const struct arti_info *ax = cstate_artiexist();
    const xint16 *ad = cstate_artidisco();
    struct kinfo *k;
    struct gamelog_line *g;

    cs_obj_begin();
    cs_key("artiexist");
    cs_arr_begin();
    for (i = 0; i <= NROFARTIFACTS; i++) {
        cs_obj_begin();
        cs_key("exists"); cs_int(ax[i].exists);
        cs_key("found"); cs_int(ax[i].found);
        cs_key("gift"); cs_int(ax[i].gift);
        cs_key("wish"); cs_int(ax[i].wish);
        cs_key("named"); cs_int(ax[i].named);
        cs_key("viadip"); cs_int(ax[i].viadip);
        cs_key("lvldef"); cs_int(ax[i].lvldef);
        cs_key("bones"); cs_int(ax[i].bones);
        cs_key("rndm"); cs_int(ax[i].rndm);
        cs_obj_end();
    }
    cs_arr_end();
    cs_key("artidisco");
    cs_arr_begin();
    for (i = 0; i < NROFARTIFACTS; i++)
        cs_int(ad[i]);
    cs_arr_end();
    cs_key("killers");
    cs_arr_begin();
    for (k = &svk.killer; k; k = k->next)
        cs_struct_kinfo(k);
    cs_arr_end();
    cs_key("gamelog");
    cs_arr_begin();
    for (g = gg.gamelog; g; g = g->next) {
        cs_obj_begin();
        cs_key("turn"); cs_int(g->turn);
        cs_key("flags"); cs_int(g->flags);
        cs_key("text"); cs_str(g->text);
        cs_obj_end();
    }
    cs_arr_end();
    cs_obj_end();
}

/* worm.c's file statics, through accessors hook.sh appends there. */
struct wseg;
struct wseg **cstate_wtails(void);
long *cstate_wgrowtime(void);
coordxy cstate_wseg_x(struct wseg *);
coordxy cstate_wseg_y(struct wseg *);
struct wseg *cstate_wseg_next(struct wseg *);
int cstate_track(int, coordxy *, coordxy *);

/* gr.regions[0..svn.n_regions) (NhRegion, region.h), each worm's segments
 * from tail to head with its growth time (worm.c wtails[] / wgrowtime[]),
 * and gf.ffruit's chain. */
static void
sec_extras(void)
{
    int i, j;
    struct wseg **wt = cstate_wtails();
    long *wg = cstate_wgrowtime();
    struct wseg *seg;
    struct fruit *f;

    cs_obj_begin();
    cs_key("regions");
    cs_arr_begin();
    for (i = 0; i < svn.n_regions; i++) {
        NhRegion *r = gr.regions[i];

        cs_obj_begin();
        cs_key("bounding_box");
        cs_obj_begin();
        cs_key("lx"); cs_int(r->bounding_box.lx);
        cs_key("ly"); cs_int(r->bounding_box.ly);
        cs_key("hx"); cs_int(r->bounding_box.hx);
        cs_key("hy"); cs_int(r->bounding_box.hy);
        cs_obj_end();
        cs_key("rects");
        cs_arr_begin();
        for (j = 0; j < r->nrects; j++) {
            cs_obj_begin();
            cs_key("lx"); cs_int(r->rects[j].lx);
            cs_key("ly"); cs_int(r->rects[j].ly);
            cs_key("hx"); cs_int(r->rects[j].hx);
            cs_key("hy"); cs_int(r->rects[j].hy);
            cs_obj_end();
        }
        cs_arr_end();
        cs_key("attach_2_u"); cs_int(r->attach_2_u);
        cs_key("attach_2_m"); cs_int(r->attach_2_m);
        cs_key("enter_msg"); cs_str(r->enter_msg);
        cs_key("leave_msg"); cs_str(r->leave_msg);
        cs_key("ttl"); cs_int(r->ttl);
        cs_key("expire_f"); cs_int(r->expire_f);
        cs_key("can_enter_f"); cs_int(r->can_enter_f);
        cs_key("enter_f"); cs_int(r->enter_f);
        cs_key("can_leave_f"); cs_int(r->can_leave_f);
        cs_key("leave_f"); cs_int(r->leave_f);
        cs_key("inside_f"); cs_int(r->inside_f);
        cs_key("player_flags"); cs_int(r->player_flags);
        cs_key("monsters");
        cs_arr_begin();
        for (j = 0; j < r->n_monst; j++)
            cs_int(r->monsters[j]);
        cs_arr_end();
        cs_key("visible"); cs_int(r->visible);
        cs_key("glyph"); cs_int(r->glyph);
        cs_key("arg"); cs_int(r->arg.a_int);
        cs_obj_end();
    }
    cs_arr_end();
    cs_key("worms");
    cs_arr_begin();
    for (i = 1; i < MAX_NUM_WORMS; i++) {
        if (!wt[i])
            continue;
        cs_obj_begin();
        cs_key("wormno"); cs_int(i);
        cs_key("growtime"); cs_int(wg[i]);
        cs_key("segments");
        cs_arr_begin();
        for (seg = wt[i]; seg; seg = cstate_wseg_next(seg)) {
            cs_obj_begin();
            cs_key("x"); cs_int(cstate_wseg_x(seg));
            cs_key("y"); cs_int(cstate_wseg_y(seg));
            cs_obj_end();
        }
        cs_arr_end();
        cs_obj_end();
    }
    cs_arr_end();
    /* track.c's utcnt, utpnt and utrack[UTSZ] (UTSZ 100), through the
       accessor hook.sh appends there. */
    cs_key("track");
    cs_obj_begin();
    cs_key("utcnt"); cs_int(cstate_track(-1, 0, 0));
    cs_key("utpnt"); cs_int(cstate_track(-2, 0, 0));
    cs_key("utrack");
    cs_arr_begin();
    for (i = 0; i < 100; i++) {
        coordxy tx, ty;

        (void) cstate_track(i, &tx, &ty);
        cs_obj_begin();
        cs_key("x"); cs_int(tx);
        cs_key("y"); cs_int(ty);
        cs_obj_end();
    }
    cs_arr_end();
    cs_obj_end();
    cs_key("fruits");
    cs_arr_begin();
    for (f = gf.ffruit; f; f = f->nextf) {
        cs_obj_begin();
        cs_key("fname"); cs_chars(f->fname, PL_FSIZ);
        cs_key("fid"); cs_int(f->fid);
        cs_obj_end();
    }
    cs_arr_end();
    cs_obj_end();
}

/* rnd.c rnglist[]: the core and display ISAAC64 streams (FIELDS 4.4), each
 * as n, a, b, c and the r[] and m[] words in lower-case hex, through the
 * accessor hook.sh appends to rnd.c. */
#include "isaac64.h"
const isaac64_ctx *cstate_rng(int);

static void
cs_isaac(const isaac64_ctx *x)
{
    char buf[20];
    int i;

    cs_obj_begin();
    cs_key("n"); cs_int(x->n);
    Sprintf(buf, "%016llx", (unsigned long long) x->a); cs_key("a"); cs_tag(buf);
    Sprintf(buf, "%016llx", (unsigned long long) x->b); cs_key("b"); cs_tag(buf);
    Sprintf(buf, "%016llx", (unsigned long long) x->c); cs_key("c"); cs_tag(buf);
    cs_key("r");
    cs_arr_begin();
    for (i = 0; i < ISAAC64_SZ; i++) {
        Sprintf(buf, "%016llx", (unsigned long long) x->r[i]);
        cs_tag(buf);
    }
    cs_arr_end();
    cs_key("m");
    cs_arr_begin();
    for (i = 0; i < ISAAC64_SZ; i++) {
        Sprintf(buf, "%016llx", (unsigned long long) x->m[i]);
        cs_tag(buf);
    }
    cs_arr_end();
    cs_obj_end();
}
static void
sec_rng(void)
{
    cs_obj_begin();
    cs_key("core"); cs_isaac(cstate_rng(0));
    cs_key("display"); cs_isaac(cstate_rng(1));
    cs_obj_end();
}

/* The tty message history (FIELDS 12.2): wins[WIN_MESSAGE]'s ring of
 * remembered lines data[0..rows), maxrow (next write slot) and maxcol (^P
 * cursor), its flags; gt.toplines (the pending line), ttyDisplay->toplin and
 * gp.prevmsg (the repeat-suppression text). */
#include "wintty.h"
static void
sec_history(void)
{
    struct WinDesc *cw = (WIN_MESSAGE != WIN_ERR) ? wins[WIN_MESSAGE] : 0;
    long i;

    cs_obj_begin();
    if (cw) {
        cs_key("rows"); cs_int(cw->rows);
        cs_key("maxrow"); cs_int(cw->maxrow);
        cs_key("maxcol"); cs_int(cw->maxcol);
        cs_key("flags"); cs_int(cw->flags);
        cs_key("data");
        cs_arr_begin();
        for (i = 0; i < cw->rows; i++)
            cs_str(cw->data[i]);
        cs_arr_end();
    }
    cs_key("toplines"); cs_str(gt.toplines);
    cs_key("toplin"); cs_int(ttyDisplay ? ttyDisplay->toplin : -1);
    cs_key("prevmsg"); cs_str(gp.prevmsg);
    cs_obj_end();
}

/* FIELDS 11.5 ScriptState: nhcore.lua's nh_lua_variables table (the
 * callbacks live in its _CB_<event> entries), read with the Lua C API
 * without running any Lua; the nhcore_call_available[] gates; whether the
 * quest pager's interpreter is loaded. */
int cstate_nhcore_available(int);
int cstate_questlua(void);
static void
cs_lua_value(lua_State *L, int idx, int depth)
{
    int t = lua_type(L, idx);

    if (t == LUA_TTABLE && depth < 4) {
        cs_obj_begin();
        lua_pushnil(L);
        while (lua_next(L, idx < 0 ? idx - 1 : idx)) {
            if (lua_type(L, -2) == LUA_TSTRING) {
                cs_key(lua_tostring(L, -2));
            } else {
                char buf[32];

                Sprintf(buf, "%lld", (long long) lua_tointeger(L, -2));
                cs_key(buf);
            }
            cs_lua_value(L, -1, depth + 1);
            lua_pop(L, 1);
        }
        cs_obj_end();
    } else if (t == LUA_TBOOLEAN) {
        cs_int(lua_toboolean(L, idx));
    } else if (t == LUA_TNUMBER) {
        cs_int((long long) lua_tointeger(L, idx));
    } else if (t == LUA_TSTRING) {
        cs_str(lua_tostring(L, idx));
    } else {
        cs_null();
    }
}
static void
sec_script(void)
{
    int i;

    cs_obj_begin();
    cs_key("nh_lua_variables");
    if (gl.luacore) {
        int top = lua_gettop(gl.luacore);

        lua_getglobal(gl.luacore, "nh_lua_variables");
        cs_lua_value(gl.luacore, -1, 0);
        lua_settop(gl.luacore, top);
    } else {
        cs_null();
    }
    cs_key("nhcore_call_available");
    cs_arr_begin();
    for (i = 0; i < NUM_NHCORE_CALLS; i++)
        cs_int(cstate_nhcore_available(i));
    cs_arr_end();
    cs_key("questlua"); cs_int(cstate_questlua());
    cs_obj_end();
}

/* FIELDS 4.6 option lists: ga.apelist (AUTOPICKUP_EXCEPTION),
 * gp.plinemsg_types (MSGTYPE), gm.menu_colorings (MENUCOLOR), and
 * gc.Cmd.cmdbinds, the key binding chain (BIND), each in chain order. */
static void
sec_options(void)
{
    struct autopickup_exception *ape;
    struct plinemsg_type *pm;
    struct menucoloring *mc;
    struct Cmd_bind *b;

    cs_obj_begin();
    cs_key("apelist");
    cs_arr_begin();
    for (ape = ga.apelist; ape; ape = ape->next) {
        cs_obj_begin();
        cs_key("pattern"); cs_str(ape->pattern);
        cs_key("grab"); cs_int(ape->grab);
        cs_obj_end();
    }
    cs_arr_end();
    cs_key("plinemsg_types");
    cs_arr_begin();
    for (pm = gp.plinemsg_types; pm; pm = pm->next) {
        cs_obj_begin();
        cs_key("msgtype"); cs_int(pm->msgtype);
        cs_key("pattern"); cs_str(pm->pattern);
        cs_obj_end();
    }
    cs_arr_end();
    cs_key("menu_colorings");
    cs_arr_begin();
    for (mc = gm.menu_colorings; mc; mc = mc->next) {
        cs_obj_begin();
        cs_key("origstr"); cs_str(mc->origstr);
        cs_key("color"); cs_int(mc->color);
        cs_key("attr"); cs_int(mc->attr);
        cs_obj_end();
    }
    cs_arr_end();
    cs_key("cmdbinds");
    cs_arr_begin();
    for (b = gc.Cmd.cmdbinds; b; b = b->next) {
        cs_obj_begin();
        cs_key("key"); cs_int(b->key);
        cs_key("userbind"); cs_int(b->userbind);
        cs_key("param"); cs_str(b->param);
        cs_key("command"); cs_str(b->cmd ? b->cmd->ef_txt : 0);
        cs_obj_end();
    }
    cs_arr_end();
    cs_obj_end();
}

/* FIELDS 11.6 TutorialSuspension: what nhlua.c nhl_gamestate() put aside
 * on entering the tutorial (gg.gmst_*): the stored flag, the move, the
 * hero (gmst_ubak, a struct you), the inventory, the discoveries, the
 * monster counts and the spell book. */
static void
sec_tutorial(void)
{
    int i;
    struct obj *o;

    cs_obj_begin();
    cs_key("gmst_stored"); cs_int(gg.gmst_stored);
    cs_key("gmst_moves"); cs_int(gg.gmst_moves);
    if (gg.gmst_stored) {
        cs_key("gmst_ubak");
        if (gg.gmst_ubak) cs_struct_you((struct you *) gg.gmst_ubak); else cs_null();
        cs_key("gmst_invent");
        cs_arr_begin();
        for (o = gg.gmst_invent; o; o = o->nobj)
            cs_struct_obj(o);
        cs_arr_end();
        cs_key("gmst_disco");
        cs_arr_begin();
        for (i = 0; gg.gmst_disco && i < NUM_OBJECTS; i++)
            cs_int(((short *) gg.gmst_disco)[i]);
        cs_arr_end();
        cs_key("gmst_mvitals");
        cs_arr_begin();
        for (i = 0; gg.gmst_mvitals && i < NUMMONS; i++)
            cs_struct_mvitals(&((struct mvitals *) gg.gmst_mvitals)[i]);
        cs_arr_end();
        cs_key("gmst_spl_book");
        cs_arr_begin();
        for (i = 0; i < MAXSPELL + 1; i++)
            cs_struct_spell(&gg.gmst_spl_book[i]);
        cs_arr_end();
    }
    /* The entries left in nhlib.lua's local tutorial_events (the hunger
       event removes itself once it fires), read as an upvalue of
       tutorial_turn(); null without the core Lua state. */
    cs_key("tutorial_events");
    {
        int n = -1, top;
        const char *nm;

        if (gl.luacore) {
            lua_State *L = (lua_State *) gl.luacore;

            top = lua_gettop(L);
            lua_getglobal(L, "tutorial_turn");
            for (i = 1; lua_isfunction(L, -1)
                        && (nm = lua_getupvalue(L, -1, i)) != 0; i++) {
                if (!strcmp(nm, "tutorial_events") && lua_istable(L, -1)) {
                    n = 0;
                    lua_pushnil(L);
                    while (lua_next(L, -2)) {
                        n++;
                        lua_pop(L, 1);
                    }
                }
                lua_pop(L, 1);
            }
            lua_settop(L, top);
        }
        if (n >= 0)
            cs_int(n);
        else
            cs_null();
    }
    cs_obj_end();
}

struct cs_section {
    const char *name;
    void (*fn)(void);
    char *prev;
};
static void sec_u(void) { cs_struct_you(&u); }
static void sec_flags(void) { cs_struct_flag(&flags); }
static void sec_iflags(void) { cs_struct_instance_flags(&iflags); }
static void sec_context(void) { cs_struct_context_info(&svc.context); }
static void sec_youmonst(void) { cs_struct_monst(&gy.youmonst); }
static struct cs_section cs_sections[] = {
    { "misc", sec_misc, 0 }, { "u", sec_u, 0 }, { "flags", sec_flags, 0 },
    { "iflags", sec_iflags, 0 }, { "context", sec_context, 0 },
    { "youmonst", sec_youmonst, 0 }, { "monsters", sec_monsters, 0 },
    { "objects", sec_objects, 0 }, { "piles", sec_piles, 0 },
    { "mongrid", sec_mongrid, 0 }, { "rooms", sec_rooms, 0 },
    { "traps", sec_traps, 0 }, { "engr", sec_engr, 0 }, { "timers", sec_timers, 0 },
    { "lights", sec_lights, 0 }, { "level", sec_level, 0 },
    { "loc.glyph", sec_loc_glyph, 0 }, { "loc.typ", sec_loc_typ, 0 },
    { "loc.seenv", sec_loc_seenv, 0 }, { "loc.flags", sec_loc_flags, 0 },
    { "loc.horizontal", sec_loc_horizontal, 0 }, { "loc.lit", sec_loc_lit, 0 },
    { "loc.waslit", sec_loc_waslit, 0 }, { "loc.roomno", sec_loc_roomno, 0 },
    { "loc.edge", sec_loc_edge, 0 }, { "loc.candig", sec_loc_candig, 0 },
    { "loc.lastseentyp", sec_loc_lastseentyp, 0 },
    { "dungeon", sec_dungeon, 0 }, { "mapseen", sec_mapseen, 0 },
    { "mvitals", sec_mvitals, 0 }, { "objknow", sec_objknow, 0 },
    { "cmdctx", sec_cmdctx, 0 }, { "progress", sec_progress, 0 },
    { "extras", sec_extras, 0 }, { "rng", sec_rng, 0 },
    { "history", sec_history, 0 }, { "script", sec_script, 0 },
    { "options", sec_options, 0 }, { "tutorial", sec_tutorial, 0 },
    { "statics", sec_statics, 0 },
};

/* The level the hero is leaving, dumped when goto_level() hands it to
 * savelev() to write and free (WRITING | FREEING): a line
 * {"savelev":ledger,"step":S,"sections":{...}} with every section the
 * level owns, written whole. S is the step index of the next input
 * boundary, the boundary compare.mjs checks the port's saved copy at. */
static void
sec_level_objects(void)
{
    cs_arr_begin();
    cs_obj_chain(fobj, "fobj");
    cs_obj_chain(svl.level.buriedobjlist, "buriedobjlist");
    /* save.c savelev_core() saves gb.billobjs with the level (547). */
    cs_obj_chain(gb.billobjs, "billobjs");
    cs_minvents(fmon);
    cs_arr_end();
}
/* The timers savelev_core()'s save_timers(RANGE_LEVEL) writes with the
 * level, in chain order (timeout.c maybe_write_timer()): those for which
 * timeout.c timer_is_local() holds, through the accessor hook.sh appends
 * there. The oracle's dump point precedes save_timers(), so the chain still
 * holds the global timers too. */
int cstate_timer_is_local(timer_element *);
int cstate_mon_is_local(struct monst *);
static void
sec_level_timers(void)
{
    struct fe *t;

    cs_arr_begin();
    for (t = gt.timer_base; t; t = t->next)
        if (cstate_timer_is_local(t))
            cs_struct_fe(t);
    cs_arr_end();
}
/* The light sources save_light_sources(RANGE_LEVEL) writes with the level
 * (light.c maybe_write_ls()): an object's light when obj_is_local(), a
 * monster's when light.c's own mon_is_local() macro, (mon)->mx > 0
 * (light.c:373), holds; timeout.c's function of that name would call the
 * hero's light (gy.youmonst, mx 0) local. discard_flashes() drops the
 * camera flashes (no id) first. */
static void
sec_level_lights(void)
{
    struct ls_t *l;

    cs_arr_begin();
    for (l = gl.light_base; l; l = l->next) {
        if (!l->id.a_monst)
            continue;
        if ((l->type == LS_OBJECT && obj_is_local(l->id.a_obj))
            || (l->type == LS_MONSTER && l->id.a_monst->mx > 0))
            cs_struct_ls_t(l);
    }
    cs_arr_end();
}
/* The level's two timestamps: the one savelev_core() writes after the
 * map (save.c:562-565, svo.omoves when copying levels, else svm.moves),
 * which getlev() reads back as svo.omoves, and region.c save_regions()'s
 * own (svm.moves). */
static void
sec_level_stamp(void)
{
    cs_obj_begin();
    cs_key("omoves");
    cs_int((!u.uz.dlevel || program_state.restoring == REST_LEVELS) ? svo.omoves : svm.moves);
    cs_key("regionMoves"); cs_int(svm.moves);
    cs_obj_end();
}
static void
sec_level_monsters(void)
{
    cs_arr_begin();
    cs_mon_chain(fmon, "fmon");
    cs_arr_end();
}
static struct cs_section cs_level_sections[] = {
    { "monsters", sec_level_monsters, 0 }, { "objects", sec_level_objects, 0 },
    { "piles", sec_piles, 0 }, { "mongrid", sec_mongrid, 0 }, { "rooms", sec_rooms, 0 },
    { "traps", sec_traps, 0 }, { "engr", sec_engr, 0 }, { "level", sec_level, 0 },
    { "loc.glyph", sec_loc_glyph, 0 }, { "loc.typ", sec_loc_typ, 0 },
    { "loc.seenv", sec_loc_seenv, 0 }, { "loc.flags", sec_loc_flags, 0 },
    { "loc.horizontal", sec_loc_horizontal, 0 }, { "loc.lit", sec_loc_lit, 0 },
    { "loc.waslit", sec_loc_waslit, 0 }, { "loc.roomno", sec_loc_roomno, 0 },
    { "loc.edge", sec_loc_edge, 0 }, { "loc.candig", sec_loc_candig, 0 },
    { "loc.lastseentyp", sec_loc_lastseentyp, 0 }, { "extras", sec_extras, 0 },
    { "timers", sec_level_timers, 0 }, { "lights", sec_level_lights, 0 },
    { "stamp", sec_level_stamp, 0 },
};
static FILE *cs_file;
static int cs_started;
/* Open NETHACK_CSTATE on first use, writing the header line: at the first
 * input boundary, or earlier at a savelev() (dorecover() writes the
 * restored game's other levels before the first boundary). */
static void
cs_open(void)
{
    const char *path = getenv("NETHACK_CSTATE");

    if (cs_started || !path || !*path)
        return;
    cs_started = 1;
    cs_file = fopen(path, "a");
    if (cs_file) {
        fprintf(cs_file, "{\"cstate\":1,\"pid\":%d}\n", (int) getpid());
        fflush(cs_file);
    }
}
extern int cstate_nomux_seq(void);
void cstate_savelev(NHFILE *, xint8);
void
cstate_savelev(NHFILE *nhfp, xint8 lev)
{
    unsigned i;

    /* dorecover() writes the restored game's other levels back out
       (restore.c restlevelfile()) while it holds them with same-dungeon
       destinations made absolute from the hero's level, not their own
       (restore.c:1206); those writes are not a departure, and their lines
       carry "restoring":1. */
    cs_open();
    if (!cs_file || !((nhfp->mode & WRITING) && (nhfp->mode & FREEING)))
        return;
    cs_collect();
    fprintf(cs_file, "{\"savelev\":%d,\"step\":%d,%s\"sections\":{", (int) lev, cstate_nomux_seq(),
            program_state.restoring ? "\"restoring\":1," : "");
    for (i = 0; i < SIZE(cs_level_sections); i++) {
        char *buf = 0;
        size_t len = 0;

        cs_out = open_memstream(&buf, &len);
        cs_depth = 0;
        cs_n[0] = 0;
        cs_after_key = 0;
        (*cs_level_sections[i].fn)();
        fclose(cs_out);
        fprintf(cs_file, "%s\"%s\":%s", i ? "," : "", cs_level_sections[i].name, buf);
        free(buf);
    }
    fputs("}}\n", cs_file);
    fflush(cs_file);
}

static int cs_pending;   /* parse() is waiting for a command's first key */

/* parse(): the next input boundary, if it reads the first key of a new
 * command, is a command boundary. */
void
cstate_parse_entry(void)
{
    cs_pending = 1;
}

/* termcap.c nomux_capture_write_input_boundary(), after it bumps SEQ to
 * `seq`: the boundary's step index is seq - 1. */
void
cstate_input_boundary(int seq)
{
    const char *path = getenv("NETHACK_CSTATE");
    unsigned i;

    if (!path || !*path)
        return;
    cs_open();
    if (!cs_file || !cs_pending || !iflags.in_parse)
        return;
    cs_pending = 0;
    cs_collect();
    fprintf(cs_file, "{\"step\":%d,\"sections\":{", seq - 1);
    {
        int wrote = 0;
        for (i = 0; i < SIZE(cs_sections); i++) {
            char *buf = 0;
            size_t len = 0;

            cs_out = open_memstream(&buf, &len);
            cs_depth = 0;
            cs_n[0] = 0;
            cs_after_key = 0;
            (*cs_sections[i].fn)();
            fclose(cs_out);
            if (cs_sections[i].prev && !strcmp(cs_sections[i].prev, buf)) {
                free(buf);
                continue;
            }
            fprintf(cs_file, "%s\"%s\":%s", wrote++ ? "," : "", cs_sections[i].name, buf);
            fflush(cs_file); /* a crash in a later section keeps this one */
            free(cs_sections[i].prev);
            cs_sections[i].prev = buf;
        }
    }
    fputs("}}\n", cs_file);
    fflush(cs_file);
}
