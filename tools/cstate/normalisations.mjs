// Where js/livesnap.js writes a value other than C's raw one: the places
// the writer follows FIELDS.md's wording (a gate, a sentinel written as null)
// rather than copying C's state. Each rule tests one C dump (the sections
// cstate_rt.c writes) and says whether, at that command boundary, the
// export's value differs from what a writer copying C's raw state would
// write. The reach of a rule is the share of command boundaries (possible
// exports) at which it does.
//
//   node tools/cstate/normalisations.mjs <dump-dir>... > reach.json
//
// A raw-copying reference would be wrong in some of these (an unpunished
// hero's ball glyph 0 is a giant ant); the kit's example save settles a few,
// noted in `example`.
import fs from 'node:fs';
import path from 'node:path';

const I_SPECIAL = 0x8000; // monst.h misc_worn_check's "recheck" bit (FIELDS 10.4)

export const RULES = [
    { name: 'hero.travelTarget', wire: 'null while context.travel is 0',
        raw: 'u.tx, u.ty keep the last travel destination',
        test: (C) => !C.context.travel && (C.u.tx || C.u.ty) },
    { name: 'hero.destinationLevel', wire: 'null while u.utotype is 0',
        raw: 'u.utolev keeps the last level change',
        test: (C) => !C.u.utotype && (C.u.utolev.dnum || C.u.utolev.dlevel) },
    { name: 'hero.trap.kind', wire: "'none' while u.utrap is 0",
        raw: 'u.utraptype keeps the last trap kind',
        test: (C) => !C.u.utrap && C.u.utraptype },
    { name: 'hero.polymorph.chameleonBaseSpecies', wire: 'null unless u.mcham > 0',
        raw: 'u.mcham, NON_PM (-1) or 0',
        test: (C) => C.u.mcham <= 0 },
    { name: 'hero.punishment.ball/chainUnderlyingGlyph', wire: "'unexplored' for an unpunished hero",
        raw: 'u.bglyph / u.cglyph 0 (a giant ant) until first punished',
        example: 'base.livesnap.json writes unexplored where C holds 0',
        test: (C) => !C.misc.uball && (C.u.bglyph === 0 || C.u.cglyph === 0) },
    { name: 'commandContext.rememberedTravelTarget', wire: 'null while iflags.travelcc.x is 0',
        raw: 'iflags.travelcc',
        test: (C) => !C.iflags.travelcc.x && C.iflags.travelcc.y },
    { name: 'commandContext.savedMealHungerCategory', wire: 'null while eat.c saved_hs is false',
        raw: 'eat.c newuhs() static save_hs keeps its last value',
        test: (C) => C.cmdctx && !C.cmdctx.saved_hs && C.cmdctx.save_hs },
    { name: 'commandContext.achievementTracking.*PrizeType', wire: 'null while the prize o_id is 0',
        raw: 'context.achieveo.*_prize_otyp',
        test: (C) => {
            const a = C.context.achieveo;
            return (!a.mines_prize_oid && a.mines_prize_otyp) || (!a.soko_prize_oid && a.soko_prize_otyp)
                || (!a.castle_prize_old && a.castle_prize_otyp);
        } },
    { name: 'knowledge.objectTypeKnowledge.*PriceMinimumSeen/MaximumSeen', wire: 'null while min > max (unseen)',
        raw: 'oc_*_minseen ULONG_MAX, oc_*_maxseen 0',
        example: 'base.livesnap.json elides them (null) for unseen types',
        test: (C) => C.objknow.objects.some((o) => o.oc_buy_minseen === -1 || o.oc_sell_minseen === -1) },
    { name: 'dungeon.invocationPosition', wire: 'null while svi.inv_pos is (0, 0)',
        raw: 'svi.inv_pos (0, 0)',
        test: (C) => !C.misc.inv_pos.x && !C.misc.inv_pos.y },
    { name: 'monster.believedHeroPosition / track (migrating)', wire: '[0, 0] and [] while migrating',
        raw: 'mux/muy and mtrack[] hold the destination and arrival data',
        test: (C) => C.monsters.some((m) => m._at === 'migrating_mons'
            && (m._.mux || m._.muy || m._.mtrack.some((t) => t.x || t.y))) },
    { name: 'monster.wornMask', wire: 'misc_worn_check without I_SPECIAL (gearRecheckPending)',
        raw: 'misc_worn_check',
        test: (C) => C.monsters.some((m) => m._.misc_worn_check & I_SPECIAL) },
    { name: 'generatedLevels.visited', wire: 'the VISITED bit alone',
        raw: 'level_info[].flags also holds LFILE_EXISTS',
        test: (C) => C.dungeon.level_info.some((li) => li.flags & 4) },
];

function* boundaries(file) {
    const current = {};
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line) continue;
        let l;
        // A last line cut short when the recorder stopped the game.
        try { l = JSON.parse(line); } catch { return; }
        if (l.cstate || l.savelev !== undefined) continue; // a departed level, not a boundary
        Object.assign(current, l.sections);
        yield current;
    }
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const dirs = process.argv.slice(2);
    const counts = RULES.map(() => ({ boundaries: 0, sessions: new Set() }));
    let total = 0;
    const sessions = new Set();
    for (const dir of dirs) {
        for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
            const session = `${dir}/${f.replace(/\.seg\d+\.jsonl$/, '')}`;
            sessions.add(session);
            for (const C of boundaries(path.join(dir, f))) {
                total++;
                RULES.forEach((r, i) => {
                    if (r.test(C)) { counts[i].boundaries++; counts[i].sessions.add(session); }
                });
            }
        }
    }
    const out = RULES.map((r, i) => ({ name: r.name, wire: r.wire, raw: r.raw, example: r.example,
        boundaries: counts[i].boundaries, share: counts[i].boundaries / total,
        sessions: counts[i].sessions.size }))
        .sort((a, b) => b.share - a.share);
    process.stdout.write(`${JSON.stringify({ total, sessions: sessions.size, rules: out }, null, 1)}\n`);
}
