import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

@Entity('print_control_job_logs')
export class PrintControlJobLog {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'asset_id', type: 'bigint' })
  assetId: string;

  @Column({ name: 'unit_id', type: 'bigint' })
  unitId: string;

  @Column({ type: 'varchar', length: 32 })
  expediente: string;

  @Column({ name: 'job_timestamp', type: 'timestamptz' })
  jobTimestamp: Date;

  @Column({ name: 'job_type', type: 'varchar', length: 20, default: 'PRINT' })
  jobType: string;

  @Column({ type: 'int', default: 0 })
  pages: number;

  @Column({ type: 'int', default: 0 })
  copies: number;

  @Column({ name: 'document_name', type: 'varchar', length: 120, nullable: true })
  documentName: string | null;

  @Column({ name: 'source_job_id', type: 'varchar', length: 120 })
  sourceJobId: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
