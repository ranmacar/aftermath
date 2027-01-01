/**
 * Local NIP-01 relay for Soil claim tests.
 *
 *   node --experimental-strip-types scripts/local-relay.ts
 *
 * Listens on 127.0.0.1:4869 unless SOIL_RELAY_PORT is set.
 * It stores events. It does not decide who occupies a cell.
 */
import { LocalRelay } from "../packages/net/src/local-relay.ts";

const port = Number(process.env.SOIL_RELAY_PORT ?? 4869);
const relay = await LocalRelay.listen(port);
console.log(`soil test relay ${relay.url}`);
