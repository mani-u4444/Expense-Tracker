/**
 * Zero-dependency minimal protobuf wire-format decoder for Upstox Market Data Feed V3.
 *
 * Matches the official `MarketDataFeedV3.proto`:
 *   message LTPC { double ltp = 1; int64 ltt = 2; int64 ltq = 3; double cp = 4; }
 *   message MarketFullFeed { LTPC ltpc = 1; ... }
 *   message IndexFullFeed { LTPC ltpc = 1; ... }
 *   message FullFeed { oneof { MarketFullFeed marketFF = 1; IndexFullFeed indexFF = 2; } }
 *   message FirstLevelWithGreeks { LTPC ltpc = 1; ... }
 *   message Feed { oneof { LTPC ltpc = 1; FullFeed fullFeed = 2; FirstLevelWithGreeks firstLevelWithGreeks = 3; } }
 *   message FeedResponse { Type type = 1; map<string, Feed> feeds = 2; int64 currentTs = 3; }
 *
 * Works in both browser and Node.js without adding `protobufjs`.
 */

export type DecodedLtpc = {
  ltp: number;
  ltt: number;
  ltq: number;
  cp: number;
};

export type DecodedFeedResponse = {
  type: number; // 0 = initial_feed, 1 = live_feed, 2 = market_info
  currentTs: number;
  feeds: Record<string, DecodedLtpc>;
};

const utf8 = new TextDecoder("utf-8");

class Reader {
  pos = 0;
  readonly view: DataView;
  constructor(readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  get eof() {
    return this.pos >= this.buf.length;
  }
  varint(): number {
    // Handles unsigned/positive int64 timestamps up to 2^53 safely
    let result = 0;
    let factor = 1;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.buf.length) throw new Error("Truncated varint");
      const byte = this.buf[this.pos++];
      result += (byte & 0x7f) * factor;
      if ((byte & 0x80) === 0) return result;
      factor *= 128;
    }
    throw new Error("Varint too long");
  }
  double(): number {
    if (this.pos + 8 > this.buf.length) throw new Error("Truncated double");
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }
  bytes(): Uint8Array {
    const len = this.varint();
    if (len < 0 || this.pos + len > this.buf.length) throw new Error("Truncated length-delimited field");
    const slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }
  skip(wire: number) {
    if (wire === 0) { this.varint(); return; }
    if (wire === 1) { this.pos += 8; return; }
    if (wire === 2) { const len = this.varint(); this.pos += len; return; }
    if (wire === 5) { this.pos += 4; return; }
    throw new Error(`Unsupported wire type ${wire}`);
  }
}

function decodeLtpc(buf: Uint8Array): DecodedLtpc {
  const r = new Reader(buf);
  const out: DecodedLtpc = { ltp: 0, ltt: 0, ltq: 0, cp: 0 };
  while (!r.eof) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 1) out.ltp = r.double();
    else if (field === 2 && wire === 0) out.ltt = r.varint();
    else if (field === 3 && wire === 0) out.ltq = r.varint();
    else if (field === 4 && wire === 1) out.cp = r.double();
    else r.skip(wire);
  }
  return out;
}

function decodeFirstLtpc(buf: Uint8Array): DecodedLtpc | null {
  const r = new Reader(buf);
  while (!r.eof) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) return decodeLtpc(r.bytes());
    r.skip(wire);
  }
  return null;
}

function decodeFullFeed(buf: Uint8Array): DecodedLtpc | null {
  const r = new Reader(buf);
  while (!r.eof) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if ((field === 1 || field === 2) && wire === 2) return decodeFirstLtpc(r.bytes());
    r.skip(wire);
  }
  return null;
}

function decodeFeed(buf: Uint8Array): DecodedLtpc | null {
  const r = new Reader(buf);
  while (!r.eof) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) return decodeLtpc(r.bytes());
    if (field === 2 && wire === 2) return decodeFullFeed(r.bytes());
    if (field === 3 && wire === 2) return decodeFirstLtpc(r.bytes());
    r.skip(wire);
  }
  return null;
}

function decodeMapEntry(buf: Uint8Array): [string, DecodedLtpc | null] {
  const r = new Reader(buf);
  let key = "";
  let val: DecodedLtpc | null = null;
  while (!r.eof) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) key = utf8.decode(r.bytes());
    else if (field === 2 && wire === 2) val = decodeFeed(r.bytes());
    else r.skip(wire);
  }
  return [key, val];
}

export function decodeUpstoxFeedV3(input: ArrayBuffer | Uint8Array): DecodedFeedResponse {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  const r = new Reader(buf);
  const out: DecodedFeedResponse = { type: 0, currentTs: 0, feeds: {} };
  while (!r.eof) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 0) out.type = r.varint();
    else if (field === 2 && wire === 2) {
      const [key, ltpc] = decodeMapEntry(r.bytes());
      if (key && ltpc && Number.isFinite(ltpc.ltp) && ltpc.ltp > 0) out.feeds[key] = ltpc;
    } else if (field === 3 && wire === 0) out.currentTs = r.varint();
    else r.skip(wire);
  }
  return out;
}
