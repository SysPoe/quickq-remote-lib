
class QDataStream {
  private buffer: Buffer;
  private position: number;
  private byteOrder: 'LE' | 'BE';

  constructor(data?: Buffer) {
    this.buffer = data || Buffer.alloc(0);
    this.position = 0;
    this.byteOrder = 'LE';
  }

  setByteOrder(order: 'LE' | 'BE') {
    this.byteOrder = order;
  }

  getBuffer(): Buffer {
    return this.buffer.subarray(0, this.position);
  }

  reset(data?: Buffer) {
    this.buffer = data || Buffer.alloc(0);
    this.position = 0;
  }

  writeUInt8(value: number): void {
    const temp = Buffer.alloc(1);
    temp.writeUInt8(value, 0);
    this._append(temp);
  }

  writeUInt16(value: number): void {
    const temp = Buffer.alloc(2);
    if (this.byteOrder === 'LE') {
      temp.writeUInt16LE(value, 0);
    } else {
      temp.writeUInt16BE(value, 0);
    }
    this._append(temp);
  }

  writeUInt32(value: number): void {
    const temp = Buffer.alloc(4);
    if (this.byteOrder === 'LE') {
      temp.writeUInt32LE(value, 0);
    } else {
      temp.writeUInt32BE(value, 0);
    }
    this._append(temp);
  }

  writeInt8(value: number): void {
    const temp = Buffer.alloc(1);
    temp.writeInt8(value, 0);
    this._append(temp);
  }

  writeInt16(value: number): void {
    const temp = Buffer.alloc(2);
    if (this.byteOrder === 'LE') {
      temp.writeInt16LE(value, 0);
    } else {
      temp.writeInt16BE(value, 0);
    }
    this._append(temp);
  }

  writeInt32(value: number): void {
    const temp = Buffer.alloc(4);
    if (this.byteOrder === 'LE') {
      temp.writeInt32LE(value, 0);
    } else {
      temp.writeInt32BE(value, 0);
    }
    this._append(temp);
  }

  writeFloat(value: number): void {
    const temp = Buffer.alloc(4);
    if (this.byteOrder === 'LE') {
      temp.writeFloatLE(value, 0);
    } else {
      temp.writeFloatBE(value, 0);
    }
    this._append(temp);
  }

  writeDouble(value: number): void {
    const temp = Buffer.alloc(8);
    if (this.byteOrder === 'LE') {
      temp.writeDoubleLE(value, 0);
    } else {
      temp.writeDoubleBE(value, 0);
    }
    this._append(temp);
  }

  writeString(str: string): void {
    const strBuffer = Buffer.from(str, 'utf-8');
    this.writeUInt32(strBuffer.length);
    this._append(strBuffer);
  }

  writeByteArray(data: Buffer): void {
    this.writeUInt32(data.length);
    this._append(data);
  }

  readUInt8(): number | null {
    if (this.position + 1 > this.buffer.length) return null;
    const value = this.buffer.readUInt8(this.position);
    this.position += 1;
    return value;
  }

  readUInt16(): number | null {
    if (this.position + 2 > this.buffer.length) return null;
    const value = this.byteOrder === 'LE' 
      ? this.buffer.readUInt16LE(this.position)
      : this.buffer.readUInt16BE(this.position);
    this.position += 2;
    return value;
  }

  readUInt32(): number | null {
    if (this.position + 4 > this.buffer.length) return null;
    const value = this.byteOrder === 'LE'
      ? this.buffer.readUInt32LE(this.position)
      : this.buffer.readUInt32BE(this.position);
    this.position += 4;
    return value;
  }

  readInt8(): number | null {
    if (this.position + 1 > this.buffer.length) return null;
    const value = this.buffer.readInt8(this.position);
    this.position += 1;
    return value;
  }

  readInt16(): number | null {
    if (this.position + 2 > this.buffer.length) return null;
    const value = this.byteOrder === 'LE'
      ? this.buffer.readInt16LE(this.position)
      : this.buffer.readInt16BE(this.position);
    this.position += 2;
    return value;
  }

  readInt32(): number | null {
    if (this.position + 4 > this.buffer.length) return null;
    const value = this.byteOrder === 'LE'
      ? this.buffer.readInt32LE(this.position)
      : this.buffer.readInt32BE(this.position);
    this.position += 4;
    return value;
  }

