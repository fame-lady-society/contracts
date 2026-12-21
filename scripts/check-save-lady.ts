import hre from "hardhat";
import assert from "node:assert/strict";
import { createPublicClient, http } from "viem";
import SaveLadyModule from "../ignition/modules/SaveLadyModule.js";

const url = process.env.HOMESTEAD_RPC;
const key = process.env.OPENSEA_API_KEY;
assert(url && key, "Set HOMESTEAD_RPC and OPENSEA_API_KEY");
const blockNumber = Number(
  await createPublicClient({ transport: http(url) }).getBlockNumber(),
);
const fork = await hre.network.connect({
  network: "hardhat-seaport",
  override: { forking: { url, blockNumber } },
});
assert.equal(fork.networkConfig.type, "edr-simulated");
const { saveLady } = await fork.ignition.deploy(SaveLadyModule);
const [, buyer] = await fork.viem.getWalletClients();
const society = await fork.viem.getContractAt(
  "FameLadySociety",
  await saveLady.read.FAME_LADY_SOCIETY(),
);
const headers = { "x-api-key": key, "content-type": "application/json" };
const response = await fetch(
  "https://api.opensea.io/api/v2/listings/collection/fameladysquad/all?limit=100",
  { headers },
);
assert(response.ok, "Listings HTTP " + response.status);
type Listing = {
  protocol_data: {
    parameters: {
      orderType: number;
      offer: { identifierOrCriteria: string }[];
    };
  };
  price: { current: { currency: string; value: string } };
  order_hash: string;
  protocol_address: string;
};
const { listings } = (await response.json()) as { listings: Listing[] };
const listing = listings.find(
  (l) =>
    [2, 3].includes(l.protocol_data.parameters.orderType) &&
    l.price.current.currency === "ETH",
);
assert(listing, "No restricted ETH listing available");
const token = BigInt(
  listing.protocol_data.parameters.offer[0].identifierOrCriteria,
);
console.log("Fork", blockNumber, "token", token, "contract", saveLady.address);
const r = await fetch(
  "https://api.opensea.io/api/v2/listings/fulfillment_data",
  {
    method: "POST",
    headers,
    body: JSON.stringify({
      listing: {
        hash: listing.order_hash,
        chain: "ethereum",
        protocol_address: listing.protocol_address,
      },
      fulfiller: { address: saveLady.address },
      recipient: saveLady.address,
      consideration: {
        asset_contract_address: await saveLady.read.FAME_LADY_SQUAD(),
        token_id: String(token),
      },
    }),
  },
);
assert(r.ok, "Fulfillment HTTP " + r.status);
type Order = Parameters<typeof saveLady.write.sweepAndWrap>[0][0][number];
const { fulfillment_data } = (await r.json()) as {
  fulfillment_data: { transaction: { input_data: { advancedOrder: Order } } };
};
const order = fulfillment_data.transaction.input_data.advancedOrder;
assert(order.extraData.length > 2);
const price = BigInt(listing.price.current.value);
const subtotal = price + (await society.read.wrapCost());
const value = subtotal + (subtotal * 250n) / 10000n;
console.log("Testing zone authorization on the local fork");
await saveLady.write.sweepAndWrap(
  [[order], order.parameters.conduitKey, [token], [price]],
  { account: buyer.account, value },
);
assert.equal(
  (await society.read.ownerOf([token])).toLowerCase(),
  buyer.account.address.toLowerCase(),
);
console.log("Verified restricted sweep and wrapped ownership");
