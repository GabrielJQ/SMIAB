import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('print_control_paper_batches')
export class PrintControlPaperBatch {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'unit_id', type: 'bigint' })
  unitId: string;

  @Column({ name: 'supplier_name', type: 'varchar', length: 150, default: 'INDUSTRIAS SANDOVAL' })
  supplierName: string;

  @Column({ name: 'received_at', type: 'timestamptz', default: () => 'NOW()' })
  receivedAt: Date;

  @Column({ name: 'boxes_received', type: 'int' })
  boxesReceived: number;

  @Column({ name: 'sheets_per_box', type: 'int', default: 5000 })
  sheetsPerBox: number;

  @Column({ name: 'boxes_remaining', type: 'int' })
  boxesRemaining: number;

  @Column({ name: 'receipt_reference', type: 'varchar', length: 120, nullable: true })
  receiptReference: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'created_by_email', type: 'varchar', length: 255, nullable: true })
  createdByEmail: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
