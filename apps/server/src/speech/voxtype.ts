import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export function parseVoxTypeOutput(output: string): string | undefined {
  const normalized = output.replaceAll("\r\n", "\n");
  if (!normalized.startsWith("Loading audio file:")) return undefined;
  // VoxType separates the transcript from its WAV diagnostics with a blank line.
  const boundary = normalized.indexOf("\n\n");
  if (boundary >= 0) return normalized.slice(boundary + 2).trim();
  return normalized.trimEnd().endsWith("No speech detected, skipping transcription.")
    ? ""
    : undefined;
}

export const makeVoxType = Effect.gen(function* () {
  const env = yield* HostProcess.Environment;
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const binary = env.T3_VOXTYPE_BIN;
  if (
    !binary ||
    !path.isAbsolute(binary) ||
    !(yield* fs.exists(binary).pipe(Effect.orElseSucceed(() => false)))
  )
    return undefined;
  return (wav: Uint8Array) =>
    Effect.scoped(
      Effect.gen(function* () {
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-voxtype-" });
        const file = path.join(directory, "audio.wav");
        yield* fs.writeFile(file, wav, { mode: 0o600 });
        const handle = yield* spawner.spawn(
          ChildProcess.make(binary, ["--quiet", "transcribe", file], {
            stdin: "ignore",
            stderr: "ignore",
            env,
          }),
        );
        const [output, code] = yield* Effect.all(
          [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
          { concurrency: "unbounded" },
        );
        return Number(code) === 0 ? parseVoxTypeOutput(output) : undefined;
      }),
    );
});
