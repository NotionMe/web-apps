import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DeliveryStatus } from '../delivery-status.enum';

@Entity('deliveries')
export class DeliveryOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  dishId: string;

  @Column({ length: 120 })
  dishName: string;

  @Column({ length: 160 })
  customerEmail: string;

  @Column({ type: 'text', default: DeliveryStatus.PENDING })
  status: DeliveryStatus;

  @Column({ type: 'varchar', length: 80, nullable: true })
  courierName: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
