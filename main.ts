// COMET RUSH entry program (Node 22, standard library only).
//
// This bounty is a video-on-X bounty: the entry is the post itself.
// The program's whole job is to hand the gate the post's address:
// it copies POST.json from the repository root into the output
// directory, where the gate reads it. It does no network, reads no
// clock, touches no file outside the repository, and writes the same
// bytes on every run, so the two grading runs agree.
//
// Outside the grader's container, MAKEFUN_BOT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /bot and /output:
//   mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts

import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const src = join(BOT_DIR, 'POST.json');

// Fail loudly, before copying, if the post address is not filled in:
// a placeholder POST.json must never reach the gate as if it were real.
const raw = readFileSync(src, 'utf8');
const post = JSON.parse(raw) as { url?: unknown };
if (typeof post.url !== 'string' ||
    /REPLACE/i.test(post.url) ||
    !/^https:\/\/(x\.com|twitter\.com)\/[^/?#]+\/status\/[1-9][0-9]*([?#]|$)/.test(post.url)) {
  console.error('POST.json does not name a real X post yet: ' + JSON.stringify(post.url));
  process.exit(1);
}

mkdirSync(OUTPUT_DIR, { recursive: true });
copyFileSync(src, join(OUTPUT_DIR, 'POST.json'));
