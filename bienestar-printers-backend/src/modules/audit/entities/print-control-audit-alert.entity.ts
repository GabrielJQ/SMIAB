import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { AuditRuleCode, AuditSeverity } from '../domain/audit-rules.engine';

@Entity('print_control_audit_alerts')
export class PrintControlAuditAlert {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'unit_id', type: 'bigint' })
  unitId: string;

  @Column({ name: 'asset_id', type: 'bigint', nullable: true })
  assetId: string | null;

  @Column({ name: 'delivery_id', type: 'bigint', nullable: true })
  deliveryId: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  expediente: string | null;

  @Column({ name: 'rule_code', type: 'varchar', length: 16 })
  ruleCode: AuditRuleCode;

  @Column({ type: 'varchar', length: 20 })
  severity: AuditSeverity;

  @Column({ type: 'varchar', length: 20, default: 'OPEN' })
  status: 'OPEN' | 'REVIEWED' | 'DISMISSED';

  @Column({ type: 'text' })
  summary: string;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  evidence: Record<string, unknown>;

  @Column({ name: 'dedupe_key', type: 'varchar', length: 200, unique: true })
  dedupeKey: string;

  @Column({ name: 'dispatched_at', type: 'timestamptz', nullable: true })
  dispatchedAt: Date | null;

  @Column({ name: 'reviewed_by', type: 'varchar', length: 255, nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'resolution_notes', type: 'text', nullable: true })
  resolutionNotes: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
