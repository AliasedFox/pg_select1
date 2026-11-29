#!/usr/bin/env -S bun
import type { Contract as Start } from '../../snapshots/116ef0be259e53b4e0db7958c7eca227434b07afaa865877f45c072c9edba855/contract';
import startContract from '../../snapshots/116ef0be259e53b4e0db7958c7eca227434b07afaa865877f45c072c9edba855/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/986ce4d1c37dcd84d627774af75e5368d8ae3c2b71fab61d23af4af53f8057af/contract';
import endContract from '../../snapshots/986ce4d1c37dcd84d627774af75e5368d8ae3c2b71fab61d23af4af53f8057af/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'fdw_builds',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('connection_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('connection_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('settings_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('table_count', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('fdw_builds_action_check_8080a8cf', sql`"action" IN ('build', 'drop')`),
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'fdw_builds',
        index: 'fdw_builds_connection_id_idx_6326007a',
        columns: ['connection_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'fdw_builds',
        index: 'fdw_builds_connection_name_created_at_idx_d0e68726',
        columns: ['connection_name', 'created_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'fdw_builds',
        foreignKey: {
          name: 'fdw_builds_connection_id_fkey',
          columns: ['connection_id'],
          references: { schema: 'public', table: 'connections', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
