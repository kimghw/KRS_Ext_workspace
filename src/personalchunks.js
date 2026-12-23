// 개인 동기화 전용. 네이티브 호스트 → 확장 한도(1MB)를 base64 변환 뒤에도 넘지 않는다.
import { fromBase64, toBase64 } from './wordpdf.js';

const LIMIT = 512 * 1024;
const utf8 = new TextEncoder();
const corrupt = () => new Error('개인 동기화 자료가 손상되었습니다. 원본 프로필을 확인하세요.');
export const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  n => n.toString(16).padStart(2, '0')).join('');

// chrome.storage의 속성 순서가 달라도 같은 값은 같은 지문이다.
function json(value, parts) {
  return JSON.stringify(value, (_, v) => {
    if (parts) {
      const binary = v instanceof Uint8Array || v instanceof ArrayBuffer;
      if (binary || (typeof v === 'string' && v.length > 65536)) {
        // 원본 ZIP 등의 긴 dataUrl을 다시 거대한 JSON 문자열로 만들지 않는다.
        const index = parts.push(v) - 1;
        return { $krsPart: index, binary };
      }
      if (v && Object.hasOwn(v, '$krsPart')) throw corrupt();
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
    }
    return v;
  });
}
export const fingerprint = v => digest(utf8.encode(json(v)));
export const references = row => [...row.meta, ...row.files, ...row.parts.flat()];

export function createChunks(send, progress) {
  const known = new Set();
  async function put(bytes) {
    const hash = await digest(bytes);
    if (!known.has(hash)) {
      await send({ op:'put', hash, data:bytes.toBase64?.() ?? toBase64(bytes) });
      known.add(hash);
      progress?.(bytes.length);
    }
    return hash;
  }
  async function get(hash) {
    const { data } = await send({ op:'get', hash });
    const bytes = Uint8Array.fromBase64?.(data) ?? fromBase64(data);
    if (await digest(bytes) !== hash) throw corrupt();
    progress?.(bytes.length);
    return bytes;
  }
  async function write(value) {
    const text = typeof value === 'string';
    const src = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
    const hashes = [];
    for (let i = 0; i < src.length;) {
      let end = Math.min(i + LIMIT, src.length);
      if (text && end < src.length && /[\uD800-\uDBFF]/.test(src[end-1])) end--;
      const bytes = text ? utf8.encode(src.slice(i,end)) : src.subarray(i,end);
      for (let j = 0; j < bytes.length; j += LIMIT) hashes.push(await put(bytes.subarray(j,j+LIMIT)));
      i = end;
    }
    return hashes;
  }
  async function read(hashes, binary = false) {
    const parts = [];
    const decoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
    let size = 0;
    for (const h of hashes) {
      const bytes = await get(h);
      parts.push(binary ? bytes : decoder.decode(bytes, {stream:true}));
      size += bytes.length;
    }
    if (!binary) return parts.join('') + decoder.decode();
    const bytes = new Uint8Array(size);
    let i = 0;
    for (const part of parts) { bytes.set(part,i); i += part.length; }
    return bytes;
  }
  return {
    async load(root) {
      if (!root) return { v:1, rows:{} };
      const pages = JSON.parse(await read([root]));
      const state = JSON.parse(await read(pages));
      if (state?.v !== 1 || !state.rows || Array.isArray(state.rows)) throw corrupt();
      for (const [key,row] of Object.entries(state.rows)) {
        if (!/^(mail|card):.+$/.test(key)) throw corrupt();
        for (const h of references(row)) known.add(h);
      }
      return state;
    },
    async commit(rev, state, guard, removedCards = false) {
      const pages = await write(json(state));
      const rootBytes = utf8.encode(JSON.stringify(pages));
      if (rootBytes.length > LIMIT) throw new Error('개인 동기화 목록이 너무 큽니다.');
      const root = await put(rootBytes);
      const hashes = new Set([root, ...pages, ...Object.values(state.rows).flatMap(references)]);
      await guard();
      return send({op:'commit', rev, root, hashes:[...hashes], ...(removedCards ? {removedCards:true} : {})});
    },
    async pack(value, bundle) {
      const values = [], parts = [];
      const meta = await write(json(value));
      const files = await write(json(bundle, values));
      for (const v of values) parts.push(await write(v));
      return {meta, files, parts};
    },
    metadata: async row => JSON.parse(await read(row.meta)),
    async unpack(row) {
      const parts = [];
      for (const hashes of row.parts) parts.push(await read(hashes,true));
      return JSON.parse(await read(row.files), (_,v) => {
        if (!v || !Object.hasOwn(v,'$krsPart')) return v;
        const bytes = parts[v.$krsPart];
        if (!(bytes instanceof Uint8Array)) throw corrupt();
        return v.binary ? bytes : new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
      });
    },
  };
}
