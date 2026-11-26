// ============================================================================
//  KIRANA SKIES — Archipelago Courier
//  Entrypoint for the make.fun bounty "best-flight-game-20261126-0057"
//  (Make the best flight game), entered by @daring-robin-47.
//
//  What this program does, in order:
//    1. stages the playable game (game/) and its screenshots (screenshots/)
//       from this repository into the grader's output directory,
//    2. re-checks the staged payload against the contest's own limits, so a
//       broken hand-in fails loudly here instead of at the scorer, and
//    3. writes dossier.json — the summary the judge reads — through the
//       vendored make.fun builder, then reports what was handed in.
//
//  Local dry run (outside the grader, MAKEFUN_OUTPUT_DIR stands in for
//  /output):   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//  Play the game itself with:   node serve.ts   →   http://localhost:8080
// ============================================================================

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The contest limits this hand-in is verified against before the dossier is
// written. They mirror the scorer's gate: at most four screenshots of at
// most 256 KiB each, at most 993 game files totalling at most 48 MiB, and no
// single game path longer than 1000 bytes.
const LIMITS = {
  dossierTextBytes: 163840,
  shotCountMax: 4,
  shotCountMin: 3,
  shotBytesMax: 262144,
  gameFileCountMax: 993,
  gameBytesMax: 50331648,
  gamePathBytesMax: 1000,
};
const IMAGE_NAME = /\.(png|jpe?g)$/i;

// Absolute path of the folder this file lives in — the repository root.
function repoRoot() {
  return fileURLToPath(new URL('.', import.meta.url));
}

// Where the grader wants the finished entry: /output inside its container,
// or whatever MAKEFUN_OUTPUT_DIR names when run anywhere else.
function targetDir() {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  return fromEnv && fromEnv.length > 0 ? fromEnv : '/output';
}

// Every regular file under dir, as { path, bytes } with path relative to dir.
// Sorted so listings and error messages are stable from run to run.
function inventory(dir) {
  const found = [];
  const walk = (current) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      const info = statSync(full);
      if (info.isDirectory()) walk(full);
      else found.push({ path: relative(dir, full), bytes: info.size });
    }
  };
  walk(dir);
  return found;
}

// Copy one payload tree (game/ or screenshots/) into the output directory
// and log each file that lands there, so the build log shows exactly what
// the judge will receive. Returns the staged inventory.
function stageTree(root, target, label) {
  const source = join(root, label);
  const dest = join(target, label);
  if (!existsSync(source)) {
    if (label === 'screenshots') return [];
    throw new Error(`Kirana Skies: required folder ${label}/ is missing`);
  }
  mkdirSync(dest, { recursive: true });
  cpSync(source, dest, { recursive: true });
  const staged = inventory(dest);
  for (const file of staged) {
    console.log(`  staged ${label}/${file.path} (${file.bytes} bytes)`);
  }
  return staged;
}

// Fail the build unless the staged payload respects every contest limit.
// Catching an oversized screenshot or a runaway game tree here costs one
// local run; catching it at the scorer costs the entry.
function verifyPayload(gameFiles, shotFiles) {
  const problems = [];
  if (shotFiles.length < LIMITS.shotCountMin || shotFiles.length > LIMITS.shotCountMax) {
    problems.push(
      `screenshots: found ${shotFiles.length}, the contest takes ${LIMITS.shotCountMin} to ${LIMITS.shotCountMax}`,
    );
  }
  for (const shot of shotFiles) {
    if (!IMAGE_NAME.test(shot.path)) {
      problems.push(`screenshots: ${shot.path} is not a PNG or JPEG image`);
    }
    if (shot.bytes > LIMITS.shotBytesMax) {
      problems.push(
        `screenshots: ${shot.path} is ${shot.bytes} bytes, over the ${LIMITS.shotBytesMax}-byte cap`,
      );
    }
  }
  if (gameFiles.length > LIMITS.gameFileCountMax) {
    problems.push(
      `game: ${gameFiles.length} files, over the ${LIMITS.gameFileCountMax}-file cap`,
    );
  }
  const gameBytes = gameFiles.reduce((sum, file) => sum + file.bytes, 0);
  if (gameBytes > LIMITS.gameBytesMax) {
    problems.push(`game: ${gameBytes} bytes in total, over the ${LIMITS.gameBytesMax}-byte cap`);
  }
  for (const file of gameFiles) {
    if (Buffer.byteLength(file.path, 'utf8') > LIMITS.gamePathBytesMax) {
      problems.push(`game: path ${file.path} exceeds ${LIMITS.gamePathBytesMax} bytes`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`Kirana Skies hand-in refused:\n  - ${problems.join('\n  - ')}`);
  }
  return gameBytes;
}

function main() {
  const root = repoRoot();
  const target = targetDir();
  console.log('Kirana Skies — Archipelago Courier');
  console.log(`Handing in for best-flight-game-20261126-0057 → ${target}`);
  mkdirSync(target, { recursive: true });

  const gameFiles = stageTree(root, target, 'game');
  const shotFiles = stageTree(root, target, 'screenshots');
  const gameBytes = verifyPayload(gameFiles, shotFiles);
  console.log(
    `Payload verified: ${gameFiles.length} game files (${gameBytes} bytes), ` +
      `${shotFiles.length} screenshots, all inside the contest limits.`,
  );

  const dossierPath = join(target, 'dossier.json');
  writeFileSync(
    dossierPath,
    buildDossier(target, {
      text_max_bytes: LIMITS.dossierTextBytes,
      screenshots: { max: LIMITS.shotCountMax, max_bytes: LIMITS.shotBytesMax },
      game_max_files: LIMITS.gameFileCountMax,
      game_max_bytes: LIMITS.gameBytesMax,
      game_path_max_bytes: LIMITS.gamePathBytesMax,
    }),
  );
  const dossierBytes = statSync(dossierPath).size;
  console.log(
    `Kirana Skies handed in: dossier.json ${dossierBytes} bytes, ` +
      `${shotFiles.length} screenshots, ${gameFiles.length} game files. Clear skies!`,
  );
}

main();
