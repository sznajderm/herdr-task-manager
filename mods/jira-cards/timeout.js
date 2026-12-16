// A time limit for slow work, such as a refresh. Herdr mods have no setTimeout, so the
// caller gives the timer: after(ms, fn) calls fn once ms have passed (cx.timer.after).

// The answer of work, or an error when it does not end within ms. A late answer is ignored.
export function withTimeout(work, ms, after = (ms, fn) => setTimeout(fn, ms)) {
  return new Promise((resolve, reject) => {
    after(ms, () => reject(new Error(`timed out after ${Math.round(ms / 1000)} s`)));
    work.then(resolve, reject);
  });
}
