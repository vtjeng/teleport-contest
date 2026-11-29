/* fortify-macos.h — force-included (-include) into every NetHack source file
 * of the "macfort" build.  It reproduces the checks macOS libc applies to the
 * judge's recorder, which build-recorder.sh compiles with clang -g (-O0):
 * the macOS SDK headers (<secure/_string.h>, <secure/_stdio.h>) define
 * strcpy, sprintf and friends as macros over __builtin___*_chk with
 * __builtin_object_size(dest, 1) evaluated at the call site, so even a
 * struct member's size (svp.plname[PL_NSIZ]) is known at -O0.  glibc's
 * _FORTIFY_SOURCE uses inline wrapper functions instead, which lose the
 * member size under clang 18 (restore_menu's Strcpy(svp.plname, ...) is a
 * plain strcpy in the -O2 -D_FORTIFY_SOURCE=2 build).
 *
 * Each wrapper checks what Apple's __*_chk checks, as recalled from Apple's
 * Libc secure/ sources (not verified against the SDK on this machine),
 * appends one record to $NH_FORTIFY_LOG (with a backtrace), then either
 * calls abort() (NH_FORTIFY_ABORT=1: macOS behaviour) or performs the
 * unchecked call (default: Linux behaviour, so the game plays on).
 *
 * As with the real builtins, a check happens only when the destination
 * size is known (object size != (size_t)-1).
 *   str*, stp*, *printf : object size type 1 (__darwin_obsz)
 *   mem*                : object size type 0 (__darwin_obsz0); a type-1-only
 *                         overflow is logged as "memtype1" and never aborts.
 */
#ifndef NH_FORTIFY_MACOS_H
#define NH_FORTIFY_MACOS_H

#include <stdio.h>
#include <string.h>
#include <stdarg.h>
#include <stdlib.h>
#include <fcntl.h>
#include <unistd.h>
#include <execinfo.h>

static void
nhf_report(const char *kind, const char *fn, const char *file, int line,
           size_t dstlen, size_t need)
{
    const char *path = getenv("NH_FORTIFY_LOG");
    int fd = path ? open(path, O_WRONLY | O_CREAT | O_APPEND, 0644) : 2;
    char buf[512];
    void *frames[24];
    int n, len;

    if (fd < 0)
        fd = 2;
    len = snprintf(buf, sizeof buf, "NHFORTIFY %s %s %s:%d dstlen=%zu need=%zu\n",
                   kind, fn, file, line, dstlen, need);
    if (len > 0)
        (void) !write(fd, buf, (size_t) len);
    n = backtrace(frames, 24);
    backtrace_symbols_fd(frames, n, fd);
    (void) !write(fd, "END\n", 4);
    if (fd != 2)
        close(fd);
    if (strcmp(kind, "memtype1") && getenv("NH_FORTIFY_ABORT")
        && *getenv("NH_FORTIFY_ABORT") == '1')
        abort();
}

static int
nhf_overlap(const char *a, size_t alen, const char *b, size_t blen)
{
    return (a < b + blen) && (b < a + alen);
}

#define NHF_KNOWN(sz) ((sz) != (size_t) -1)

static char *
nhf_strcpy(char *d, const char *s, size_t sz, const char *f, int l)
{
    if (NHF_KNOWN(sz)) {
        size_t n = strlen(s) + 1;
        if (n > sz)
            nhf_report("overflow", "strcpy", f, l, sz, n);
        else if (nhf_overlap(d, n, s, n))
            nhf_report("overlap", "strcpy", f, l, sz, n);
    }
    return strcpy(d, s);
}

static char *
nhf_stpcpy(char *d, const char *s, size_t sz, const char *f, int l)
{
    if (NHF_KNOWN(sz)) {
        size_t n = strlen(s) + 1;
        if (n > sz)
            nhf_report("overflow", "stpcpy", f, l, sz, n);
        else if (nhf_overlap(d, n, s, n))
            nhf_report("overlap", "stpcpy", f, l, sz, n);
    }
    return stpcpy(d, s);
}

static char *
nhf_strncpy(char *d, const char *s, size_t len, size_t sz, const char *f, int l)
{
    if (NHF_KNOWN(sz)) {
        if (len > sz)
            nhf_report("overflow", "strncpy", f, l, sz, len);
        else if (nhf_overlap(d, len, s, strnlen(s, len)))
            nhf_report("overlap", "strncpy", f, l, sz, len);
    }
    return strncpy(d, s, len);
}

static char *
nhf_strcat(char *d, const char *s, size_t sz, const char *f, int l)
{
    if (NHF_KNOWN(sz)) {
        size_t l1 = strlen(d), l2 = strlen(s);
        if (l1 + l2 + 1 > sz)
            nhf_report("overflow", "strcat", f, l, sz, l1 + l2 + 1);
        else if (nhf_overlap(d, l1 + l2 + 1, s, l2 + 1))
            nhf_report("overlap", "strcat", f, l, sz, l1 + l2 + 1);
    }
    return strcat(d, s);
}

