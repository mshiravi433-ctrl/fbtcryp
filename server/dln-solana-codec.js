/** Narrow bounded decoder for the pinned DLN IDL, using public serialization
 * formats only. All amounts stay BigInt; no SDK dependency or signing API. */
import { createHash } from 'node:crypto';
export const anchorDiscriminator = (kind,name) => createHash('sha256').update(`${kind}:${name}`).digest().subarray(0,8);
export const toHex = (v) => `0x${Buffer.from(v || []).toString('hex')}`;
export function decodeBase58(text) {
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  if(typeof text!=='string' || !text.length || text.length>2048)throw new Error('BAD_BASE58');
  let value=0n;for(const c of text){const d=alphabet.indexOf(c);if(d<0)throw new Error('BAD_BASE58');value=value*58n+BigInt(d);}
  const hex=value.toString(16);const body=value===0n?Buffer.alloc(0):Buffer.from(hex.padStart(hex.length+(hex.length%2),'0'),'hex');
  return Buffer.concat([Buffer.alloc(text.match(/^1*/)[0].length),body]);
}
export function decodeBorsh(data, fields, types, offset=8) {
  let at=offset;
  const take=(n)=>{if(n<0 || at+n>data.length)throw new Error('BAD_BORSH');const v=data.subarray(at,at+n);at+=n;return v;};
  const struct=(fs)=>Object.fromEntries(fs.map(f=>[f.name,read(f.type)]));
  const read=(t)=>{
    if(t==='u64')return take(8).readBigUInt64LE();
    if(t==='publicKey')return take(32);
    if(t==='bytes'){const n=take(4).readUInt32LE();if(n>64)throw new Error('BAD_BORSH');return take(n);}
    if(t.array?.[0]==='u8' && t.array[1]<=64)return take(t.array[1]);
    if(t.option){const tag=take(1)[0];if(tag>1)throw new Error('BAD_BORSH');return tag===0?null:read(t.option);}
    const def=types.find(d=>d.name===t.defined);if(def?.type.kind!=='struct')throw new Error('BAD_BORSH');return struct(def.type.fields);
  };
  const result=struct(fields);if(at!==data.length)throw new Error('BAD_BORSH');return result;
}
export function anchorOrderTuple(o) {
  const be=(b)=>BigInt(toHex(b));
  return [o.makerOrderNonce,toHex(o.makerSrc),be(o.give.chainId),toHex(o.give.tokenAddress),be(o.give.amount),
    be(o.take.chainId),toHex(o.take.tokenAddress),be(o.take.amount),toHex(o.receiverDst),toHex(o.givePatchAuthoritySrc),
    toHex(o.orderAuthorityAddressDst),toHex(o.allowedTakerDst),toHex(o.allowedCancelBeneficiarySrc),o.externalCall?toHex(o.externalCall.externalCallShortcut):'0x'];
}
/** Events in a failed parent are rolled back as well. Each returned array is
 * one successful invocation; never pair two unrelated invocations' events. */
export function successfulProgramEvents(logs, programId, idl) {
  if(!Array.isArray(logs) || logs.length>2000)throw new Error('BAD_LOGS');
  const stack=[],groups=[];
  for(const line of logs){
    if(typeof line!=='string' || line.length>9000)throw new Error('BAD_LOGS');
    const enter=/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]$/.exec(line);
    if(enter){if(Number(enter[2])!==stack.length+1 || stack.length>=64)throw new Error('BAD_LOGS');stack.push({program:enter[1],events:[],groups:[]});continue;}
    const exit=/^Program ([1-9A-HJ-NP-Za-km-z]+) (success|failed:.*)$/.exec(line);
    if(exit){const f=stack.pop();if(!f || f.program!==exit[1])throw new Error('BAD_LOGS');
      if(exit[2]==='success'){if(f.program===programId && f.events.length)f.groups.push(f.events);(stack.length?stack.at(-1).groups:groups).push(...f.groups);}continue;}
    if(stack.at(-1)?.program!==programId || !line.startsWith('Program data: '))continue;
    const encoded=line.slice(14);if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw new Error('BAD_LOGS');
    const bytes=Buffer.from(encoded,'base64'),event=idl.events.find(e=>bytes.subarray(0,8).equals(anchorDiscriminator('event',e.name)));
    if(event)stack.at(-1).events.push({name:event.name,data:decodeBorsh(bytes,event.fields,idl.types)});
  }
  if(stack.length)throw new Error('BAD_LOGS');return groups;
}
