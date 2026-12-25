/**
 * Pure TypeScript WebM EBML Duration patcher.
 * Chromium/Android WebView MediaRecorder often omits the EBML Duration element
 * inside Segment -> Info, causing Android Gallery players to display 00:00 or 00:01
 * with a stuck scrubber. This utility patches/inserts Duration (0x4489) accurately.
 */

function readVint(bytes: Uint8Array, offset: number, isId: boolean): { value: number; length: number; raw: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > bytes.length) return null;

  let value = isId ? first : first & (mask - 1);
  let raw = first;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[offset + i];
    raw = raw * 256 + bytes[offset + i];
  }
  return { value, length, raw };
}

function isUnknownSize(bytes: Uint8Array, offset: number, length: number): boolean {
  const firstMask = (1 << (8 - length)) - 1;
  if ((bytes[offset] & firstMask) !== firstMask) return false;
  for (let i = 1; i < length; i++) {
    if (bytes[offset + i] !== 0xff) return false;
  }
  return true;
}

function encodeVintSize(value: number, minLength = 1): Uint8Array {
  let len = Math.max(1, minLength);
  while (len < 8 && value >= Math.pow(2, 7 * len) - 1) {
    len++;
  }
  const out = new Uint8Array(len);
  let remaining = value;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }
  out[0] |= 1 << (8 - len);
  return out;
}

function readUintBE(bytes: Uint8Array, offset: number, length: number): number {
  let val = 0;
  for (let i = 0; i < length; i++) {
    val = val * 256 + bytes[offset + i];
  }
  return val;
}

export async function patchWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return blob;
  try {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 32) return blob;

    // 1. Verify EBML Header (0x1A45DFA3)
    const ebmlId = readVint(bytes, 0, true);
    if (!ebmlId || ebmlId.raw !== 0x1a45dfa3) return blob;
    const ebmlSize = readVint(bytes, ebmlId.length, false);
    if (!ebmlSize) return blob;

    let pos = ebmlId.length + ebmlSize.length + ebmlSize.value;

    // 2. Locate Segment (0x18538067)
    const segId = readVint(bytes, pos, true);
    if (!segId || segId.raw !== 0x18538067) return blob;
    const segSizeOffset = pos + segId.length;
    const segSize = readVint(bytes, segSizeOffset, false);
    if (!segSize) return blob;
    const segUnknown = isUnknownSize(bytes, segSizeOffset, segSize.length);
    const segDataStart = segSizeOffset + segSize.length;

    // 3. Scan top-level Segment children (first 128 KB) to find Info (0x1549A966)
    let cursor = segDataStart;
    const scanLimit = Math.min(bytes.length, segDataStart + 131072);
    let infoStart = -1;
    let infoSizeOffset = -1;
    let infoSizeLen = 0;
    let infoDataStart = -1;
    let infoDataLen = 0;

    while (cursor < scanLimit) {
      const childId = readVint(bytes, cursor, true);
      if (!childId) break;
      const childSizeOffset = cursor + childId.length;
      const childSize = readVint(bytes, childSizeOffset, false);
      if (!childSize) break;
      const childUnknown = isUnknownSize(bytes, childSizeOffset, childSize.length);
      const childDataStart = childSizeOffset + childSize.length;

      if (childId.raw === 0x1549a966) {
        infoStart = cursor;
        infoSizeOffset = childSizeOffset;
        infoSizeLen = childSize.length;
        infoDataStart = childDataStart;
        infoDataLen = childUnknown ? 0 : childSize.value;
        break;
      }

      if (childUnknown || childId.raw === 0x1f43b675) {
        // Reached Cluster without finding Info
        break;
      }
      cursor = childDataStart + childSize.value;
    }

    if (infoStart < 0 || infoDataLen <= 0 || infoDataStart + infoDataLen > bytes.length) {
      return blob;
    }

    // 4. Inspect Info children for TimecodeScale (0x2AD7B1) & Duration (0x4489)
    let timecodeScale = 1_000_000; // default 1 ms in ns
    let durationValOffset = -1;
    let durationValLen = 0;
    let infoCursor = infoDataStart;
    const infoEnd = infoDataStart + infoDataLen;

    while (infoCursor < infoEnd) {
      const id = readVint(bytes, infoCursor, true);
      if (!id) break;
      const sz = readVint(bytes, infoCursor + id.length, false);
      if (!sz) break;
      const valOffset = infoCursor + id.length + sz.length;
      if (valOffset + sz.value > infoEnd) break;

      if (id.raw === 0x2ad7b1 && sz.value >= 1 && sz.value <= 8) {
        timecodeScale = readUintBE(bytes, valOffset, sz.value) || 1_000_000;
      } else if (id.raw === 0x4489) {
        durationValOffset = valOffset;
        durationValLen = sz.value;
      }
      infoCursor = valOffset + sz.value;
    }

    const scaledDuration = (durationMs * 1_000_000) / timecodeScale;

    // Case A: Duration element already exists (4-byte float32 or 8-byte float64) -> patch in-place!
    if (durationValOffset >= 0 && (durationValLen === 4 || durationValLen === 8)) {
      const out = new Uint8Array(bytes);
      const view = new DataView(out.buffer);
      if (durationValLen === 4) {
        view.setFloat32(durationValOffset, scaledDuration, false);
      } else {
        view.setFloat64(durationValOffset, scaledDuration, false);
      }
      return new Blob([out], { type: blob.type || 'video/webm' });
    }

    // Case B: Insert a new 11-byte Duration element [0x44, 0x89, 0x88, <float64>] at the end of Info
    const durElem = new Uint8Array(11);
    durElem[0] = 0x44;
    durElem[1] = 0x89;
    durElem[2] = 0x88; // VINT size = 8 bytes
    new DataView(durElem.buffer).setFloat64(3, scaledDuration, false);

    const newInfoDataLen = infoDataLen + durElem.length;
    const newInfoSizeBytes = encodeVintSize(newInfoDataLen, infoSizeLen);
    const totalDelta = durElem.length + (newInfoSizeBytes.length - infoSizeLen);

    // Rebuild bytes cleanly
    const prefix = bytes.subarray(0, infoSizeOffset);
    const infoBody = bytes.subarray(infoDataStart, infoEnd);
    const suffix = bytes.subarray(infoEnd);

    const out = new Uint8Array(prefix.length + newInfoSizeBytes.length + infoBody.length + durElem.length + suffix.length);
    let writePos = 0;
    out.set(prefix, writePos);
    writePos += prefix.length;
    out.set(newInfoSizeBytes, writePos);
    writePos += newInfoSizeBytes.length;
    out.set(infoBody, writePos);
    writePos += infoBody.length;
    out.set(durElem, writePos);
    writePos += durElem.length;
    out.set(suffix, writePos);

    // If Segment has a finite size, update its VINT size in-place when same byte length
    if (!segUnknown) {
      const updatedSegSize = encodeVintSize(segSize.value + totalDelta, segSize.length);
      if (updatedSegSize.length === segSize.length) {
        out.set(updatedSegSize, segSizeOffset);
      }
    }

    return new Blob([out], { type: blob.type || 'video/webm' });
  } catch {
    return blob;
  }
}