  readFloat(): number | null {
    if (this.position + 4 > this.buffer.length) return null;
    const value = this.byteOrder === 'LE'
      ? this.buffer.readFloatLE(this.position)
      : this.buffer.readFloatBE(this.position);
    this.position += 4;
    return value;
  }

  readDouble(): number | null {
    if (this.position + 8 > this.buffer.length) return null;
    const value = this.byteOrder === 'LE'
      ? this.buffer.readDoubleLE(this.position)
      : this.buffer.readDoubleBE(this.position);
    this.position += 8;
    return value;
  }

  readString(): string | null {
    const length = this.readUInt32();
    if (length === null || this.position + length > this.buffer.length) return null;
    const value = this.buffer.toString('utf-8', this.position, this.position + length);
    this.position += length;
    return value;
  }

  readByteArray(): Buffer | null {
    const length = this.readUInt32();
    if (length === null || this.position + length > this.buffer.length) return null;
    const value = this.buffer.subarray(this.position, this.position + length);
    this.position += length;
    return value;
  }

  bytesAvailable(): number {
    return this.buffer.length - this.position;
  }

  skipBytes(count: number): void {
    this.position += count;
  }

  writeInt64(value: number): void {
    const high = Math.floor(value / 0x100000000);
    const low = value >>> 0;
    this.writeInt32(high);
    this.writeInt32(low);
  }

  writeUInt64(value: number): void {
    const high = Math.floor(value / 0x100000000);
    const low = value >>> 0;
    this.writeUInt32(high);
    this.writeUInt32(low);
  }

  readInt64(): number | null {
    const high = this.readInt32();
    const low = this.readUInt32();
    if (high === null || low === null) return null;
    return (high * 0x100000000) + low;
  }

  readUInt64(): number | null {
    const high = this.readUInt32();
    const low = this.readUInt32();
    if (high === null || low === null) return null;
    return (high * 0x100000000) + low;
  }

  writeUuid(value: Buffer): void {
    this.writeUInt8(8);
    this.writeByteArray(value);
  }

  readUuid(): Buffer | null {
    const type = this.readUInt8();
    if (type !== 8) return null;
    return this.readByteArray();
  }

  writeVariant(value: any): void {
    if (value === null) {
      this.writeUInt8(0);
    } else if (typeof value === 'boolean') {
      this.writeUInt8(1);
      this.writeUInt8(value ? 1 : 0);
    } else if (typeof value === 'number') {
      if (Number.isInteger(value)) {
        this.writeUInt8(2);
        this.writeInt32(value);
      } else {
        this.writeUInt8(3);
        this.writeDouble(value);
      }
    } else if (typeof value === 'string') {
      this.writeUInt8(4);
      this.writeString(value);
    } else if (Buffer.isBuffer(value)) {
      this.writeUInt8(5);
      this.writeByteArray(value);
    } else if (Array.isArray(value)) {
      this.writeUInt8(6);
      this.writeUInt32(value.length);
      for (const item of value) {
        this.writeVariant(item);
      }
    } else if (typeof value === 'object') {
      this.writeUInt8(7);
      const keys = Object.keys(value);
      this.writeUInt32(keys.length);
      for (const key of keys) {
        this.writeString(key);
        this.writeVariant(value[key]);
      }
    } else {
      this.writeUInt8(0);
    }
  }

  readVariant(): any | null {
    const type = this.readUInt8();
    if (type === null) return null;
    
    switch (type) {
      case 0:
        return null;
      case 1:
        return this.readUInt8() === 1;
      case 2:
        return this.readInt32();
      case 3:
        return this.readDouble();
      case 4:
        return this.readString();
      case 5:
        return this.readByteArray();
      case 6: {
        const length = this.readUInt32();
        if (length === null) return null;
        const result: any[] = [];
        for (let i = 0; i < length; i++) {
          const item = this.readVariant();
          if (item === null) return null;
          result.push(item);
        }
        return result;
      }
      case 7: {
        const length = this.readUInt32();
        if (length === null) return null;
        const result: Record<string, any> = {};
        for (let i = 0; i < length; i++) {
          const key = this.readString();
          const value = this.readVariant();
          if (key === null || value === null) return null;
          result[key] = value;
        }
        return result;
      }
      default:
        return null;
    }
  }

  writeDateTime(date: Date): void {
    this.writeUInt8(10);
    const timestamp = Math.floor(date.getTime() / 1000);
    this.writeInt64(timestamp);
  }

