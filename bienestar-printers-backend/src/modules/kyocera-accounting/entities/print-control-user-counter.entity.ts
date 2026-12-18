import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('print_control_user_counters')
export class PrintControlUserCounter {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'asset_id', type: 'bigint' })
  assetId: string;

  @Column({ name: 'unit_id', type: 'bigint' })
  unitId: string;

  @Column({ type: 'varchar', length: 32 })
  expediente: string;

  @Column({ name: 'account_name', type: 'varchar', length: 150, nullable: true })
  accountName: string | null;

  @Column({ name: 'is_visitor', type: 'boolean', default: false })
  isVisitor: boolean;

  @Column({ name: 'total_pages', type: 'bigint', default: 0 })
  totalPages: string;

  @Column({ name: 'print_pages', type: 'bigint', default: 0 })
  printPages: string;

  @Column({ name: 'copy_pages', type: 'bigint', default: 0 })
  copyPages: string;

  @Column({ name: 'quota_pages', type: 'int', nullable: true })
  quotaPages: number | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'last_synced_at', type: 'timestamptz', default: () => 'NOW()' })
  lastSyncedAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