static char *
nhf_strncat(char *d, const char *s, size_t len, size_t sz, const char *f, int l)
{
    if (NHF_KNOWN(sz)) {
        size_t l1 = strlen(d), l2 = strnlen(s, len);
        if (l1 + l2 + 1 > sz)
            nhf_report("overflow", "strncat", f, l, sz, l1 + l2 + 1);
        else if (nhf_overlap(d, l1 + l2 + 1, s, l2 + 1))
            nhf_report("overlap", "strncat", f, l, sz, l1 + l2 + 1);
    }
    return strncat(d, s, len);
}

static void *
nhf_memcpy(void *d, const void *s, size_t len, size_t sz0, size_t sz1,
           const char *f, int l)
{
    if (NHF_KNOWN(sz0) && len > sz0)
        nhf_report("overflow", "memcpy", f, l, sz0, len);
    else if (NHF_KNOWN(sz0) && nhf_overlap(d, len, s, len))
        nhf_report("overlap", "memcpy", f, l, sz0, len);
    else if (NHF_KNOWN(sz1) && len > sz1)
        nhf_report("memtype1", "memcpy", f, l, sz1, len);
    return memcpy(d, s, len);
}

static void *
nhf_memmove(void *d, const void *s, size_t len, size_t sz0, size_t sz1,
            const char *f, int l)
{
    if (NHF_KNOWN(sz0) && len > sz0)
        nhf_report("overflow", "memmove", f, l, sz0, len);
    else if (NHF_KNOWN(sz1) && len > sz1)
        nhf_report("memtype1", "memmove", f, l, sz1, len);
    return memmove(d, s, len);
}

static void *
nhf_memset(void *d, int c, size_t len, size_t sz0, size_t sz1,
           const char *f, int l)
{
    if (NHF_KNOWN(sz0) && len > sz0)
        nhf_report("overflow", "memset", f, l, sz0, len);
    else if (NHF_KNOWN(sz1) && len > sz1)
        nhf_report("memtype1", "memset", f, l, sz1, len);
    return memset(d, c, len);
}

static int
nhf_vsprintf(size_t sz, const char *f, int l, char *d, const char *fmt,
             va_list ap)
{
    if (NHF_KNOWN(sz)) {
        va_list ap2;
        int n;

        va_copy(ap2, ap);
        n = vsnprintf((char *) 0, 0, fmt, ap2);
        va_end(ap2);
        if (n >= 0 && (size_t) n + 1 > sz)
            nhf_report("overflow", "sprintf", f, l, sz, (size_t) n + 1);
    }
    return vsprintf(d, fmt, ap);
}

static int
nhf_sprintf(size_t sz, const char *f, int l, char *d, const char *fmt, ...)
{
    va_list ap;
    int r;

    va_start(ap, fmt);
    r = nhf_vsprintf(sz, f, l, d, fmt, ap);
    va_end(ap);
    return r;
}

static int
nhf_vsnprintf(size_t sz, const char *f, int l, char *d, size_t len,
              const char *fmt, va_list ap)
{
    if (NHF_KNOWN(sz) && len > sz)
        nhf_report("overflow", "snprintf", f, l, sz, len);
    return vsnprintf(d, len, fmt, ap);
}

static int
nhf_snprintf(size_t sz, const char *f, int l, char *d, size_t len,
             const char *fmt, ...)
{
    va_list ap;
    int r;

    va_start(ap, fmt);
    r = nhf_vsnprintf(sz, f, l, d, len, fmt, ap);
    va_end(ap);
    return r;
}

#define NHF_OBSZ(d) __builtin_object_size((d), 1)
#define NHF_OBSZ0(d) __builtin_object_size((d), 0)
#define strcpy(d, s) nhf_strcpy((d), (s), NHF_OBSZ(d), __FILE__, __LINE__)
#define stpcpy(d, s) nhf_stpcpy((d), (s), NHF_OBSZ(d), __FILE__, __LINE__)
#define strncpy(d, s, n) nhf_strncpy((d), (s), (n), NHF_OBSZ(d), __FILE__, __LINE__)
#define strcat(d, s) nhf_strcat((d), (s), NHF_OBSZ(d), __FILE__, __LINE__)
#define strncat(d, s, n) nhf_strncat((d), (s), (n), NHF_OBSZ(d), __FILE__, __LINE__)
#define memcpy(d, s, n) nhf_memcpy((d), (s), (n), NHF_OBSZ0(d), NHF_OBSZ(d), __FILE__, __LINE__)
#define memmove(d, s, n) nhf_memmove((d), (s), (n), NHF_OBSZ0(d), NHF_OBSZ(d), __FILE__, __LINE__)
#define memset(d, c, n) nhf_memset((d), (c), (n), NHF_OBSZ0(d), NHF_OBSZ(d), __FILE__, __LINE__)
#define sprintf(d, ...) nhf_sprintf(NHF_OBSZ(d), __FILE__, __LINE__, (d), __VA_ARGS__)
#define vsprintf(d, fmt, ap) nhf_vsprintf(NHF_OBSZ(d), __FILE__, __LINE__, (d), (fmt), (ap))
#define snprintf(d, n, ...) nhf_snprintf(NHF_OBSZ(d), __FILE__, __LINE__, (d), (n), __VA_ARGS__)
#define vsnprintf(d, n, fmt, ap) nhf_vsnprintf(NHF_OBSZ(d), __FILE__, __LINE__, (d), (n), (fmt), (ap))

#endif /* NH_FORTIFY_MACOS_H */