  readDateTime(): Date | null {
    const type = this.readUInt8();
    if (type !== 10) return null;
    const timestamp = this.readInt64();
    if (timestamp === null) return null;
    return new Date(timestamp * 1000);
  }

  writeVariantList(items: any[]): void {
    this.writeUInt8(11);
    this.writeUInt32(items.length);
    for (const item of items) {
      this.writeVariant(item);
    }
  }

  readVariantList(): any[] | null {
    const type = this.readUInt8();
    if (type !== 11) return null;
    const length = this.readUInt32();
    if (length === null) return null;
    const result: any[] = [];
    for (let i = 0; i < length; i++) {
      const item = this.readVariant();
      if (item === null) return null;
      result.push(item);
    }
    return result;
  }

  writeVariantMap(map: Record<string, any>): void {
    this.writeUInt8(12);
    const keys = Object.keys(map);
    this.writeUInt32(keys.length);
    for (const key of keys) {
      this.writeString(key);
      this.writeVariant(map[key]);
    }
  }

  readVariantMap(): Record<string, any> | null {
    const type = this.readUInt8();
    if (type !== 12) return null;
    const length = this.readUInt32();
    if (length === null) return null;
    const result: Record<string, any> = {};
    for (let i = 0; i < length; i++) {
      const key = this.readString();
      const value = this.readVariant();
      if (key === null || value === null) return null;
      result[key] = value;
    }
    return result;
  }

  writePoint(x: number, y: number, isFloat: boolean = false): void {
    this.writeUInt8(13);
    this.writeUInt8(isFloat ? 1 : 0);
    if (isFloat) {
      this.writeFloat(x);
      this.writeFloat(y);
    } else {
      this.writeInt32(x);
      this.writeInt32(y);
    }
  }

  readPoint(isFloat: boolean = false): {x: number, y: number} | null {
    const type = this.readUInt8();
    if (type !== 13) return null;
    const floatFlag = this.readUInt8();
    if (floatFlag === null) return null;
    const useFloat = isFloat || floatFlag === 1;
    const x = useFloat ? this.readFloat() : this.readInt32();
    const y = useFloat ? this.readFloat() : this.readInt32();
    if (x === null || y === null) return null;
    return { x, y };
  }

  writeSize(width: number, height: number, isFloat: boolean = false): void {
    this.writeUInt8(14);
    this.writeUInt8(isFloat ? 1 : 0);
    if (isFloat) {
      this.writeFloat(width);
      this.writeFloat(height);
    } else {
      this.writeInt32(width);
      this.writeInt32(height);
    }
  }

  readSize(isFloat: boolean = false): {width: number, height: number} | null {
    const type = this.readUInt8();
    if (type !== 14) return null;
    const floatFlag = this.readUInt8();
    if (floatFlag === null) return null;
    const useFloat = isFloat || floatFlag === 1;
    const width = useFloat ? this.readFloat() : this.readInt32();
    const height = useFloat ? this.readFloat() : this.readInt32();
    if (width === null || height === null) return null;
    return { width, height };
  }

  writeRect(x: number, y: number, width: number, height: number, isFloat: boolean = false): void {
    this.writeUInt8(15);
    this.writeUInt8(isFloat ? 1 : 0);
    if (isFloat) {
      this.writeFloat(x);
      this.writeFloat(y);
      this.writeFloat(width);
      this.writeFloat(height);
    } else {
      this.writeInt32(x);
      this.writeInt32(y);
      this.writeInt32(width);
      this.writeInt32(height);
    }
  }

  readRect(isFloat: boolean = false): {x: number, y: number, width: number, height: number} | null {
    const type = this.readUInt8();
    if (type !== 15) return null;
    const floatFlag = this.readUInt8();
    if (floatFlag === null) return null;
    const useFloat = isFloat || floatFlag === 1;
    const x = useFloat ? this.readFloat() : this.readInt32();
    const y = useFloat ? this.readFloat() : this.readInt32();
    const width = useFloat ? this.readFloat() : this.readInt32();
    const height = useFloat ? this.readFloat() : this.readInt32();
    if (x === null || y === null || width === null || height === null) return null;
    return { x, y, width, height };
  }

  private _append(data: Buffer): void {
    const newBuffer = Buffer.alloc(this.buffer.length + data.length);
    this.buffer.copy(newBuffer);
    data.copy(newBuffer, this.buffer.length);
    this.buffer = newBuffer;
  }
}

export { QDataStream };
