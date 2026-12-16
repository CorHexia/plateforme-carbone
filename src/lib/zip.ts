// A zip archive built in the browser, enough for Office files: one entry per
// file, deflated when the browser can (CompressionStream), stored otherwise.

export type ZipEntry = { name: string; data: Uint8Array };

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

export const crc32 = (data: Uint8Array) => {
    let crc = 0xffffffff;
    for (let index = 0; index < data.length; index += 1) crc = CRC_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
};

const deflate = async (data: Uint8Array): Promise<Uint8Array | null> => {
    if (typeof CompressionStream === 'undefined') return null;
    try {
        const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
        return null;
    }
};

export const zip = async (entries: ZipEntry[], type: string, date = new Date()): Promise<Blob> => {
    const encoder = new TextEncoder();
    // MS-DOS time and date, as zip headers keep them.
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const files: Uint8Array[] = [];
    const directory: Uint8Array[] = [];
    let offset = 0;
    for (const entry of entries) {
        const name = encoder.encode(entry.name);
        const crc = crc32(entry.data);
        const packed = await deflate(entry.data);
        const method = packed && packed.length < entry.data.length ? 8 : 0;
        const body = packed && method === 8 ? packed : entry.data;

        const local = new Uint8Array(30 + name.length);
        const head = new DataView(local.buffer);
        head.setUint32(0, 0x04034b50, true);
        head.setUint16(4, 20, true);
        head.setUint16(8, method, true);
        head.setUint16(10, time, true);
        head.setUint16(12, day, true);
        head.setUint32(14, crc, true);
        head.setUint32(18, body.length, true);
        head.setUint32(22, entry.data.length, true);
        head.setUint16(26, name.length, true);
        local.set(name, 30);
        files.push(local, body);

        const central = new Uint8Array(46 + name.length);
        const record = new DataView(central.buffer);
        record.setUint32(0, 0x02014b50, true);
        record.setUint16(4, 20, true);
        record.setUint16(6, 20, true);
        record.setUint16(10, method, true);
        record.setUint16(12, time, true);
        record.setUint16(14, day, true);
        record.setUint32(16, crc, true);
        record.setUint32(20, body.length, true);
        record.setUint32(24, entry.data.length, true);
        record.setUint16(28, name.length, true);
        record.setUint32(42, offset, true);
        central.set(name, 46);
        directory.push(central);
        offset += local.length + body.length;
    }
    const size = directory.reduce((sum, record) => sum + record.length, 0);
    const end = new Uint8Array(22);
    const tail = new DataView(end.buffer);
    tail.setUint32(0, 0x06054b50, true);
    tail.setUint16(8, entries.length, true);
    tail.setUint16(10, entries.length, true);
    tail.setUint32(12, size, true);
    tail.setUint32(16, offset, true);
    return new Blob([...files, ...directory, end], { type });
};
