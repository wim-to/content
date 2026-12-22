import { afterEach, describe, expect, it, vi } from "vitest";
import { onScreen, simulateStore, fakeTimers, stopTimers } from "./storeSimulator";
import { randomSteps, shrink, simulate, type InstaOp, type Mix, type SimOptions, type Step, type UserOp } from "./syncSimulator";

/**
 * Sync under random actions and faults (syncSimulator.ts: the sync functions on made-up devices;
 * storeSimulator.ts: the whole web app). Every seed gives the same steps again. More seeds:
 * FUZZ_FROM=1000 FUZZ_COUNT=2000 npx vitest run test/fuzz.test.ts -t random
 */
const FROM = Number(process.env.FUZZ_FROM ?? 0);
const COUNT = Number(process.env.FUZZ_COUNT ?? 0);

const plain: Mix = { devices: 1, length: 30, items: 3, cuts: 0, through: 0, resets: 0, twins: false };

async function seeds(name: string, from: number, count: number, mix: Mix, options: Omit<SimOptions, "devices"> = {}) {
  const all = { ...options, devices: mix.devices };
  const until = Date.now() + 240_000;
  for (let seed = FROM || from; seed < (FROM || from) + (COUNT || count) && Date.now() < until; seed++) {
    const steps = randomSteps(seed, mix);
    if ((await simulate(steps, all)).failures.length === 0) continue;
    const small = await shrink(steps, async (list) => (await simulate(list, all)).failures.length > 0);
    expect.fail(`${name}, seed ${seed}:\n${small.map((s) => JSON.stringify(s)).join("\n")}\n${(await simulate(small, all)).failures.join("\n")}`);
  }
}

describe("random actions and faults", () => {
  it("one device", () => seeds("one device", 1, 400, plain), 290_000);
  it("one device that is often offline", () => seeds("offline", 1, 400, { ...plain, cuts: 0.4, kinds: ["offline"], answersLost: false }), 290_000);
  it("one device and few highlights a month", () => seeds("limit", 1, 300, plain, { limit: 3 }), 290_000);
  it("one device whose saves arrive while the answer gets lost", () => seeds("answers lost", 1, 300, { ...plain, cuts: 0.4 }), 290_000);
  it("two devices, often offline or closed halfway", () => seeds("two devices, cut off", 1, 200, { ...plain, devices: 2, cuts: 0.3, through: 0.2 }), 290_000);
  it("two devices", () => seeds("two devices", 1, 300, { ...plain, devices: 2 }), 290_000);
  it("a device with an older version among new ones", () => seeds("older version", 1, 200, { ...plain, devices: 3, cuts: 0.3, through: 0.3 }, { old: [1] }), 290_000);
});

const user = (d: number, op: UserOp, x = 1, dt = 1_000, k = 1) => ({ t: "user" as const, d, op, k, x, dt });
const there = (op: InstaOp, x = 1, dt = 1_000, k = 1) => ({ t: "insta" as const, op, k, x, dt });
const sync = (d: number, more: object = {}): Step => ({ t: "sync", d, look: false, dt: 1_000, ...more });
const settle: Step = { t: "settle", dt: 1_000 };
const live = (x: number, ...steps: ReturnType<typeof user | typeof there>[]): Step => ({ t: "live", x, dt: 1_000, steps });

async function clean(steps: Step[], options: SimOptions = { devices: 2 }) {
  expect((await simulate(steps, options)).failures.join("\n")).toBe("");
}

/** Runs the steps with 40 different delays of the network. */
async function onAnyNetwork(before: Step[], steps: Parameters<typeof live>[1][], options: Partial<SimOptions> = {}) {
  const wrong: string[] = [];
  for (let x = 0; x < 40; x++) wrong.push(...(await simulate([...before, settle, live(x, ...steps)], { devices: 2, ...options })).failures);
  expect(wrong.join("\n")).toBe("");
}

