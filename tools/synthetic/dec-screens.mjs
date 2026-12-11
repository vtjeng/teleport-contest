// A recording with its C screens' DECgraphics spans translated to Unicode.
// C draws a DECgraphics symbol as an ASCII character inside a shift-out
// span (SO ... SI); the port reports the symbol in Unicode. The judge's
// runner (frozen/ps_test_runner.mjs) translates every span before it
// compares, while frozen/screen-decode.mjs, which js-replay.mjs compares
// with, translates only part of the set. scripts/phase2-replay.mjs holds the
// one translation the tools share.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './repo.mjs';

const { translateDecSpans } = await import(pathToFileURL(path.join(REPO, 'scripts', 'phase2-replay.mjs')).href);

// Every step's screen and animation frames (animation_frames[].screen).
export function decRecording(recording) {
    const decStep = (step) => {
        const out = { ...step };
        if (typeof step.screen === 'string') out.screen = translateDecSpans(step.screen);
        if (Array.isArray(step.animation_frames)) {
            out.animation_frames = step.animation_frames.map((f) => (typeof f?.screen === 'string' ? { ...f, screen: translateDecSpans(f.screen) } : f));
        }
        return out;
    };
    return { ...recording, segments: recording.segments.map((segment) => ({ ...segment, steps: segment.steps.map(decStep) })) };
}
