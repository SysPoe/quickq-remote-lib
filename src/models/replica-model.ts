import { QuickQProtocol } from '../protocol/quickq-protocol';
import { ModelIndex, ModelChange, ModelRowsInsertion, ModelRowsRemoval, Variant } from '../types';

export abstract class ReplicaModel {
  protected objectId: number;
  protected protocol: QuickQProtocol;
  protected data: (Variant | null)[][] = [];
  protected headers: { [orientation: string]: (Variant | null)[] } = { horizontal: [], vertical: [] };
  protected initialized: boolean = false;

  constructor(objectId: number, protocol: QuickQProtocol) {
    this.objectId = objectId;
    this.protocol = protocol;

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.protocol.on('modelDataChanged', this.handleDataChanged.bind(this));
    this.protocol.on('modelRowsInserted', this.handleRowsInserted.bind(this));
    this.protocol.on('modelRowsRemoved', this.handleRowsRemoved.bind(this));
  }

  private handleDataChanged(change: any): void {
    if (change.objectId !== this.objectId) {
      return;
    }

    const { topLeft, bottomRight, roles } = change as ModelChange;

    for (let row = topLeft.row; row <= bottomRight.row; row++) {
      for (let col = topLeft.column; col <= bottomRight.column; col++) {
        this.data[row][col] = null;
      }
    }

    this.onDataChanged(change);
  }

  private handleRowsInserted(insertion: any): void {
    if (insertion.objectId !== this.objectId) {
      return;
    }

    const { start, end } = insertion as ModelRowsInsertion;
    const count = end - start + 1;

    for (let i = 0; i < count; i++) {
      this.data.splice(start + i, 0, []);
    }

    this.onRowsInserted(insertion);
  }

  private handleRowsRemoved(removal: any): void {
    if (removal.objectId !== this.objectId) {
      return;
    }

    const { start, end } = removal as ModelRowsRemoval;
    this.data.splice(start, end - start + 1);

    this.onRowsRemoved(removal);
  }

  rowCount(): number {
    return this.data.length;
  }

  columnCount(): number {
    return this.data.length > 0 ? this.data[0].length : 0;
  }

  getData(row: number, column: number, role: string = 'display'): Variant | null {
    if (row < 0 || row >= this.data.length || column < 0 || column >= this.data[row].length) {
      return null;
    }

    return this.data[row][column];
  }

  setData(row: number, column: number, value: Variant, role: string = 'display'): boolean {
    if (row < 0 || row >= this.data.length || column < 0 || column >= this.data[row].length) {
      return false;
    }

    this.data[row][column] = value;

    const change: ModelChange = {
      topLeft: { row, column },
      bottomRight: { row, column },
      roles: [role]
    };

    this.onDataChanged(change);
    return true;
  }

  headerData(section: number, orientation: 'horizontal' | 'vertical' = 'horizontal', role: string = 'display'): Variant | null {
    const headers = this.headers[orientation];
    if (section < 0 || section >= headers.length) {
      return null;
    }

    return headers[section];
  }

  setHeaderData(section: number, orientation: 'horizontal' | 'vertical' = 'horizontal', value: Variant, role: string = 'display'): boolean {
    const headers = this.headers[orientation];
    if (section < 0 || section >= headers.length) {
      return false;
    }

    headers[section] = value;
    return true;
  }

  index(row: number, column: number): ModelIndex | null {
    if (row < 0 || row >= this.rowCount() || column < 0 || column >= this.columnCount()) {
      return null;
    }

    return { row, column };
  }

  hasChildren(parent: ModelIndex = { row: -1, column: -1 }): boolean {
    return false;
  }

  parent(index: ModelIndex): ModelIndex | null {
    return null;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  setInitialized(initialized: boolean): void {
    this.initialized = initialized;
    if (initialized) {
      this.onInitialized();
    }
  }

  protected onDataChanged(change: ModelChange): void {}
  protected onRowsInserted(insertion: ModelRowsInsertion): void {}
  protected onRowsRemoved(removal: ModelRowsRemoval): void {}
  protected onInitialized(): void {}

  clear(): void {
    this.data = [];
    this.headers = { horizontal: [], vertical: [] };
    this.initialized = false;
  }

  destroy(): void {
    this.protocol.off('modelDataChanged', this.handleDataChanged.bind(this));
    this.protocol.off('modelRowsInserted', this.handleRowsInserted.bind(this));
    this.protocol.off('modelRowsRemoved', this.handleRowsRemoved.bind(this));
    this.clear();
  }
}

export abstract class TreeReplicaModel extends ReplicaModel {
  protected parentMap: Map<string, ModelIndex> = new Map();
  protected childMap: Map<string, ModelIndex[]> = new Map();

  constructor(objectId: number, protocol: QuickQProtocol) {
    super(objectId, protocol);
  }

  hasChildren(parent: ModelIndex = { row: -1, column: -1 }): boolean {
    const key = this.indexKey(parent);
    const children = this.childMap.get(key);
    return children !== undefined && children.length > 0;
  }

  parent(index: ModelIndex): ModelIndex | null {
    const key = this.indexKey(index);
    return this.parentMap.get(key) || null;
  }

  rowCount(parent: ModelIndex = { row: -1, column: -1 }): number {
    const key = this.indexKey(parent);
    const children = this.childMap.get(key);
    return children ? children.length : 0;
  }

  index(row: number, column: number, parent: ModelIndex = { row: -1, column: -1 }): ModelIndex | null {
    const parentKey = this.indexKey(parent);
    const children = this.childMap.get(parentKey);

    if (!children || row < 0 || row >= children.length) {
      return null;
    }

    return children[row];
  }

  protected addChild(childIndex: ModelIndex, parentIndex: ModelIndex = { row: -1, column: -1 }): void {
    const parentKey = this.indexKey(parentIndex);
    const childKey = this.indexKey(childIndex);

    this.parentMap.set(childKey, parentIndex);

    let children = this.childMap.get(parentKey);
    if (!children) {
      children = [];
      this.childMap.set(parentKey, children);
    }

    children.push(childIndex);
  }

  protected removeChild(childIndex: ModelIndex): void {
    const childKey = this.indexKey(childIndex);
    const parent = this.parentMap.get(childKey);

    if (parent) {
      const parentKey = this.indexKey(parent);
      const children = this.childMap.get(parentKey);

      if (children) {
        const index = children.findIndex(idx => this.indexKey(idx) === childKey);
        if (index >= 0) {
          children.splice(index, 1);
        }
      }
    }

    this.parentMap.delete(childKey);
  }

  private indexKey(index: ModelIndex): string {
    return `${index.row}:${index.column}`;
  }
}
