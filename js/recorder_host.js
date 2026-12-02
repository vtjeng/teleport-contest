// recorder_host.js -- which host's C library and file system the port
// imitates where the host, not NetHack, decides what a recording shows.
//
// Phase I's judge recorded on macOS, so the port copied macOS wherever
// Apple Libc or APFS differs from Linux. Phase II's reference recorder
// (nethack-c/build-recorder.sh) builds on Linux against glibc, and the kit
// does not say which host recorded the judge's Base sessions. This setting
// lets the two be compared at the judge: change RECORDING_HOST to flip
// every path, or replace RECORDING_HOST in one field to flip that path
// alone.
//
//   regex      sys/share/posixregex.c's regcomp(), regexec() and
//              regerror(): Apple Libc's TRE (js/regcomp.js) or glibc's
//              (js/glibc_regex.js).
//   qsort      the order in which hacklib.c nh_deterministic_qsort()'s
//              qsort() calls the comparator: Apple Libc's FreeBSD qsort.c
//              (js/qsort.js) or glibc's merge sort (hacklib.js msort()).
//   abort      undefined behaviour that macOS ends in SIGABRT and Linux
//              does not, or not there: restore.c restore_menu()'s
//              overflowing strcpy() and getline.c hooked_tty_getlin()
//              before the message window exists.
//   filenames  APFS, which compares names case-insensitively and refuses a
//              name that is not UTF-8, or Linux's ext4, which compares and
//              stores names as exact bytes (js/files.js).
//
// Each field is 'macos' or 'linux'. Callers read it when they run, except
// that js/files.js folds its tables of installed names when it loads, so
// set filenames before the modules load.
const RECORDING_HOST = 'linux';
export const recorderHost = {
    regex: RECORDING_HOST, qsort: RECORDING_HOST,
    abort: RECORDING_HOST, filenames: RECORDING_HOST,
};
