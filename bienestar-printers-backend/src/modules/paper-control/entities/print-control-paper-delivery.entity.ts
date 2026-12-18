import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { ReconciliationStatus } from '../domain/reconciliation.engine';

@Entity('print_control_paper_deliveries')
export class PrintControlPaperDelivery {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'asset_id', type: 'bigint' })
  assetId: string;

  @Column({ name: 'unit_id', type: 'bigint' })
  unitId: string;

  @Column({ name: 'batch_id', type: 'bigint', nullable: true })
  batchId: string | null;

  @Column({ name: 'employee_id', type: 'bigint', nullable: true })
  employeeId: string | null;

  @Column({ name: 'boxes_delivered', type: 'int', default: 1 })
  boxesDelivered: number;

  @Column({ name: 'sheets_per_box', type: 'int', default: 5000 })
  sheetsPerBox: number;

  @Column({ name: 'sheets_delivered', type: 'int' })
  sheetsDelivered: number;

  @Column({ name: 'counter_at_delivery', type: 'bigint', default: 0 })
  counterAtDelivery: string;

  @Column({ name: 'device_serial_at_delivery', type: 'varchar', length: 120, nullable: true })
  deviceSerialAtDelivery: string | null;

  @Column({ name: 'last_counter_observed', type: 'bigint', default: 0 })
  lastCounterObserved: string;

  @Column({ name: 'waste_sheets_reported', type: 'int', default: 0 })
  wasteSheetsReported: number;

  @Column({ name: 'reconciliation_status', type: 'varchar', length: 40, default: 'OK' })
  reconciliationStatus: ReconciliationStatus;

  @Column({ type: 'varchar', length: 20, default: 'OPEN' })
  status: 'OPEN' | 'CLOSED';

  @Column({ name: 'delivered_at', type: 'timestamptz', default: () => 'NOW()' })
  deliveredAt: Date;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'created_by_email', type: 'varchar', length: 255, nullable: true })
  createdByEmail: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
