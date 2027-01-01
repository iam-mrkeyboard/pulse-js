# Testing before a release

**Updated** 2026-12-23. What to run before a version is tagged, on your own machine or in the cloud. The steps are for v0.20: for another release, change the versions. The rest of the release is in [releasing](releasing.md).

Run every command from the root of this repository, on the commit you want to release, all in the same terminal.

## 1. Prepare

You need Bun 1.4 or newer, Node 22 or newer, and Chrome.

```bash
export BENCH=~/bench
mkdir -p $BENCH
export CHROME=$(command -v google-chrome google-chrome-stable chromium | head -1)
bun install --frozen-lockfile
```

As root, which is common in the cloud, Chrome only starts without its sandbox. Then also run:

```bash
printf '#!/bin/sh\nexec %s --no-sandbox "$@"\n' "$CHROME" > $BENCH/chrome
chmod +x $BENCH/chrome
export CHROME=$BENCH/chrome
```

## 2. Does it work?

```bash
bun run typecheck
bun test
CI=1 bun test
bun run build
bun run check:pages
bun run check:pages dev
bun run check:package
```

All of them must pass. [Testing](testing.md) explains what each one covers.

## 3. Is it fast?

This compares Sokudo with its last release, Solid, Svelte, Astro and plain JavaScript in [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark).

### Set up the benchmark

```bash
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/krausest/js-framework-benchmark $BENCH/jsfb
git -C $BENCH/jsfb fetch --depth 1 origin b1b9f732a174c03f5bc9ecc8b1aeec89ff04b144
git -C $BENCH/jsfb sparse-checkout set server webdriver-ts css frameworks/keyed/{vanillajs,solid-next,svelte,astro}
git -C $BENCH/jsfb checkout b1b9f732
(cd $BENCH/jsfb/server && npm ci)
(cd $BENCH/jsfb/webdriver-ts && npm ci --ignore-scripts && npm run compile)
```

This downloads only the folders that are needed: the whole repository is very large. `--ignore-scripts` leaves out Firefox and WebKit, which are not used and which a cloud network may block.

### Add the frameworks

```bash
entry() { (   # <new name> <official entry> <package@version> …
  cd $BENCH/jsfb/frameworks/keyed && cp -r $2 $1 && cd $1 && rm -f package-lock.json &&
  npm pkg set name=js-framework-benchmark-$1 && npm install --save-exact "${@:3}" && npm run build-prod
) }
entry now-solid solid-next solid-js@2.0.6 @solidjs/web@2.0.6 @solidjs/babel-plugin@2.0.5
entry now-svelte svelte svelte@5.63.0
entry now-astro astro astro@7.5.3
```

And Sokudo, this version and the last release:

```bash
git fetch origin tag v0.19.0
git worktree add $BENCH/v0.19.0 v0.19.0
(cd $BENCH/v0.19.0 && bun install --frozen-lockfile)
bun benchmarks/js-framework-benchmark/build.ts $BENCH/jsfb --name sokudo-now
bun benchmarks/js-framework-benchmark/build.ts $BENCH/jsfb --name sokudo-last --app WithSignals.pulse --source $BENCH/v0.19.0/packages/sokudo/src
```

A version before v0.21 has no plain state, so it gets the same app with signals: `--app WithSignals.pulse`.

This prints `12370 B` for v0.20 and `14479 B` for v0.19. Another size means that another version was built.

### Check the setup

```bash
(cd $BENCH/jsfb/server && npm start > $BENCH/server.log 2>&1 &)
sleep 5
cd $BENCH/jsfb/webdriver-ts
for e in vanillajs sokudo-now sokudo-last now-solid now-svelte now-astro; do
  node dist/isKeyed.js --headless --chromeBinary $CHROME --framework keyed/$e > $BENCH/check.log 2>&1 && echo "$e ok" || echo "$e FAILED"
done
cd -
```

All six must say `ok`. If one fails, look in `$BENCH/check.log` after running that one alone.

### Measure

Close everything else first, and do not use the machine until it is done. Another program, even a build in the background, makes the numbers useless.

