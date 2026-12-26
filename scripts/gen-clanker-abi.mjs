import { writeFileSync } from "node:fs";
import { TaxRWAERC20LaunchpadFactory_abi as F, TaxLaunchHook_abi as H, TaxLaunchToken_abi as T, FeeEscrow_abi as E } from "clanker-sdk/v5";
const pick = (abi, names) => names.map((n) => {
  const [kind, name] = n.split(":");
  const hit = abi.find((x) => x.type === kind && x.name === name);
  if (!hit) throw new Error(`missing ${n}`);
  return hit;
});
const out = {
  clankerFactoryAbi: pick(F, ["function:creatorRights", "function:launchCreationEnabled", "function:nativeLaunchFee", "function:launchSupply", "function:tickSpacing", "function:taxPolicy", "function:isLaunchToken", "function:configVersion", "event:Launched"]),
  clankerHookAbi: pick(H, ["function:poolConfig", "function:effectiveFeeRates", "event:Trade", "event:BurnTaxCredited", "event:CreatorTaxCredited"]),
  clankerTokenAbi: pick(T, ["function:name", "function:symbol", "function:decimals", "function:totalSupply", "function:balanceOf", "function:allowance", "function:approve", "function:extraMetadata", "function:contractURI"]),
  clankerEscrowAbi: pick(E, ["function:owed", "event:Credited", "event:Claimed"]),
};
let src = "// Generated from clanker-sdk@5.1.1 (MIT): only the Clanker v5 functions and events\n// KIPS uses, so the site does not bundle the whole SDK. Regenerate with\n// scripts/gen-clanker-abi.mjs after an SDK upgrade.\n\n";
for (const [k, v] of Object.entries(out)) src += `export const ${k} = ${JSON.stringify(v, null, 2)} as const;\n\n`;
writeFileSync("src/lib/chain/clanker-abi.ts", src);
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