const ON_SCREEN: Record<string, [Step[], Parameters<typeof live>[1][]]> = {
  "save, then remove": [[], [user(0, "save"), user(0, "remove", 1, 2_000)]],
  "archive, then undo": [[user(0, "save")], [user(0, "archive"), user(0, "unarchive", 1, 2_000)]],
  "remove, then undo": [[user(0, "save")], [user(0, "remove"), user(0, "undoRemove", 1, 2_000)]],
  "highlight twice": [[user(0, "save")], [user(0, "highlight"), user(0, "highlight", 2, 2_000)]],
  "highlight, then a note on it": [[user(0, "save")], [user(0, "highlight"), user(0, "editHighlight", 1, 5_000)]],
};

/**
 * Problems these simulators found, all solved (docs/audit/report.md). One that can't be solved at
 * once is marked `it.fails`, which fails once it is.
 */
describe("problems found before", () => {
  for (const [name, [before, steps]] of Object.entries(ON_SCREEN)) {
    it(`two browsers on screen: ${name}`, () => onAnyNetwork(before, steps));
  }
  it("a phone highlights while the web app is open", () => onAnyNetwork([user(0, "save")], [user(0, "highlight")], { android: [0] }));

  it("a tag removed while both are on screen", () => onAnyNetwork([user(0, "save"), user(0, "tag")], [user(0, "removeTopic", 1, 30_000)]));
  it("a tag renamed on one device just after another put it on an article", () => onAnyNetwork([user(0, "save")], [user(0, "tag", 1, 5_000), user(1, "renameTopic", 9, 3_000)]));

  const highlight = [user(0, "save"), settle, user(0, "highlight"), sync(0, { cut: { at: 0, kind: "offline", done: false } }), sync(1, { look: true })];
  it("a highlight reaches Instapaper before the account", () => clean(highlight));
  it("a highlight waits for the account", () => clean(highlight, { devices: 2 }));

  const undo = (kind: "offline" | "closed") => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((at) => [user(0, "save"), settle, user(1, "tag"), sync(1), user(1, "remove"), sync(1, { cut: { at, kind, done: false } }), sync(0)]);
  it("an article removed on a device that closes before Instapaper heard of it", async () => {
    for (const steps of undo("closed")) await clean(steps);
  });
  it("an article removed while Instapaper can't be reached", async () => {
    for (const steps of undo("offline")) await clean(steps);
  });
  it("the same article saved a second time at Instapaper, with tracking parameters", () => clean([user(0, "save"), user(0, "tag"), settle, there("saveTwin"), sync(0)], { devices: 1 }));
  it("reading progress at Instapaper, seen by two devices in turn", () => clean([user(0, "save"), settle, there("progress", 2), sync(1), there("progress", 7), sync(0)]));
  it("a tag with the first name of a renamed tag", () => clean([user(0, "save"), user(0, "tag"), settle, user(0, "renameTopic", 9), settle, user(0, "tag")], { devices: 1 }));
});

describe("the whole web app", () => {
  afterEach(() => {
    stopTimers();
    vi.unstubAllGlobals();
    vi.doUnmock("../src/lib/storage");
    vi.doUnmock("../src/lib/tabs");
  });

  it("random actions with two accounts, tabs, a full storage and pages that close", async () => {
    for (let seed = FROM || 1; seed < (FROM || 1) + (COUNT || 12); seed++) {
      fakeTimers();
      const world = await simulateStore(seed, 20, 2);
      expect(world.failures.join("\n"), `seed ${seed}\n${world.log.join("\n")}`).toBe("");
    }
  }, 290_000);

  it("two browsers on screen: save an article, then remove it", async () => {
    const url = "https://site.example/a/1";
    for (let seed = 1; seed <= 6; seed++) {
      const { saved, still } = await onScreen(seed, (app) => app.saveArticle(url, "Story", false), (app) => app.removeItem("site.example/a/1"), 2_000);
      expect({ saved, still }).toEqual({ saved: [[], []], still: 0 });
    }
  }, 120_000);
});
