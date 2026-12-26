import { beforeEach, describe, expect, it, vi } from "vitest";

// A fake Base: one Clanker launch every `gap` blocks; every third one carries the KIPS context.
const START = 75_270_000n;
const HEAD = START + 120_000n;
let gap = 5_000n;
let calls: [bigint, bigint][] = [];

vi.mock("../src/lib/chain/chain", async (orig) => {
  const real = await orig<typeof import("../src/lib/chain/chain")>();
  return {
    ...real,
    publicClient: {
      getContractEvents: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        calls.push([fromBlock, toBlock]);
        expect(toBlock - fromBlock + 1n).toBeLessThanOrEqual(real.LOG_RANGE);
        const logs = [];
        const first = ((fromBlock - START + gap - 1n) / gap) * gap + START;
        for (let b = first; b <= toBlock; b += gap) {
          const id = b.toString(16).padStart(40, "0");
          logs.push({ blockNumber: b, args: { token: `0x${id}`, poolId: `0x${id.padStart(64, "0")}`, originalCreator: `0x${"1".repeat(40)}` } });
        }
        return logs;
      },
    },
  };
});

const { parseTokenMeta, scanAgents, scanLaunches } = await import("../src/lib/chain/read");

const kipsMeta = (token: `0x${string}`) => {
  const kips = (BigInt(token) - START) % (gap * 3n) === 0n;
  return Promise.resolve(parseTokenMeta(token, "Agent", "AGT", "", "{}", kips ? '{"interface":"KIPS"}' : '{"interface":"clanker.world"}'));
};

beforeEach(() => {
  gap = 5_000n;
  calls = [];
});

describe("scanLaunches", () => {
  it("walks every launch since KIPS moved to Base, newest first, in RPC-sized windows", async () => {
    const logs = await scanLaunches(HEAD, START);
    expect(logs).toHaveLength(Number((HEAD - START) / gap) + 1);
    const blocks = logs.map((l) => l.blockNumber);
    expect([...blocks].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0))).toEqual(blocks);
    expect(new Set(logs.map((l) => l.token)).size).toBe(logs.length);
    expect(calls[calls.length - 1][0]).toBe(START);
  });
  it("only reads above the floor", async () => {
    const logs = await scanLaunches(HEAD, HEAD - 10_000n);
    expect(logs.every((l) => l.blockNumber >= HEAD - 10_000n)).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe("scanAgents", () => {
  it("keeps only tokens launched through KIPS", async () => {
    const found: string[] = [];
    const { agents, checked } = await scanAgents(HEAD, { floor: START, readMeta: kipsMeta, onFound: (a) => found.push(a.meta.token) });
    expect(checked).toBe(Number((HEAD - START) / gap) + 1);
    expect(agents.length).toBe(Math.floor(checked / 3) + (checked % 3 ? 1 : 0));
    expect(agents.every((a) => a.meta.kips && a.meta.profile !== null)).toBe(true);
    expect(found).toEqual(agents.map((a) => a.meta.token));
  });
  it("skips tokens whose metadata cannot be read", async () => {
    const { agents } = await scanAgents(HEAD, { floor: START, readMeta: () => Promise.reject(new Error("rpc")) });
    expect(agents).toEqual([]);
  });
});
