import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

export type DispatchType = 'APB_2026_PDF' | 'SIT_MONTHLY' | 'BIWEEKLY_AUDIT';

@Entity('print_control_dispatch_log')
export class PrintControlDispatchLog {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'unit_id', type: 'bigint', nullable: true })
  unitId: string | null;

  @Column({ name: 'delivery_id', type: 'bigint', nullable: true })
  deliveryId: string | null;

  @Column({ name: 'dispatch_type', type: 'varchar', length: 40 })
  dispatchType: DispatchType;

  @Column({ name: 'period_key', type: 'varchar', length: 40, nullable: true })
  periodKey: string | null;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 200, unique: true })
  idempotencyKey: string;

  @Column({ name: 'pdf_sha256', type: 'varchar', length: 64, nullable: true })
  pdfSha256: string | null;

  @Column({ name: 'to_list', type: 'jsonb', default: () => "'[]'::jsonb" })
  toList: string[];

  @Column({ name: 'cc_list', type: 'jsonb', default: () => "'[]'::jsonb" })
  ccList: string[];

  @Column({ type: 'varchar', length: 255, nullable: true })
  subject: string | null;

  @Column({ name: 'message_id', type: 'varchar', length: 255, nullable: true })
  messageId: string | null;

  @Column({ name: 'dry_run', type: 'boolean', default: true })
  dryRun: boolean;

  @Column({ type: 'varchar', length: 30, default: 'DRY_RUN' })
  status: string;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ name: 'sent_at', type: 'timestamptz', default: () => 'NOW()' })
  sentAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
