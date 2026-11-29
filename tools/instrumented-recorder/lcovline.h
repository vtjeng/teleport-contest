/*
** Lua line coverage for the coverage recorder (not upstream Lua).
**
** luaV_execute() calls luacov_hit() before it fetches each instruction, and
** luaF_freeproto() calls luacov_forget() before it frees a prototype. Both
** only read the prototype and the pc; neither touches a lua_State, calls the
** Lua API, or allocates through Lua's allocator, so the interpreter's state
** (stack, GC debt, hooks) is exactly what it would be without them.
**
** Counts go to a MAP_SHARED file named by NETHACK_LUACOV ("%p" becomes the
** pid), so they survive SIGTERM and SIGKILL with no flush. With the variable
** unset, nothing is recorded.
*/
#ifndef lcovline_h
#define lcovline_h

#include <stdint.h>
#include "lobject.h"

LUAI_FUNC int luacov_on;                 /* 0 unknown, 1 recording, -1 off */
LUAI_FUNC const Proto *luacov_curp;      /* prototype luacov_cells belongs to */
LUAI_FUNC uint64_t **luacov_cells;       /* per pc: its line's counter */
LUAI_FUNC void luacov_switch (const Proto *p);
LUAI_FUNC void luacov_forget (const Proto *p);

#define luacov_hit(p, pc) { \
  if (luacov_on >= 0) { \
    if ((p) != luacov_curp) luacov_switch(p); \
    if (luacov_cells) (*luacov_cells[(pc) - (p)->code])++; \
  } \
}

#endif
