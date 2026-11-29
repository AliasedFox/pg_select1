#!/usr/bin/env -S bun
import type { Contract as Start } from '../../snapshots/60c40b3dbea5f43700d18cc987ee766bbf4108384f76d5f711b577cb2053ef0d/contract';
import startContract from '../../snapshots/60c40b3dbea5f43700d18cc987ee766bbf4108384f76d5f711b577cb2053ef0d/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d99cfff486217d7bf81a6cf231ba09f535d9c4d899ae3d99fdda64681216422d/contract';
import endContract from '../../snapshots/d99cfff486217d7bf81a6cf231ba09f535d9c4d899ae3d99fdda64681216422d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, rawSql, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'saved_queries',
        column: col('connection_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'saved_queries',
        column: col('fdw', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      // Each saved query keeps its first connection, the one it ran on, before the table goes.
      rawSql({
        id: 'data.saved_queries.connection_id',
        label: 'Copy each saved query\'s connection from "saved_query_connections"',
        operationClass: 'data',
        target: {
          id: 'postgres',
          details: {
            schema: 'public',
            objectType: 'column',
            name: 'connection_id',
            table: 'saved_queries',
          },
        },
        precheck: [],
        execute: [
          {
            description: 'copy each saved query\'s first connection',
            sql: `UPDATE "public"."saved_queries" AS q SET "connection_id" = c."connection_id"
FROM (
  SELECT DISTINCT ON ("saved_query_id") "saved_query_id", "connection_id"
  FROM "public"."saved_query_connections"
  ORDER BY "saved_query_id", "position"
) AS c
WHERE c."saved_query_id" = q."id"`,
          },
        ],
        postcheck: [],
      }),
      this.dropTable({ schema: 'public', table: 'saved_query_connections' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'saved_queries',
        constraint: 'saved_queries_fdw_no_connection_efb95796',
        expression: sql`NOT fdw OR connection_id IS NULL`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'saved_queries',
        index: 'saved_queries_connection_id_idx_6326007a',
        columns: ['connection_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'saved_queries',
        foreignKey: {
          name: 'saved_queries_connection_id_fkey',
          columns: ['connection_id'],
          references: { schema: 'public', table: 'connections', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