```bash
cat > $BENCH/run.sh <<'EOF'
#!/bin/bash
# run.sh <rounds>: every test for every framework, in another order each time. Start it again to go on after a stop.
E=(vanillajs sokudo-now now-solid now-svelte now-astro sokudo-last); n=${#E[@]}
cd $BENCH/jsfb/webdriver-ts
for r in $(seq $1); do mkdir -p $BENCH/runs/$r; i=0; echo "round $r, load $(cut -d' ' -f1 /proc/loadavg)"
  for b in 01_ 02_ 03_ 04_ 05_ 06_ 07_ 08_ 09_; do i=$((i+1))
    for k in $(seq 0 $((n-1))); do
      e=${E[$(( ((r % 2 ? k : n-1-k) + i + r*2) % n ))]}
      ls $BENCH/runs/$r/$e-*_$b*.json > /dev/null 2>&1 && continue
      LANG=en_US.UTF-8 node dist/benchmarkRunner.js --headless --chromeBinary $CHROME --count 5 --benchmark $b --framework keyed/$e >> $BENCH/runs.log 2>&1 &&
        cp results/$e-*_$b*.json $BENCH/runs/$r/ || echo "FAILED: round $r, $b $e"
    done
  done
done
EOF
bash $BENCH/run.sh 3 > $BENCH/progress.log 2>&1 &
```

It takes about 20 minutes a round, so an hour for three. `ls $BENCH/runs/*/ | grep -c json` counts to 162, and `cat $BENCH/progress.log` shows what failed. Chrome sometimes stops while it records 10,000 rows (`IO.read: Read failed`). Start `run.sh 3` again: it only repeats what is missing.

On a laptop, plug in the charger. On battery the processor is slower.

Then measure memory and size, about 20 minutes. Speed does not matter here, so you can use the machine again:

```bash
mkdir -p $BENCH/runs/memory
cd $BENCH/jsfb/webdriver-ts
for b in 21_ 22_ 25_ 40_; do for e in vanillajs sokudo-now sokudo-last now-solid now-svelte now-astro; do
  LANG=en_US.UTF-8 node dist/benchmarkRunner.js --headless --chromeBinary $CHROME --count 3 --benchmark $b --framework keyed/$e >> $BENCH/runs.log 2>&1 || echo "FAILED: $b $e"
done; done
cp results/{vanillajs,sokudo-now,sokudo-last,now-solid,now-svelte,now-astro}-*_{21,22,25,41,42}_*.json $BENCH/runs/memory/
cd -
```

### Read the result

```bash
bun benchmarks/js-framework-benchmark/summary.ts $BENCH/runs/1 $BENCH/runs/2 $BENCH/runs/3
bun benchmarks/js-framework-benchmark/summary.ts $BENCH/runs/memory
```

The first table counts: total time, where 1.00× is plain JavaScript and lower is better.

- **Look at the "Round … alone" rows first.** A difference between two frameworks that is smaller than the difference between the rounds of one of them is not a result.
- **When the rounds differ by more than 0.05×**, the machine was not steady. Remove the round that had a high load in `progress.log`, and run `run.sh` again.
- **Compare only inside one run.** Numbers from the cloud and from a laptop do not belong in one table.
- **Astro's rows are plain JavaScript**, written by hand in a `<script>` tag. It has no components of its own that run in the browser, so it is close to 1.00× by design. Say so wherever the number is shown.

### Clean up

```bash
pkill -f $BENCH/jsfb/server
git worktree remove --force $BENCH/v0.19.0
```

## In the cloud

A [cloud session](https://code.claude.com/docs/en/claude-code-on-the-web) of Claude Code has Chrome, Node and Bun, and access to GitHub and npm. Three things differ from your own machine:

- **Pick the branch** when you start the session. It uses the default branch otherwise.
- **Bun can fail to download packages** through the cloud's network proxy. Without the packages nothing here works, so stop and fix that first.
- **The processor is shared** with other machines. When we tried it, two identical copies of v0.19 differed by up to 9%, so section 3 cannot show a difference of 5% there. Run section 2 in the cloud, and section 3 on your own machine.

## When is it good enough?

| Check | v0.20 can be released when |
| --- | --- |
| Section 2 | Everything passes |
| Speed against v0.19 | Not slower overall, by more than the rounds differ |
| Swapping and clearing rows | Not slower than v0.19. This release changed both ([#124](https://github.com/iam-mrkeyboard/pulse-js/issues/124), [#125](https://github.com/iam-mrkeyboard/pulse-js/issues/125)) |

Being slower than another framework does not stop a release, but it is reported. Write the table, the date, the machine and the versions in [benchmarks](../research/benchmarks.md), also when Sokudo loses, and add the row to the [progress table](../roadmap.md#progress).
