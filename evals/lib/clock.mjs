// Preloaded into the app under test: its clock starts at EVAL_NOW, so "today" never drifts away from
// the synthetic data. Time still passes normally.
const RealDate = Date;
const start = RealDate.parse(process.env.EVAL_NOW ?? "");
if (Number.isFinite(start)) {
  const offset = start - RealDate.now();
  const now = () => RealDate.now() + offset;
  // A proxy rather than a subclass: `Date()` without `new` and `value.constructor` keep working.
  const Shifted = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget),
    apply: () => new RealDate(now()).toString(),
    get: (target, key, receiver) => (key === "now" ? now : Reflect.get(target, key, receiver)),
  });
  RealDate.prototype.constructor = Shifted;
  globalThis.Date = Shifted;
}
