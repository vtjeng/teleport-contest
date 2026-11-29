/*
** Lua line coverage for the coverage recorder (not upstream Lua); see
** lcovline.h. Each executed instruction adds one to the counter of its
** source line, in a file laid out as struct lc_file below (read by
** tools/luacov-read.py).
*/
#define lcovline_c
#define LUA_CORE

#include "lprefix.h"

#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

#include "lua.h"

#include "ldebug.h"
#include "lobject.h"
#include "lcovline.h"

#define LC_SLOTS 256   /* chunks: dat/ has 131 .lua files */
#define LC_LINES 4096  /* lines per chunk: the longest, quest.lua, has 3,087 */
#define LC_NAME 64

struct lc_slot {
  char name[LC_NAME];          /* chunk name, e.g. "(themerms.lua)" */
  uint64_t count[LC_LINES];    /* instructions executed on each line */
};

struct lc_file {
  char magic[8];               /* "LUACOV1" */
  uint32_t nslots, nlines, namelen, used;
  uint64_t other;              /* instructions in chunks or lines not kept */
  struct lc_slot slot[LC_SLOTS];
};

int luacov_on = 0;
const Proto *luacov_curp = NULL;
uint64_t **luacov_cells = NULL;

static struct lc_file *lc_map;

/* Prototype -> per-pc counter pointers; open addressing, linear probing. */
struct lc_ent { const Proto *p; uint64_t **cells; };
#define LC_TOMB ((const Proto *) 1)
static struct lc_ent *lc_tab;
static size_t lc_cap, lc_n, lc_ntomb;

static size_t lc_hash (const Proto *p) {
  return (size_t) (((uintptr_t) p >> 4) * (uintptr_t) 0x9E3779B97F4A7C15ULL);
}

static struct lc_ent *lc_find (const Proto *p) {
  size_t i = lc_hash(p) & (lc_cap - 1);
  while (lc_tab[i].p != NULL) {
    if (lc_tab[i].p == p) return &lc_tab[i];
    i = (i + 1) & (lc_cap - 1);
  }
  return NULL;
}

static int lc_insert (const Proto *p, uint64_t **cells) {
  size_t i;
  if ((lc_n + lc_ntomb + 1) * 2 > lc_cap) {  /* grow (or purge tombstones) */
    struct lc_ent *old = lc_tab;
    size_t oldcap = lc_cap, j;
    size_t ncap = 1024;
    while (ncap < (lc_n + 1) * 4) ncap *= 2;
    lc_tab = (struct lc_ent *) calloc(ncap, sizeof *lc_tab);
    if (lc_tab == NULL) { lc_tab = old; return 0; }
    lc_cap = ncap; lc_n = 0; lc_ntomb = 0;
    for (j = 0; j < oldcap; j++)
      if (old[j].p != NULL && old[j].p != LC_TOMB) lc_insert(old[j].p, old[j].cells);
    free(old);
  }
  i = lc_hash(p) & (lc_cap - 1);
  while (lc_tab[i].p != NULL && lc_tab[i].p != LC_TOMB)
    i = (i + 1) & (lc_cap - 1);
  if (lc_tab[i].p == LC_TOMB) lc_ntomb--;
  lc_tab[i].p = p; lc_tab[i].cells = cells; lc_n++;
  return 1;
}

static void lc_init (void) {
  const char *env = getenv("NETHACK_LUACOV");
  char path[4096];
  size_t o = 0;
  int fd;
  void *m;
  luacov_on = -1;
  if (env == NULL || *env == '\0') return;
  for (; *env && o < sizeof path - 32; env++) {  /* expand %p to the pid */
    if (env[0] == '%' && env[1] == 'p') {
      long pid = (long) getpid();
      char d[24]; int k = 0;
      do { d[k++] = (char) ('0' + pid % 10); pid /= 10; } while (pid > 0);
      while (k > 0) path[o++] = d[--k];
      env++;
    } else path[o++] = *env;
  }
  path[o] = '\0';
  fd = open(path, O_RDWR | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return;
  if (ftruncate(fd, (off_t) sizeof (struct lc_file)) != 0) { close(fd); return; }
  m = mmap(NULL, sizeof (struct lc_file), PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  close(fd);
  if (m == MAP_FAILED) return;
  lc_map = (struct lc_file *) m;
  lc_map->nslots = LC_SLOTS; lc_map->nlines = LC_LINES;
  lc_map->namelen = LC_NAME; lc_map->used = 0;
  memcpy(lc_map->magic, "LUACOV1", 8);
  luacov_on = 1;
}

/* The slot of a chunk loaded by nhl_loadlua() ("(<file>.lua)"), or NULL
   for chunks loaded from strings (saved variables, patterns). */
static struct lc_slot *lc_slot_for (const Proto *p) {
  const char *s;
  size_t len;
  uint32_t k;
  if (p->source == NULL) return NULL;
  s = getstr(p->source);
  len = strlen(s);
  if (len < 6 || len >= LC_NAME || s[0] != '(' || strcmp(s + len - 5, ".lua)") != 0
      || strchr(s, '\n') != NULL)
    return NULL;
  for (k = 0; k < lc_map->used; k++)
    if (strcmp(lc_map->slot[k].name, s) == 0) return &lc_map->slot[k];
  if (lc_map->used >= LC_SLOTS) return NULL;
  memcpy(lc_map->slot[lc_map->used].name, s, len + 1);
  return &lc_map->slot[lc_map->used++];
}

void luacov_switch (const Proto *p) {
  struct lc_ent *e;
  uint64_t **cells;
  struct lc_slot *slot;
  int pc;
  if (luacov_on == 0) lc_init();
  luacov_curp = NULL; luacov_cells = NULL;
  if (luacov_on < 0) return;
  if (lc_tab != NULL && (e = lc_find(p)) != NULL) {
    luacov_curp = p; luacov_cells = e->cells;
    return;
  }
  cells = (uint64_t **) malloc(sizeof *cells * (size_t) (p->sizecode > 0 ? p->sizecode : 1));
  if (cells == NULL) return;
  slot = lc_slot_for(p);
  for (pc = 0; pc < p->sizecode; pc++) {
    int line = luaG_getfuncline(p, pc);
    cells[pc] = (slot != NULL && line > 0 && line < LC_LINES)
                ? &slot->count[line] : &lc_map->other;
  }
  if (!lc_insert(p, cells)) { free(cells); return; }
  luacov_curp = p; luacov_cells = cells;
}

void luacov_forget (const Proto *p) {
  struct lc_ent *e;
  if (p == luacov_curp) { luacov_curp = NULL; luacov_cells = NULL; }
  if (luacov_on <= 0 || lc_tab == NULL || (e = lc_find(p)) == NULL) return;
  free(e->cells);
  e->p = LC_TOMB; e->cells = NULL;
  lc_n--; lc_ntomb++;
}
