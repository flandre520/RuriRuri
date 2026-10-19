import { promises as fs } from 'node:fs';

const ENDOFCHAIN = 0xfffffffe;

const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

export interface OleDirectoryEntry {
  index: number;
  name: string;
  type: number;
  start: number;
  size: number;
}

async function readAt(handle: fs.FileHandle, offset: number, length: number): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const { bytesRead } = await handle.read(buffer, total, length - total, offset + total);
    if (bytesRead === 0) throw new Error('OLE 文件意外结束');
    total += bytesRead;
  }
  return buffer;
}

function chainOf(table: Uint32Array, start: number): number[] {
  const sectors: number[] = [];
  const seen = new Set<number>();
  let current = start;
  while (current < ENDOFCHAIN && current < table.length && !seen.has(current)) {
    sectors.push(current);
    seen.add(current);
    current = table[current];
  }
  return sectors;
}

export class OleCompoundFile {
  private constructor(
    private readonly handle: fs.FileHandle,
    private readonly sectorSize: number,
    private readonly miniSectorSize: number,
    private readonly miniCutoff: number,
    private readonly fat: Uint32Array,
    private readonly miniFat: Uint32Array,
    private readonly rootChain: number[],
    readonly entries: OleDirectoryEntry[],
  ) {}

  static async open(filePath: string): Promise<OleCompoundFile> {
    const handle = await fs.open(filePath, 'r');
    try {
      const header = await readAt(handle, 0, 512);
      if (!header.subarray(0, 8).equals(OLE_SIGNATURE)) {
        throw new Error('不是有效的 OLE 复合文档');
      }
      const sectorSize = 1 << header.readUInt16LE(30);
      const miniSectorSize = 1 << header.readUInt16LE(32);
      const firstDirSector = header.readUInt32LE(48);
      const miniCutoff = header.readUInt32LE(56);
      const firstMiniFatSector = header.readUInt32LE(60);
      const numDifatSectors = header.readUInt32LE(72);

      const difat: number[] = [];
      for (let i = 0; i < 109; i += 1) difat.push(header.readUInt32LE(76 + i * 4));

      let nextDifat = header.readUInt32LE(68);
      for (let i = 0; i < numDifatSectors && nextDifat < ENDOFCHAIN; i += 1) {
        const sector = await readAt(handle, (nextDifat + 1) * sectorSize, sectorSize);
        const entriesPerSector = sectorSize / 4 - 1;
        for (let j = 0; j < entriesPerSector; j += 1) difat.push(sector.readUInt32LE(j * 4));
        nextDifat = sector.readUInt32LE(sectorSize - 4);
      }

      const fatSectors = difat.filter((sector) => sector < ENDOFCHAIN);
      const fat = Buffer.concat(
        await Promise.all(fatSectors.map((sector) => readAt(handle, (sector + 1) * sectorSize, sectorSize))),
      );
      const fatTable = new Uint32Array(fat.buffer, fat.byteOffset, fat.length / 4);

      const miniFat = Buffer.concat(
        await Promise.all(
          chainOf(fatTable, firstMiniFatSector).map((sector) =>
            readAt(handle, (sector + 1) * sectorSize, sectorSize),
          ),
        ),
      );
      const miniFatTable = new Uint32Array(
        miniFat.buffer,
        miniFat.byteOffset,
        miniFat.length === 0 ? 0 : miniFat.length / 4,
      );

      const directory = Buffer.concat(
        await Promise.all(
          chainOf(fatTable, firstDirSector).map((sector) =>
            readAt(handle, (sector + 1) * sectorSize, sectorSize),
          ),
        ),
      );

      const entries: OleDirectoryEntry[] = [];
      for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
        const record = directory.subarray(offset, offset + 128);
        const nameLength = record.readUInt16LE(64);
        const type = record.readUInt8(66);
        if (type === 0 || nameLength < 2) continue;
        const name = record.subarray(0, nameLength - 2).toString('utf16le');
        const start = record.readUInt32LE(116);
        const size = Number(record.readBigUInt64LE(120));
        entries.push({ index: offset / 128, name, type, start, size });
      }

      const root = entries.find((entry) => entry.type === 5);
      if (!root) throw new Error('OLE 文档缺少 Root Entry');
      const rootChain = chainOf(fatTable, root.start);

      return new OleCompoundFile(
        handle,
        sectorSize,
        miniSectorSize,
        miniCutoff,
        fatTable,
        miniFatTable,
        rootChain,
        entries,
      );
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  private async readRegular(start: number, size: number): Promise<Buffer> {
    const sectors = chainOf(this.fat, start);
    const result = Buffer.allocUnsafe(size);
    let written = 0;
    for (const sector of sectors) {
      if (written >= size) break;
      const chunk = Math.min(this.sectorSize, size - written);
      const { bytesRead } = await this.handle.read(result, written, chunk, (sector + 1) * this.sectorSize);
      written += bytesRead;
    }
    return result.subarray(0, written);
  }

  async readStream(entry: OleDirectoryEntry): Promise<Buffer> {
    if (entry.size >= this.miniCutoff) return this.readRegular(entry.start, entry.size);
    const miniPerSector = this.sectorSize / this.miniSectorSize;
    const sectors = chainOf(this.miniFat, entry.start);
    const result = Buffer.allocUnsafe(entry.size);
    let written = 0;
    for (const miniSector of sectors) {
      if (written >= entry.size) break;
      const containerSector = this.rootChain[Math.floor(miniSector / miniPerSector)];
      if (containerSector === undefined) break;
      const innerOffset = (miniSector % miniPerSector) * this.miniSectorSize;
      const chunk = Math.min(this.miniSectorSize, entry.size - written);
      const fileOffset = (containerSector + 1) * this.sectorSize + innerOffset;
      const { bytesRead } = await this.handle.read(result, written, chunk, fileOffset);
      written += bytesRead;
    }
    return result.subarray(0, written);
  }

  async close(): Promise<void> {
    await this.handle.close();
  }
}
